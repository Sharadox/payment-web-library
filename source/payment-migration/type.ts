/** Where payment-web-library's tables go, and whom their audit columns name. */
export interface PaymentMigrationOptions {
  /** The schema of the tables (`platform` by default). */
  schema?: string;
  /** The table of whoever acts, which the audit columns reference (`account.application_account` by default). */
  actorTable?: string;
}

/** A column naming a thing of another library, which an application composing both may give a foreign key. */
export interface PaymentOutsideReference {
  table: string;
  column: string;
  /** The other library's table (`party`, `file`, `payment_schedule_step`). */
  references: string;
}
