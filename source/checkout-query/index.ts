import { sql, type Kysely } from "kysely";
import { createMoney } from "@sharadox/money-web-library/money";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { Checkout, CheckoutState } from "@sharadox/payment-web-library/payment/type";

/** A checkout's state, from its facts and payments. */
const CHECKOUT_STATE = sql<CheckoutState>`case
  when exists (select 1 from payment_stripe s where s.checkout_session_id = checkout.stripe_checkout_session_id) then 'paid'
  when exists (select 1 from checkout_failed f where f.checkout_id = checkout.id) then 'failed'
  when exists (select 1 from checkout_completed c where c.checkout_id = checkout.id) then 'in-progress'
  when exists (select 1 from checkout_expired e where e.checkout_id = checkout.id) then 'expired'
  else 'open' end`;

/**
 * Reads checkouts by id (or every checkout of a request, newest first), with their states.
 *
 * @example
 * const [checkout] = await readCheckouts(database, { checkoutIds: [id] }, "EUR");
 */
export async function readCheckouts(
  database: Kysely<PaymentDatabase>,
  { checkoutIds, paymentRequestId }: { checkoutIds?: readonly string[]; paymentRequestId?: string },
  currency: string,
): Promise<Checkout[]> {
  let query = database
    .selectFrom("checkout")
    .select([
      "checkout.id",
      "checkout.payment_request_id as paymentRequestId",
      "checkout.stripe_checkout_session_id as stripeCheckoutSessionId",
      "checkout.amount",
      "checkout.expires_at as expiresAt",
      CHECKOUT_STATE.as("state"),
    ])
    .orderBy("checkout.created_at", "desc")
    .orderBy("checkout.id", "desc");
  if (checkoutIds) {
    if (checkoutIds.length === 0) return [];
    query = query.where("checkout.id", "in", checkoutIds);
  }
  if (paymentRequestId) query = query.where("checkout.payment_request_id", "=", paymentRequestId);
  const rows = await query.execute();
  return rows.map((row) => ({ ...row, amount: createMoney(Number(row.amount), currency) }));
}
