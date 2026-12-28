import type { Kysely } from "kysely";
import { inTransaction } from "@sharadox/database-web-library/transaction";
import { percentageOf } from "@sharadox/money-web-library/percentage-of";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { lockPaymentRequest } from "@sharadox/payment-web-library/payment-request-query";
import {
  announce,
  checkBasisPoints,
  checkDay,
  checkMoney,
  nextPaymentRequestNumber,
  settle,
} from "@sharadox/payment-web-library/payment-write";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentRequestInput } from "@sharadox/payment-web-library/payment-request-create/type";
import type { PaymentOptions, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

const NUMBER = /^[A-Za-z0-9][A-Za-z0-9/.-]{0,39}$/;

/**
 * Creates a payment request, a draft until it is sent: a fixed amount, or a percentage of a total (frozen now), due
 * by a date, numbered, optionally made by a schedule step and unblocking gates. Tells the application
 * `payment-request-created`. Refusals: `amount-invalid` (neither an amount nor a percentage, not whole cents above zero,
 * another currency), `basis-points-invalid`, `date-invalid`, `number-invalid`, `number-taken`.
 *
 * @example
 * await createPaymentRequest(database, { payerPartyId, amount: createMoney(5000, "EUR"), dueDate: "2027-01-12" }, options);
 */
export async function createPaymentRequest(
  database: Kysely<PaymentDatabase>,
  input: PaymentRequestInput,
  options: PaymentOptions,
): Promise<PaymentRequest> {
  checkDay(input.dueDate);
  const { percentage } = input;
  if (percentage) {
    checkBasisPoints(percentage.basisPoints);
    checkMoney(percentage.baseAmount, options);
  }
  const amount = input.amount ?? (percentage && percentageOf(percentage.baseAmount, percentage.basisPoints));
  if (!amount) throw new PaymentRefusal("amount-invalid");
  checkMoney(amount, options);
  if (input.number !== undefined && !NUMBER.test(input.number)) throw new PaymentRefusal("number-invalid");
  return inTransaction(database, async (transaction) => {
    const now = (options.now ?? (() => new Date()))();
    const number =
      input.number ??
      (await (options.createNumber ?? ((t, moment) => nextPaymentRequestNumber(t, moment, options.timeZone)))(
        transaction,
        now,
      ));
    if (!NUMBER.test(number)) throw new PaymentRefusal("number-invalid");
    const id = await settle(transaction, async () => {
      const { id } = await transaction
        .insertInto("payment_request")
        .values({ payer_party_id: input.payerPartyId, number, amount: amount.amount, due_date: input.dueDate })
        .returning("id")
        .executeTakeFirstOrThrow();
      if (percentage) {
        await transaction
          .insertInto("payment_request_percentage")
          .values({
            payment_request_id: id,
            basis_points: percentage.basisPoints,
            base_amount: percentage.baseAmount.amount,
          })
          .execute();
      } else {
        await transaction.insertInto("payment_request_fixed").values({ payment_request_id: id }).execute();
      }
      if (input.scheduleStepId) {
        await transaction
          .insertInto("payment_request_step")
          .values({ payment_request_id: id, payment_schedule_step_id: input.scheduleStepId })
          .execute();
      }
      for (const gate of new Set(input.gates ?? [])) {
        await transaction
          .insertInto(gate === "start" ? "payment_request_gate_start" : "payment_request_gate_delivery")
          .values({ payment_request_id: id })
          .execute();
      }
      return id;
    });
    await announce(transaction, options, { name: "payment-request-created", paymentRequestId: id });
    return lockPaymentRequest(transaction, id, options);
  });
}
