import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { planPaymentSchedule } from "@sharadox/payment-web-library/payment-schedule-plan";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { ScheduledPaymentRequestInput } from "@sharadox/payment-web-library/payment-request-schedule/type";
import type { PaymentOptions, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

/**
 * Creates a payment schedule's requests for a total, in one transaction: each step a percentage request of the total
 * (the shares adding up to the cent, `planPaymentSchedule`), with its step and gate, as drafts. The application sends
 * each when its moment comes (at acceptance, when the work is done, on delivery). Refusals: those of
 * `planPaymentSchedule` and `createPaymentRequest`.
 *
 * @example
 * const [deposit, remaining] = await createScheduledPaymentRequests(database, { payerPartyId, total, steps, dueDate }, options);
 */
export async function createScheduledPaymentRequests(
  database: Kysely<PaymentDatabase>,
  { payerPartyId, total, steps, dueDates = {}, dueDate }: ScheduledPaymentRequestInput,
  options: PaymentOptions,
): Promise<PaymentRequest[]> {
  const planned = planPaymentSchedule(total, steps);
  return inTransaction(database, async (transaction) => {
    const requests: PaymentRequest[] = [];
    for (const step of planned) {
      requests.push(
        await createPaymentRequest(
          transaction,
          {
            payerPartyId,
            dueDate: dueDates[step.key] ?? dueDate,
            amount: step.amount,
            percentage: { basisPoints: step.basisPoints, baseAmount: total },
            scheduleStepId: step.stepId,
            gates: step.gate ? [step.gate] : [],
          },
          options,
        ),
      );
    }
    return requests;
  });
}
