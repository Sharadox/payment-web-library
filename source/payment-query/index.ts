import { sql, type Kysely } from "kysely";
import { createMoney } from "@sharadox/money-web-library/money";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type {
  Dispute,
  DisputeState,
  Payment,
  PaymentMethod,
  Refund,
  RefundState,
} from "@sharadox/payment-web-library/payment/type";

/** Each method's table. */
export const PAYMENT_METHOD_TABLES = {
  card: "payment_card",
  "mb-way": "payment_mb_way",
  multibanco: "payment_multibanco",
  "bank-transfer": "payment_bank_transfer",
  cash: "payment_cash",
  credit: "payment_credit",
} as const satisfies Record<PaymentMethod, keyof PaymentDatabase>;

/** The payment's method, from its type table. */
const METHOD = sql<PaymentMethod>`case
  ${sql.join(
    Object.entries(PAYMENT_METHOD_TABLES).map(
      ([method, table]) =>
        sql`when exists (select 1 from ${sql.table(table)} t where t.payment_id = payment.id) then ${method}`,
    ),
    sql` `,
  )}
  end`;

/** A refund's state, from its facts. */
const REFUND_STATE = sql<RefundState>`case
  when exists (select 1 from refund_failed f where f.refund_id = refund.id) then 'failed'
  when exists (select 1 from refund_succeeded s where s.refund_id = refund.id) then 'succeeded'
  else 'pending' end`;

/** A dispute's state, from its facts. */
const DISPUTE_STATE = sql<DisputeState>`case
  when exists (select 1 from dispute_won w where w.dispute_id = dispute.id) then 'won'
  when exists (select 1 from dispute_lost l where l.dispute_id = dispute.id) then 'lost'
  else 'open' end`;

/**
 * The query every payment read starts from (without its allocations, refunds and disputes), to filter and order further.
 *
 * @example
 * const rows = await selectPayments(database).where("payment.payer_party_id", "=", partyId).execute();
 */
export function selectPayments(database: Kysely<PaymentDatabase>) {
  return database
    .selectFrom("payment")
    .leftJoin("payment_stripe", "payment_stripe.payment_id", "payment.id")
    .leftJoin("payment_manual", "payment_manual.payment_id", "payment.id")
    .select([
      "payment.id",
      "payment.payer_party_id as payerPartyId",
      "payment.amount",
      "payment.received_at as receivedAt",
      METHOD.as("method"),
      "payment_stripe.payment_intent_id as paymentIntentId",
      "payment_stripe.checkout_session_id as checkoutSessionId",
      "payment_manual.reference_text as reference",
      "payment.created_at as createdAt",
    ]);
}

/**
 * Reads payments by id, with their allocations, refunds and disputes, in the order asked (missing ones left out).
 *
 * @example
 * const [payment] = await readPaymentsById(database, [id], "EUR");
 */
export async function readPaymentsById(
  database: Kysely<PaymentDatabase>,
  ids: readonly string[],
  currency: string,
): Promise<Payment[]> {
  if (ids.length === 0) return [];
  const money = (amount: string | number | bigint) => createMoney(Number(amount), currency);
  const rows = await selectPayments(database).where("payment.id", "in", ids).execute();
  const allocations = await database
    .selectFrom("payment_allocation")
    .select([
      "payment_allocation.id",
      "payment_allocation.payment_id as paymentId",
      "payment_allocation.payment_request_id as paymentRequestId",
      "payment_allocation.amount",
      sql<string>`coalesce((select sum(given.amount) from refund_allocation given
        where given.payment_allocation_id = payment_allocation.id
          and not exists (select 1 from refund_failed f where f.refund_id = given.refund_id)), 0)`.as("refunded"),
    ])
    .where("payment_allocation.payment_id", "in", ids)
    .orderBy("payment_allocation.created_at")
    .orderBy("payment_allocation.id")
    .execute();
  const refunds = await database
    .selectFrom("refund")
    .leftJoin("refund_stripe", "refund_stripe.refund_id", "refund.id")
    .select([
      "refund.id",
      "refund.payment_id as paymentId",
      "refund.amount",
      "refund.reason_text as reason",
      REFUND_STATE.as("state"),
      "refund_stripe.stripe_refund_id as stripeRefundId",
      "refund.created_at as createdAt",
    ])
    .where("refund.payment_id", "in", ids)
    .orderBy("refund.created_at")
    .orderBy("refund.id")
    .execute();
  const disputes = await database
    .selectFrom("dispute")
    .select([
      "dispute.id",
      "dispute.payment_id as paymentId",
      "dispute.stripe_dispute_id as stripeDisputeId",
      "dispute.amount",
      DISPUTE_STATE.as("state"),
      "dispute.created_at as createdAt",
    ])
    .where("dispute.payment_id", "in", ids)
    .orderBy("dispute.created_at")
    .orderBy("dispute.id")
    .execute();
  const byId = new Map(
    rows.map((row) => {
      const amount = money(row.amount);
      const own = allocations.filter(({ paymentId }) => paymentId === row.id);
      const ownRefunds: Refund[] = refunds
        .filter(({ paymentId }) => paymentId === row.id)
        .map((refund) => ({ ...refund, amount: money(refund.amount) }));
      const refunded = ownRefunds
        .filter(({ state }) => state !== "failed")
        .reduce((sum, refund) => sum + refund.amount.amount, 0);
      const placed = own.reduce((sum, allocation) => sum + Number(allocation.amount) - Number(allocation.refunded), 0);
      const payment: Payment = {
        id: row.id,
        payerPartyId: row.payerPartyId,
        amount,
        receivedAt: row.receivedAt,
        method: row.method,
        source: row.paymentIntentId
          ? { type: "stripe", paymentIntentId: row.paymentIntentId, checkoutSessionId: row.checkoutSessionId! }
          : { type: "manual", reference: row.reference! },
        allocations: own.map(({ id, paymentRequestId, amount: allocated, refunded: given }) => ({
          id,
          paymentRequestId,
          amount: money(allocated),
          refunded: money(given),
        })),
        refunded: money(refunded),
        unallocated: money(amount.amount - refunded - placed),
        refunds: ownRefunds,
        disputes: disputes
          .filter(({ paymentId }) => paymentId === row.id)
          .map((dispute): Dispute => ({ ...dispute, amount: money(dispute.amount) })),
      };
      return [row.id, payment];
    }),
  );
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/**
 * Locks a payment for the rest of the transaction and reads it. Refuses `payment-missing`.
 *
 * @example
 * const payment = await lockPayment(transaction, id, "EUR");
 */
export async function lockPayment(
  transaction: Kysely<PaymentDatabase>,
  id: string,
  currency: string,
): Promise<Payment> {
  const locked = await transaction
    .selectFrom("payment")
    .select("id")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  if (!locked) throw new PaymentRefusal("payment-missing");
  return (await readPaymentsById(transaction, [id], currency))[0]!;
}
