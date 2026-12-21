import type { Kysely } from "kysely";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";

/** How long a handled event is remembered: providers retry for a few days, so 90 is plenty. */
export const PROVIDER_EVENT_KEPT_DAYS = 90;

/**
 * Deletes the provider events handled more than `days` (90) ago (the daily maintenance): their replays are long
 * over. Returns how many went.
 *
 * @example
 * await sweepProviderEvents(database, { now: new Date() }); // 12
 */
export async function sweepProviderEvents(
  database: Kysely<PaymentDatabase>,
  { now = new Date(), days = PROVIDER_EVENT_KEPT_DAYS }: { now?: Date; days?: number } = {},
): Promise<number> {
  const { numDeletedRows } = await database
    .deleteFrom("provider_event")
    .where("created_at", "<", new Date(now.getTime() - days * 86_400_000))
    .executeTakeFirst();
  return Number(numDeletedRows);
}
