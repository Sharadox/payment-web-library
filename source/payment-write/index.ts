import { sql, type Kysely } from "kysely";
import { databaseErrorCode } from "@sharadox/database-web-library/database-error-code";
import { zonedParts } from "@sharadox/time-web-library/zoned-time";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { ALLOCATED } from "@sharadox/payment-web-library/payment-request-query";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { PaymentRefusalReason } from "@sharadox/payment-web-library/payment-refusal/type";
import type { Money, PaymentEvent, PaymentOptions } from "@sharadox/payment-web-library/payment/type";

/**
 * The cents of an amount in the company's currency, above zero. Refuses `amount-invalid` otherwise.
 *
 * @example
 * checkMoney(createMoney(1000, "EUR"), options); // 1000
 */
export function checkMoney(money: Money, options: Pick<PaymentOptions, "currency">): number {
  if (money.currency !== options.currency || !Number.isSafeInteger(money.amount) || money.amount <= 0) {
    throw new PaymentRefusal("amount-invalid");
  }
  return money.amount;
}

/**
 * A percentage's basis points, from 1 to 10,000. Refuses `basis-points-invalid` otherwise.
 *
 * @example
 * checkBasisPoints(5000); // 5000
 */
export function checkBasisPoints(basisPoints: number): number {
  if (!Number.isInteger(basisPoints) || basisPoints < 1 || basisPoints > 10_000) {
    throw new PaymentRefusal("basis-points-invalid");
  }
  return basisPoints;
}

/**
 * A real calendar day as `yyyy-mm-dd`. Refuses `date-invalid` otherwise.
 *
 * @example
 * checkDay("2027-02-30"); // throws
 */
export function checkDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
    throw new PaymentRefusal("date-invalid");
  }
  return day;
}

/**
 * A text a person typed, trimmed, from 1 to `maximum` characters. Refuses `reason` otherwise.
 *
 * @example
 * checkText(" Wrong amount. ", 2000, "reason-invalid"); // "Wrong amount."
 */
export function checkText(text: string, maximum: number, reason: PaymentRefusalReason): string {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > maximum) throw new PaymentRefusal(reason);
  return trimmed;
}

/**
 * Tells the application what happened, in the change's transaction.
 *
 * @example
 * await announce(transaction, options, { name: "payment-request-sent", paymentRequestId });
 */
export async function announce(
  transaction: Kysely<PaymentDatabase>,
  options: PaymentOptions,
  event: PaymentEvent,
): Promise<void> {
  await options.onEvent?.(event, transaction);
}

/** Which of the requests are paid (what was paid toward them, refunds aside, reaches their amount). */
async function paidRequests(transaction: Kysely<PaymentDatabase>, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await transaction
    .selectFrom("payment_request")
    .select("id")
    .where("id", "in", ids)
    .where(sql<boolean>`${ALLOCATED} >= payment_request.amount`)
    .execute();
  return new Set(rows.map(({ id }) => id));
}

/**
 * Runs `work` (which changes the money on some requests), then tells the application which of them became paid
 * (`payment-request-paid`: gates open, commissions are earned) or stopped being paid (`payment-request-reopened`).
 * `work` answers the ids of the requests it touched, besides `ids`.
 *
 * @example
 * await watchPaid(transaction, options, [requestId], async () => { await allocate(); return []; });
 */
export async function watchPaid<Result>(
  transaction: Kysely<PaymentDatabase>,
  options: PaymentOptions,
  ids: readonly string[],
  work: () => Promise<{ result: Result; touched?: readonly string[] }>,
): Promise<Result> {
  const before = await paidRequests(transaction, ids);
  const { result, touched = [] } = await work();
  const all = [...new Set([...ids, ...touched])];
  const after = await paidRequests(transaction, all);
  for (const paymentRequestId of all) {
    if (after.has(paymentRequestId) && !before.has(paymentRequestId)) {
      await announce(transaction, options, { name: "payment-request-paid", paymentRequestId });
    } else if (!after.has(paymentRequestId) && before.has(paymentRequestId)) {
      await announce(transaction, options, { name: "payment-request-reopened", paymentRequestId });
    }
  }
  return result;
}

/** The checks' messages (from the migration), and the refusal each means. */
const REFUSALS: [string, PaymentRefusalReason][] = [
  ["more than the payment brought", "allocation-too-large"],
  ["more than the request asks", "allocation-too-large"],
  ["refunds give back more", "refund-too-large"],
  ["more than the allocation", "refund-too-large"],
  ["canceled payment request", "payment-request-canceled"],
];

/**
 * Runs `work`, then the checks Postgres would run at commit (so a refusal comes from here, even inside a caller's
 * transaction), turning the payment checks into their refusals (`allocation-too-large`, `refund-too-large`,
 * `payment-request-canceled`, or `overrides`' for a message part) and a repeated number into `number-taken`.
 *
 * @example
 * await settle(transaction, () => transaction.insertInto("payment_allocation").values(row).execute());
 */
export async function settle<Result>(
  transaction: Kysely<PaymentDatabase>,
  work: () => Promise<Result>,
  overrides: readonly [string, PaymentRefusalReason][] = [],
): Promise<Result> {
  await sql`savepoint payment_settle`.execute(transaction);
  try {
    const result = await work();
    await sql`set constraints all immediate`.execute(transaction);
    await sql`set constraints all deferred`.execute(transaction);
    await sql`release savepoint payment_settle`.execute(transaction);
    return result;
  } catch (error) {
    await sql`rollback to savepoint payment_settle`.execute(transaction);
    const code = databaseErrorCode(error);
    const message = error instanceof Error ? error.message : "";
    if (code === "23505" && message.includes("payment_request_number")) throw new PaymentRefusal("number-taken");
    if (code === "23514") {
      const found = [...overrides, ...REFUSALS].find(([part]) => message.includes(part));
      if (found) throw new PaymentRefusal(found[1]);
    }
    throw error;
  }
}

/**
 * The next display number of the year in the company's time zone, `<year>-<0001…>`: counted under a lock held to
 * the end of the transaction, so two requests never get the same.
 *
 * @example
 * await nextPaymentRequestNumber(transaction, new Date(), "Europe/Lisbon"); // "2027-0001"
 */
export async function nextPaymentRequestNumber(
  transaction: Kysely<PaymentDatabase>,
  now: Date,
  timeZone: string,
): Promise<string> {
  const year = zonedParts(now, timeZone).date.slice(0, 4);
  await sql`select pg_advisory_xact_lock(hashtext('payment_request_number'))`.execute(transaction);
  const { rows } = await sql<{ last: number | null }>`select max(substring(number from 6)::integer) as last
    from payment_request where number ~ ${`^${year}-[0-9]{4,}$`}`.execute(transaction);
  return `${year}-${String((rows[0]!.last ?? 0) + 1).padStart(4, "0")}`;
}
