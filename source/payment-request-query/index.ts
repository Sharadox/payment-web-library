import { sql, type Kysely } from "kysely";
import { createMoney } from "@sharadox/money-web-library/money";
import { zonedParts } from "@sharadox/time-web-library/zoned-time";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentRequestRow } from "@sharadox/payment-web-library/payment-request-query/type";
import type {
  PaymentGate,
  PaymentOptions,
  PaymentRequest,
  PaymentRequestState,
} from "@sharadox/payment-web-library/payment/type";

/** What the request's allocations hold, net of the refunds (not failed) given back from them (the migration's function). */
export const HELD = sql<string>`payment_request_held(payment_request.id)`;

/**
 * What the payer paid toward the request: its allocations, before any refund. A request's state follows this, so a
 * refund never reopens a paid request (nor blocks again what its payment opened); it shows as refunded instead.
 */
export const ALLOCATED = sql<string>`(select coalesce(sum(allocation.amount), 0) from payment_allocation allocation
  where allocation.payment_request_id = payment_request.id)`;

/**
 * The request's state on a day (`yyyy-mm-dd`): canceled, paid, partly paid (by what was paid toward it, refunds
 * aside), overdue (sent, unpaid, due before that day), sent, or draft.
 */
export const paymentRequestState = (today: string) => sql<PaymentRequestState>`case
  when exists (select 1 from payment_request_canceled c where c.payment_request_id = payment_request.id) then 'canceled'
  when ${ALLOCATED} >= payment_request.amount then 'paid'
  when ${ALLOCATED} > 0 then 'partly-paid'
  when exists (select 1 from payment_request_sent s where s.payment_request_id = payment_request.id)
    and payment_request.due_date < ${today}::date then 'overdue'
  when exists (select 1 from payment_request_sent s where s.payment_request_id = payment_request.id) then 'sent'
  else 'draft' end`;

/**
 * Today in the company's time zone (`yyyy-mm-dd`), by the options' clock.
 *
 * @example
 * companyToday({ currency: "EUR", timeZone: "Europe/Lisbon" }); // "2027-01-05"
 */
export function companyToday(options: Pick<PaymentOptions, "timeZone" | "now">): string {
  return zonedParts((options.now ?? (() => new Date()))(), options.timeZone).date;
}

/**
 * The query every request read starts from, as `PaymentRequestRow`s on a day (for its overdue state), to filter and
 * order further.
 *
 * @example
 * const rows = await selectPaymentRequests(database, "2027-01-05").where("payment_request.id", "=", id).execute();
 */
export function selectPaymentRequests(database: Kysely<PaymentDatabase>, today: string) {
  return database.selectFrom("payment_request").select([
    "payment_request.id",
    "payment_request.payer_party_id as payerPartyId",
    "payment_request.number",
    "payment_request.amount",
    sql<string>`to_char(payment_request.due_date, 'YYYY-MM-DD')`.as("dueDate"),
    sql<number | null>`(select p.basis_points from payment_request_percentage p
      where p.payment_request_id = payment_request.id)`.as("basisPoints"),
    sql<string | null>`(select p.base_amount from payment_request_percentage p
      where p.payment_request_id = payment_request.id)`.as("baseAmount"),
    sql<string | null>`(select s.payment_schedule_step_id from payment_request_step s
      where s.payment_request_id = payment_request.id)`.as("scheduleStepId"),
    sql<boolean>`exists (select 1 from payment_request_gate_start g
      where g.payment_request_id = payment_request.id)`.as("gateStart"),
    sql<boolean>`exists (select 1 from payment_request_gate_delivery g
      where g.payment_request_id = payment_request.id)`.as("gateDelivery"),
    paymentRequestState(today).as("state"),
    HELD.as("held"),
    ALLOCATED.as("allocated"),
    sql<boolean>`exists (select 1 from checkout c
      where c.payment_request_id = payment_request.id
        and exists (select 1 from checkout_completed d where d.checkout_id = c.id)
        and not exists (select 1 from checkout_failed f where f.checkout_id = c.id)
        and not exists (select 1 from payment_stripe s where s.checkout_session_id = c.stripe_checkout_session_id))`.as(
      "inProgress",
    ),
    sql<string | null>`(select f.file_id from payment_request_file f
      where f.payment_request_id = payment_request.id)`.as("fileId"),
    "payment_request.created_at as createdAt",
    sql<Date | null>`(select s.created_at from payment_request_sent s
      where s.payment_request_id = payment_request.id)`.as("sentAt"),
    sql<Date | null>`(select c.created_at from payment_request_canceled c
      where c.payment_request_id = payment_request.id)`.as("canceledAt"),
    sql<string | null>`(select c.reason_text from payment_request_canceled c
      where c.payment_request_id = payment_request.id)`.as("canceledReason"),
  ]);
}

/**
 * A row of `selectPaymentRequests` as a `PaymentRequest` in the company's currency.
 *
 * @example
 * const request = toPaymentRequest(row, "EUR");
 */
export function toPaymentRequest(row: PaymentRequestRow, currency: string): PaymentRequest {
  const money = (amount: string | number | bigint) => createMoney(Number(amount), currency);
  const amount = money(row.amount);
  const allocated = Number(row.allocated);
  const gates: PaymentGate[] = [];
  if (row.gateStart) gates.push("start");
  if (row.gateDelivery) gates.push("delivery");
  return {
    id: row.id,
    payerPartyId: row.payerPartyId,
    number: row.number,
    amount,
    dueDate: row.dueDate,
    kind:
      row.basisPoints === null
        ? { type: "fixed" }
        : { type: "percentage", basisPoints: row.basisPoints, baseAmount: money(row.baseAmount!) },
    scheduleStepId: row.scheduleStepId,
    gates,
    state: row.state,
    paid: money(allocated),
    refunded: money(allocated - Number(row.held)),
    owed: money(row.state === "canceled" ? 0 : Math.max(amount.amount - allocated, 0)),
    inProgress: row.inProgress,
    fileId: row.fileId,
    createdAt: row.createdAt,
    sentAt: row.sentAt,
    canceledAt: row.canceledAt,
    canceledReason: row.canceledReason,
  };
}

/**
 * Reads requests by id, in the order asked (missing ones left out).
 *
 * @example
 * const [request] = await readPaymentRequestsById(database, [id], options);
 */
export async function readPaymentRequestsById(
  database: Kysely<PaymentDatabase>,
  ids: readonly string[],
  options: PaymentOptions,
): Promise<PaymentRequest[]> {
  if (ids.length === 0) return [];
  const rows = await selectPaymentRequests(database, companyToday(options))
    .where("payment_request.id", "in", ids)
    .execute();
  const byId = new Map(rows.map((row) => [row.id, toPaymentRequest(row, options.currency)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/**
 * Locks a request for the rest of the transaction (changes to it wait in line) and reads it. Refuses
 * `payment-request-missing`.
 *
 * @example
 * const request = await lockPaymentRequest(transaction, id, options);
 */
export async function lockPaymentRequest(
  transaction: Kysely<PaymentDatabase>,
  id: string,
  options: PaymentOptions,
): Promise<PaymentRequest> {
  const locked = await transaction
    .selectFrom("payment_request")
    .select("id")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  if (!locked) throw new PaymentRefusal("payment-request-missing");
  return (await readPaymentRequestsById(transaction, [id], options))[0]!;
}
