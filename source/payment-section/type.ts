import type { ScreenAnswer } from "@sharadox/interface-web-library/screen-action/type";
import type { Money } from "@sharadox/money-web-library/money/type";
import type { PaymentLocale } from "@sharadox/payment-web-library/payment-words/type";
import type { Payment, PaymentMethod } from "@sharadox/payment-web-library/payment/type";

/** A payment typed into Record Payment. */
export interface PaymentSectionRecord {
  amount: Money;
  method: PaymentMethod;
  reference: string;
  /** The request to place it on; none places it on the oldest open ones first. */
  paymentRequestId?: string;
}

export interface PaymentSectionProperties {
  locale: PaymentLocale;
  /** The company's currency. */
  currency: string;
  /** The payer's (or a job's) payments, or their promise (the card shows at once, its values streaming in). */
  payments: Promise<readonly Payment[]> | readonly Payment[];
  /** The open requests Record Payment may place on, each with its words ("2027-0001 · Deposit"). */
  requests?: readonly { id: string; label: string }[];
  /** The methods Record Payment offers: cash, bank transfer and credit unless told. */
  recordMethods?: readonly PaymentMethod[];
  /** Each action shows its button when given. */
  onRecord?: (record: PaymentSectionRecord) => Promise<ScreenAnswer>;
  onRefund?: (payment: Payment, refund: { amount: Money; reason: string }) => Promise<ScreenAnswer>;
}
