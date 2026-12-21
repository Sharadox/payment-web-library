import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createCheckout } from "@sharadox/payment-web-library/checkout-create";
import { readCheckouts } from "@sharadox/payment-web-library/checkout-query";
import { createMemoryPaymentProvider } from "@sharadox/payment-web-library/memory-payment-provider";
import { readPayment } from "@sharadox/payment-web-library/payment-read";
import { listPayments } from "@sharadox/payment-web-library/payment-list";
import { cancelPaymentRequest } from "@sharadox/payment-web-library/payment-request-cancel";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { readPaymentRequest } from "@sharadox/payment-web-library/payment-request-read";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import {
  handleProviderEvent,
  PROVIDER_REFUND_REASON,
  ProviderEventEarlyError,
} from "@sharadox/payment-web-library/provider-event-handle";
import { refundPayment } from "@sharadox/payment-web-library/refund-create";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { MemoryWebhook } from "@sharadox/payment-web-library/memory-payment-provider/type";
import type { PaymentEvent, PaymentOptions } from "@sharadox/payment-web-library/payment/type";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const euros = (cents: number) => createMoney(cents, "EUR");
const provider = createMemoryPaymentProvider({ now: TEST_PAYMENT_OPTIONS.now });
const events: PaymentEvent[] = [];
const options: PaymentOptions = {
  ...TEST_PAYMENT_OPTIONS,
  provider,
  branch: "development",
  methods: () => ["card", "mb-way", "multibanco", "bank-transfer"],
  readPayer: async (_, partyId) => ({ partyId, kind: "consumer", name: "Ana Silva" }),
  onEvent: async (event) => {
    events.push(event);
  },
};
const page = {
  locale: "en",
  successUrl: "https://platform.test/en/payment-request/1",
  cancelUrl: "https://platform.test/en",
};

/** A sent request of `cents` and a checkout for it. */
async function checkout(cents: number) {
  const created = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(cents), dueDate: "2027-01-12" },
    options,
  );
  const request = await sendPaymentRequest(memory.database, { paymentRequestId: created.id }, options);
  const made = await createCheckout(memory.database, { paymentRequestId: request.id, ...page }, options);
  return { request, checkout: made.checkout, sessionId: made.checkout.stripeCheckoutSessionId };
}

const handle = async (webhook: MemoryWebhook) =>
  handleProviderEvent(memory.database, await provider.readEvent(webhook.body, webhook.headers), options);
const request = (id: string) => readPaymentRequest(memory.database, { paymentRequestId: id }, options);
const names = () => events.splice(0).map(({ name }) => name);

test("a card payment is recorded once on its request, which is paid", async () => {
  const { request: asked, checkout: made, sessionId } = await checkout(44_266);
  names();
  const paid = await provider.pay(sessionId, "card");
  expect(await handle(paid)).toBe("handled");
  expect(names()).toEqual(["checkout-completed", "payment-recorded", "payment-request-paid"]);
  expect(await request(asked.id)).toMatchObject({ state: "paid", owed: euros(0), inProgress: false });
  const [payment] = (await listPayments(memory.database, { paymentRequestId: asked.id }, options)).items;
  expect(payment).toMatchObject({
    amount: euros(44_266),
    method: "card",
    receivedAt: new Date("2027-01-05T10:00:00Z"),
    source: { type: "stripe", paymentIntentId: expect.stringMatching(/^pi_memory_/), checkoutSessionId: sessionId },
    unallocated: euros(0),
  });
  expect((await readCheckouts(memory.database, { checkoutIds: [made.id] }, "EUR"))[0]!.state).toBe("paid");
  // A replay changes nothing.
  expect(await handle(paid)).toBe("duplicate");
  // The same payment told again by another event (payment_intent.succeeded) changes nothing either.
  expect(await handle(await provider.sign(paid.event.changes))).toBe("handled");
  expect(names()).toEqual([]);
  expect((await listPayments(memory.database, { paymentRequestId: asked.id }, options)).items).toHaveLength(1);
});

test("Multibanco is in progress until its money comes, or fails", async () => {
  const { request: asked, checkout: made, sessionId } = await checkout(10_000);
  names();
  await handle(await provider.pay(sessionId, "multibanco"));
  expect(names()).toEqual(["checkout-completed"]);
  expect(await request(asked.id)).toMatchObject({ state: "sent", inProgress: true });
  expect((await readCheckouts(memory.database, { checkoutIds: [made.id] }, "EUR"))[0]!.state).toBe("in-progress");
  await handle(await provider.settle(sessionId, true));
  expect(names()).toEqual(["payment-recorded", "payment-request-paid"]);
  expect(await request(asked.id)).toMatchObject({ state: "paid", inProgress: false });
  const [payment] = (await listPayments(memory.database, { paymentRequestId: asked.id }, options)).items;
  expect(payment!.method).toBe("multibanco");
  // A failure after the money came changes nothing.
  await handle(await provider.settle(sessionId, false));
  expect(names()).toEqual([]);

  const failing = await checkout(10_000);
  await handle(await provider.pay(failing.sessionId, "bank-transfer"));
  await handle(await provider.settle(failing.sessionId, false));
  await handle(await provider.settle(failing.sessionId, false));
  expect(names()).toEqual([
    "payment-request-created",
    "payment-request-sent",
    "checkout-created",
    "checkout-completed",
    "checkout-failed",
  ]);
  expect(await request(failing.request.id)).toMatchObject({ state: "sent", inProgress: false });
  expect((await readCheckouts(memory.database, { checkoutIds: [failing.checkout.id] }, "EUR"))[0]!.state).toBe(
    "failed",
  );
  // An asynchronous success with no session paid first takes the session's first method.
  const late = await checkout(1_000);
  await handle(await provider.settle(late.sessionId, true));
  const [card] = (await listPayments(memory.database, { paymentRequestId: late.request.id }, options)).items;
  expect(card!.method).toBe("card");
});

test("a checkout expires once, never after it completed, and a failure before completion is a retry", async () => {
  const { checkout: made, sessionId } = await checkout(1_000);
  names();
  await handle(await provider.sign([{ type: "payment-failed", checkoutId: made.id }]));
  await handle(await provider.expire(sessionId));
  await handle(await provider.expire(sessionId));
  await handle(await provider.pay(sessionId, "mb-way"));
  expect(names()).toEqual(["checkout-expired", "payment-recorded", "payment-request-paid"]);
  expect((await readCheckouts(memory.database, { checkoutIds: [made.id] }, "EUR"))[0]!.state).toBe("paid");
  const completed = await checkout(1_000);
  await handle(await provider.pay(completed.sessionId, "multibanco"));
  names();
  await handle(await provider.expire(completed.sessionId));
  expect(names()).toEqual([]);
});

test("ignores another branch's events, and changes nothing for objects this database doesn't know", async () => {
  const { sessionId } = await checkout(1_000);
  const paid = await provider.pay(sessionId);
  expect(
    await handleProviderEvent(
      memory.database,
      { ...paid.event, id: "evt_other", branch: "other.development" },
      options,
    ),
  ).toBe("ignored");
  expect(
    await handleProviderEvent(memory.database, { ...paid.event, id: "evt_any" }, { ...options, branch: undefined }),
  ).toBe("handled");
  names();
  const unknown = "0190f0b8-0000-7000-8000-00000000ffff";
  for (const change of [
    { type: "payment-processing", checkoutId: unknown },
    { type: "payment-failed", checkoutId: unknown },
    { type: "checkout-expired", checkoutId: unknown },
    {
      type: "payment-succeeded",
      checkoutId: unknown,
      paymentIntentId: "pi_unknown",
      amount: euros(1),
      method: "card",
      receivedAt: new Date(),
    },
    {
      type: "refund-updated",
      stripeRefundId: "re_unknown",
      paymentIntentId: "pi_unknown",
      amount: euros(1),
      state: "succeeded",
    },
    { type: "dispute-created", stripeDisputeId: "dp_unknown", paymentIntentId: "pi_unknown", amount: euros(1) },
    { type: "dispute-closed", stripeDisputeId: "dp_unknown", outcome: "lost" },
  ] as const) {
    expect(await handle(await provider.sign([change]))).toBe("handled");
  }
  expect(names()).toEqual([]);
  // Without a provider, events are Stripe's.
  expect(
    await handleProviderEvent(
      memory.database,
      { id: "evt_plain", type: "plain", changes: [] },
      { ...options, provider: undefined },
    ),
  ).toBe("handled");
});

test("money for a canceled request stays unallocated", async () => {
  const { request: asked, sessionId } = await checkout(1_000);
  await cancelPaymentRequest(memory.database, { paymentRequestId: asked.id, reason: "Replaced." }, options);
  await handle(await provider.pay(sessionId));
  const [payment] = (await listPayments(memory.database, { payerPartyId: PAYER, limit: 1 }, options)).items;
  expect([payment!.allocations, payment!.unallocated]).toEqual([[], euros(1_000)]);
});

test("a refund through the provider is pending until its event; a failed one pays the request again", async () => {
  const { request: asked, sessionId } = await checkout(5_000);
  await handle(await provider.pay(sessionId));
  const [payment] = (await listPayments(memory.database, { paymentRequestId: asked.id }, options)).items;
  names();
  const refund = await refundPayment(
    memory.database,
    { paymentId: payment!.id, amount: euros(2_000), reason: "Fabric not used." },
    options,
  );
  expect(refund).toMatchObject({
    state: "pending",
    stripeRefundId: expect.stringMatching(/^re_memory_/),
    amount: euros(2_000),
  });
  expect(provider.refunds.at(-1)).toMatchObject({
    refundId: refund.id,
    paymentIntentId: (payment!.source as { paymentIntentId: string }).paymentIntentId,
    branch: "development",
  });
  expect(names()).toEqual(["refund-created", "payment-request-reopened"]);
  expect(await request(asked.id)).toMatchObject({ state: "partly-paid", owed: euros(2_000) });
  const intent = (payment!.source as { paymentIntentId: string }).paymentIntentId;
  await handle(
    await provider.updateRefund(
      { stripeRefundId: refund.stripeRefundId!, paymentIntentId: intent, amount: 2_000 },
      "failed",
    ),
  );
  expect(names()).toEqual(["payment-request-paid", "refund-failed"]);
  expect(await request(asked.id)).toMatchObject({ state: "paid" });
  // Stripe may still succeed a refund it said failed.
  await handle(
    await provider.updateRefund(
      { stripeRefundId: refund.stripeRefundId!, paymentIntentId: intent, amount: 2_000 },
      "succeeded",
    ),
  );
  expect(names()).toEqual(["payment-request-reopened", "refund-succeeded"]);
  await handle(
    await provider.updateRefund(
      { stripeRefundId: refund.stripeRefundId!, paymentIntentId: intent, amount: 2_000 },
      "succeeded",
    ),
  );
  await handle(
    await provider.updateRefund(
      { stripeRefundId: refund.stripeRefundId!, paymentIntentId: intent, amount: 2_000 },
      "pending",
    ),
  );
  expect(names()).toEqual([]);
  const found = await readPayment(memory.database, { paymentId: payment!.id }, options);
  expect(found!.refunds.map(({ state }) => state)).toEqual(["succeeded"]);
});

test("a refund made at the provider's dashboard is recorded; one of ours not written yet comes back later", async () => {
  const { request: asked, sessionId } = await checkout(3_000);
  await handle(await provider.pay(sessionId));
  const [payment] = (await listPayments(memory.database, { paymentRequestId: asked.id }, options)).items;
  const intent = (payment!.source as { paymentIntentId: string }).paymentIntentId;
  names();
  await handle(
    await provider.updateRefund(
      { stripeRefundId: "re_dashboard_1", paymentIntentId: intent, amount: 1_000 },
      "succeeded",
    ),
  );
  expect(names()).toEqual(["refund-created", "payment-request-reopened", "refund-succeeded"]);
  const found = await readPayment(memory.database, { paymentId: payment!.id }, options);
  expect(found!.refunds).toMatchObject([
    { reason: PROVIDER_REFUND_REASON, stripeRefundId: "re_dashboard_1", state: "succeeded" },
  ]);
  await expect(
    handle(
      await provider.updateRefund(
        {
          stripeRefundId: "re_early",
          paymentIntentId: intent,
          amount: 1_000,
          refundId: "0190f0b8-0000-7000-8000-00000000eeee",
        },
        "succeeded",
      ),
    ),
  ).rejects.toBeInstanceOf(ProviderEventEarlyError);
  // Our refund whose provider id wasn't written (the answer was lost) is matched by its own id.
  const ours = await memory.database
    .insertInto("refund")
    .values({ payment_id: payment!.id, amount: 500, reason_text: "Lost answer." })
    .returning("id")
    .executeTakeFirstOrThrow();
  await handle(
    await provider.updateRefund(
      { stripeRefundId: "re_lost_answer", paymentIntentId: intent, amount: 500, refundId: ours.id },
      "succeeded",
    ),
  );
  const again = await readPayment(memory.database, { paymentId: payment!.id }, options);
  expect(again!.refunds.map(({ stripeRefundId, state }) => [stripeRefundId, state])).toEqual([
    ["re_dashboard_1", "succeeded"],
    ["re_lost_answer", "succeeded"],
  ]);
});

test("records disputes once and how they end", async () => {
  const { request: asked, sessionId } = await checkout(2_000);
  await handle(await provider.pay(sessionId));
  const [payment] = (await listPayments(memory.database, { paymentRequestId: asked.id }, options)).items;
  const intent = (payment!.source as { paymentIntentId: string }).paymentIntentId;
  names();
  await handle(await provider.dispute(intent, 2_000, "dp_one"));
  await handle(await provider.dispute(intent, 2_000, "dp_one"));
  await handle(await provider.closeDispute("dp_one", "lost"));
  await handle(await provider.closeDispute("dp_one", "won"));
  await handle(await provider.dispute(intent, 500, "dp_two"));
  await handle(await provider.closeDispute("dp_two", "won"));
  expect(names()).toEqual(["dispute-created", "dispute-lost", "dispute-created", "dispute-won"]);
  const found = await readPayment(memory.database, { paymentId: payment!.id }, options);
  expect(found!.disputes.map(({ stripeDisputeId, state, amount }) => [stripeDisputeId, state, amount])).toEqual([
    ["dp_one", "lost", euros(2_000)],
    ["dp_two", "won", euros(500)],
  ]);
  await handle(await provider.dispute(intent, 100));
  expect((await readPayment(memory.database, { paymentId: payment!.id }, options))!.disputes.at(-1)!.state).toBe(
    "open",
  );
});

test("a throw from the application undoes the event, so the provider sends it again", async () => {
  const { sessionId } = await checkout(1_000);
  const paid = await provider.pay(sessionId);
  const failing = { ...options, onEvent: vi.fn(async () => Promise.reject(new Error("Invoice provider down."))) };
  await expect(handleProviderEvent(memory.database, paid.event, failing)).rejects.toThrow("Invoice provider down.");
  expect(await handleProviderEvent(memory.database, paid.event, options)).toBe("handled");
});
