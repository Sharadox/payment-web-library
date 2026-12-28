import type { Money, OnlinePaymentMethod, RefundState } from "@sharadox/payment-web-library/payment/type";

/** What a checkout asks the provider for: what is owed on a request, the methods offered, where to go after. */
export interface CheckoutSessionInput {
  /** Our checkout's id, carried in the provider's metadata (and back in its events). */
  checkoutId: string;
  paymentRequestId: string;
  /** What the payer reads on the provider's page (`Payment 2027-0001`). */
  description: string;
  amount: Money;
  methods: readonly OnlinePaymentMethod[];
  /** The page's language (`pt`, `en`). */
  locale: string;
  /** Where the payer goes once they paid (or completed a voucher or transfer). */
  successUrl: string;
  /** Where the payer goes back without paying. */
  cancelUrl: string;
  /** The provider's customer, needed for bank transfers (a virtual IBAN per customer). */
  customerId?: string;
  email?: string;
  branch?: string;
}

/** A provider's checkout: where to send the payer, and until when it works. */
export interface CheckoutSession {
  id: string;
  url: string;
  expiresAt: Date;
}

/** A refund asked of the provider. */
export interface RefundInput {
  /** Our refund's id: the provider's idempotency key and metadata. */
  refundId: string;
  paymentIntentId: string;
  amount: Money;
  branch?: string;
}

/** The provider's refund, as it answered. */
export interface ProviderRefund {
  id: string;
  state: RefundState;
}

/** A payer made known to the provider (for bank transfers). */
export interface CustomerInput {
  partyId: string;
  name: string;
  email?: string;
  branch?: string;
}

/**
 * What a provider's event changes, in this library's words:
 *
 * - `payment-succeeded`: money received for a checkout (by card, MB WAY, Multibanco or bank transfer);
 * - `payment-processing`: a checkout completed with the money on its way (a Multibanco voucher, a transfer);
 * - `payment-failed`: a completed checkout's money never came; `checkout-expired`: a checkout ended unused;
 * - `refund-updated`: a refund's state (made here, or at the provider's dashboard);
 * - `dispute-created`, `dispute-closed`: a chargeback, and how it ended.
 */
export type ProviderChange =
  | {
      type: "payment-succeeded";
      checkoutId: string;
      paymentIntentId: string;
      amount: Money;
      method: OnlinePaymentMethod;
      receivedAt: Date;
    }
  | { type: "payment-processing"; checkoutId: string }
  | { type: "payment-failed"; checkoutId: string }
  | { type: "checkout-expired"; checkoutId: string }
  | {
      type: "refund-updated";
      stripeRefundId: string;
      paymentIntentId: string;
      amount: Money;
      state: RefundState;
      /** Our refund's id, when this library asked for it. */
      refundId?: string;
    }
  | { type: "dispute-created"; stripeDisputeId: string; paymentIntentId: string; amount: Money }
  | { type: "dispute-closed"; stripeDisputeId: string; outcome: "won" | "lost" };

/** A provider's event, verified and read. */
export interface ProviderEvent {
  /** The provider's event id (`evt_…`): each is handled once. */
  id: string;
  /** The provider's own name for it (`checkout.session.completed`). */
  type: string;
  /** The branch its objects carry, when they carry one. */
  branch?: string;
  /** What it changes (none for an event this library has no use for). */
  changes: ProviderChange[];
}

/**
 * A payment provider: Stripe (`createStripePaymentProvider`), the memory one for tests
 * (`createMemoryPaymentProvider`), or another written to this interface (ifthenpay, later). Its `identifier` names it
 * in `provider_event`.
 */
export interface PaymentProvider {
  identifier: string;
  createCheckoutSession: (input: CheckoutSessionInput) => Promise<CheckoutSession>;
  createRefund: (input: RefundInput) => Promise<ProviderRefund>;
  createCustomer: (input: CustomerInput) => Promise<{ id: string }>;
  /**
   * Verifies and reads a webhook's body (the raw text) and headers. Throws `PaymentSignatureError` when it isn't the
   * provider's.
   */
  readEvent: (body: string, headers: Headers) => Promise<ProviderEvent>;
}
