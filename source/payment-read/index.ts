import type { Kysely } from "kysely";
import { readPaymentsById } from "@sharadox/payment-web-library/payment-query";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { Payment, PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/**
 * Reads one payment with its method, source, allocations, refunds and disputes; undefined when there is none.
 *
 * @example
 * const payment = await readPayment(database, { paymentId }, options);
 */
export async function readPayment(
  database: Kysely<PaymentDatabase>,
  { paymentId }: { paymentId: string },
  options: Pick<PaymentOptions, "currency">,
): Promise<Payment | undefined> {
  return (await readPaymentsById(database, [paymentId], options.currency))[0];
}
