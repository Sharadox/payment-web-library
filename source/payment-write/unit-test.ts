import { sql } from "kysely";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { checkBasisPoints, checkDay, checkMoney, checkText, settle } from "@sharadox/payment-web-library/payment-write";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

test("checks values", () => {
  expect(checkMoney(createMoney(1, "EUR"), { currency: "EUR" })).toBe(1);
  expect(() => checkMoney({ amount: 1.5, currency: "EUR" }, { currency: "EUR" })).toThrow(
    expect.objectContaining({ reason: "amount-invalid" }),
  );
  expect(checkDay("2028-02-29")).toBe("2028-02-29");
  expect(() => checkDay("2027-02-29")).toThrow(expect.objectContaining({ reason: "date-invalid" }));
  expect(() => checkDay("someday")).toThrow(expect.objectContaining({ reason: "date-invalid" }));
  expect(checkBasisPoints(10_000)).toBe(10_000);
  expect(() => checkBasisPoints(0.5)).toThrow(expect.objectContaining({ reason: "basis-points-invalid" }));
  expect(checkText(" a ", 1, "reason-invalid")).toBe("a");
  expect(() => checkText("ab", 1, "reason-invalid")).toThrow(expect.objectContaining({ reason: "reason-invalid" }));
});

test("settle passes on what isn't a payment check, and leaves the transaction usable", async () => {
  await memory.database.transaction().execute(async (transaction) => {
    await expect(settle(transaction, () => Promise.reject("not an error"))).rejects.toBe("not an error");
    await transaction
      .insertInto("provider_event")
      .values({ provider_identifier: "stripe", event_id: "evt_1" })
      .execute();
    await expect(
      settle(transaction, () =>
        transaction.insertInto("provider_event").values({ provider_identifier: "stripe", event_id: "evt_1" }).execute(),
      ),
    ).rejects.toThrow("provider_event_key");
    await expect(
      settle(transaction, () =>
        transaction.insertInto("provider_event").values({ provider_identifier: "Stripe", event_id: "evt_2" }).execute(),
      ),
    ).rejects.toThrow("provider_event_provider_identifier_check");
    const { rows } = await sql<{ count: number }>`select count(*)::int as count from provider_event`.execute(
      transaction,
    );
    expect(rows[0]!.count).toBe(1);
  });
});
