import type { Kysely } from "kysely";
import type { Money } from "@sharadox/money-web-library/money/type";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentProvider } from "@sharadox/payment-web-library/payment-provider/type";

export type { Money };

/**
 * How money came: `card`, `mb-way`, `multibanco`, `bank-transfer` (online through a provider, or a transfer to the
 * company's own account recorded by hand), `cash`, or `credit` (a referrer's credit used, recorded by hand).
 */
export type PaymentMethod = "card" | "mb-way" | "multibanco" | "bank-transfer" | "cash" | "credit";

/** The methods a provider's checkout offers. */
export type OnlinePaymentMethod = "card" | "mb-way" | "multibanco" | "bank-transfer";

/**
 * Who pays, as payment methods see it: a `consumer` (a person without a tax number on the invoice) or a `business`
 * (a company, or anyone invoiced with a tax number). MB WAY is for consumers only.
 */
export type PayerKind = "consumer" | "business";

/** What a request's payment unblocks in the application: the work's start, or the delivery. */
export type PaymentGate = "start" | "delivery";

/**
 * Where a payment request is, from its facts and money: `canceled`, `paid` (what was paid toward it reaches its amount;
 * a refund never reopens it), `partly-paid`, `overdue` (sent, unpaid, its due date before today in the company's time zone), `sent`, or
 * `draft`.
 */
export type PaymentRequestState = "draft" | "sent" | "overdue" | "partly-paid" | "paid" | "canceled";

/** How a request's amount was set: a fixed amount, or a percentage of a total frozen when it was made. */
export type PaymentRequestKind = { type: "fixed" } | { type: "percentage"; basisPoints: number; baseAmount: Money };

/** What is asked of a payer, by a date. */
export interface PaymentRequest {
  id: string;
  /** The Party paying (party-web-library's). */
  payerPartyId: string;
  /** Its display number (`2027-0001`). */
  number: string;
  amount: Money;
  /** `yyyy-mm-dd`. */
  dueDate: string;
  kind: PaymentRequestKind;
  /** The company's schedule step that made it (`payment_schedule_step`), when a schedule did. */
  scheduleStepId: string | null;
  gates: PaymentGate[];
  state: PaymentRequestState;
  /** What was paid toward it: its allocations, before any refund. */
  paid: Money;
  /** What refunds (not failed) gave back of what was paid toward it; a refund never reopens the request. */
  refunded: Money;
  /** The amount minus what was paid toward it (zero once paid, and once canceled). */
  owed: Money;
  /** A checkout completed but not yet paid (a Multibanco voucher, a bank transfer on its way): "Payment in Progress". */
  inProgress: boolean;
  /** The PDF sent with it (file-web-library's), once one was. */
  fileId: string | null;
  createdAt: Date;
  sentAt: Date | null;
  canceledAt: Date | null;
  canceledReason: string | null;
}

/** How a payment was recorded: through Stripe (a Checkout Session's payment), or by hand (with a reference). */
export type PaymentSource =
  { type: "stripe"; paymentIntentId: string; checkoutSessionId: string } | { type: "manual"; reference: string };

/** Part of a payment covering a request. */
export interface PaymentAllocation {
  id: string;
  paymentRequestId: string;
  amount: Money;
  /** What refunds (not failed) gave back from it. */
  refunded: Money;
}

/** Where a refund is: asked of the provider (`pending`), `succeeded` or `failed`. */
export type RefundState = "pending" | "succeeded" | "failed";

/** Money given back from a payment. */
export interface Refund {
  id: string;
  paymentId: string;
  amount: Money;
  reason: string;
  state: RefundState;
  stripeRefundId: string | null;
  createdAt: Date;
}

/** Where a dispute (a chargeback) is: `open`, `won` or `lost`. */
export type DisputeState = "open" | "won" | "lost";

/** A chargeback the payer's bank opened on a payment. */
export interface Dispute {
  id: string;
  paymentId: string;
  stripeDisputeId: string;
  amount: Money;
  state: DisputeState;
  createdAt: Date;
}

/** Money received. */
export interface Payment {
  id: string;
  payerPartyId: string;
  amount: Money;
  receivedAt: Date;
  method: PaymentMethod;
  source: PaymentSource;
  allocations: PaymentAllocation[];
  /** What refunds (not failed) gave back. */
  refunded: Money;
  /** What no request holds (an overpayment, or money not yet placed). */
  unallocated: Money;
  refunds: Refund[];
  disputes: Dispute[];
}

/** Where a checkout is: `open` (the payer may still pay), `in-progress` (completed, money on its way), `paid`, `failed` or `expired`. */
export type CheckoutState = "open" | "in-progress" | "paid" | "failed" | "expired";

/** One press of Pay: a provider's checkout for what was owed then. */
export interface Checkout {
  id: string;
  paymentRequestId: string;
  stripeCheckoutSessionId: string;
  amount: Money;
  expiresAt: Date;
  state: CheckoutState;
}

/** The payer of a request, as a checkout needs them (read by the application from its Parties). */
export interface Payer {
  partyId: string;
  kind: PayerKind;
  /** The name a bank transfer's customer gets at the provider. */
  name: string;
  /** Where the provider sends its receipt and transfer instructions. */
  email?: string;
}

/** What happened (past tense), for the application to act on: invoices, gates, commissions, emails, caches. */
export type PaymentEventName =
  | "payment-request-created"
  | "payment-request-updated"
  | "payment-request-sent"
  | "payment-request-canceled"
  | "payment-request-paid"
  | "payment-request-reopened"
  | "payment-recorded"
  | "payment-allocated"
  | "refund-created"
  | "refund-succeeded"
  | "refund-failed"
  | "dispute-created"
  | "dispute-won"
  | "dispute-lost"
  | "checkout-created"
  | "checkout-completed"
  | "checkout-expired"
  | "checkout-failed";

/** An event and the ids of what it is about. */
export interface PaymentEvent {
  name: PaymentEventName;
  paymentRequestId?: string;
  paymentId?: string;
  refundId?: string;
  disputeId?: string;
  checkoutId?: string;
}

/** What the payment functions are given: the company's currency and time zone, the clock, the provider, the events. */
export interface PaymentOptions {
  /** The company's currency (`EUR`): every amount is in it. */
  currency: string;
  /** The company's time zone (`Europe/Lisbon`): today, for overdue requests and the year of a number. */
  timeZone: string;
  /** The clock (the real one unless told). */
  now?: () => Date;
  /** The payment provider (Stripe, or the memory one in tests): needed for checkouts and refunds through it. */
  provider?: PaymentProvider;
  /**
   * The git branch the deployment runs from (`index`, `development`, `<feature>.development`): carried on every
   * provider object, so a deployment ignores the events of another branch sharing the same provider account.
   */
  branch?: string;
  /** The methods offered for an amount and a payer (`selectPaymentMethods` with `DEFAULT_PAYMENT_METHOD_OFFERS` unless told). */
  methods?: (amount: Money, payer: PayerKind) => OnlinePaymentMethod[];
  /** Reads a request's payer for a checkout (the application's Parties). */
  readPayer?: (transaction: Kysely<PaymentDatabase>, partyId: string) => Promise<Payer>;
  /** Makes a new request's display number (`<year>-<0001…>` in the company's time zone unless told). */
  createNumber?: (transaction: Kysely<PaymentDatabase>, now: Date) => Promise<string>;
  /**
   * Called in the change's own transaction once it is written: where an application issues invoices, opens gates,
   * earns commissions, sends emails and refreshes caches. A throw undoes the change.
   */
  onEvent?: (event: PaymentEvent, transaction: Kysely<PaymentDatabase>) => Promise<void>;
}
