import type { MemoryDatabase } from "@sharadox/database-web-library/memory-database/type";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";

/** A migrated payment database in memory, with a stand-in for the account system's actor table. */
export interface TestPaymentDatabase extends MemoryDatabase<PaymentDatabase> {
  /** Adds a row to the stand-in `account.application_account` (whoever acts, for the audit columns), returning its id. */
  createActor: () => Promise<string>;
}
