import { sql, type Kysely } from "kysely";
import { allocatePayment } from "@sharadox/money-web-library/payment-allocate";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { PAYMENT_METHOD_TABLES } from "@sharadox/payment-web-library/payment-query";
import { readPaymentRequestsById } from "@sharadox/payment-web-library/payment-request-query";
import { checkMoney, settle } from "@sharadox/payment-web-library/payment-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentPlacement, PaymentRow } from "@sharadox/payment-web-library/payment-place/type";
import type { Money, PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/**
 * Writes a payment with its method and source (Stripe's ids, or a reference typed by hand), returning its id.
 *
 * @example
 * const paymentId = await insertPayment(transaction, { payerPartyId, amount, method: "cash", receivedAt, source });
 */
export async function insertPayment(transaction: Kysely<PaymentDatabase>, row: PaymentRow): Promise<string> {
  const { id } = await transaction
    .insertInto("payment")
    .values({ payer_party_id: row.payerPartyId, amount: row.amount.amount, received_at: row.receivedAt })
    .returning("id")
    .executeTakeFirstOrThrow();
  await transaction.insertInto(PAYMENT_METHOD_TABLES[row.method]).values({ payment_id: id }).execute();
  if (row.source.type === "stripe") {
    await transaction
      .insertInto("payment_stripe")
      .values({
        payment_id: id,
        payment_intent_id: row.source.paymentIntentId,
        checkout_session_id: row.source.checkoutSessionId,
      })
      .execute();
  } else {
    await transaction
      .insertInto("payment_manual")
      .values({ payment_id: id, reference_text: row.source.reference })
      .execute();
  }
  return id;
}

/**
 * Places up to `available` of a payment on requests: the amounts given, or the requests in order, each filled to what
 * it owes (canceled ones skipped). Returns the requests it touched. Refusals: `payment-request-missing`,
 * `amount-invalid`, `allocation-too-large` (more than `available`, or than a request owes), `payment-request-canceled`.
 *
 * @example
 * await placePayment(transaction, paymentId, payment.amount, { paymentRequestIds: [deposit.id] }, options);
 */
export async function placePayment(
  transaction: Kysely<PaymentDatabase>,
  paymentId: string,
  available: Money,
  placement: PaymentPlacement,
  options: PaymentOptions,
): Promise<string[]> {
  const ids =
    "allocations" in placement
      ? placement.allocations.map(({ paymentRequestId }) => paymentRequestId)
      : [...placement.paymentRequestIds];
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) throw new PaymentRefusal("allocation-too-large");
  const requests = await readPaymentRequestsById(transaction, unique, options);
  if (requests.length !== unique.length) throw new PaymentRefusal("payment-request-missing");
  let shares: { paymentRequestId: string; amount: number }[];
  if ("allocations" in placement) {
    shares = placement.allocations.map(({ paymentRequestId, amount }) => ({
      paymentRequestId,
      amount: checkMoney(amount, options),
    }));
    const total = shares.reduce((sum, { amount }) => sum + amount, 0);
    if (total > available.amount) throw new PaymentRefusal("allocation-too-large");
  } else {
    const open = requests.filter(({ state }) => state !== "canceled");
    const { allocations } = allocatePayment(
      available,
      open.map(({ owed }) => owed),
    );
    shares = open
      .map(({ id }, index) => ({ paymentRequestId: id, amount: allocations[index]!.amount }))
      .filter(({ amount }) => amount > 0);
  }
  await settle(transaction, async () => {
    for (const { paymentRequestId, amount } of shares) {
      await transaction
        .insertInto("payment_allocation")
        .values({ payment_id: paymentId, payment_request_id: paymentRequestId, amount })
        .onConflict((conflict) =>
          conflict
            .columns(["payment_id", "payment_request_id"])
            .doUpdateSet({ amount: sql`payment_allocation.amount + excluded.amount` }),
        )
        .execute();
    }
  });
  return shares.map(({ paymentRequestId }) => paymentRequestId);
}
