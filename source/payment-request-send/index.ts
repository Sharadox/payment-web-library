import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { lockPaymentRequest } from "@sharadox/payment-web-library/payment-request-query";
import { announce } from "@sharadox/payment-web-library/payment-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentOptions, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

/**
 * Marks a request sent, with the PDF sent (file-web-library's file, when there is one): it can be paid from now on.
 * The application sends the email on `payment-request-sent` (in the same transaction, so a failed send undoes it).
 * Refusals: `payment-request-missing`, `payment-request-canceled`, `payment-request-sent`.
 *
 * @example
 * await sendPaymentRequest(database, { paymentRequestId, fileId }, options);
 */
export async function sendPaymentRequest(
  database: Kysely<PaymentDatabase>,
  { paymentRequestId, fileId }: { paymentRequestId: string; fileId?: string },
  options: PaymentOptions,
): Promise<PaymentRequest> {
  return inTransaction(database, async (transaction) => {
    const request = await lockPaymentRequest(transaction, paymentRequestId, options);
    if (request.state === "canceled") throw new PaymentRefusal("payment-request-canceled");
    if (request.sentAt) throw new PaymentRefusal("payment-request-sent");
    await transaction.insertInto("payment_request_sent").values({ payment_request_id: paymentRequestId }).execute();
    if (fileId) {
      await transaction
        .insertInto("payment_request_file")
        .values({ payment_request_id: paymentRequestId, file_id: fileId })
        .onConflict((conflict) => conflict.column("payment_request_id").doUpdateSet({ file_id: fileId }))
        .execute();
    }
    await announce(transaction, options, { name: "payment-request-sent", paymentRequestId });
    return lockPaymentRequest(transaction, paymentRequestId, options);
  });
}
