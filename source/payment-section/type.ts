import type { ScreenAnswer } from "@sharadox/interface-web-library/screen-action/type";
import type { Money } from "@sharadox/money-web-library/money/type";
import type { PaymentLocale } from "@sharadox/payment-web-library/payment-words/type";
import type { Payment, PaymentMethod } from "@sharadox/payment-web-library/payment/type";

/** A payment typed into Record Payment. */
export interface PaymentSectionRecord {
  /** The payer chosen, when the section offers `payers`. */
  payerPartyId?: string;
  amount: Money;
  method: PaymentMethod;
  reference: string;
  /** The request to place it on; none places it on the oldest open ones first. */
  paymentRequestId?: string;
}

/** A payer Record Payment offers. */
export interface PaymentSectionPayer {
  /** The Party paying (party-web-library's). */
  partyId: string;
  name: string;
}

export interface PaymentSectionProperties {
  locale: PaymentLocale;
  /** The company's currency. */
  currency: string;
  /**
   * The company's time zone (an IANA name, `Europe/Lisbon`), each payment's day written on its clock, the same on the
   * server and in the browser whatever their own clocks (else hydration fails); `UTC` unless told.
   */
  timeZone?: string;
  /** The payer's (or a job's) payments, or their promise (the card shows at once, its values streaming in). */
  payments: Promise<readonly Payment[]> | readonly Payment[];
  /**
   * The open requests Record Payment may place on, each with its words ("2027-0001 · Deposit") and, when the section
   * offers `payers`, its payer: Record Payment then offers only the chosen payer's requests (and those without one).
   */
  requests?: readonly { id: string; label: string; payerPartyId?: string }[];
  /** Who may have paid (a Party's id and name): Record Payment then asks for the payer and sends `payerPartyId`. */
  payers?: readonly PaymentSectionPayer[];
  /** The payer chosen at first (the first of `payers` unless told). */
  defaultPayerPartyId?: string;
  /** The methods Record Payment offers: every method (`PAYMENT_METHODS`), cash first, unless told. */
  recordMethods?: readonly PaymentMethod[];
  /** Each action shows its button when given. */
  onRecord?: (record: PaymentSectionRecord) => Promise<ScreenAnswer>;
  onRefund?: (payment: Payment, refund: { amount: Money; reason: string }) => Promise<ScreenAnswer>;
}
