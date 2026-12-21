import type { Kysely } from "kysely";
import { readPaymentRequestsById } from "@sharadox/payment-web-library/payment-request-query";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentOptions, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

/**
 * Reads one payment request with its state, what it holds and owes, and whether a payment is in progress; undefined
 * when there is none.
 *
 * @example
 * const request = await readPaymentRequest(database, { paymentRequestId }, options);
 */
export async function readPaymentRequest(
  database: Kysely<PaymentDatabase>,
  { paymentRequestId }: { paymentRequestId: string },
  options: PaymentOptions,
): Promise<PaymentRequest | undefined> {
  return (await readPaymentRequestsById(database, [paymentRequestId], options))[0];
}
