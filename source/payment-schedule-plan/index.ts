import { splitMoney } from "@sharadox/money-web-library/money-split";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import type {
  PaymentScheduleStep,
  PlannedPaymentRequest,
} from "@sharadox/payment-web-library/payment-schedule-plan/type";
import type { Money } from "@sharadox/payment-web-library/payment/type";

/**
 * The requests a payment schedule asks for a total: each step's share (`splitMoney`, so they add up to the cent).
 * Refuses `schedule-invalid` (no steps, a key twice, a step outside 1–10,000 basis points, or shares not adding up to
 * 100%) and `amount-invalid` (a total not above zero). A company's rule ("50% to accept, the rest before delivery")
 * is its configuration, never this library's.
 *
 * @example
 * planPaymentSchedule(createMoney(88_531, "EUR"), [
 *   { key: "deposit", basisPoints: 5000, when: "acceptance", gate: "start" },
 *   { key: "remaining", basisPoints: 5000, when: "before-delivery", gate: "delivery" },
 * ]); // €442.66 and €442.65
 */
export function planPaymentSchedule(total: Money, steps: readonly PaymentScheduleStep[]): PlannedPaymentRequest[] {
  if (!Number.isSafeInteger(total.amount) || total.amount <= 0) throw new PaymentRefusal("amount-invalid");
  const keys = new Set(steps.map(({ key }) => key));
  const valid =
    steps.length > 0 &&
    keys.size === steps.length &&
    steps.every(({ basisPoints }) => Number.isInteger(basisPoints) && basisPoints >= 1 && basisPoints <= 10_000) &&
    steps.reduce((sum, { basisPoints }) => sum + basisPoints, 0) === 10_000;
  if (!valid) throw new PaymentRefusal("schedule-invalid");
  const amounts = splitMoney(
    total,
    steps.map(({ basisPoints }) => basisPoints),
  );
  return steps.map((step, index) => ({ ...step, amount: amounts[index]! }));
}
