import type {
  CheckoutState,
  DisputeState,
  PaymentMethod,
  PaymentRequestState,
  RefundState,
} from "@sharadox/payment-web-library/payment/type";

/** Every payment method. */
export const PAYMENT_METHODS = [
  "card",
  "mb-way",
  "multibanco",
  "bank-transfer",
  "cash",
  "credit",
] as const satisfies readonly PaymentMethod[];

/** The methods a provider's checkout offers. */
export const ONLINE_PAYMENT_METHODS = ["card", "mb-way", "multibanco", "bank-transfer"] as const;

/** Every state of a payment request, in the order of its life. */
export const PAYMENT_REQUEST_STATES = [
  "draft",
  "sent",
  "overdue",
  "partly-paid",
  "paid",
  "canceled",
] as const satisfies readonly PaymentRequestState[];

/** Every state of a refund. */
export const REFUND_STATES = ["pending", "succeeded", "failed"] as const satisfies readonly RefundState[];

/** Every state of a dispute. */
export const DISPUTE_STATES = ["open", "won", "lost"] as const satisfies readonly DisputeState[];

/** Every state of a checkout. */
export const CHECKOUT_STATES = [
  "open",
  "in-progress",
  "paid",
  "failed",
  "expired",
] as const satisfies readonly CheckoutState[];

/** The longest reason (a cancelation, a refund). */
export const REASON_MAXIMUM_LENGTH = 2000;

/** The longest reference of a payment recorded by hand. */
export const REFERENCE_MAXIMUM_LENGTH = 200;
