import type { PaymentScheduleStep } from "@sharadox/payment-web-library/payment-schedule-plan/type";
import type { Money } from "@sharadox/payment-web-library/payment/type";

/** The requests of a payment schedule for a total (a quotation accepted). */
export interface ScheduledPaymentRequestInput {
  payerPartyId: string;
  total: Money;
  steps: readonly PaymentScheduleStep[];
  /** Each step's due date by its key (`yyyy-mm-dd`), else `dueDate`. */
  dueDates?: Readonly<Record<string, string>>;
  dueDate: string;
}
