import { afterAll, beforeAll, expect, test } from "vitest";
import { sweepProviderEvents } from "@sharadox/payment-web-library/provider-event-sweep";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

test("forgets events handled more than 90 days ago", async () => {
  const event = (event_id: string, created_at: string) =>
    memory.database
      .insertInto("provider_event")
      .values({ provider_identifier: "stripe", event_id, created_at })
      .execute();
  await event("evt_old", "2026-10-01T00:00:00Z");
  await event("evt_recent", "2026-12-01T00:00:00Z");
  expect(await sweepProviderEvents(memory.database, { now: new Date("2027-01-05T00:00:00Z") })).toBe(1);
  expect(await sweepProviderEvents(memory.database, { now: new Date("2027-01-05T00:00:00Z"), days: 30 })).toBe(1);
  expect(await sweepProviderEvents(memory.database)).toBe(0);
  expect(await memory.database.selectFrom("provider_event").select("event_id").execute()).toEqual([]);
});
