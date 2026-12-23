import type { Kysely } from "kysely";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { announce, settle } from "@sharadox/payment-web-library/payment-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { Payment, PaymentOptions, RefundState } from "@sharadox/payment-web-library/payment/type";

/**
 * Writes a refund of a (locked) payment, given back first from what it has unallocated, then from its allocations,
 * the latest first; returns the refund's id. Tells the application `refund-created`; the requests it gives back from
 * stay paid (a refund never reopens one, see `PaymentRequest.refunded`). Refuses `refund-too-large` when the payment has less left to give back.
 *
 * @example
 * const refundId = await insertRefund(transaction, payment, 3000, "Fabric not used.", options);
 */
export async function insertRefund(
  transaction: Kysely<PaymentDatabase>,
  payment: Payment,
  cents: number,
  reason: string,
  options: PaymentOptions,
): Promise<string> {
  if (cents > payment.amount.amount - payment.refunded.amount) throw new PaymentRefusal("refund-too-large");
  const refundId = await settle(transaction, async () => {
    const { id } = await transaction
      .insertInto("refund")
      .values({ payment_id: payment.id, amount: cents, reason_text: reason })
      .returning("id")
      .executeTakeFirstOrThrow();
    let left = cents - Math.min(cents, Math.max(payment.unallocated.amount, 0));
    for (const allocation of [...payment.allocations].reverse()) {
      const given = Math.min(left, allocation.amount.amount - allocation.refunded.amount);
      if (given <= 0) continue;
      await transaction
        .insertInto("refund_allocation")
        .values({ refund_id: id, payment_allocation_id: allocation.id, amount: given })
        .execute();
      left -= given;
    }
    return id;
  });
  await announce(transaction, options, { name: "refund-created", paymentId: payment.id, refundId });
  return refundId;
}

/**
 * Puts a refund in the state its provider says (`succeeded` or `failed`; `pending` changes nothing), once: a failed
 * refund gives its money back to the requests it came from (which stayed paid all along). Tells the application
 * `refund-succeeded` or `refund-failed`.
 *
 * @example
 * await writeRefundState(transaction, refundId, "succeeded", options);
 */
export async function writeRefundState(
  transaction: Kysely<PaymentDatabase>,
  refundId: string,
  state: RefundState,
  options: PaymentOptions,
): Promise<void> {
  if (state === "pending") return;
  const { paymentId } = await transaction
    .selectFrom("refund")
    .select("payment_id as paymentId")
    .where("id", "=", refundId)
    .forUpdate()
    .executeTakeFirstOrThrow();
  const facts = await transaction
    .selectFrom("refund")
    .select([
      (query) =>
        query.selectFrom("refund_succeeded").select("id").whereRef("refund_id", "=", "refund.id").as("succeeded"),
      (query) => query.selectFrom("refund_failed").select("id").whereRef("refund_id", "=", "refund.id").as("failed"),
    ])
    .where("refund.id", "=", refundId)
    .executeTakeFirstOrThrow();
  if ((state === "succeeded" && facts.succeeded) || (state === "failed" && facts.failed)) return;
  await settle(transaction, async () => {
    if (state === "succeeded") {
      await transaction.deleteFrom("refund_failed").where("refund_id", "=", refundId).execute();
      await transaction.insertInto("refund_succeeded").values({ refund_id: refundId }).execute();
    } else {
      await transaction.deleteFrom("refund_succeeded").where("refund_id", "=", refundId).execute();
      await transaction.insertInto("refund_failed").values({ refund_id: refundId }).execute();
    }
  });
  await announce(transaction, options, {
    name: state === "succeeded" ? "refund-succeeded" : "refund-failed",
    paymentId,
    refundId,
  });
}
