import type { Money, PaymentGate } from "@sharadox/payment-web-library/payment/type";

/** When a schedule's request is sent: at acceptance, before the delivery (the work done), or on delivery. */
export type PaymentScheduleMoment = "acceptance" | "before-delivery" | "on-delivery";

/** One step of a company's payment schedule (its configuration's `paymentSchedule`). */
export interface PaymentScheduleStep {
  /** Its key in the configuration (`deposit`). */
  key: string;
  /** Its share of the total, in basis points (5000 is 50%); a schedule's add up to 10,000. */
  basisPoints: number;
  when: PaymentScheduleMoment;
  /** What its payment unblocks. */
  gate?: PaymentGate;
  /** The step's row (`payment_schedule_step`), when the application keeps one. */
  stepId?: string;
}

/** A request a schedule asks for: its step, with its amount. */
export interface PlannedPaymentRequest extends PaymentScheduleStep {
  amount: Money;
}
