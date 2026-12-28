import { afterAll, beforeAll, expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createCheckout } from "@sharadox/payment-web-library/checkout-create";
import { createMemoryPaymentProvider } from "@sharadox/payment-web-library/memory-payment-provider";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { readPaymentRequest } from "@sharadox/payment-web-library/payment-request-read";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import { createPaymentWebhookRoute } from "@sharadox/payment-web-library/payment-webhook-route";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { PaymentOptions } from "@sharadox/payment-web-library/payment/type";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const provider = createMemoryPaymentProvider({ now: TEST_PAYMENT_OPTIONS.now });
const options: PaymentOptions = {
  ...TEST_PAYMENT_OPTIONS,
  provider,
  branch: "development",
  readPayer: async (_, partyId) => ({ partyId, kind: "consumer", name: "Ana" }),
};

test("handles a signed event once, answering what became of it", async () => {
  const route = createPaymentWebhookRoute({ database: memory.database, options });
  const created = await createPaymentRequest(
    memory.database,
    { payerPartyId: "0190f0b8-0000-7000-8000-000000000001", amount: createMoney(1_000, "EUR"), dueDate: "2027-01-12" },
    options,
  );
  await sendPaymentRequest(memory.database, { paymentRequestId: created.id }, options);
  const { checkout } = await createCheckout(
    memory.database,
    { paymentRequestId: created.id, locale: "en", successUrl: "https://a.test/ok", cancelUrl: "https://a.test/no" },
    options,
  );
  const paid = await provider.pay(checkout.stripeCheckoutSessionId);
  const first = await route(provider.request(paid));
  expect([first.status, await first.json()]).toEqual([200, { received: true, outcome: "handled" }]);
  expect(await (await route(provider.request(paid))).json()).toEqual({ received: true, outcome: "duplicate" });
  expect((await readPaymentRequest(memory.database, { paymentRequestId: created.id }, options))!.state).toBe("paid");
  const other = await provider.sign([], { branch: "other.development" });
  expect(await (await route(provider.request(other))).json()).toEqual({ received: true, outcome: "ignored" });
});

test("answers 400 to a body the provider didn't sign, and 503 to a refund not written yet", async () => {
  const route = createPaymentWebhookRoute({ database: memory.database, options });
  const signed = await provider.sign([]);
  const forged = await route(
    new Request("https://a.test/webhook", { method: "POST", body: `${signed.body} `, headers: signed.headers }),
  );
  expect([forged.status, await forged.json()]).toEqual([400, { error: "signature" }]);
  const early = await provider.updateRefund(
    {
      stripeRefundId: "re_early",
      paymentIntentId: "pi_none",
      amount: 100,
      refundId: "0190f0b8-0000-7000-8000-00000000eeee",
    },
    "succeeded",
  );
  const answer = await route(provider.request(early));
  expect([answer.status, await answer.json()]).toEqual([503, { error: "retry" }]);
});

test("passes on other failures, and needs a provider", async () => {
  const broken = createPaymentWebhookRoute({
    database: memory.database,
    options: { ...options, provider: { ...provider, readEvent: async () => Promise.reject(new Error("Down.")) } },
  });
  await expect(broken(new Request("https://a.test/webhook", { method: "POST", body: "{}" }))).rejects.toThrow("Down.");
  const failing = createPaymentWebhookRoute({
    database: memory.database,
    options: { ...options, onEvent: async () => Promise.reject(new Error("Invoice down.")) },
  });
  const created = await createPaymentRequest(
    memory.database,
    { payerPartyId: "0190f0b8-0000-7000-8000-000000000001", amount: createMoney(1_000, "EUR"), dueDate: "2027-01-12" },
    options,
  );
  await sendPaymentRequest(memory.database, { paymentRequestId: created.id }, options);
  const { checkout } = await createCheckout(
    memory.database,
    { paymentRequestId: created.id, locale: "en", successUrl: "https://a.test/ok", cancelUrl: "https://a.test/no" },
    options,
  );
  await expect(failing(provider.request(await provider.pay(checkout.stripeCheckoutSessionId)))).rejects.toThrow(
    "Invoice down.",
  );
  expect(() => createPaymentWebhookRoute({ database: memory.database, options: TEST_PAYMENT_OPTIONS })).toThrow(
    TypeError,
  );
});
