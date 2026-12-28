import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { placePayment } from "@sharadox/payment-web-library/payment-place";
import { lockPayment, readPaymentsById } from "@sharadox/payment-web-library/payment-query";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { announce, watchPaid } from "@sharadox/payment-web-library/payment-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentPlacement } from "@sharadox/payment-web-library/payment-place/type";
import type { Payment, PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/**
 * Places what a payment still has unallocated (an overpayment, money recorded before its request existed) on requests:
 * the amounts given, or the requests in order, each filled to what it owes. Tells the application `payment-allocated`
 * and `payment-request-paid` for each request it pays. Refusals: `payment-missing`, `allocation-too-large` (nothing
 * left, or more than is left), and those of placing it.
 *
 * @example
 * await allocatePaymentToRequests(database, { paymentId, paymentRequestIds: [remaining.id] }, options);
 */
export async function allocatePaymentToRequests(
  database: Kysely<PaymentDatabase>,
  { paymentId, ...placement }: { paymentId: string } & PaymentPlacement,
  options: PaymentOptions,
): Promise<Payment> {
  return inTransaction(database, async (transaction) => {
    const payment = await lockPayment(transaction, paymentId, options.currency);
    if (payment.unallocated.amount <= 0) throw new PaymentRefusal("allocation-too-large");
    await watchPaid(transaction, options, [], async () => ({
      result: undefined,
      touched: await placePayment(transaction, paymentId, payment.unallocated, placement, options),
    }));
    await announce(transaction, options, { name: "payment-allocated", paymentId });
    return (await readPaymentsById(transaction, [paymentId], options.currency))[0]!;
  });
}
