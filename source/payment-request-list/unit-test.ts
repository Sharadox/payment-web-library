import { afterAll, beforeAll, expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { listPaymentRequests } from "@sharadox/payment-web-library/payment-request-list";
import { readPaymentRequest } from "@sharadox/payment-web-library/payment-request-read";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const ANA = "0190f0b8-0000-7000-8000-000000000001";
const RUI = "0190f0b8-0000-7000-8000-000000000002";
const request = (payerPartyId: string, dueDate: string) =>
  createPaymentRequest(
    memory.database,
    { payerPartyId, amount: createMoney(100, "EUR"), dueDate },
    TEST_PAYMENT_OPTIONS,
  );

test("lists requests soonest due first, by payer, by id and by state, a page at a time", async () => {
  const later = await request(ANA, "2027-02-01");
  const sooner = await request(ANA, "2027-01-01");
  const other = await request(RUI, "2027-01-15");
  await sendPaymentRequest(memory.database, { paymentRequestId: sooner.id }, TEST_PAYMENT_OPTIONS);
  const ids = (items: { id: string }[]) => items.map(({ id }) => id);
  expect(ids((await listPaymentRequests(memory.database, {}, TEST_PAYMENT_OPTIONS)).items)).toEqual([
    sooner.id,
    other.id,
    later.id,
  ]);
  expect(ids((await listPaymentRequests(memory.database, { payerPartyId: RUI }, TEST_PAYMENT_OPTIONS)).items)).toEqual([
    other.id,
  ]);
  expect(
    ids(
      (await listPaymentRequests(memory.database, { paymentRequestIds: [later.id, other.id] }, TEST_PAYMENT_OPTIONS))
        .items,
    ),
  ).toEqual([other.id, later.id]);
  expect(await listPaymentRequests(memory.database, { paymentRequestIds: [] }, TEST_PAYMENT_OPTIONS)).toEqual({
    items: [],
    nextCursor: null,
  });
  expect(ids((await listPaymentRequests(memory.database, { state: "overdue" }, TEST_PAYMENT_OPTIONS)).items)).toEqual([
    sooner.id,
  ]);
  const first = await listPaymentRequests(memory.database, { limit: 2 }, TEST_PAYMENT_OPTIONS);
  const second = await listPaymentRequests(
    memory.database,
    { limit: 2, cursor: first.nextCursor },
    TEST_PAYMENT_OPTIONS,
  );
  expect([ids(first.items), ids(second.items), second.nextCursor]).toEqual([[sooner.id, other.id], [later.id], null]);
});

test("reads one request, or nothing", async () => {
  const one = await request(ANA, "2027-03-01");
  expect(await readPaymentRequest(memory.database, { paymentRequestId: one.id }, TEST_PAYMENT_OPTIONS)).toEqual(one);
  expect(
    await readPaymentRequest(
      memory.database,
      { paymentRequestId: "0190f0b8-0000-7000-8000-00000000ffff" },
      TEST_PAYMENT_OPTIONS,
    ),
  ).toBeUndefined();
});
