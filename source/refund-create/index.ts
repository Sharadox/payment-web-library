import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { REASON_MAXIMUM_LENGTH } from "@sharadox/payment-web-library/payment";
import { lockPayment, readPaymentsById } from "@sharadox/payment-web-library/payment-query";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { checkMoney, checkText } from "@sharadox/payment-web-library/payment-write";
import { insertRefund, writeRefundState } from "@sharadox/payment-web-library/refund-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { Money, PaymentOptions, Refund } from "@sharadox/payment-web-library/payment/type";

/**
 * Refunds part or all of a payment, with why (Finance, after a fresh Authentication the application asks for): through
 * the provider for a payment made through it (our refund's id as the idempotency key, the branch in its metadata;
 * `pending` until its event says how it ended), or at once for one recorded by hand (the money given back outside).
 * The refund is given back first from what the payment has unallocated, then from its requests, the latest first, so
 * they are owed again. Tells the application `refund-created` (where it issues the credit note and adjusts the
 * commission), then `refund-succeeded` or `refund-failed`. Refusals: `amount-invalid`, `reason-invalid`,
 * `payment-missing`, `refund-too-large`, `provider-missing`.
 *
 * @example
 * await refundPayment(database, { paymentId, amount: createMoney(3000, "EUR"), reason: "Fabric not used." }, options);
 */
export async function refundPayment(
  database: Kysely<PaymentDatabase>,
  { paymentId, amount, reason }: { paymentId: string; amount: Money; reason: string },
  options: PaymentOptions,
): Promise<Refund> {
  const cents = checkMoney(amount, options);
  const text = checkText(reason, REASON_MAXIMUM_LENGTH, "reason-invalid");
  return inTransaction(database, async (transaction) => {
    const payment = await lockPayment(transaction, paymentId, options.currency);
    const { provider } = options;
    if (payment.source.type === "stripe" && !provider) throw new PaymentRefusal("provider-missing");
    const refundId = await insertRefund(transaction, payment, cents, text, options);
    if (payment.source.type === "stripe") {
      const answer = await provider!.createRefund({
        refundId,
        paymentIntentId: payment.source.paymentIntentId,
        amount,
        branch: options.branch,
      });
      await transaction
        .insertInto("refund_stripe")
        .values({ refund_id: refundId, stripe_refund_id: answer.id })
        .execute();
      await writeRefundState(transaction, refundId, answer.state, options);
    } else {
      await writeRefundState(transaction, refundId, "succeeded", options);
    }
    const refreshed = (await readPaymentsById(transaction, [paymentId], options.currency))[0]!;
    return refreshed.refunds.find(({ id }) => id === refundId)!;
  });
}
