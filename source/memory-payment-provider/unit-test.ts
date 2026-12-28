import { expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import {
  createMemoryPaymentProvider,
  MEMORY_SIGNATURE_HEADER,
} from "@sharadox/payment-web-library/memory-payment-provider";
import { isPaymentSignatureError } from "@sharadox/payment-web-library/payment-signature-error";

const NOW = new Date("2027-01-05T10:00:00Z");
const input = {
  checkoutId: "checkout-1",
  paymentRequestId: "request-1",
  description: "2027-0001",
  amount: createMoney(1_000, "EUR"),
  methods: ["multibanco", "card"] as const,
  locale: "pt",
  successUrl: "https://a.test/ok",
  cancelUrl: "https://a.test/no",
  branch: "development",
};

test("keeps checkouts, refunds and customers, and signs the events it makes", async () => {
  const provider = createMemoryPaymentProvider({ now: () => NOW, baseUrl: "https://pay.test" });
  const session = await provider.createCheckoutSession({ ...input, methods: [...input.methods] });
  expect(session).toEqual({
    id: expect.stringMatching(/^cs_memory_/),
    url: `https://pay.test/checkout/${session.id}`,
    expiresAt: new Date("2027-01-06T10:00:00Z"),
  });
  expect(provider.sessions[0]!.input.checkoutId).toBe("checkout-1");
  const processing = await provider.pay(session.id);
  expect(processing.event).toMatchObject({
    type: "checkout.session.completed",
    branch: "development",
    changes: [{ type: "payment-processing", checkoutId: "checkout-1" }],
  });
  const webhook = await provider.settle(session.id, true);
  const settled = await provider.readEvent(webhook.body, webhook.headers);
  expect(settled.changes).toEqual([
    {
      type: "payment-succeeded",
      checkoutId: "checkout-1",
      paymentIntentId: provider.sessions[0]!.paymentIntentId,
      amount: createMoney(1_000, "EUR"),
      method: "multibanco",
      receivedAt: NOW,
    },
  ]);
});

test("reads only what it signed, with its dates", async () => {
  const provider = createMemoryPaymentProvider({ now: () => NOW, secret: "one" });
  const session = await provider.createCheckoutSession({ ...input, methods: ["card"] });
  const paid = await provider.pay(session.id, "card");
  const read = await provider.readEvent(paid.body, paid.headers);
  expect(read).toEqual(paid.event);
  expect(read.changes[0]).toMatchObject({
    type: "payment-succeeded",
    method: "card",
    receivedAt: NOW,
    amount: createMoney(1_000, "EUR"),
  });
  const other = createMemoryPaymentProvider({ secret: "two" });
  for (const headers of [paid.headers, new Headers()]) {
    const error = await other.readEvent(paid.body, headers).catch((thrown: unknown) => thrown);
    expect(isPaymentSignatureError(error)).toBe(true);
  }
  expect(paid.headers.get(MEMORY_SIGNATURE_HEADER)).toMatch(/^[0-9a-f]{64}$/);
  const request = provider.request(paid);
  expect([request.method, request.url, await request.text()]).toEqual([
    "POST",
    "https://platform.memory.test/api/payment/webhook",
    paid.body,
  ]);
});

test("pays asynchronously, settles, fails, expires; refunds and disputes", async () => {
  const provider = createMemoryPaymentProvider({ refundState: "succeeded" });
  const session = await provider.createCheckoutSession({ ...input, methods: ["bank-transfer"], branch: undefined });
  await provider.pay(session.id);
  const settled = await provider.settle(session.id, true);
  expect(settled.event).toMatchObject({
    type: "checkout.session.async_payment_succeeded",
    changes: [{ type: "payment-succeeded", method: "bank-transfer" }],
  });
  expect(settled.event).not.toHaveProperty("branch");
  expect((await provider.settle(session.id, false)).event).toMatchObject({
    type: "checkout.session.async_payment_failed",
    changes: [{ type: "payment-failed" }],
  });
  expect((await provider.expire(session.id)).event).toMatchObject({
    type: "checkout.session.expired",
    changes: [{ type: "checkout-expired" }],
  });
  const paymentIntentId = provider.sessions[0]!.paymentIntentId!;
  const refund = await provider.createRefund({
    refundId: "refund-1",
    paymentIntentId,
    amount: createMoney(300, "EUR"),
    branch: "development",
  });
  expect(refund).toEqual({ id: expect.stringMatching(/^re_memory_/), state: "succeeded" });
  expect(provider.refunds).toEqual([
    { refundId: "refund-1", paymentIntentId, amount: createMoney(300, "EUR"), branch: "development", id: refund.id },
  ]);
  expect(
    (await provider.updateRefund({ stripeRefundId: refund.id, paymentIntentId, amount: 300 }, "failed")).event,
  ).toMatchObject({
    type: "refund.failed",
    branch: "development",
    changes: [{ type: "refund-updated", refundId: "refund-1", state: "failed" }],
  });
  const dashboard = await provider.updateRefund(
    { stripeRefundId: "re_elsewhere", paymentIntentId, amount: 100 },
    "succeeded",
  );
  expect(dashboard.event.type).toBe("refund.updated");
  expect(dashboard.event.changes[0]).not.toHaveProperty("refundId");
  expect((await provider.dispute(paymentIntentId, 1_000)).event.changes[0]).toMatchObject({
    type: "dispute-created",
    stripeDisputeId: expect.stringMatching(/^dp_memory_/),
  });
  expect((await provider.closeDispute("dp_x", "lost")).event.changes).toEqual([
    { type: "dispute-closed", stripeDisputeId: "dp_x", outcome: "lost" },
  ]);
  const customer = await provider.createCustomer({ partyId: "party-1", name: "Ana" });
  expect(provider.customers).toEqual([{ id: customer.id, partyId: "party-1", name: "Ana" }]);
  await expect(provider.pay("cs_none")).rejects.toThrow("No memory checkout session cs_none.");
  // An asynchronous success told before the payer paid still names a payment intent.
  const fresh = await provider.createCheckoutSession({ ...input, methods: ["multibanco"] });
  expect((await provider.settle(fresh.id, true)).event.changes[0]).toMatchObject({
    method: "multibanco",
    paymentIntentId: expect.stringMatching(/^pi_memory_/),
  });
});

test("uses the real clock unless told", async () => {
  const provider = createMemoryPaymentProvider();
  const session = await provider.createCheckoutSession({ ...input, methods: ["card"] });
  expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());
});
