import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { insertPayment, placePayment } from "@sharadox/payment-web-library/payment-place";
import { lockPayment } from "@sharadox/payment-web-library/payment-query";
import { announce, watchPaid } from "@sharadox/payment-web-library/payment-write";
import { insertRefund, writeRefundState } from "@sharadox/payment-web-library/refund-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { ProviderEventOutcome } from "@sharadox/payment-web-library/provider-event-handle/type";
import type { ProviderChange, ProviderEvent } from "@sharadox/payment-web-library/payment-provider/type";
import type { PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/** The reason a refund made at the provider's dashboard is given. */
export const PROVIDER_REFUND_REASON = "Refunded at the payment provider.";

/** What a refund event names that this database hasn't committed yet: the provider retries it later. */
export class ProviderEventEarlyError extends Error {
  constructor() {
    super("The event names a refund not written yet; answer an error so the provider sends it again.");
    this.name = "ProviderEventEarlyError";
  }
}

/** A checkout, locked, with its facts; undefined when this database has none. */
async function lockCheckout(transaction: Kysely<PaymentDatabase>, checkoutId: string) {
  return transaction
    .selectFrom("checkout")
    .innerJoin("payment_request", "payment_request.id", "checkout.payment_request_id")
    .select([
      "checkout.id",
      "checkout.payment_request_id as paymentRequestId",
      "checkout.stripe_checkout_session_id as sessionId",
      "payment_request.payer_party_id as payerPartyId",
      (query) =>
        query.selectFrom("checkout_completed").select("id").whereRef("checkout_id", "=", "checkout.id").as("completed"),
      (query) =>
        query.selectFrom("checkout_expired").select("id").whereRef("checkout_id", "=", "checkout.id").as("expired"),
      (query) =>
        query.selectFrom("checkout_failed").select("id").whereRef("checkout_id", "=", "checkout.id").as("failed"),
    ])
    .where("checkout.id", "=", checkoutId)
    .forUpdate("checkout")
    .executeTakeFirst();
}

/** Marks a checkout completed (once, and never once it expired), telling the application. */
async function complete(
  transaction: Kysely<PaymentDatabase>,
  checkout: { id: string; paymentRequestId: string; completed: string | null; expired: string | null },
  options: PaymentOptions,
) {
  if (checkout.completed || checkout.expired) return;
  await transaction.insertInto("checkout_completed").values({ checkout_id: checkout.id }).execute();
  await announce(transaction, options, {
    name: "checkout-completed",
    checkoutId: checkout.id,
    paymentRequestId: checkout.paymentRequestId,
  });
}

/** The payment made through the provider with this payment intent, when there is one. */
async function paymentOf(transaction: Kysely<PaymentDatabase>, paymentIntentId: string) {
  return (
    await transaction
      .selectFrom("payment_stripe")
      .select("payment_id")
      .where("payment_intent_id", "=", paymentIntentId)
      .executeTakeFirst()
  )?.payment_id;
}

/** Writes one change of an event. */
async function apply(transaction: Kysely<PaymentDatabase>, change: ProviderChange, options: PaymentOptions) {
  switch (change.type) {
    case "payment-succeeded": {
      const checkout = await lockCheckout(transaction, change.checkoutId);
      if (!checkout) return;
      await complete(transaction, checkout, options);
      if (await paymentOf(transaction, change.paymentIntentId)) return;
      const paymentId = await insertPayment(transaction, {
        payerPartyId: checkout.payerPartyId,
        amount: change.amount,
        method: change.method,
        receivedAt: change.receivedAt,
        source: { type: "stripe", paymentIntentId: change.paymentIntentId, checkoutSessionId: checkout.sessionId },
      });
      await announce(transaction, options, {
        name: "payment-recorded",
        paymentId,
        paymentRequestId: checkout.paymentRequestId,
        checkoutId: checkout.id,
      });
      await watchPaid(transaction, options, [], async () => ({
        result: undefined,
        touched: await placePayment(
          transaction,
          paymentId,
          change.amount,
          { paymentRequestIds: [checkout.paymentRequestId] },
          options,
        ),
      }));
      return;
    }
    case "payment-processing": {
      const checkout = await lockCheckout(transaction, change.checkoutId);
      if (checkout) await complete(transaction, checkout, options);
      return;
    }
    case "payment-failed": {
      const checkout = await lockCheckout(transaction, change.checkoutId);
      if (!checkout?.completed || checkout.failed) return;
      const paid = await transaction
        .selectFrom("payment_stripe")
        .select("id")
        .where("checkout_session_id", "=", checkout.sessionId)
        .executeTakeFirst();
      if (paid) return;
      await transaction.insertInto("checkout_failed").values({ checkout_id: checkout.id }).execute();
      await announce(transaction, options, {
        name: "checkout-failed",
        checkoutId: checkout.id,
        paymentRequestId: checkout.paymentRequestId,
      });
      return;
    }
    case "checkout-expired": {
      const checkout = await lockCheckout(transaction, change.checkoutId);
      if (!checkout || checkout.completed || checkout.expired) return;
      await transaction.insertInto("checkout_expired").values({ checkout_id: checkout.id }).execute();
      await announce(transaction, options, {
        name: "checkout-expired",
        checkoutId: checkout.id,
        paymentRequestId: checkout.paymentRequestId,
      });
      return;
    }
    case "refund-updated": {
      let refundId = (
        await transaction
          .selectFrom("refund_stripe")
          .select("refund_id")
          .where("stripe_refund_id", "=", change.stripeRefundId)
          .executeTakeFirst()
      )?.refund_id;
      if (!refundId && change.refundId) {
        const ours = await transaction
          .selectFrom("refund")
          .select("id")
          .where("id", "=", change.refundId)
          .executeTakeFirst();
        if (!ours) throw new ProviderEventEarlyError();
        refundId = ours.id;
        await transaction
          .insertInto("refund_stripe")
          .values({ refund_id: refundId, stripe_refund_id: change.stripeRefundId })
          .execute();
      }
      if (!refundId) {
        const paymentId = await paymentOf(transaction, change.paymentIntentId);
        if (!paymentId) return;
        const payment = await lockPayment(transaction, paymentId, options.currency);
        refundId = await insertRefund(transaction, payment, change.amount.amount, PROVIDER_REFUND_REASON, options);
        await transaction
          .insertInto("refund_stripe")
          .values({ refund_id: refundId, stripe_refund_id: change.stripeRefundId })
          .execute();
      }
      await writeRefundState(transaction, refundId, change.state, options);
      return;
    }
    case "dispute-created": {
      const paymentId = await paymentOf(transaction, change.paymentIntentId);
      if (!paymentId) return;
      const created = await transaction
        .insertInto("dispute")
        .values({ payment_id: paymentId, stripe_dispute_id: change.stripeDisputeId, amount: change.amount.amount })
        .onConflict((conflict) => conflict.column("stripe_dispute_id").doNothing())
        .returning("id")
        .executeTakeFirst();
      if (created) await announce(transaction, options, { name: "dispute-created", paymentId, disputeId: created.id });
      return;
    }
    case "dispute-closed": {
      const dispute = await transaction
        .selectFrom("dispute")
        .select([
          "dispute.id",
          "dispute.payment_id as paymentId",
          (query) => query.selectFrom("dispute_won").select("id").whereRef("dispute_id", "=", "dispute.id").as("won"),
          (query) => query.selectFrom("dispute_lost").select("id").whereRef("dispute_id", "=", "dispute.id").as("lost"),
        ])
        .where("stripe_dispute_id", "=", change.stripeDisputeId)
        .executeTakeFirst();
      if (!dispute || dispute.won || dispute.lost) return;
      await transaction
        .insertInto(change.outcome === "won" ? "dispute_won" : "dispute_lost")
        .values({ dispute_id: dispute.id })
        .execute();
      await announce(transaction, options, {
        name: change.outcome === "won" ? "dispute-won" : "dispute-lost",
        paymentId: dispute.paymentId,
        disputeId: dispute.id,
      });
    }
  }
}

/**
 * Handles a provider's event (read and verified by its `readEvent`) once: another branch's event is ignored (its
 * deployment handles it); otherwise it is recorded in `provider_event` (a replay is a `duplicate`, changing nothing) and
 * its changes are written in the same transaction, each telling the application what happened (`payment-recorded`,
 * `payment-request-paid`, `checkout-completed`, `refund-succeeded`, `dispute-created`…), where it issues invoices,
 * opens gates and sends receipts. Objects this database doesn't know (another deployment's) change nothing. A refund
 * event naming one of our refunds not committed yet throws `ProviderEventEarlyError`, so the provider sends it again.
 *
 * @example
 * const outcome = await handleProviderEvent(database, await provider.readEvent(body, headers), options);
 */
export async function handleProviderEvent(
  database: Kysely<PaymentDatabase>,
  event: ProviderEvent,
  options: PaymentOptions,
): Promise<ProviderEventOutcome> {
  if (event.branch !== undefined && options.branch !== undefined && event.branch !== options.branch) return "ignored";
  const provider = options.provider?.identifier ?? "stripe";
  return inTransaction(database, async (transaction) => {
    const recorded = await transaction
      .insertInto("provider_event")
      .values({ provider_identifier: provider, event_id: event.id })
      .onConflict((conflict) => conflict.columns(["provider_identifier", "event_id"]).doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!recorded) return "duplicate";
    for (const change of event.changes) await apply(transaction, change, options);
    return "handled";
  });
}
