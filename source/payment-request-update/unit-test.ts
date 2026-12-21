import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { cancelPaymentRequest } from "@sharadox/payment-web-library/payment-request-cancel";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { updatePaymentRequest } from "@sharadox/payment-web-library/payment-request-update";
import { recordPayment } from "@sharadox/payment-web-library/payment-record";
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
const fixed = (cents: number) =>
  createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(cents), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );

test("changes the amount, the kind and the due date, telling the application", async () => {
  const onEvent = vi.fn(async () => {});
  const options = { ...TEST_PAYMENT_OPTIONS, onEvent };
  const request = await fixed(5_000);
  const percentage = await updatePaymentRequest(
    memory.database,
    {
      paymentRequestId: request.id,
      percentage: { basisPoints: 2500, baseAmount: euros(10_000) },
      dueDate: "2027-02-01",
    },
    options,
  );
  expect(percentage).toMatchObject({
    amount: euros(2_500),
    kind: { type: "percentage", basisPoints: 2500, baseAmount: euros(10_000) },
    dueDate: "2027-02-01",
  });
  const again = await updatePaymentRequest(
    memory.database,
    { paymentRequestId: request.id, percentage: { basisPoints: 5000, baseAmount: euros(10_000) } },
    options,
  );
  expect(again.kind).toEqual({ type: "percentage", basisPoints: 5000, baseAmount: euros(10_000) });
  const back = await updatePaymentRequest(
    memory.database,
    { paymentRequestId: request.id, amount: euros(4_000) },
    options,
  );
  expect([back.kind, back.amount, back.dueDate]).toEqual([{ type: "fixed" }, euros(4_000), "2027-02-01"]);
  const fixedAgain = await updatePaymentRequest(
    memory.database,
    { paymentRequestId: request.id, amount: euros(4_100) },
    options,
  );
  expect(fixedAgain.amount).toEqual(euros(4_100));
  const untouched = await updatePaymentRequest(memory.database, { paymentRequestId: request.id }, options);
  expect(untouched.amount).toEqual(euros(4_100));
  expect(onEvent).toHaveBeenCalledWith(
    { name: "payment-request-updated", paymentRequestId: request.id },
    expect.anything(),
  );
});

test("never below what it holds; lowering it to what it holds pays it, raising it reopens it", async () => {
  const onEvent = vi.fn(async () => {});
  const options = { ...TEST_PAYMENT_OPTIONS, onEvent };
  const request = await fixed(5_000);
  await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(3_000),
      method: "cash",
      reference: "Receipt 1",
      paymentRequestIds: [request.id],
    },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(
    updatePaymentRequest(memory.database, { paymentRequestId: request.id, amount: euros(2_999) }, options),
  ).rejects.toMatchObject({ reason: "amount-below-paid" });
  const paid = await updatePaymentRequest(
    memory.database,
    { paymentRequestId: request.id, amount: euros(3_000) },
    options,
  );
  expect(paid.state).toBe("paid");
  expect(onEvent).toHaveBeenCalledWith(
    { name: "payment-request-paid", paymentRequestId: request.id },
    expect.anything(),
  );
  const reopened = await updatePaymentRequest(
    memory.database,
    { paymentRequestId: request.id, amount: euros(3_500) },
    options,
  );
  expect(reopened).toMatchObject({ state: "partly-paid", owed: euros(500) });
  expect(onEvent).toHaveBeenCalledWith(
    { name: "payment-request-reopened", paymentRequestId: request.id },
    expect.anything(),
  );
});

test.each([
  ["a day that isn't", { dueDate: "2027-13-01" }, "date-invalid"],
  ["a percentage of nothing", { percentage: { basisPoints: 0, baseAmount: euros(100) } }, "basis-points-invalid"],
  ["a base in pounds", { percentage: { basisPoints: 10, baseAmount: createMoney(100, "GBP") } }, "amount-invalid"],
  ["nothing", { amount: euros(0) }, "amount-invalid"],
] as const)("refuses %s", async (_, input, reason) => {
  const request = await fixed(100);
  await expect(
    updatePaymentRequest(memory.database, { paymentRequestId: request.id, ...input }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({ reason });
});

test("refuses a request that is canceled or missing", async () => {
  const request = await fixed(100);
  await cancelPaymentRequest(memory.database, { paymentRequestId: request.id, reason: "Wrong." }, TEST_PAYMENT_OPTIONS);
  await expect(
    updatePaymentRequest(memory.database, { paymentRequestId: request.id, amount: euros(200) }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({ reason: "payment-request-canceled" });
  await expect(
    updatePaymentRequest(
      memory.database,
      { paymentRequestId: "0190f0b8-0000-7000-8000-00000000ffff", amount: euros(200) },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "payment-request-missing" });
});
