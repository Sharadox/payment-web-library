import { sql } from "kysely";
import { createMemoryDatabase } from "@sharadox/database-web-library/memory-database";
import { migratePayment } from "@sharadox/payment-web-library/payment-migrate";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

/**
 * A Postgres in memory (PGlite) with the payment tables migrated into `platform`, the connection looking there first,
 * and a stand-in for the account system's `account.application_account` (an id): for this library's tests, and for
 * any application's tests of payments without the account system. Needs `@electric-sql/pglite`.
 *
 * @example
 * const memory = await createTestPaymentDatabase();
 * const request = await createPaymentRequest(memory.database, input, options);
 * await memory.close();
 */
export async function createTestPaymentDatabase(): Promise<TestPaymentDatabase> {
  const memory = await createMemoryDatabase<PaymentDatabase>();
  const { database } = memory;
  await sql`create schema account;
    create table account.application_account (id uuid primary key default uuidv7())`.execute(database);
  await migratePayment(database);
  await sql`select set_config('search_path', 'platform, public', false)`.execute(database);
  return {
    ...memory,
    createActor: async () => {
      const { rows } = await sql<{
        id: string;
      }>`insert into account.application_account default values returning id`.execute(database);
      return rows[0]!.id;
    },
  };
}
