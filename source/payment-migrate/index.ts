import { sql, type Kysely } from "kysely";
import { checkIdentifier } from "@sharadox/database-web-library/identifier";
import { migrate } from "@sharadox/database-web-library/migration";
import { createPaymentMigrations, PAYMENT_MIGRATION_TABLE } from "@sharadox/payment-web-library/payment-migration";
import type { PaymentMigrationOptions } from "@sharadox/payment-web-library/payment-migration/type";

/**
 * Brings the payment tables up to date in their schema (`platform` unless told; made when missing): forward only, in
 * one transaction behind a lock, refusing an edited or removed migration, recorded in `<schema>.payment_migration`. It
 * runs on one connection with the schema first in its search path, then puts that connection's search path back.
 * Returns the names it applied. Run it as a deploy step, before the new code serves anyone.
 *
 * @example
 * await migratePayment(database, { schema: "platform" }); // ["0001-payment"], or [] when up to date
 */
export async function migratePayment<Schema>(
  database: Kysely<Schema>,
  options: PaymentMigrationOptions = {},
): Promise<string[]> {
  const schema = checkIdentifier(options.schema ?? "platform", "schema");
  return database.connection().execute(async (connection) => {
    const { rows } = await sql<{ path: string }>`select current_setting('search_path') as path`.execute(connection);
    try {
      await sql`create schema if not exists ${sql.id(schema)}`.execute(connection);
      await sql`select set_config('search_path', ${`${schema}, public`}, false)`.execute(connection);
      return await migrate(connection, createPaymentMigrations(options), { table: PAYMENT_MIGRATION_TABLE });
    } finally {
      await sql`select set_config('search_path', ${rows[0]!.path}, false)`.execute(connection);
    }
  });
}
