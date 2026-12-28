import { afterAll, beforeAll, expect, test } from "vitest";
import { createMemoryPaymentProvider } from "@sharadox/payment-web-library/memory-payment-provider";
import { createPaymentOperations } from "@sharadox/payment-web-library/payment-operation";
import { handleProviderEvent } from "@sharadox/payment-web-library/provider-event-handle";
import { TEST_PAYMENT_OPTIONS, TEST_PAYMENT_SCHEDULE } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { PaymentOperation } from "@sharadox/payment-web-library/payment-operation/type";
import type { PaymentOptions } from "@sharadox/payment-web-library/payment/type";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const provider = createMemoryPaymentProvider({ now: TEST_PAYMENT_OPTIONS.now });
const options: PaymentOptions = {
  ...TEST_PAYMENT_OPTIONS,
  provider,
  readPayer: async (_, partyId) => ({ partyId, kind: "consumer", name: "Ana" }),
};
const operations = createPaymentOperations(options);
const euros = (amount: number) => ({ amount, currency: "EUR" });

/** Calls an operation as an API would: the JSON body parsed by its input, the answer checked by its output. */
async function call(name: keyof typeof operations, body: unknown) {
  const operation = operations[name] as unknown as PaymentOperation;
  const answer = await operation.run(memory.database, operation.input.parse(JSON.parse(JSON.stringify(body))));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each answer has its own shape
  return operation.output.parse(answer) as any;
}

test("declares every operation once, named after its key, with its way and words", () => {
  expect(Object.keys(operations)).toEqual([
    "payment-request-list",
    "payment-request-read",
    "payment-request-create",
    "payment-request-schedule",
    "payment-request-update",
    "payment-request-send",
    "payment-request-cancel",
    "payment-request-checkout-create",
    "payment-request-checkout-list",
    "payment-list",
    "payment-read",
    "payment-record",
    "payment-allocate",
    "payment-refund",
  ]);
  for (const [key, operation] of Object.entries(operations)) {
    expect(operation.name).toBe(key);
    expect(["create", "read", "write", "delete"]).toContain(operation.way);
    expect(operation.description.length).toBeGreaterThan(10);
  }
});

test("an agent schedules, sends, pays, records, places and refunds through the operations", async () => {
  const { items } = await call("payment-request-schedule", {
    payerPartyId: PAYER,
    total: euros(88_531),
    steps: TEST_PAYMENT_SCHEDULE,
    dueDate: "2027-03-01",
    dueDates: { deposit: "2027-01-08" },
  });
  const [deposit, remaining] = items;
  expect([deposit.amount, remaining.amount]).toEqual([euros(44_266), euros(44_265)]);
  const sent = await call("payment-request-send", { paymentRequestId: deposit.id });
  expect(sent.state).toBe("sent");
  const created = await call("payment-request-checkout-create", {
    paymentRequestId: deposit.id,
    locale: "pt",
    successUrl: "https://platform.test/pt/payment-request/1?paid",
    cancelUrl: "https://platform.test/pt/payment-request/1",
  });
  expect(created.methods).toEqual(["card"]);
  const paid = await provider.pay(created.checkout.stripeCheckoutSessionId);
  await handleProviderEvent(memory.database, paid.event, options);
  expect((await call("payment-request-read", { paymentRequestId: deposit.id })).state).toBe("paid");
  expect((await call("payment-request-checkout-list", { paymentRequestId: deposit.id })).items[0].state).toBe("paid");
  const extra = await call("payment-request-create", {
    payerPartyId: PAYER,
    dueDate: "2027-02-01",
    amount: euros(5_000),
    gates: ["delivery"],
  });
  const updated = await call("payment-request-update", {
    paymentRequestId: extra.id,
    percentage: { basisPoints: 1000, baseAmount: euros(10_000) },
  });
  expect(updated.amount).toEqual(euros(1_000));
  const cash = await call("payment-record", {
    payerPartyId: PAYER,
    amount: euros(50_000),
    method: "cash",
    reference: "Receipt 7",
    receivedAt: "2027-01-05T09:00:00+00:00",
    paymentRequestIds: [remaining.id],
  });
  expect(cash.unallocated).toEqual(euros(5_735));
  const placed = await call("payment-allocate", {
    paymentId: cash.id,
    allocations: [{ paymentRequestId: extra.id, amount: euros(1_000) }],
  });
  expect(placed.unallocated).toEqual(euros(4_735));
  const refund = await call("payment-refund", { paymentId: cash.id, amount: euros(4_735), reason: "Overpaid." });
  expect(refund.state).toBe("succeeded");
  expect((await call("payment-read", { paymentId: cash.id })).refunded).toEqual(euros(4_735));
  expect(await call("payment-request-read", { paymentRequestId: extra.id })).toMatchObject({ refunded: euros(0) });
  expect((await call("payment-list", { payerPartyId: PAYER })).items).toHaveLength(2);
  expect((await call("payment-request-list", { payerPartyId: PAYER, state: "paid" })).items).toHaveLength(3);
  const other = await call("payment-request-create", {
    payerPartyId: PAYER,
    dueDate: "2027-02-01",
    amount: euros(100),
  });
  expect((await call("payment-request-cancel", { paymentRequestId: other.id, reason: "Not needed." })).state).toBe(
    "canceled",
  );
});

test("refuses as an API would", async () => {
  const missing = "0190f0b8-0000-7000-8000-00000000ffff";
  await expect(call("payment-request-read", { paymentRequestId: missing })).rejects.toMatchObject({
    reason: "payment-request-missing",
  });
  await expect(call("payment-read", { paymentId: missing })).rejects.toMatchObject({ reason: "payment-missing" });
  await expect(call("payment-allocate", { paymentId: missing })).rejects.toMatchObject({
    reason: "payment-request-missing",
  });
  await expect(
    call("payment-record", {
      payerPartyId: PAYER,
      amount: euros(1),
      method: "cash",
      reference: "Both",
      paymentRequestIds: [missing],
      allocations: [{ paymentRequestId: missing, amount: euros(1) }],
    }),
  ).rejects.toMatchObject({ reason: "allocation-too-large" });
  expect(
    (await call("payment-record", { payerPartyId: PAYER, amount: euros(1), method: "credit", reference: "Payout 1" }))
      .unallocated,
  ).toEqual(euros(1));
  expect(() =>
    operations["payment-request-checkout-create"].input.parse({
      paymentRequestId: missing,
      locale: "pt",
      successUrl: "javascript:alert(1)",
      cancelUrl: "https://a.test",
    }),
  ).toThrow();
  expect(() => operations["payment-list"].input.parse({ cursor: "not a cursor" })).toThrow();
});
