import type { PaymentScheduleStep } from "@sharadox/payment-web-library/payment-schedule-plan/type";
import type { PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/**
 * Luis Pires Decor's payment schedule, for tests: half to accept (it unblocks the start), the rest before collection
 * or delivery (it unblocks the delivery).
 *
 * @example
 * planPaymentSchedule(total, TEST_PAYMENT_SCHEDULE);
 */
export const TEST_PAYMENT_SCHEDULE: readonly PaymentScheduleStep[] = [
  { key: "deposit", basisPoints: 5000, when: "acceptance", gate: "start" },
  { key: "remaining", basisPoints: 5000, when: "before-delivery", gate: "delivery" },
];

/**
 * A company in Lisbon paid in euros, with a fixed clock (2027-01-05, 10:00 in Lisbon), for tests.
 *
 * @example
 * await createPaymentRequest(database, input, TEST_PAYMENT_OPTIONS);
 */
export const TEST_PAYMENT_OPTIONS: PaymentOptions = {
  currency: "EUR",
  timeZone: "Europe/Lisbon",
  now: () => new Date("2027-01-05T10:00:00Z"),
};
