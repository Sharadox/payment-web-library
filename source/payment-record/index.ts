import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { PAYMENT_METHODS, REFERENCE_MAXIMUM_LENGTH } from "@sharadox/payment-web-library/payment";
import { insertPayment, placePayment } from "@sharadox/payment-web-library/payment-place";
import { readPaymentsById } from "@sharadox/payment-web-library/payment-query";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { announce, checkMoney, checkText, watchPaid } from "@sharadox/payment-web-library/payment-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentPlacement } from "@sharadox/payment-web-library/payment-place/type";
import type { PaymentRecordInput } from "@sharadox/payment-web-library/payment-record/type";
import type { Payment, PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/**
 * Records money received by hand (cash, a transfer to the company's own account, a referrer's credit used), and
 * places it on requests: the amounts given, or the requests in order (the application passes a job's open requests,
 * oldest first, by default), each filled to what it owes; what is left stays unallocated. Tells the application
 * `payment-recorded`, and `payment-request-paid` for each request it pays. Refusals: `amount-invalid`,
 * `method-invalid`, `reference-invalid`, `date-invalid` (in the future), and those of placing it
 * (`payment-request-missing`, `allocation-too-large`, `payment-request-canceled`).
 *
 * @example
 * await recordPayment(database, { payerPartyId, amount, method: "cash", reference: "Receipt 12", paymentRequestIds: [id] }, options);
 */
export async function recordPayment(
  database: Kysely<PaymentDatabase>,
  input: PaymentRecordInput,
  options: PaymentOptions,
): Promise<Payment> {
  checkMoney(input.amount, options);
  if (!(PAYMENT_METHODS as readonly string[]).includes(input.method)) throw new PaymentRefusal("method-invalid");
  const reference = checkText(input.reference, REFERENCE_MAXIMUM_LENGTH, "reference-invalid");
  const now = (options.now ?? (() => new Date()))();
  const receivedAt = input.receivedAt ?? now;
  if (Number.isNaN(receivedAt.getTime()) || receivedAt.getTime() > now.getTime()) {
    throw new PaymentRefusal("date-invalid");
  }
  return inTransaction(database, async (transaction) => {
    const paymentId = await insertPayment(transaction, {
      payerPartyId: input.payerPartyId,
      amount: input.amount,
      method: input.method,
      receivedAt,
      source: { type: "manual", reference },
    });
    await announce(transaction, options, { name: "payment-recorded", paymentId });
    const placement: PaymentPlacement | undefined =
      "allocations" in input && input.allocations
        ? { allocations: input.allocations }
        : "paymentRequestIds" in input && input.paymentRequestIds
          ? { paymentRequestIds: input.paymentRequestIds }
          : undefined;
    if (placement) {
      await watchPaid(transaction, options, [], async () => ({
        result: undefined,
        touched: await placePayment(transaction, paymentId, input.amount, placement, options),
      }));
    }
    return (await readPaymentsById(transaction, [paymentId], options.currency))[0]!;
  });
}
