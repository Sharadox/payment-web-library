import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { cancelPaymentRequest } from "@sharadox/payment-web-library/payment-request-cancel";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { readPaymentRequest } from "@sharadox/payment-web-library/payment-request-read";
import { recordPayment } from "@sharadox/payment-web-library/payment-record";
import type { PaymentEvent } from "@sharadox/payment-web-library/payment/type";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const euros = (cents: number) => createMoney(cents, "EUR");
const request = (cents: number) =>
  createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(cents), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );

test("records cash on requests in order, each filled to what it owes, the rest unallocated", async () => {
  const onEvent = vi.fn<(event: PaymentEvent) => Promise<void>>(async () => {});
  const [deposit, remaining] = [await request(5_000), await request(5_000)];
  const payment = await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(12_000),
      method: "cash",
      reference: " Receipt 12 ",
      receivedAt: new Date("2027-01-04T15:00:00Z"),
      paymentRequestIds: [deposit.id, remaining.id],
    },
    { ...TEST_PAYMENT_OPTIONS, onEvent },
  );
  expect(payment).toMatchObject({
    payerPartyId: PAYER,
    amount: euros(12_000),
    receivedAt: new Date("2027-01-04T15:00:00Z"),
    method: "cash",
    source: { type: "manual", reference: "Receipt 12" },
    allocations: [
      { paymentRequestId: deposit.id, amount: euros(5_000), refunded: euros(0) },
      { paymentRequestId: remaining.id, amount: euros(5_000), refunded: euros(0) },
    ],
    refunded: euros(0),
    unallocated: euros(2_000),
    refunds: [],
    disputes: [],
  });
  expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
    { name: "payment-recorded", paymentId: payment.id },
    { name: "payment-request-paid", paymentRequestId: deposit.id },
    { name: "payment-request-paid", paymentRequestId: remaining.id },
  ]);
  expect(
    await readPaymentRequest(memory.database, { paymentRequestId: deposit.id }, TEST_PAYMENT_OPTIONS),
  ).toMatchObject({
    state: "paid",
    paid: euros(5_000),
    owed: euros(0),
  });
});

test("records given amounts, skips canceled requests in order, and records a credit used without a request", async () => {
  const [one, canceled, two] = [await request(1_000), await request(1_000), await request(1_000)];
  await cancelPaymentRequest(
    memory.database,
    { paymentRequestId: canceled.id, reason: "Wrong." },
    TEST_PAYMENT_OPTIONS,
  );
  const given = await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(700),
      method: "bank-transfer",
      reference: "Transfer PT50…",
      allocations: [{ paymentRequestId: one.id, amount: euros(300) }],
    },
    TEST_PAYMENT_OPTIONS,
  );
  expect([given.allocations.map(({ amount }) => amount), given.unallocated, given.receivedAt]).toEqual([
    [euros(300)],
    euros(400),
    new Date("2027-01-05T10:00:00Z"),
  ]);
  const ordered = await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(1_500),
      method: "card",
      reference: "Terminal",
      paymentRequestIds: [canceled.id, one.id, two.id],
    },
    TEST_PAYMENT_OPTIONS,
  );
  expect(ordered.allocations.map(({ paymentRequestId, amount }) => [paymentRequestId, amount])).toEqual([
    [one.id, euros(700)],
    [two.id, euros(800)],
  ]);
  const credit = await recordPayment(
    memory.database,
    { payerPartyId: PAYER, amount: euros(2_000), method: "credit", reference: "Payout 3" },
    TEST_PAYMENT_OPTIONS,
  );
  expect([credit.method, credit.allocations, credit.unallocated]).toEqual(["credit", [], euros(2_000)]);
  for (const method of ["mb-way", "multibanco"] as const) {
    const recorded = await recordPayment(
      memory.database,
      { payerPartyId: PAYER, amount: euros(1), method, reference: "Elsewhere" },
      TEST_PAYMENT_OPTIONS,
    );
    expect(recorded.method).toBe(method);
  }
});

test("refuses what doesn't fit", async () => {
  const one = await request(1_000);
  const canceled = await request(1_000);
  await cancelPaymentRequest(
    memory.database,
    { paymentRequestId: canceled.id, reason: "Wrong." },
    TEST_PAYMENT_OPTIONS,
  );
  const base = { payerPartyId: PAYER, amount: euros(1_000), method: "cash" as const, reference: "Receipt" };
  const refused = (input: Partial<Parameters<typeof recordPayment>[1]>) =>
    recordPayment(memory.database, { ...base, ...input } as Parameters<typeof recordPayment>[1], TEST_PAYMENT_OPTIONS);
  await expect(refused({ amount: euros(0) })).rejects.toMatchObject({ reason: "amount-invalid" });
  await expect(refused({ method: "cheque" as "cash" })).rejects.toMatchObject({ reason: "method-invalid" });
  await expect(refused({ reference: "" })).rejects.toMatchObject({ reason: "reference-invalid" });
  await expect(refused({ receivedAt: new Date("2027-01-06T00:00:00Z") })).rejects.toMatchObject({
    reason: "date-invalid",
  });
  await expect(refused({ receivedAt: new Date("never") })).rejects.toMatchObject({ reason: "date-invalid" });
  await expect(refused({ allocations: [{ paymentRequestId: one.id, amount: euros(1_001) }] })).rejects.toMatchObject({
    reason: "allocation-too-large",
  });
  await expect(
    refused({ amount: euros(5_000), allocations: [{ paymentRequestId: one.id, amount: euros(1_001) }] }),
  ).rejects.toMatchObject({ reason: "allocation-too-large" });
  await expect(refused({ paymentRequestIds: [one.id, one.id] })).rejects.toMatchObject({
    reason: "allocation-too-large",
  });
  await expect(refused({ paymentRequestIds: ["0190f0b8-0000-7000-8000-00000000ffff"] })).rejects.toMatchObject({
    reason: "payment-request-missing",
  });
  await expect(refused({ allocations: [{ paymentRequestId: canceled.id, amount: euros(10) }] })).rejects.toMatchObject({
    reason: "payment-request-canceled",
  });
  await expect(refused({ allocations: [{ paymentRequestId: one.id, amount: euros(0) }] })).rejects.toMatchObject({
    reason: "amount-invalid",
  });
});

test("uses the real clock unless told, and places nothing on no requests", async () => {
  const payment = await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(100),
      method: "cash",
      reference: "Receipt",
      receivedAt: new Date("2026-12-01T10:00:00Z"),
      paymentRequestIds: [],
    },
    { currency: "EUR", timeZone: "Europe/Lisbon" },
  );
  expect([payment.allocations, payment.unallocated]).toEqual([[], euros(100)]);
});
