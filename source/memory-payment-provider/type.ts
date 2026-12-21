import type {
  CheckoutSessionInput,
  PaymentProvider,
  ProviderChange,
  ProviderEvent,
  RefundInput,
} from "@sharadox/payment-web-library/payment-provider/type";
import type { OnlinePaymentMethod, RefundState } from "@sharadox/payment-web-library/payment/type";

/** How the memory provider behaves. */
export interface MemoryPaymentProviderOptions {
  /** What its webhooks are signed with (`memory-secret` unless told). */
  secret?: string;
  /** The address its checkout pages are at (`https://payment.memory.test` unless told). */
  baseUrl?: string;
  /** The clock (the real one unless told). */
  now?: () => Date;
  /** How each refund answers at once (`pending` unless told). */
  refundState?: RefundState;
}

/** A checkout session the memory provider made, with what it was asked. */
export interface MemoryCheckoutSession {
  id: string;
  url: string;
  expiresAt: Date;
  input: CheckoutSessionInput;
  /** Its payment intent, once paid or completed. */
  paymentIntentId?: string;
}

/** A webhook as the provider would send it: the raw body and its headers (the signature). */
export interface MemoryWebhook {
  body: string;
  headers: Headers;
  event: ProviderEvent;
}

/**
 * The memory provider: a stand-in for Stripe in tests and on development without keys. Its objects take Stripe's
 * places (`payment_stripe`, `refund_stripe`, `checkout.stripe_checkout_session_id`), with ids shaped like Stripe's
 * (`cs_memory_1`, `pi_memory_1`), and its events are signed with an HMAC of the body (`memory-signature`).
 */
export interface MemoryPaymentProvider extends PaymentProvider {
  /** Every checkout made, oldest first. */
  readonly sessions: readonly MemoryCheckoutSession[];
  /** Every refund asked for. */
  readonly refunds: readonly (RefundInput & { id: string })[];
  /** Every customer made. */
  readonly customers: readonly { id: string; partyId: string; name: string; email?: string }[];
  /**
   * The payer pays a session: by card or MB WAY at once (`checkout.session.completed`, paid); by Multibanco or bank
   * transfer asynchronously (completed unpaid, then `settle` it). The method is the session's first unless told.
   */
  pay: (sessionId: string, method?: OnlinePaymentMethod) => Promise<MemoryWebhook>;
  /** The money of an asynchronous payment came (`succeeded`) or never did. */
  settle: (sessionId: string, succeeded: boolean) => Promise<MemoryWebhook>;
  expire: (sessionId: string) => Promise<MemoryWebhook>;
  /** A refund ended at the provider (one asked for, or `stripeRefundId` made at its dashboard). */
  updateRefund: (
    refund: { stripeRefundId: string; paymentIntentId: string; amount: number; refundId?: string },
    state: RefundState,
  ) => Promise<MemoryWebhook>;
  dispute: (paymentIntentId: string, amount: number, stripeDisputeId?: string) => Promise<MemoryWebhook>;
  closeDispute: (stripeDisputeId: string, outcome: "won" | "lost") => Promise<MemoryWebhook>;
  /** Any event of changes, signed (another branch's, a replay). */
  sign: (
    changes: ProviderChange[],
    options?: { id?: string; type?: string; branch?: string },
  ) => Promise<MemoryWebhook>;
  /** The webhook as a request to the route. */
  request: (webhook: MemoryWebhook, url?: string) => Request;
}
