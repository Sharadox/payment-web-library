import { sql, type Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { readCheckouts } from "@sharadox/payment-web-library/checkout-query";
import {
  DEFAULT_PAYMENT_METHOD_OFFERS,
  selectPaymentMethods,
} from "@sharadox/payment-web-library/payment-method-select";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { lockPaymentRequest } from "@sharadox/payment-web-library/payment-request-query";
import { announce } from "@sharadox/payment-web-library/payment-write";
import type { CheckoutCreated, CheckoutCreateInput } from "@sharadox/payment-web-library/checkout-create/type";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentProvider } from "@sharadox/payment-web-library/payment-provider/type";
import type { Payer, PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/** The payer's customer at the provider: the one kept, or a new one (kept for next time). */
async function customerOf(
  transaction: Kysely<PaymentDatabase>,
  provider: PaymentProvider,
  payer: Payer,
  branch?: string,
) {
  const kept = await transaction
    .selectFrom("stripe_customer")
    .select("stripe_customer_id")
    .where("party_id", "=", payer.partyId)
    .executeTakeFirst();
  if (kept) return kept.stripe_customer_id;
  const { id } = await provider.createCustomer({
    partyId: payer.partyId,
    name: payer.name,
    email: payer.email,
    branch,
  });
  await transaction.insertInto("stripe_customer").values({ party_id: payer.partyId, stripe_customer_id: id }).execute();
  return id;
}

/**
 * Makes a provider checkout for what a sent request still owes (each Pay press makes a fresh one, as they expire
 * within a day): the methods offered for that amount and payer (`options.methods`), or only the one picked; a
 * customer at the provider for bank transfers (kept per payer); our ids and the branch in its metadata. Tells the
 * application `checkout-created`. Refusals: `provider-missing`, `payer-missing`, `payment-request-missing`,
 * `payment-request-canceled`, `payment-request-not-sent`, `payment-request-paid`, `method-unavailable`.
 *
 * @example
 * const { url } = await createCheckout(database, { paymentRequestId, locale: "pt", successUrl, cancelUrl }, options);
 */
export async function createCheckout(
  database: Kysely<PaymentDatabase>,
  { paymentRequestId, method, locale, successUrl, cancelUrl }: CheckoutCreateInput,
  options: PaymentOptions,
): Promise<CheckoutCreated> {
  const { provider, readPayer } = options;
  if (!provider) throw new PaymentRefusal("provider-missing");
  if (!readPayer) throw new PaymentRefusal("payer-missing");
  return inTransaction(database, async (transaction) => {
    const request = await lockPaymentRequest(transaction, paymentRequestId, options);
    if (request.state === "canceled") throw new PaymentRefusal("payment-request-canceled");
    if (!request.sentAt) throw new PaymentRefusal("payment-request-not-sent");
    if (request.owed.amount <= 0) throw new PaymentRefusal("payment-request-paid");
    const payer = await readPayer(transaction, request.payerPartyId);
    const offered = (
      options.methods ?? ((amount, kind) => selectPaymentMethods(amount, kind, DEFAULT_PAYMENT_METHOD_OFFERS))
    )(request.owed, payer.kind);
    const methods = method ? offered.filter((offer) => offer === method) : offered;
    if (methods.length === 0) throw new PaymentRefusal("method-unavailable");
    const customerId = methods.includes("bank-transfer")
      ? await customerOf(transaction, provider, payer, options.branch)
      : undefined;
    const { rows } = await sql<{ id: string }>`select uuidv7() as id`.execute(transaction);
    const checkoutId = rows[0]!.id;
    const session = await provider.createCheckoutSession({
      checkoutId,
      paymentRequestId,
      description: request.number,
      amount: request.owed,
      methods,
      locale,
      successUrl,
      cancelUrl,
      customerId,
      email: payer.email,
      branch: options.branch,
    });
    await transaction
      .insertInto("checkout")
      .values({
        id: checkoutId,
        payment_request_id: paymentRequestId,
        stripe_checkout_session_id: session.id,
        amount: request.owed.amount,
        expires_at: session.expiresAt,
      })
      .execute();
    await announce(transaction, options, { name: "checkout-created", paymentRequestId, checkoutId });
    const [checkout] = await readCheckouts(transaction, { checkoutIds: [checkoutId] }, options.currency);
    return { checkout: checkout!, url: session.url, methods };
  });
}
