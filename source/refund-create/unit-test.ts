import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createCheckout } from "@sharadox/payment-web-library/checkout-create";
import { createMemoryPaymentProvider } from "@sharadox/payment-web-library/memory-payment-provider";
import { listPayments } from "@sharadox/payment-web-library/payment-list";
import { readPayment } from "@sharadox/payment-web-library/payment-read";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { readPaymentRequest } from "@sharadox/payment-web-library/payment-request-read";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import { recordPayment } from "@sharadox/payment-web-library/payment-record";
import { handleProviderEvent } from "@sharadox/payment-web-library/provider-event-handle";
import { refundPayment } from "@sharadox/payment-web-library/refund-create";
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

test("a refund of cash is given back first from what is unallocated, then from the latest request, which stays paid", async () => {
  const onEvent = vi.fn<(event: PaymentEvent) => Promise<void>>(async () => {});
  const [first, second] = [await request(5_000), await request(5_000)];
  const payment = await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(11_000),
      method: "cash",
      reference: "Receipt",
      paymentRequestIds: [first.id, second.id],
    },
    TEST_PAYMENT_OPTIONS,
  );
  const refund = await refundPayment(
    memory.database,
    { paymentId: payment.id, amount: euros(3_000), reason: " Two cushions fewer. " },
    { ...TEST_PAYMENT_OPTIONS, onEvent },
  );
  expect(refund).toMatchObject({
    paymentId: payment.id,
    amount: euros(3_000),
    reason: "Two cushions fewer.",
    state: "succeeded",
    stripeRefundId: null,
  });
  expect(onEvent.mock.calls.map(([event]) => event!.name)).toEqual(["refund-created", "refund-succeeded"]);
  const read = await readPayment(memory.database, { paymentId: payment.id }, TEST_PAYMENT_OPTIONS);
  expect([read!.refunded, read!.unallocated, read!.allocations.map(({ refunded }) => refunded)]).toEqual([
    euros(3_000),
    euros(0),
    [euros(0), euros(2_000)],
  ]);
  expect(
    await readPaymentRequest(memory.database, { paymentRequestId: second.id }, TEST_PAYMENT_OPTIONS),
  ).toMatchObject({
    // A refund never reopens a request: it stays paid, showing what was given back.
    state: "paid",
    paid: euros(5_000),
    refunded: euros(2_000),
    owed: euros(0),
  });
  // What is left to give back: €80.00.
  await expect(
    refundPayment(
      memory.database,
      { paymentId: payment.id, amount: euros(8_001), reason: "Too much." },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "refund-too-large" });
  await refundPayment(
    memory.database,
    { paymentId: payment.id, amount: euros(8_000), reason: "Everything." },
    TEST_PAYMENT_OPTIONS,
  );
  expect(await readPaymentRequest(memory.database, { paymentRequestId: first.id }, TEST_PAYMENT_OPTIONS)).toMatchObject(
    {
      state: "paid",
      refunded: euros(5_000),
      owed: euros(0),
    },
  );
});

test("a refund through the provider answering at once takes its state", async () => {
  const provider = createMemoryPaymentProvider({ refundState: "succeeded", now: TEST_PAYMENT_OPTIONS.now });
  const options = {
    ...TEST_PAYMENT_OPTIONS,
    provider,
    readPayer: async (_: unknown, partyId: string) => ({ partyId, kind: "consumer" as const, name: "Ana" }),
  };
  const asked = await sendPaymentRequest(memory.database, { paymentRequestId: (await request(1_000)).id }, options);
  const { checkout } = await createCheckout(
    memory.database,
    { paymentRequestId: asked.id, locale: "pt", successUrl: "https://a.test/ok", cancelUrl: "https://a.test/no" },
    options,
  );
  const paid = await provider.pay(checkout.stripeCheckoutSessionId);
  await handleProviderEvent(memory.database, paid.event, options);
  const [payment] = (await listPayments(memory.database, { paymentRequestId: asked.id }, options)).items;
  const refund = await refundPayment(
    memory.database,
    { paymentId: payment!.id, amount: euros(1_000), reason: "Canceled." },
    options,
  );
  expect(refund.state).toBe("succeeded");
  await expect(
    refundPayment(
      memory.database,
      { paymentId: payment!.id, amount: euros(1), reason: "Again." },
      { ...options, provider: undefined },
    ),
  ).rejects.toMatchObject({ reason: "provider-missing" });
});

test("refuses what can't be refunded", async () => {
  await expect(
    refundPayment(
      memory.database,
      { paymentId: "0190f0b8-0000-7000-8000-00000000ffff", amount: euros(1), reason: "No." },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "payment-missing" });
  await expect(
    refundPayment(
      memory.database,
      { paymentId: "0190f0b8-0000-7000-8000-00000000ffff", amount: euros(0), reason: "No." },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "amount-invalid" });
  await expect(
    refundPayment(
      memory.database,
      { paymentId: "0190f0b8-0000-7000-8000-00000000ffff", amount: euros(1), reason: "" },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "reason-invalid" });
});
