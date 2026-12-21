import type { Kysely } from "kysely";
import { isPaymentSignatureError } from "@sharadox/payment-web-library/payment-signature-error";
import { handleProviderEvent, ProviderEventEarlyError } from "@sharadox/payment-web-library/provider-event-handle";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/**
 * The handler of the provider's webhook (`POST /api/stripe/webhook`; no Access: the provider's signature is the
 * proof): reads the raw body, verifies and reads it with the options' provider, and handles it once
 * (`handleProviderEvent`). Answers 200 `{ received: true, outcome }` (also for a replay and another branch's event),
 * 400 `{ error: "signature" }` for a body the provider didn't sign, and 503 `{ error: "retry" }` for a refund not
 * written yet; anything else thrown is passed on (a 500), so the provider sends the event again.
 *
 * @example
 * // src/app/api/stripe/webhook/route.ts
 * export const POST = createPaymentWebhookRoute({ database, options: { ...options, provider } });
 */
export function createPaymentWebhookRoute({
  database,
  options,
}: {
  database: Kysely<PaymentDatabase>;
  options: PaymentOptions;
}): (request: Request) => Promise<Response> {
  const { provider } = options;
  if (!provider) throw new TypeError("The webhook route needs the options' provider.");
  return async (request) => {
    const body = await request.text();
    let event;
    try {
      event = await provider.readEvent(body, request.headers);
    } catch (error) {
      if (isPaymentSignatureError(error)) return Response.json({ error: "signature" }, { status: 400 });
      throw error;
    }
    try {
      const outcome = await handleProviderEvent(database, event, options);
      return Response.json({ received: true, outcome });
    } catch (error) {
      if (error instanceof ProviderEventEarlyError) return Response.json({ error: "retry" }, { status: 503 });
      throw error;
    }
  };
}
