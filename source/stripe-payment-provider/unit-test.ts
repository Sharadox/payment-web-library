import Stripe from "stripe";
import { expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { isPaymentSignatureError } from "@sharadox/payment-web-library/payment-signature-error";
import { createStripePaymentProvider } from "@sharadox/payment-web-library/stripe-payment-provider";

const SECRET = "whsec_test_secret";
const NOW = new Date("2027-01-05T10:00:00Z");
const CREATED = Math.floor(NOW.getTime() / 1000);
const euros = (cents: number) => createMoney(cents, "EUR");
const signer = new Stripe("sk_test_signer");

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: URLSearchParams;
  headers: Headers;
}

/** A provider whose Stripe client talks to `answer` instead of the network, recording each request. */
function providerWith(answer: (call: Call) => unknown, options: { checkoutMinutes?: number } = {}) {
  const calls: Call[] = [];
  const fetchFunction = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const call = {
      method: init?.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      body: new URLSearchParams(String(init?.body ?? "")),
      headers: new Headers(init?.headers as HeadersInit),
    };
    calls.push(call);
    return new Response(JSON.stringify(answer(call)), {
      status: 200,
      headers: { "content-type": "application/json", "request-id": "req_test" },
    });
  }) as typeof fetch;
  const provider = createStripePaymentProvider({
    secretKey: "sk_test_key",
    webhookSecret: SECRET,
    now: () => NOW,
    fetch: fetchFunction,
    ...options,
  });
  return { provider, calls };
}

/** A webhook signed by Stripe's own helper, as Stripe sends it. */
function webhook(type: string, object: Record<string, unknown>, id = "evt_test_1") {
  const body = JSON.stringify({
    id,
    object: "event",
    api_version: "2026-12-16.endive",
    created: CREATED,
    data: { object },
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
  });
  const header = signer.webhooks.generateTestHeaderString({ payload: body, secret: SECRET, timestamp: CREATED });
  return { body, headers: new Headers({ "stripe-signature": header }) };
}

/** A PaymentIntent as Stripe answers it, its payment method expanded. */
const intent = (type: string) => ({
  id: "pi_test_1",
  object: "payment_intent",
  amount: 44_266,
  amount_received: 44_266,
  currency: "eur",
  status: "succeeded",
  metadata: { checkoutId: "checkout-1", paymentRequestId: "request-1", branch: "development" },
  payment_method: { id: "pm_test_1", object: "payment_method", type },
});

/** A Checkout Session as Stripe documents it (the fields this library reads). */
const session = (fields: Record<string, unknown> = {}) => ({
  id: "cs_test_1",
  object: "checkout.session",
  amount_total: 44_266,
  currency: "eur",
  client_reference_id: "request-1",
  expires_at: CREATED + 3600,
  metadata: { checkoutId: "checkout-1", paymentRequestId: "request-1", branch: "development" },
  mode: "payment",
  payment_intent: "pi_test_1",
  payment_status: "paid",
  status: "complete",
  url: null,
  ...fields,
});

test("creates a Checkout Session with the methods, our ids, the branch, the request's currency only and an idempotency key", async () => {
  const { provider, calls } = providerWith(() =>
    session({ url: "https://checkout.stripe.com/c/pay/cs_test_1", status: "open", payment_status: "unpaid" }),
  );
  const created = await provider.createCheckoutSession({
    checkoutId: "checkout-1",
    paymentRequestId: "request-1",
    description: "2027-0001",
    amount: euros(44_266),
    methods: ["card", "mb-way", "multibanco"],
    locale: "pt-PT",
    successUrl: "https://platform.test/pt/payment-request/request-1?paid",
    cancelUrl: "https://platform.test/pt/payment-request/request-1",
    email: "ana@example.com",
    branch: "development",
  });
  expect(created).toEqual({
    id: "cs_test_1",
    url: "https://checkout.stripe.com/c/pay/cs_test_1",
    expiresAt: new Date((CREATED + 3600) * 1000),
  });
  const [call] = calls;
  expect([call!.method, call!.path, call!.headers.get("idempotency-key")]).toEqual([
    "POST",
    "/v1/checkout/sessions",
    "checkout-checkout-1",
  ]);
  expect(Object.fromEntries(call!.body)).toEqual({
    mode: "payment",
    client_reference_id: "request-1",
    "metadata[checkoutId]": "checkout-1",
    "metadata[paymentRequestId]": "request-1",
    "metadata[branch]": "development",
    "payment_intent_data[metadata][checkoutId]": "checkout-1",
    "payment_intent_data[metadata][paymentRequestId]": "request-1",
    "payment_intent_data[metadata][branch]": "development",
    "payment_intent_data[description]": "2027-0001",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": "44266",
    "line_items[0][price_data][product_data][name]": "2027-0001",
    "allowed_payment_method_types[0]": "card",
    "allowed_payment_method_types[1]": "mb_way",
    "allowed_payment_method_types[2]": "multibanco",
    // No Adaptive Pricing: the payer pays in the request's currency, never converted.
    "adaptive_pricing[enabled]": "false",
    customer_email: "ana@example.com",
    locale: "pt",
    success_url: "https://platform.test/pt/payment-request/request-1?paid",
    cancel_url: "https://platform.test/pt/payment-request/request-1",
    expires_at: String(CREATED + 3600),
  });
});

test("a bank transfer goes to the customer's virtual IBAN in the country chosen", async () => {
  const { provider, calls } = providerWith(() => session({ url: "https://checkout.stripe.com/c/pay/cs_test_2" }), {
    checkoutMinutes: 1440,
  });
  await provider.createCheckoutSession({
    checkoutId: "checkout-2",
    paymentRequestId: "request-2",
    description: "2027-0002",
    amount: euros(150_000),
    methods: ["bank-transfer", "card"],
    locale: "en-US",
    successUrl: "https://platform.test/en/ok",
    cancelUrl: "https://platform.test/en/no",
    customerId: "cus_test_1",
    email: "finance@example.com",
  });
  const body = Object.fromEntries(calls[0]!.body);
  expect(body).toMatchObject({
    "allowed_payment_method_types[0]": "customer_balance",
    "allowed_payment_method_types[1]": "card",
    "payment_method_options[customer_balance][funding_type]": "bank_transfer",
    "payment_method_options[customer_balance][bank_transfer][type]": "eu_bank_transfer",
    "payment_method_options[customer_balance][bank_transfer][eu_bank_transfer][country]": "PT",
    customer: "cus_test_1",
    locale: "en",
    expires_at: String(CREATED + 86_400),
  });
  expect(body).not.toHaveProperty("customer_email");
  expect(body).not.toHaveProperty("metadata[branch]");
});

test.each([
  ["pt-BR", "pt-BR"],
  ["fr", "fr"],
  ["xx-YY", "auto"],
])("shows a page in %s as Stripe's %s", async (locale, expected) => {
  const { provider, calls } = providerWith(() => session({ url: "https://checkout.stripe.com/x" }));
  await provider.createCheckoutSession({
    checkoutId: "c",
    paymentRequestId: "r",
    description: "d",
    amount: euros(100),
    methods: ["card"],
    locale,
    successUrl: "https://a.test/ok",
    cancelUrl: "https://a.test/no",
  });
  expect(calls[0]!.body.get("locale")).toBe(expected);
  expect(calls[0]!.body.has("customer_email")).toBe(false);
});

test("refuses a checkout length Stripe doesn't allow", () => {
  expect(() =>
    createStripePaymentProvider({ secretKey: "sk_test", webhookSecret: SECRET, checkoutMinutes: 29 }),
  ).toThrow(RangeError);
  expect(() =>
    createStripePaymentProvider({ secretKey: "sk_test", webhookSecret: SECRET, checkoutMinutes: 1441 }),
  ).toThrow(RangeError);
  expect(createStripePaymentProvider({ secretKey: "sk_test", webhookSecret: SECRET }).identifier).toBe("stripe");
});

test("uses the real clock unless told", async () => {
  const before = Math.floor(Date.now() / 1000);
  const answer = async () =>
    new Response(JSON.stringify(session({ url: "https://checkout.stripe.com/x" })), {
      headers: { "content-type": "application/json" },
    });
  const calls: string[] = [];
  const provider = createStripePaymentProvider({
    secretKey: "sk_test",
    webhookSecret: SECRET,
    fetch: (async (_: unknown, init?: RequestInit) => {
      calls.push(String(init?.body));
      return answer();
    }) as typeof fetch,
  });
  await provider.createCheckoutSession({
    checkoutId: "c",
    paymentRequestId: "r",
    description: "d",
    amount: euros(100),
    methods: ["card"],
    locale: "en",
    successUrl: "https://a.test/ok",
    cancelUrl: "https://a.test/no",
  });
  expect(Number(new URLSearchParams(calls[0]).get("expires_at"))).toBeGreaterThanOrEqual(before + 3600);
});

test.each([
  ["pending", "pending"],
  ["requires_action", "pending"],
  ["succeeded", "succeeded"],
  ["failed", "failed"],
  ["canceled", "failed"],
] as const)("asks for a refund (Stripe's %s is %s), keyed by our refund", async (status, state) => {
  const { provider, calls } = providerWith(() => ({
    id: "re_test_1",
    object: "refund",
    amount: 2_000,
    currency: "eur",
    payment_intent: "pi_test_1",
    status,
  }));
  expect(
    await provider.createRefund({
      refundId: "refund-1",
      paymentIntentId: "pi_test_1",
      amount: euros(2_000),
      branch: "development",
    }),
  ).toEqual({ id: "re_test_1", state });
  expect([calls[0]!.path, calls[0]!.headers.get("idempotency-key"), Object.fromEntries(calls[0]!.body)]).toEqual([
    "/v1/refunds",
    "refund-refund-1",
    {
      payment_intent: "pi_test_1",
      amount: "2000",
      "metadata[refundId]": "refund-1",
      "metadata[branch]": "development",
    },
  ]);
});

test("makes a customer for a payer, once per party", async () => {
  const { provider, calls } = providerWith(() => ({ id: "cus_test_1", object: "customer" }));
  expect(
    await provider.createCustomer({
      partyId: "party-1",
      name: "Decor, Lda.",
      email: "finance@example.com",
      branch: "development",
    }),
  ).toEqual({
    id: "cus_test_1",
  });
  await provider.createCustomer({ partyId: "party-2", name: "Ana" });
  expect(
    calls.map(({ path, headers, body }) => [path, headers.get("idempotency-key"), Object.fromEntries(body)]),
  ).toEqual([
    [
      "/v1/customers",
      "customer-party-1",
      {
        name: "Decor, Lda.",
        email: "finance@example.com",
        "metadata[partyId]": "party-1",
        "metadata[branch]": "development",
      },
    ],
    ["/v1/customers", "customer-party-2", { name: "Ana", "metadata[partyId]": "party-2" }],
  ]);
});

test("refuses a webhook not signed by Stripe, or signed too long ago", async () => {
  const { provider } = providerWith(() => ({}));
  const { body, headers } = webhook("checkout.session.expired", session());
  const refused = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => undefined,
      (thrown: unknown) => thrown,
    );
    expect(isPaymentSignatureError(error)).toBe(true);
  };
  await refused(provider.readEvent(body.replace("cs_test_1", "cs_test_forged"), headers));
  await refused(provider.readEvent(body, new Headers()));
  const late = createStripePaymentProvider({
    secretKey: "sk_test",
    webhookSecret: SECRET,
    now: () => new Date(NOW.getTime() + 301_000),
  });
  await refused(late.readEvent(body, headers));
  const odd = createStripePaymentProvider({ secretKey: "sk_test", webhookSecret: SECRET, now: () => NOW });
  expect((await odd.readEvent(body, headers)).changes).toEqual([
    { type: "checkout-expired", checkoutId: "checkout-1" },
  ]);
});

test("reads a paid Checkout Session from its PaymentIntent: the method, the amount, when", async () => {
  const { provider, calls } = providerWith(() => intent("mb_way"));
  const event = await provider.readEvent(
    ...(Object.values(webhook("checkout.session.completed", session())) as [string, Headers]),
  );
  expect(event).toEqual({
    id: "evt_test_1",
    type: "checkout.session.completed",
    branch: "development",
    changes: [
      {
        type: "payment-succeeded",
        checkoutId: "checkout-1",
        paymentIntentId: "pi_test_1",
        amount: euros(44_266),
        method: "mb-way",
        receivedAt: NOW,
      },
    ],
  });
  expect([calls[0]!.method, calls[0]!.path, calls[0]!.query.get("expand[0]")]).toEqual([
    "GET",
    "/v1/payment_intents/pi_test_1",
    "payment_method",
  ]);
});

test.each([
  ["card", "card"],
  ["multibanco", "multibanco"],
  ["customer_balance", "bank-transfer"],
  ["link", "card"],
])("Stripe's %s is %s", async (type, method) => {
  const { provider } = providerWith(() => intent(type));
  const { body, headers } = webhook(
    "checkout.session.async_payment_succeeded",
    session({ payment_intent: { id: "pi_test_1" } }),
  );
  expect((await provider.readEvent(body, headers)).changes[0]).toMatchObject({ type: "payment-succeeded", method });
});

test("a payment method not expanded reads as a card", async () => {
  const { provider } = providerWith(() => ({ ...intent("card"), payment_method: "pm_test_1" }));
  const { body, headers } = webhook("payment_intent.succeeded", intent("card"));
  expect((await provider.readEvent(body, headers)).changes).toEqual([
    {
      type: "payment-succeeded",
      checkoutId: "checkout-1",
      paymentIntentId: "pi_test_1",
      amount: euros(44_266),
      method: "card",
      receivedAt: NOW,
    },
  ]);
});

test.each([
  [
    "checkout.session.completed",
    session({ payment_status: "unpaid" }),
    [{ type: "payment-processing", checkoutId: "checkout-1" }],
  ],
  [
    "checkout.session.async_payment_failed",
    session({ payment_status: "unpaid" }),
    [{ type: "payment-failed", checkoutId: "checkout-1" }],
  ],
  [
    "checkout.session.expired",
    session({ status: "expired" }),
    [{ type: "checkout-expired", checkoutId: "checkout-1" }],
  ],
  ["checkout.session.completed", session({ metadata: {} }), []],
  ["payment_intent.processing", intent("multibanco"), [{ type: "payment-processing", checkoutId: "checkout-1" }]],
  ["payment_intent.payment_failed", intent("card"), [{ type: "payment-failed", checkoutId: "checkout-1" }]],
  ["payment_intent.succeeded", { ...intent("card"), metadata: {} }, []],
  ["customer.created", { id: "cus_test_1", object: "customer" }, []],
] as const)("reads %s", async (type, object, changes) => {
  const { provider, calls } = providerWith(() => ({}));
  const { body, headers } = webhook(type, object as Record<string, unknown>);
  expect((await provider.readEvent(body, headers)).changes).toEqual(changes);
  expect(calls).toEqual([]);
});

test("reads refunds: updated, failed, and those a refunded charge lists", async () => {
  const { provider } = providerWith(() => ({}));
  const refund = (fields: Record<string, unknown>) => ({
    id: "re_test_1",
    object: "refund",
    amount: 2_000,
    currency: "eur",
    payment_intent: "pi_test_1",
    status: "succeeded",
    metadata: { refundId: "refund-1", branch: "development" },
    ...fields,
  });
  const read = async (type: string, object: Record<string, unknown>) => {
    const { body, headers } = webhook(type, object);
    return provider.readEvent(body, headers);
  };
  expect(await read("refund.updated", refund({}))).toMatchObject({
    branch: "development",
    changes: [
      {
        type: "refund-updated",
        stripeRefundId: "re_test_1",
        paymentIntentId: "pi_test_1",
        amount: euros(2_000),
        state: "succeeded",
        refundId: "refund-1",
      },
    ],
  });
  expect((await read("refund.failed", refund({ status: "failed", metadata: {} }))).changes).toEqual([
    {
      type: "refund-updated",
      stripeRefundId: "re_test_1",
      paymentIntentId: "pi_test_1",
      amount: euros(2_000),
      state: "failed",
    },
  ]);
  const charge = await read("charge.refunded", {
    id: "ch_test_1",
    object: "charge",
    amount_refunded: 3_000,
    payment_intent: "pi_test_1",
    refunds: { object: "list", data: [refund({}), refund({ id: "re_test_2", amount: 1_000, metadata: null })] },
  });
  expect(charge.changes.map((change) => change.type === "refund-updated" && change.stripeRefundId)).toEqual([
    "re_test_1",
    "re_test_2",
  ]);
  expect(charge.branch).toBe("development");
  const bare = await read("charge.refunded", { id: "ch_test_1", object: "charge", payment_intent: "pi_test_1" });
  expect(bare).toEqual({ id: "evt_test_1", type: "charge.refunded", changes: [] });
});

test("reads disputes and how they close", async () => {
  const { provider } = providerWith(() => ({}));
  const read = async (type: string, object: Record<string, unknown>) => {
    const { body, headers } = webhook(type, object);
    return (await provider.readEvent(body, headers)).changes;
  };
  const dispute = {
    id: "dp_test_1",
    object: "dispute",
    amount: 44_266,
    currency: "eur",
    payment_intent: "pi_test_1",
    status: "needs_response",
  };
  expect(await read("charge.dispute.created", dispute)).toEqual([
    { type: "dispute-created", stripeDisputeId: "dp_test_1", paymentIntentId: "pi_test_1", amount: euros(44_266) },
  ]);
  expect(await read("charge.dispute.created", { ...dispute, payment_intent: null })).toEqual([]);
  expect(await read("charge.dispute.closed", { ...dispute, status: "lost" })).toEqual([
    { type: "dispute-closed", stripeDisputeId: "dp_test_1", outcome: "lost" },
  ]);
  expect(await read("charge.dispute.closed", { ...dispute, status: "won" })).toEqual([
    { type: "dispute-closed", stripeDisputeId: "dp_test_1", outcome: "won" },
  ]);
  expect(await read("charge.dispute.closed", { ...dispute, status: "warning_closed" })).toEqual([
    { type: "dispute-closed", stripeDisputeId: "dp_test_1", outcome: "won" },
  ]);
});

test("sends Stripe no telemetry: no request timings, no machine description, no telemetry id", async () => {
  const { provider, calls } = providerWith(() => ({ id: "cus_test_1", object: "customer" }));
  await provider.createCustomer({ partyId: "party-1", name: "Ana" });
  await provider.createCustomer({ partyId: "party-2", name: "Rui" });
  expect(calls.map(({ headers }) => headers.get("x-stripe-client-telemetry"))).toEqual([null, null]);
  for (const { headers } of calls) {
    const described = JSON.parse(headers.get("x-stripe-client-user-agent") ?? "{}") as Record<string, unknown>;
    expect(described).not.toHaveProperty("platform");
    expect(described).not.toHaveProperty("telemetry_id");
  }
});
