import { afterAll, beforeAll, expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { listPayments } from "@sharadox/payment-web-library/payment-list";
import { readPayment } from "@sharadox/payment-web-library/payment-read";
import { recordPayment } from "@sharadox/payment-web-library/payment-record";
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
const euros = (cents: number) => createMoney(cents, "EUR");

test("lists payments the latest first, by payer or by request, and reads one", async () => {
  const request = await createPaymentRequest(
    memory.database,
    { payerPartyId: ANA, amount: euros(1_000), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );
  const record = (payerPartyId: string, day: string, paymentRequestIds?: string[]) =>
    recordPayment(
      memory.database,
      {
        payerPartyId,
        amount: euros(100),
        method: "cash",
        reference: "Receipt",
        receivedAt: new Date(`${day}T10:00:00Z`),
        ...(paymentRequestIds && { paymentRequestIds }),
      },
      TEST_PAYMENT_OPTIONS,
    );
  const older = await record(ANA, "2027-01-01", [request.id]);
  const newer = await record(ANA, "2027-01-03");
  const other = await record(RUI, "2027-01-02");
  const ids = (items: { id: string }[]) => items.map(({ id }) => id);
  expect(ids((await listPayments(memory.database, {}, TEST_PAYMENT_OPTIONS)).items)).toEqual([
    newer.id,
    other.id,
    older.id,
  ]);
  expect(ids((await listPayments(memory.database, { payerPartyId: ANA }, TEST_PAYMENT_OPTIONS)).items)).toEqual([
    newer.id,
    older.id,
  ]);
  expect(
    ids((await listPayments(memory.database, { paymentRequestId: request.id }, TEST_PAYMENT_OPTIONS)).items),
  ).toEqual([older.id]);
  expect(
    await listPayments(memory.database, { payerPartyId: "0190f0b8-0000-7000-8000-000000000009" }, TEST_PAYMENT_OPTIONS),
  ).toEqual({
    items: [],
    nextCursor: null,
  });
  expect(await readPayment(memory.database, { paymentId: older.id }, TEST_PAYMENT_OPTIONS)).toEqual(older);
  expect(
    await readPayment(memory.database, { paymentId: "0190f0b8-0000-7000-8000-00000000ffff" }, TEST_PAYMENT_OPTIONS),
  ).toBeUndefined();
});
