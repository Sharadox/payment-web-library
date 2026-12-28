import type { Money, PaymentGate } from "@sharadox/payment-web-library/payment/type";

/** A new payment request: a fixed `amount`, or a `percentage` of a total (its amount that share unless given). */
export interface PaymentRequestInput {
  payerPartyId: string;
  /** `yyyy-mm-dd`. */
  dueDate: string;
  amount?: Money;
  percentage?: { basisPoints: number; baseAmount: Money };
  /** Its display number (made by the options' `createNumber`, or `<year>-<0001…>`, unless given). */
  number?: string;
  /** The company's schedule step that makes it. */
  scheduleStepId?: string;
  gates?: readonly PaymentGate[];
}
