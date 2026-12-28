import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { allocatePaymentToRequests } from "@sharadox/payment-web-library/payment-allocate";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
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

test("places what a payment has left on requests, adding to what it already placed", async () => {
  const onEvent = vi.fn<(event: PaymentEvent) => Promise<void>>(async () => {});
  const request = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(1_000), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );
  const payment = await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(1_500),
      method: "cash",
      reference: "Receipt",
      allocations: [{ paymentRequestId: request.id, amount: euros(400) }],
    },
    TEST_PAYMENT_OPTIONS,
  );
  const placed = await allocatePaymentToRequests(
    memory.database,
    { paymentId: payment.id, paymentRequestIds: [request.id] },
    { ...TEST_PAYMENT_OPTIONS, onEvent },
  );
  expect([placed.allocations.map(({ amount }) => amount), placed.unallocated]).toEqual([[euros(1_000)], euros(500)]);
  expect(onEvent.mock.calls.map(([event]) => event)).toEqual([
    { name: "payment-request-paid", paymentRequestId: request.id },
    { name: "payment-allocated", paymentId: payment.id },
  ]);
  const other = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(1_000), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(
    allocatePaymentToRequests(
      memory.database,
      { paymentId: payment.id, allocations: [{ paymentRequestId: other.id, amount: euros(501) }] },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "allocation-too-large" });
  await allocatePaymentToRequests(
    memory.database,
    { paymentId: payment.id, allocations: [{ paymentRequestId: other.id, amount: euros(500) }] },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(
    allocatePaymentToRequests(
      memory.database,
      { paymentId: payment.id, paymentRequestIds: [other.id] },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "allocation-too-large" });
  await expect(
    allocatePaymentToRequests(
      memory.database,
      { paymentId: "0190f0b8-0000-7000-8000-00000000ffff", paymentRequestIds: [other.id] },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "payment-missing" });
});
