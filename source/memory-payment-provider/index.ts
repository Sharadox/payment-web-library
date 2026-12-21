import { createMoney } from "@sharadox/money-web-library/money";
import { PaymentSignatureError } from "@sharadox/payment-web-library/payment-signature-error";
import type {
  MemoryCheckoutSession,
  MemoryPaymentProvider,
  MemoryPaymentProviderOptions,
} from "@sharadox/payment-web-library/memory-payment-provider/type";
import type { ProviderChange, ProviderEvent, RefundInput } from "@sharadox/payment-web-library/payment-provider/type";
import type { OnlinePaymentMethod } from "@sharadox/payment-web-library/payment/type";

/** The header carrying a memory webhook's signature. */
export const MEMORY_SIGNATURE_HEADER = "memory-signature";

const encoder = new TextEncoder();

/** Counts the ids made in this process, so two memory providers never make the same one. */
let counter = 0;

/** The hexadecimal HMAC-SHA-256 of a body. */
async function hmac(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return [...signature].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Dates back from an event's JSON. */
function revive(key: string, value: unknown): unknown {
  return key === "receivedAt" && typeof value === "string" ? new Date(value) : value;
}

/**
 * A payment provider in memory (`MemoryPaymentProvider`): checkouts, refunds and customers kept in lists, and signed
 * webhooks made on demand (`pay`, `settle`, `expire`, `updateRefund`, `dispute`, `closeDispute`), for tests and for
 * development without a provider account. Nothing leaves the process.
 *
 * @example
 * const provider = createMemoryPaymentProvider();
 * const { url } = await createCheckout(database, input, { ...options, provider });
 * await route(provider.request(await provider.pay(provider.sessions[0]!.id)));
 */
export function createMemoryPaymentProvider({
  secret = "memory-secret",
  baseUrl = "https://payment.memory.test",
  now = () => new Date(),
  refundState = "pending",
}: MemoryPaymentProviderOptions = {}): MemoryPaymentProvider {
  const sessions: MemoryCheckoutSession[] = [];
  const refunds: (RefundInput & { id: string })[] = [];
  const customers: { id: string; partyId: string; name: string; email?: string }[] = [];
  const next = (prefix: string) => `${prefix}_memory_${++counter}`;
  const session = (id: string) => {
    const found = sessions.find((one) => one.id === id);
    if (!found) throw new Error(`No memory checkout session ${id}.`);
    return found;
  };
  const sign: MemoryPaymentProvider["sign"] = async (
    changes,
    { id = next("evt"), type = "memory.event", branch } = {},
  ) => {
    const event: ProviderEvent = { id, type, ...(branch !== undefined && { branch }), changes };
    const body = JSON.stringify(event);
    return { body, headers: new Headers({ [MEMORY_SIGNATURE_HEADER]: await hmac(secret, body) }), event };
  };
  const succeeded = (found: MemoryCheckoutSession, method: OnlinePaymentMethod): ProviderChange => ({
    type: "payment-succeeded",
    checkoutId: found.input.checkoutId,
    paymentIntentId: found.paymentIntentId!,
    amount: found.input.amount,
    method,
    receivedAt: now(),
  });
  const methods = new Map<string, OnlinePaymentMethod>();

  return {
    identifier: "memory",
    sessions,
    refunds,
    customers,
    createCheckoutSession: async (input) => {
      const id = next("cs");
      const created = {
        id,
        url: `${baseUrl}/checkout/${id}`,
        expiresAt: new Date(now().getTime() + 86_400_000),
        input,
      };
      sessions.push(created);
      return { id, url: created.url, expiresAt: created.expiresAt };
    },
    createRefund: async (input) => {
      const id = next("re");
      refunds.push({ ...input, id });
      return { id, state: refundState };
    },
    createCustomer: async ({ partyId, name, email }) => {
      const id = next("cus");
      customers.push({ id, partyId, name, ...(email !== undefined && { email }) });
      return { id };
    },
    readEvent: async (body, headers) => {
      const signature = headers.get(MEMORY_SIGNATURE_HEADER);
      if (!signature || signature !== (await hmac(secret, body))) throw new PaymentSignatureError();
      return JSON.parse(body, revive) as ProviderEvent;
    },
    pay: async (sessionId, method) => {
      const found = session(sessionId);
      const chosen = method ?? found.input.methods[0]!;
      found.paymentIntentId ??= next("pi");
      methods.set(sessionId, chosen);
      const branch = found.input.branch;
      if (chosen === "multibanco" || chosen === "bank-transfer") {
        return sign([{ type: "payment-processing", checkoutId: found.input.checkoutId }], {
          type: "checkout.session.completed",
          branch,
        });
      }
      return sign([succeeded(found, chosen)], { type: "checkout.session.completed", branch });
    },
    settle: async (sessionId, paid) => {
      const found = session(sessionId);
      const branch = found.input.branch;
      if (!paid) {
        return sign([{ type: "payment-failed", checkoutId: found.input.checkoutId }], {
          type: "checkout.session.async_payment_failed",
          branch,
        });
      }
      found.paymentIntentId ??= next("pi");
      return sign([succeeded(found, methods.get(sessionId) ?? found.input.methods[0]!)], {
        type: "checkout.session.async_payment_succeeded",
        branch,
      });
    },
    expire: async (sessionId) => {
      const found = session(sessionId);
      return sign([{ type: "checkout-expired", checkoutId: found.input.checkoutId }], {
        type: "checkout.session.expired",
        branch: found.input.branch,
      });
    },
    updateRefund: ({ stripeRefundId, paymentIntentId, amount, refundId }, state) => {
      const asked = refunds.find(({ id }) => id === stripeRefundId);
      return sign(
        [
          {
            type: "refund-updated",
            stripeRefundId,
            paymentIntentId,
            amount: createMoney(amount, asked?.amount.currency ?? "EUR"),
            state,
            ...((refundId ?? asked?.refundId) !== undefined && { refundId: refundId ?? asked!.refundId }),
          },
        ],
        { type: state === "failed" ? "refund.failed" : "refund.updated", branch: asked?.branch },
      );
    },
    dispute: (paymentIntentId, amount, stripeDisputeId = next("dp")) =>
      sign([{ type: "dispute-created", stripeDisputeId, paymentIntentId, amount: createMoney(amount, "EUR") }], {
        type: "charge.dispute.created",
      }),
    closeDispute: (stripeDisputeId, outcome) =>
      sign([{ type: "dispute-closed", stripeDisputeId, outcome }], { type: "charge.dispute.closed" }),
    sign,
    request: ({ body, headers }, url = "https://platform.memory.test/api/payment/webhook") =>
      new Request(url, { method: "POST", body, headers }),
  };
}
