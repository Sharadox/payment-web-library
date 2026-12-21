import { sql, type Kysely } from "kysely";
import { readPage } from "@sharadox/interface-web-library/page";
import { readPaymentsById, selectPayments } from "@sharadox/payment-web-library/payment-query";
import type { Page, PageKey } from "@sharadox/interface-web-library/page/type";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentListInput } from "@sharadox/payment-web-library/payment-list/type";
import type { Payment, PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/** The latest received first. */
const ORDER: PageKey[] = [
  { expression: sql`payment.received_at`, direction: "desc", type: "timestamp" },
  { expression: sql`payment.id`, direction: "desc", type: "uuid" },
];

/**
 * One page of payments, the latest received first: a payer's, or those covering a request, at most `limit` (100),
 * after `cursor`. Throws interface-web-library's `PageInputError` for a wrong limit or cursor.
 *
 * @example
 * const page = await listPayments(database, { paymentRequestId }, options);
 */
export async function listPayments(
  database: Kysely<PaymentDatabase>,
  { payerPartyId, paymentRequestId, cursor, limit }: PaymentListInput,
  options: Pick<PaymentOptions, "currency">,
): Promise<Page<Payment>> {
  let query = selectPayments(database);
  if (payerPartyId) query = query.where("payment.payer_party_id", "=", payerPartyId);
  if (paymentRequestId) {
    query = query.where(({ exists, selectFrom }) =>
      exists(
        selectFrom("payment_allocation")
          .select("payment_allocation.id")
          .whereRef("payment_allocation.payment_id", "=", "payment.id")
          .where("payment_allocation.payment_request_id", "=", paymentRequestId),
      ),
    );
  }
  const page = await readPage(query, ORDER, { cursor, limit });
  return {
    ...page,
    items: await readPaymentsById(
      database,
      page.items.map(({ id }) => id),
      options.currency,
    ),
  };
}
