import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { percentageOf } from "@sharadox/money-web-library/percentage-of";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { lockPaymentRequest } from "@sharadox/payment-web-library/payment-request-query";
import {
  announce,
  checkBasisPoints,
  checkDay,
  checkMoney,
  settle,
  watchPaid,
} from "@sharadox/payment-web-library/payment-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentRequestUpdateInput } from "@sharadox/payment-web-library/payment-request-update/type";
import type { PaymentOptions, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

/**
 * Changes a request's amount (fixed, or a percentage of a total) or due date: a draft freely, a sent one too (the
 * remaining request after a change order; the application sends it again on `payment-request-updated`), never below
 * what it already holds. Tells the application `payment-request-updated`, and `payment-request-paid` or
 * `payment-request-reopened` when that changes. Refusals: `payment-request-missing`, `payment-request-canceled`,
 * `amount-below-paid`, and those of the values (`amount-invalid`, `basis-points-invalid`, `date-invalid`).
 *
 * @example
 * await updatePaymentRequest(database, { paymentRequestId, amount: createMoney(47_500, "EUR") }, options);
 */
export async function updatePaymentRequest(
  database: Kysely<PaymentDatabase>,
  { paymentRequestId, amount, percentage, dueDate }: PaymentRequestUpdateInput,
  options: PaymentOptions,
): Promise<PaymentRequest> {
  if (dueDate !== undefined) checkDay(dueDate);
  if (percentage) {
    checkBasisPoints(percentage.basisPoints);
    checkMoney(percentage.baseAmount, options);
  }
  const newAmount = amount ?? (percentage && percentageOf(percentage.baseAmount, percentage.basisPoints));
  if (newAmount) checkMoney(newAmount, options);
  return inTransaction(database, async (transaction) => {
    const request = await lockPaymentRequest(transaction, paymentRequestId, options);
    if (request.state === "canceled") throw new PaymentRefusal("payment-request-canceled");
    await watchPaid(transaction, options, [paymentRequestId], async () => {
      await settle(transaction, async () => {
        if (newAmount || dueDate !== undefined) {
          await transaction
            .updateTable("payment_request")
            .set({
              ...(newAmount && { amount: newAmount.amount }),
              ...(dueDate !== undefined && { due_date: dueDate }),
            })
            .where("id", "=", paymentRequestId)
            .execute();
        }
        if (percentage) {
          await transaction
            .deleteFrom("payment_request_fixed")
            .where("payment_request_id", "=", paymentRequestId)
            .execute();
          await transaction
            .insertInto("payment_request_percentage")
            .values({
              payment_request_id: paymentRequestId,
              basis_points: percentage.basisPoints,
              base_amount: percentage.baseAmount.amount,
            })
            .onConflict((conflict) =>
              conflict.column("payment_request_id").doUpdateSet({
                basis_points: percentage.basisPoints,
                base_amount: percentage.baseAmount.amount,
              }),
            )
            .execute();
        } else if (amount && request.kind.type === "percentage") {
          await transaction
            .deleteFrom("payment_request_percentage")
            .where("payment_request_id", "=", paymentRequestId)
            .execute();
          await transaction
            .insertInto("payment_request_fixed")
            .values({ payment_request_id: paymentRequestId })
            .execute();
        }
      }, [["more than the request asks", "amount-below-paid"]]);
      return { result: undefined };
    });
    await announce(transaction, options, { name: "payment-request-updated", paymentRequestId });
    return lockPaymentRequest(transaction, paymentRequestId, options);
  });
}
