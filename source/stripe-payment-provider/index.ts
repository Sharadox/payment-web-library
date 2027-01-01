import Stripe from "stripe";
import { createMoney } from "@sharadox/money-web-library/money";
import { PaymentSignatureError } from "@sharadox/payment-web-library/payment-signature-error";
import type { PaymentProvider, ProviderChange } from "@sharadox/payment-web-library/payment-provider/type";
import type { StripePaymentProviderOptions } from "@sharadox/payment-web-library/stripe-payment-provider/type";
import type { OnlinePaymentMethod, RefundState } from "@sharadox/payment-web-library/payment/type";

/** Each method's Stripe payment method type. */
export const STRIPE_METHOD_TYPES = {
  card: "card",
  "mb-way": "mb_way",
  multibanco: "multibanco",
  "bank-transfer": "customer_balance",
} as const satisfies Record<OnlinePaymentMethod, string>;

/** The languages Stripe Checkout shows (`pt` is Portugal's Portuguese). */
const LOCALES = new Set([
  "ar",
  "bg",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "en-GB",
  "es",
  "es-419",
  "et",
  "fi",
  "fil",
  "fr",
  "fr-CA",
  "he",
  "hi-IN",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "lt",
  "lv",
  "ms",
  "mt",
  "nb",
  "nl",
  "pl",
  "pt",
  "pt-BR",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "th",
  "tr",
  "vi",
  "zh",
  "zh-HK",
  "zh-TW",
]);

/** Stripe's locale for a page's language: itself, its language alone, else Stripe's own choice. */
function stripeLocale(locale: string): Stripe.Checkout.SessionCreateParams.Locale {
  if (locale === "pt-PT") return "pt";
  if (LOCALES.has(locale)) return locale as Stripe.Checkout.SessionCreateParams.Locale;
  const language = locale.split("-")[0]!;
  return (LOCALES.has(language) ? language : "auto") as Stripe.Checkout.SessionCreateParams.Locale;
}

/** Our method for a Stripe payment method type (wallets like Apple Pay and Link are cards). */
function methodOf(type: string | undefined): OnlinePaymentMethod {
  const found = Object.entries(STRIPE_METHOD_TYPES).find(([, stripe]) => stripe === type);
  return (found?.[0] as OnlinePaymentMethod | undefined) ?? "card";
}

/** Our state for a Stripe refund's status. */
function refundStateOf(status: string | null): RefundState {
  if (status === "succeeded") return "succeeded";
  if (status === "failed" || status === "canceled") return "failed";
  return "pending";
}

/** The id of something Stripe gives as an id or as the expanded object. */
const idOf = (value: string | { id: string } | null | undefined) => (typeof value === "string" ? value : value?.id);

/** Our metadata on a Stripe object. */
type Metadata = Record<string, string> | null | undefined;
const branchOf = (metadata: Metadata) => metadata?.branch || undefined;

/**
 * The Stripe provider: Checkout Sessions (cards, MB WAY, Multibanco and SEPA bank transfers to a virtual IBAN; in the
 * request's currency only, with Adaptive Pricing off),
 * refunds, customers, and webhooks verified by their `Stripe-Signature` (the official `stripe` package's
 * `constructEventAsync`) and read into this library's changes:
 *
 * - `checkout.session.completed` (paid: `payment-succeeded`; unpaid: `payment-processing`),
 *   `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`;
 * - `payment_intent.succeeded`, `payment_intent.processing`, `payment_intent.payment_failed`;
 * - `charge.refunded` (each refund it lists), `refund.updated`, `refund.failed`;
 * - `charge.dispute.created`, `charge.dispute.closed`.
 *
 * A payment's method and amount are read from its PaymentIntent (with its payment method). Our ids and the branch
 * travel in every object's metadata, each request has an idempotency key, Connect is not used, and Stripe gets no telemetry (`telemetry: false`).
 *
 * @example
 * const provider = createStripePaymentProvider({
 *   secretKey: process.env.STRIPE_SECRET_KEY!,
 *   webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
 * });
 */
export function createStripePaymentProvider({
  secretKey,
  webhookSecret,
  checkoutMinutes = 60,
  bankTransferCountry = "PT",
  now = () => new Date(),
  signatureTolerance = 300,
  fetch: fetchFunction,
}: StripePaymentProviderOptions): PaymentProvider {
  if (!Number.isInteger(checkoutMinutes) || checkoutMinutes < 30 || checkoutMinutes > 1440) {
    throw new RangeError("A Stripe checkout lasts from 30 to 1,440 minutes.");
  }
  // No telemetry (privacy by default): Stripe's client otherwise sends the last request's timing, a description of
  // the machine (uname) and a telemetry id it keeps in a file.
  const stripe = new Stripe(secretKey, {
    telemetry: false,
    maxNetworkRetries: 2,
    ...(fetchFunction && { httpClient: Stripe.createFetchHttpClient(fetchFunction) }),
  });

  /** A payment intent's payment, as a change. */
  async function succeeded(paymentIntentId: string, checkoutId: string, created: number): Promise<ProviderChange> {
    const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["payment_method"] });
    const method = intent.payment_method;
    return {
      type: "payment-succeeded",
      checkoutId,
      paymentIntentId,
      amount: createMoney(intent.amount_received, intent.currency.toUpperCase()),
      method: methodOf(typeof method === "string" ? undefined : method?.type),
      receivedAt: new Date(created * 1000),
    };
  }

  /** A refund, as a change. */
  const refundChange = (refund: Stripe.Refund): ProviderChange => ({
    type: "refund-updated",
    stripeRefundId: refund.id,
    paymentIntentId: idOf(refund.payment_intent)!,
    amount: createMoney(refund.amount, refund.currency.toUpperCase()),
    state: refundStateOf(refund.status),
    ...(refund.metadata?.refundId && { refundId: refund.metadata.refundId }),
  });

  /** What an event changes, and the branch its object carries. */
  async function read(event: Stripe.Event): Promise<{ changes: ProviderChange[]; branch?: string }> {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired": {
        const session = event.data.object;
        const checkoutId = session.metadata?.checkoutId;
        const branch = branchOf(session.metadata);
        if (!checkoutId) return { changes: [], branch };
        if (event.type === "checkout.session.expired")
          return { changes: [{ type: "checkout-expired", checkoutId }], branch };
        if (event.type === "checkout.session.async_payment_failed") {
          return { changes: [{ type: "payment-failed", checkoutId }], branch };
        }
        if (session.payment_status !== "paid") return { changes: [{ type: "payment-processing", checkoutId }], branch };
        return { changes: [await succeeded(idOf(session.payment_intent)!, checkoutId, event.created)], branch };
      }
      case "payment_intent.succeeded":
      case "payment_intent.processing":
      case "payment_intent.payment_failed": {
        const intent = event.data.object;
        const checkoutId = intent.metadata?.checkoutId;
        const branch = branchOf(intent.metadata);
        if (!checkoutId) return { changes: [], branch };
        if (event.type === "payment_intent.processing")
          return { changes: [{ type: "payment-processing", checkoutId }], branch };
        if (event.type === "payment_intent.payment_failed")
          return { changes: [{ type: "payment-failed", checkoutId }], branch };
        return { changes: [await succeeded(intent.id, checkoutId, event.created)], branch };
      }
      case "charge.refunded": {
        const charge = event.data.object;
        const refunds = charge.refunds?.data ?? [];
        return { changes: refunds.map(refundChange), branch: branchOf(refunds[0]?.metadata) };
      }
      case "refund.updated":
      case "refund.failed": {
        const refund = event.data.object;
        return { changes: [refundChange(refund)], branch: branchOf(refund.metadata) };
      }
      case "charge.dispute.created": {
        const dispute = event.data.object;
        const paymentIntentId = idOf(dispute.payment_intent);
        if (!paymentIntentId) return { changes: [] };
        return {
          changes: [
            {
              type: "dispute-created",
              stripeDisputeId: dispute.id,
              paymentIntentId,
              amount: createMoney(dispute.amount, dispute.currency.toUpperCase()),
            },
          ],
        };
      }
      case "charge.dispute.closed": {
        const dispute = event.data.object;
        return {
          changes: [
            {
              type: "dispute-closed",
              stripeDisputeId: dispute.id,
              outcome: dispute.status === "lost" ? "lost" : "won",
            },
          ],
        };
      }
      default:
        return { changes: [] };
    }
  }

  return {
    identifier: "stripe",
    createCheckoutSession: async (input) => {
      const metadata = {
        checkoutId: input.checkoutId,
        paymentRequestId: input.paymentRequestId,
        ...(input.branch !== undefined && { branch: input.branch }),
      };
      const bankTransfer = input.methods.includes("bank-transfer");
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          client_reference_id: input.paymentRequestId,
          metadata,
          payment_intent_data: { metadata, description: input.description },
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: input.amount.currency.toLowerCase(),
                unit_amount: input.amount.amount,
                product_data: { name: input.description },
              },
            },
          ],
          allowed_payment_method_types: input.methods.map((method) => STRIPE_METHOD_TYPES[method]),
          // No Adaptive Pricing: the payer pays the request's amount in its currency, never a conversion.
          adaptive_pricing: { enabled: false },
          ...(bankTransfer && {
            payment_method_options: {
              customer_balance: {
                funding_type: "bank_transfer",
                bank_transfer: { type: "eu_bank_transfer", eu_bank_transfer: { country: bankTransferCountry } },
              },
            },
          }),
          ...(input.customerId ? { customer: input.customerId } : input.email ? { customer_email: input.email } : {}),
          locale: stripeLocale(input.locale),
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          expires_at: Math.floor(now().getTime() / 1000) + checkoutMinutes * 60,
        },
        { idempotencyKey: `checkout-${input.checkoutId}` },
      );
      return { id: session.id, url: session.url!, expiresAt: new Date(session.expires_at * 1000) };
    },
    createRefund: async ({ refundId, paymentIntentId, amount, branch }) => {
      const refund = await stripe.refunds.create(
        {
          payment_intent: paymentIntentId,
          amount: amount.amount,
          metadata: { refundId, ...(branch !== undefined && { branch }) },
        },
        { idempotencyKey: `refund-${refundId}` },
      );
      return { id: refund.id, state: refundStateOf(refund.status) };
    },
    createCustomer: async ({ partyId, name, email, branch }) => {
      const customer = await stripe.customers.create(
        { name, ...(email && { email }), metadata: { partyId, ...(branch !== undefined && { branch }) } },
        { idempotencyKey: `customer-${partyId}` },
      );
      return { id: customer.id };
    },
    readEvent: async (body, headers) => {
      let event: Stripe.Event;
      try {
        event = await stripe.webhooks.constructEventAsync(
          body,
          headers.get("stripe-signature") ?? "",
          webhookSecret,
          signatureTolerance,
          undefined,
          now().getTime(),
        );
      } catch (error) {
        throw new PaymentSignatureError((error as Error).message);
      }
      const { changes, branch } = await read(event);
      return { id: event.id, type: event.type, ...(branch !== undefined && { branch }), changes };
    },
  };
}
