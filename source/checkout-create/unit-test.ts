import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createCheckout } from "@sharadox/payment-web-library/checkout-create";
import { readCheckouts } from "@sharadox/payment-web-library/checkout-query";
import { createMemoryPaymentProvider } from "@sharadox/payment-web-library/memory-payment-provider";
import {
  PORTUGAL_PAYMENT_METHOD_OFFERS,
  selectPaymentMethods,
} from "@sharadox/payment-web-library/payment-method-select";
import { cancelPaymentRequest } from "@sharadox/payment-web-library/payment-request-cancel";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import { recordPayment } from "@sharadox/payment-web-library/payment-record";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { PayerKind, PaymentOptions } from "@sharadox/payment-web-library/payment/type";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const euros = (cents: number) => createMoney(cents, "EUR");
const page = {
  locale: "pt",
  successUrl: "https://platform.test/pt/payment-request/1?paid",
  cancelUrl: "https://platform.test/pt/payment-request/1",
};

/** Options with a memory provider and a payer of a kind. */
function optionsFor(
  kind: PayerKind,
  provider = createMemoryPaymentProvider({ now: TEST_PAYMENT_OPTIONS.now }),
): PaymentOptions & {
  provider: ReturnType<typeof createMemoryPaymentProvider>;
} {
  return {
    ...TEST_PAYMENT_OPTIONS,
    provider,
    branch: "development",
    methods: (amount, payer) => selectPaymentMethods(amount, payer, PORTUGAL_PAYMENT_METHOD_OFFERS),
    readPayer: async (_, partyId) => ({ partyId, kind, name: "Ana Silva", email: "ana@example.com" }),
  };
}

const sentRequest = async (cents: number, payerPartyId = PAYER) => {
  const request = await createPaymentRequest(
    memory.database,
    { payerPartyId, amount: euros(cents), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );
  return sendPaymentRequest(memory.database, { paymentRequestId: request.id }, TEST_PAYMENT_OPTIONS);
};

test("makes a checkout for what is still owed, with the methods offered, and tells the application", async () => {
  const onEvent = vi.fn(async () => {});
  const options = { ...optionsFor("consumer"), onEvent };
  const request = await sentRequest(50_000);
  await recordPayment(
    memory.database,
    {
      payerPartyId: PAYER,
      amount: euros(10_000),
      method: "cash",
      reference: "Receipt",
      paymentRequestIds: [request.id],
    },
    TEST_PAYMENT_OPTIONS,
  );
  const created = await createCheckout(memory.database, { paymentRequestId: request.id, ...page }, options);
  const [session] = options.provider.sessions;
  expect(created).toEqual({
    checkout: {
      id: session!.input.checkoutId,
      paymentRequestId: request.id,
      stripeCheckoutSessionId: session!.id,
      amount: euros(40_000),
      expiresAt: new Date("2027-01-06T10:00:00Z"),
      state: "open",
    },
    url: session!.url,
    methods: ["card", "mb-way", "multibanco"],
  });
  expect(session!.input).toEqual({
    checkoutId: created.checkout.id,
    paymentRequestId: request.id,
    description: request.number,
    amount: euros(40_000),
    methods: ["card", "mb-way", "multibanco"],
    ...page,
    customerId: undefined,
    email: "ana@example.com",
    branch: "development",
  });
  expect(onEvent).toHaveBeenCalledWith(
    { name: "checkout-created", paymentRequestId: request.id, checkoutId: created.checkout.id },
    expect.anything(),
  );
  // Only the method picked.
  const picked = await createCheckout(
    memory.database,
    { paymentRequestId: request.id, method: "mb-way", ...page },
    options,
  );
  expect(picked.methods).toEqual(["mb-way"]);
  expect((await readCheckouts(memory.database, { paymentRequestId: request.id }, "EUR")).map(({ id }) => id)).toEqual([
    picked.checkout.id,
    created.checkout.id,
  ]);
  expect(await readCheckouts(memory.database, { checkoutIds: [] }, "EUR")).toEqual([]);
});

test("a bank transfer needs the payer's customer at the provider, made once and kept", async () => {
  const options = optionsFor("business");
  const payer = "0190f0b8-0000-7000-8000-000000000005";
  const request = await sentRequest(150_000, payer);
  const first = await createCheckout(memory.database, { paymentRequestId: request.id, ...page }, options);
  expect(first.methods).toEqual(["bank-transfer", "card"]);
  await createCheckout(memory.database, { paymentRequestId: request.id, ...page }, options);
  const [customer] = options.provider.customers;
  expect(options.provider.customers).toEqual([
    { id: expect.stringMatching(/^cus_memory_/), partyId: payer, name: "Ana Silva", email: "ana@example.com" },
  ]);
  expect(options.provider.sessions.map(({ input }) => input.customerId)).toEqual([customer!.id, customer!.id]);
});

test("offers cards only unless the company says otherwise", async () => {
  const options = { ...optionsFor("consumer"), methods: undefined };
  const request = await sentRequest(1_000);
  expect((await createCheckout(memory.database, { paymentRequestId: request.id, ...page }, options)).methods).toEqual([
    "card",
  ]);
});

test("refuses what can't be paid", async () => {
  const options = optionsFor("consumer");
  const draft = await createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(1_000), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(createCheckout(memory.database, { paymentRequestId: draft.id, ...page }, options)).rejects.toMatchObject(
    {
      reason: "payment-request-not-sent",
    },
  );
  const canceled = await sentRequest(1_000);
  await cancelPaymentRequest(
    memory.database,
    { paymentRequestId: canceled.id, reason: "Wrong." },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(
    createCheckout(memory.database, { paymentRequestId: canceled.id, ...page }, options),
  ).rejects.toMatchObject({
    reason: "payment-request-canceled",
  });
  const paid = await sentRequest(1_000);
  await recordPayment(
    memory.database,
    { payerPartyId: PAYER, amount: euros(1_000), method: "cash", reference: "Receipt", paymentRequestIds: [paid.id] },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(createCheckout(memory.database, { paymentRequestId: paid.id, ...page }, options)).rejects.toMatchObject({
    reason: "payment-request-paid",
  });
  const open = await sentRequest(1_000);
  await expect(
    createCheckout(memory.database, { paymentRequestId: open.id, method: "bank-transfer", ...page }, options),
  ).rejects.toMatchObject({ reason: "method-unavailable" });
  await expect(
    createCheckout(memory.database, { paymentRequestId: "0190f0b8-0000-7000-8000-00000000ffff", ...page }, options),
  ).rejects.toMatchObject({ reason: "payment-request-missing" });
  await expect(
    createCheckout(memory.database, { paymentRequestId: open.id, ...page }, { ...options, provider: undefined }),
  ).rejects.toMatchObject({ reason: "provider-missing" });
  await expect(
    createCheckout(memory.database, { paymentRequestId: open.id, ...page }, { ...options, readPayer: undefined }),
  ).rejects.toMatchObject({ reason: "payer-missing" });
});
