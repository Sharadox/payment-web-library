import { sql, type Kysely } from "kysely";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  createPaymentMigrations,
  PAYMENT_MIGRATION_TABLE,
  PAYMENT_OUTSIDE_REFERENCES,
  PAYMENT_TABLES,
} from "@sharadox/payment-web-library/payment-migration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PARTY = "0190f0b8-0000-7000-8000-000000000001";
type Work<Result> = (transaction: Kysely<PaymentDatabase>) => Promise<Result>;
const inTransaction = <Result>(work: Work<Result>) => memory.database.transaction().execute(work);

/** A fixed request of `amount` cents, optionally sent. */
const request = (amount: number, { sent = false }: { sent?: boolean } = {}) =>
  inTransaction(async (transaction) => {
    const { id } = await transaction
      .insertInto("payment_request")
      .values({ payer_party_id: PARTY, number: `T-${crypto.randomUUID()}`, amount, due_date: "2027-01-10" })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction.insertInto("payment_request_fixed").values({ payment_request_id: id }).execute();
    if (sent) await transaction.insertInto("payment_request_sent").values({ payment_request_id: id }).execute();
    return id;
  });

/** A manual cash payment of `amount` cents. */
const payment = (amount: number) =>
  inTransaction(async (transaction) => {
    const { id } = await transaction
      .insertInto("payment")
      .values({ payer_party_id: PARTY, amount, received_at: new Date("2027-01-05T10:00:00Z") })
      .returning("id")
      .executeTakeFirstOrThrow();
    await transaction.insertInto("payment_cash").values({ payment_id: id }).execute();
    await transaction.insertInto("payment_manual").values({ payment_id: id, reference_text: "Counter" }).execute();
    return id;
  });

const allocate = (paymentId: string, requestId: string, amount: number) =>
  memory.database
    .insertInto("payment_allocation")
    .values({ payment_id: paymentId, payment_request_id: requestId, amount })
    .returning("id")
    .executeTakeFirstOrThrow();

test("names its migrations and record table, and refuses names that aren't plain", () => {
  expect(PAYMENT_MIGRATION_TABLE).toBe("payment_migration");
  expect(createPaymentMigrations().map(({ name }) => name)).toEqual(["0001-payment"]);
  expect(() => createPaymentMigrations({ actorTable: "account.application_account; drop" })).toThrow();
  expect(() => createPaymentMigrations({ schema: "Platform" })).toThrow();
  expect(createPaymentMigrations({ schema: "shop" })[0]!.sql).toContain("set search_path = shop");
  expect(PAYMENT_OUTSIDE_REFERENCES).toEqual([
    { table: "payment_request", column: "payer_party_id", references: "party" },
    { table: "payment_request_step", column: "payment_schedule_step_id", references: "payment_schedule_step" },
    { table: "payment_request_file", column: "file_id", references: "file" },
    { table: "payment", column: "payer_party_id", references: "party" },
    { table: "stripe_customer", column: "party_id", references: "party" },
  ]);
});

test("lists every table it makes, each with the audit columns and a UUIDv7 id", async () => {
  const { rows } = await sql<{ table_name: string }>`select table_name from information_schema.tables
    where table_schema = 'platform' and table_name <> ${PAYMENT_MIGRATION_TABLE}`.execute(memory.database);
  expect(rows.map(({ table_name }) => table_name).sort()).toEqual([...PAYMENT_TABLES].sort());
  const { rows: audited } = await sql<{ count: number }>`select count(distinct table_name)::int as count
    from information_schema.columns where table_schema = 'platform' and column_name = 'last_updated_by'
    and table_name <> ${PAYMENT_MIGRATION_TABLE}`.execute(memory.database);
  expect(audited[0]!.count).toBe(PAYMENT_TABLES.length);
  const { rows: nullable } = await sql<{ name: string }>`select table_name || '.' || column_name as name
    from information_schema.columns where table_schema = 'platform' and is_nullable = 'YES'
    and table_name <> ${PAYMENT_MIGRATION_TABLE}
    and column_name not in ('created_by', 'last_updated_at', 'last_updated_by')`.execute(memory.database);
  expect(nullable).toEqual([]);
});

test("a request has exactly one kind, checked at commit", async () => {
  await expect(
    memory.database
      .insertInto("payment_request")
      .values({ payer_party_id: PARTY, number: "T-kindless", amount: 100, due_date: "2027-01-10" })
      .execute(),
  ).rejects.toThrow("type rows");
  await expect(
    inTransaction(async (transaction) => {
      const { id } = await transaction
        .insertInto("payment_request")
        .values({ payer_party_id: PARTY, number: "T-both", amount: 100, due_date: "2027-01-10" })
        .returning("id")
        .executeTakeFirstOrThrow();
      await transaction.insertInto("payment_request_fixed").values({ payment_request_id: id }).execute();
      await transaction
        .insertInto("payment_request_percentage")
        .values({ payment_request_id: id, basis_points: 5000, base_amount: 200 })
        .execute();
    }),
  ).rejects.toThrow("type rows");
});

test("refuses amounts that aren't positive, numbers repeated and percentages out of range", async () => {
  await expect(request(0)).rejects.toThrow("payment_request_amount_check");
  const id = await request(100);
  const { number } = await memory.database
    .selectFrom("payment_request")
    .select("number")
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
  await expect(
    inTransaction(async (transaction) => {
      await transaction
        .insertInto("payment_request")
        .values({ payer_party_id: PARTY, number: number.toUpperCase(), amount: 100, due_date: "2027-01-10" })
        .execute();
    }),
  ).rejects.toThrow("payment_request_number_key");
  await expect(
    memory.database
      .insertInto("payment_request_percentage")
      .values({ payment_request_id: id, basis_points: 10_001, base_amount: 100 })
      .execute(),
  ).rejects.toThrow("payment_request_percentage_basis_points_check");
});

test("a payment has exactly one method and exactly one way it was recorded", async () => {
  await expect(
    inTransaction(async (transaction) => {
      const { id } = await transaction
        .insertInto("payment")
        .values({ payer_party_id: PARTY, amount: 100, received_at: new Date() })
        .returning("id")
        .executeTakeFirstOrThrow();
      await transaction.insertInto("payment_cash").values({ payment_id: id }).execute();
    }),
  ).rejects.toThrow("type rows");
  await expect(
    inTransaction(async (transaction) => {
      const { id } = await transaction
        .insertInto("payment")
        .values({ payer_party_id: PARTY, amount: 100, received_at: new Date() })
        .returning("id")
        .executeTakeFirstOrThrow();
      await transaction.insertInto("payment_manual").values({ payment_id: id, reference_text: "Desk" }).execute();
    }),
  ).rejects.toThrow("type rows");
});

test("allocations never pass the payment or what the request asks, net of refunds", async () => {
  const [first, second] = [await request(1000, { sent: true }), await request(1000, { sent: true })];
  const paid = await payment(1500);
  await allocate(paid, first, 1000);
  await expect(allocate(paid, second, 600)).rejects.toThrow("more than the payment");
  const allocation = await allocate(paid, second, 500);
  const other = await payment(1000);
  await expect(allocate(other, second, 600)).rejects.toThrow("more than the request asks");
  // A refund given back lets the request take money again.
  const refund = await memory.database
    .insertInto("refund")
    .values({ payment_id: paid, amount: 300, reason_text: "Fabric not used." })
    .returning("id")
    .executeTakeFirstOrThrow();
  await memory.database
    .insertInto("refund_allocation")
    .values({ refund_id: refund.id, payment_allocation_id: allocation.id, amount: 300 })
    .execute();
  await allocate(other, second, 800);
  // A failed refund counts no more, so the request would be over-allocated.
  await expect(memory.database.insertInto("refund_failed").values({ refund_id: refund.id }).execute()).rejects.toThrow(
    "more than the request asks",
  );
});

test("refunds never pass the payment, nor their allocations the refund or the allocation", async () => {
  const asked = await request(1000, { sent: true });
  const paid = await payment(1000);
  const allocation = await allocate(paid, asked, 400);
  const refund = (amount: number) =>
    memory.database
      .insertInto("refund")
      .values({ payment_id: paid, amount, reason_text: "Changed their mind." })
      .returning("id")
      .executeTakeFirstOrThrow();
  await expect(refund(1001)).rejects.toThrow("more than the payment");
  const first = await refund(600);
  await expect(
    memory.database
      .insertInto("refund_allocation")
      .values({ refund_id: first.id, payment_allocation_id: allocation.id, amount: 500 })
      .execute(),
  ).rejects.toThrow("more than the allocation");
  const other = await allocate(await payment(100), asked, 100);
  await expect(
    memory.database
      .insertInto("refund_allocation")
      .values({ refund_id: first.id, payment_allocation_id: other.id, amount: 50 })
      .execute(),
  ).rejects.toThrow("another payment");
  const second = await refund(200);
  await memory.database
    .insertInto("refund_allocation")
    .values({ refund_id: second.id, payment_allocation_id: allocation.id, amount: 200 })
    .execute();
  await expect(
    memory.database
      .insertInto("refund_allocation")
      .values({ refund_id: second.id, payment_allocation_id: allocation.id, amount: 1 })
      .execute(),
  ).rejects.toThrow("refund_allocation_key");
  await memory.database.insertInto("refund_succeeded").values({ refund_id: second.id }).execute();
  await expect(memory.database.insertInto("refund_failed").values({ refund_id: second.id }).execute()).rejects.toThrow(
    "type rows",
  );
  await expect(
    memory.database
      .insertInto("refund_allocation")
      .values({ refund_id: first.id, payment_allocation_id: allocation.id, amount: 300 })
      .execute(),
  ).rejects.toThrow("more than the allocation");
});

test("refuses money for a canceled request, and keeps a payment with refunds", async () => {
  const asked = await request(1000, { sent: true });
  await memory.database
    .insertInto("payment_request_canceled")
    .values({ payment_request_id: asked, reason_text: "Wrong amount." })
    .execute();
  const paid = await payment(1000);
  await expect(allocate(paid, asked, 100)).rejects.toThrow("canceled");
  await memory.database
    .insertInto("refund")
    .values({ payment_id: paid, amount: 100, reason_text: "Overpaid." })
    .execute();
  await expect(memory.database.deleteFrom("payment").where("id", "=", paid).execute()).rejects.toThrow(
    "refund_payment_id_fkey",
  );
});

test("a checkout ends once (completed or expired), fails only once completed, and disputes end once", async () => {
  const asked = await request(1000, { sent: true });
  const checkout = (session: string) =>
    memory.database
      .insertInto("checkout")
      .values({
        payment_request_id: asked,
        stripe_checkout_session_id: session,
        amount: 1000,
        expires_at: new Date("2027-01-06T10:00:00Z"),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
  const one = await checkout("cs_test_one");
  await memory.database.insertInto("checkout_expired").values({ checkout_id: one.id }).execute();
  await expect(
    memory.database.insertInto("checkout_completed").values({ checkout_id: one.id }).execute(),
  ).rejects.toThrow("type rows");
  const two = await checkout("cs_test_two");
  await expect(memory.database.insertInto("checkout_failed").values({ checkout_id: two.id }).execute()).rejects.toThrow(
    "fails only once completed",
  );
  await expect(checkout("cs_test_two")).rejects.toThrow("checkout_stripe_checkout_session_id_key");

  const paid = await payment(1000);
  const dispute = await memory.database
    .insertInto("dispute")
    .values({ payment_id: paid, stripe_dispute_id: "dp_one", amount: 1000 })
    .returning("id")
    .executeTakeFirstOrThrow();
  await memory.database.insertInto("dispute_won").values({ dispute_id: dispute.id }).execute();
  await expect(memory.database.insertInto("dispute_lost").values({ dispute_id: dispute.id }).execute()).rejects.toThrow(
    "type rows",
  );
});

test("records each provider event once, and each party's Stripe customer once", async () => {
  const event = () =>
    memory.database.insertInto("provider_event").values({ provider_identifier: "stripe", event_id: "evt_1" }).execute();
  await event();
  await expect(event()).rejects.toThrow("provider_event_key");
  await memory.database
    .insertInto("stripe_customer")
    .values({ party_id: PARTY, stripe_customer_id: "cus_1" })
    .execute();
  await expect(
    memory.database.insertInto("stripe_customer").values({ party_id: PARTY, stripe_customer_id: "cus_2" }).execute(),
  ).rejects.toThrow("stripe_customer_party_id_key");
});

test("the audit columns name whoever acts", async () => {
  const actor = await memory.createActor();
  const row = await inTransaction(async (transaction) => {
    await sql`select set_config('platform.actor', ${actor}, true)`.execute(transaction);
    return transaction
      .insertInto("provider_event")
      .values({ provider_identifier: "stripe", event_id: "evt_audited" })
      .returning(["created_by", "last_updated_at"])
      .executeTakeFirstOrThrow();
  });
  expect(row).toEqual({ created_by: actor, last_updated_at: null });
});
