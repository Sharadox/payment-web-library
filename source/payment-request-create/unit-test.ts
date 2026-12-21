import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const STEP = "0190f0b8-0000-7000-8000-000000000002";
const euros = (cents: number) => createMoney(cents, "EUR");

test("creates a fixed request as a draft, numbered in the company's year, and tells the application", async () => {
  const onEvent = vi.fn(async () => {});
  const request = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(5_000), dueDate: "2027-01-12" },
    { ...TEST_PAYMENT_OPTIONS, onEvent },
  );
  expect(request).toMatchObject({
    payerPartyId: PAYER,
    number: "2027-0001",
    amount: euros(5_000),
    dueDate: "2027-01-12",
    kind: { type: "fixed" },
    scheduleStepId: null,
    gates: [],
    state: "draft",
    paid: euros(0),
    owed: euros(5_000),
    inProgress: false,
    fileId: null,
    sentAt: null,
    canceledAt: null,
    canceledReason: null,
  });
  expect(onEvent).toHaveBeenCalledWith(
    { name: "payment-request-created", paymentRequestId: request.id },
    expect.anything(),
  );
  const second = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(100), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );
  expect(second.number).toBe("2027-0002");
  // On the last evening of 2026 in Lisbon, the number is 2026's.
  const lastEvening = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(100), dueDate: "2027-01-12" },
    { ...TEST_PAYMENT_OPTIONS, now: () => new Date("2026-12-31T23:30:00Z") },
  );
  expect(lastEvening.number).toBe("2026-0001");
});

test("creates a percentage request of a total, frozen, with its step and gates", async () => {
  const request = await createPaymentRequest(
    memory.database,
    {
      payerPartyId: PAYER,
      percentage: { basisPoints: 3000, baseAmount: euros(88_531) },
      dueDate: "2027-01-12",
      number: "PR/2027.7",
      scheduleStepId: STEP,
      gates: ["start", "delivery", "start"],
    },
    TEST_PAYMENT_OPTIONS,
  );
  expect(request).toMatchObject({
    number: "PR/2027.7",
    amount: euros(26_559),
    kind: { type: "percentage", basisPoints: 3000, baseAmount: euros(88_531) },
    scheduleStepId: STEP,
    gates: ["start", "delivery"],
  });
  const shared = await createPaymentRequest(
    memory.database,
    {
      payerPartyId: PAYER,
      percentage: { basisPoints: 5000, baseAmount: euros(101) },
      amount: euros(51),
      dueDate: "2027-01-12",
    },
    { ...TEST_PAYMENT_OPTIONS, createNumber: async () => "custom-1" },
  );
  expect([shared.number, shared.amount]).toEqual(["custom-1", euros(51)]);
});

test.each([
  ["no amount", { dueDate: "2027-01-12" }, "amount-invalid"],
  ["nothing", { amount: euros(0), dueDate: "2027-01-12" }, "amount-invalid"],
  ["pounds", { amount: createMoney(100, "GBP"), dueDate: "2027-01-12" }, "amount-invalid"],
  ["a day that isn't", { amount: euros(100), dueDate: "2027-02-30" }, "date-invalid"],
  ["a date that isn't a day", { amount: euros(100), dueDate: "12/01/2027" }, "date-invalid"],
  [
    "a percentage over 100%",
    { percentage: { basisPoints: 10_001, baseAmount: euros(100) }, dueDate: "2027-01-12" },
    "basis-points-invalid",
  ],
  [
    "a base of nothing",
    { percentage: { basisPoints: 100, baseAmount: euros(0) }, dueDate: "2027-01-12" },
    "amount-invalid",
  ],
  ["a number with spaces", { amount: euros(100), dueDate: "2027-01-12", number: "PR 1" }, "number-invalid"],
] as const)("refuses %s", async (_, input, reason) => {
  await expect(
    createPaymentRequest(memory.database, { payerPartyId: PAYER, ...input }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({ reason });
});

test("refuses a number taken, or made wrongly by the application", async () => {
  await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(100), dueDate: "2027-01-12", number: "TAKEN-1" },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(
    createPaymentRequest(
      memory.database,
      { payerPartyId: PAYER, amount: euros(100), dueDate: "2027-01-12", number: "taken-1" },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "number-taken" });
  await expect(
    createPaymentRequest(
      memory.database,
      { payerPartyId: PAYER, amount: euros(100), dueDate: "2027-01-12" },
      { ...TEST_PAYMENT_OPTIONS, createNumber: async () => "" },
    ),
  ).rejects.toMatchObject({ reason: "number-invalid" });
});

test("passes on what isn't a refusal", async () => {
  await expect(
    createPaymentRequest(
      memory.database,
      { payerPartyId: "not-a-uuid", amount: euros(100), dueDate: "2027-01-12" },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toThrow("invalid input syntax for type uuid");
});

test("uses the real clock unless told", async () => {
  const request = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(100), dueDate: "2027-01-12" },
    { currency: "EUR", timeZone: "Europe/Lisbon" },
  );
  expect(request.number).toMatch(/^\d{4}-\d{4}$/);
});
