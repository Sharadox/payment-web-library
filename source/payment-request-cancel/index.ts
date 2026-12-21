import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { lockPaymentRequest } from "@sharadox/payment-web-library/payment-request-query";
import { announce, checkText } from "@sharadox/payment-web-library/payment-write";
import { REASON_MAXIMUM_LENGTH } from "@sharadox/payment-web-library/payment";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentOptions, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

/**
 * Cancels a request, with why: nothing is owed on it any more. Money on it must be refunded or moved first. Tells the
 * application `payment-request-canceled`. Refusals: `reason-invalid`, `payment-request-missing`,
 * `payment-request-canceled`, `payment-request-allocated`.
 *
 * @example
 * await cancelPaymentRequest(database, { paymentRequestId, reason: "Replaced by a new request." }, options);
 */
export async function cancelPaymentRequest(
  database: Kysely<PaymentDatabase>,
  { paymentRequestId, reason }: { paymentRequestId: string; reason: string },
  options: PaymentOptions,
): Promise<PaymentRequest> {
  const text = checkText(reason, REASON_MAXIMUM_LENGTH, "reason-invalid");
  return inTransaction(database, async (transaction) => {
    const request = await lockPaymentRequest(transaction, paymentRequestId, options);
    if (request.state === "canceled") throw new PaymentRefusal("payment-request-canceled");
    if (request.paid.amount > 0) throw new PaymentRefusal("payment-request-allocated");
    await transaction
      .insertInto("payment_request_canceled")
      .values({ payment_request_id: paymentRequestId, reason_text: text })
      .execute();
    await announce(transaction, options, { name: "payment-request-canceled", paymentRequestId });
    return lockPaymentRequest(transaction, paymentRequestId, options);
  });
}
