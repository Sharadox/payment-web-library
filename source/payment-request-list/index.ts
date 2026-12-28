import { sql, type Kysely } from "kysely";
import { readPage } from "@sharadox/interface-web-library/page";
import {
  companyToday,
  paymentRequestState,
  selectPaymentRequests,
  toPaymentRequest,
} from "@sharadox/payment-web-library/payment-request-query";
import type { Page, PageKey } from "@sharadox/interface-web-library/page/type";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentRequestListInput } from "@sharadox/payment-web-library/payment-request-list/type";
import type { PaymentOptions, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

/** Soonest due first, then the oldest. */
const ORDER: PageKey[] = [
  { expression: sql`to_char(payment_request.due_date, 'YYYY-MM-DD')`, direction: "asc", type: "text" },
  { expression: sql`payment_request.id`, direction: "asc", type: "uuid" },
];

/**
 * One page of payment requests, soonest due first: a payer's, some by id, in a state, at most `limit` (100), after
 * `cursor`. Throws interface-web-library's `PageInputError` for a wrong limit or cursor.
 *
 * @example
 * const page = await listPaymentRequests(database, { payerPartyId, state: "overdue" }, options);
 */
export async function listPaymentRequests(
  database: Kysely<PaymentDatabase>,
  { payerPartyId, paymentRequestIds, state, cursor, limit }: PaymentRequestListInput,
  options: PaymentOptions,
): Promise<Page<PaymentRequest>> {
  const today = companyToday(options);
  let query = selectPaymentRequests(database, today);
  if (payerPartyId) query = query.where("payment_request.payer_party_id", "=", payerPartyId);
  if (paymentRequestIds) {
    if (paymentRequestIds.length === 0) return { items: [], nextCursor: null };
    query = query.where("payment_request.id", "in", paymentRequestIds);
  }
  if (state) query = query.where(paymentRequestState(today), "=", state);
  const page = await readPage(query, ORDER, { cursor, limit });
  return { ...page, items: page.items.map((row) => toPaymentRequest(row, options.currency)) };
}
