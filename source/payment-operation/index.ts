import { z } from "zod";
import { isCursor } from "@sharadox/interface-web-library/page";
import { createCheckout } from "@sharadox/payment-web-library/checkout-create";
import { readCheckouts } from "@sharadox/payment-web-library/checkout-query";
import {
  CHECKOUT_STATES,
  DISPUTE_STATES,
  ONLINE_PAYMENT_METHODS,
  PAYMENT_METHODS,
  PAYMENT_REQUEST_STATES,
  REASON_MAXIMUM_LENGTH,
  REFERENCE_MAXIMUM_LENGTH,
  REFUND_STATES,
} from "@sharadox/payment-web-library/payment";
import { allocatePaymentToRequests } from "@sharadox/payment-web-library/payment-allocate";
import { listPayments } from "@sharadox/payment-web-library/payment-list";
import { readPayment } from "@sharadox/payment-web-library/payment-read";
import { recordPayment } from "@sharadox/payment-web-library/payment-record";
import { PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";
import { cancelPaymentRequest } from "@sharadox/payment-web-library/payment-request-cancel";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { listPaymentRequests } from "@sharadox/payment-web-library/payment-request-list";
import { readPaymentRequest } from "@sharadox/payment-web-library/payment-request-read";
import { createScheduledPaymentRequests } from "@sharadox/payment-web-library/payment-request-schedule";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import { updatePaymentRequest } from "@sharadox/payment-web-library/payment-request-update";
import { refundPayment } from "@sharadox/payment-web-library/refund-create";
import type { PaymentPlacement } from "@sharadox/payment-web-library/payment-place/type";
import type { PaymentOperation } from "@sharadox/payment-web-library/payment-operation/type";
import type { PaymentOptions } from "@sharadox/payment-web-library/payment/type";

const id = z.uuid();
const ids = z.array(id).max(100);
const day = z.iso.date();
/** An instant as ISO text with its offset, read as a `Date`. */
const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
/** Whole minor units (cents) and the currency's code. */
const money = z.object({ amount: z.number().int().safe(), currency: z.string().regex(/^[A-Z]{3}$/) });
const percentage = z.object({ basisPoints: z.number().int(), baseAmount: money });
const page = { cursor: z.string().refine(isCursor).nullish(), limit: z.number().int().min(1).max(100).optional() };
const gate = z.enum(["start", "delivery"]);
const reason = z.string().max(REASON_MAXIMUM_LENGTH * 2);
const allocations = z.array(z.object({ paymentRequestId: id, amount: money })).max(100);

const paymentRequest = z.object({
  id,
  payerPartyId: id,
  number: z.string(),
  amount: money,
  dueDate: day,
  kind: z.discriminatedUnion("type", [
    z.object({ type: z.literal("fixed") }),
    z.object({ type: z.literal("percentage"), basisPoints: z.number().int(), baseAmount: money }),
  ]),
  scheduleStepId: id.nullable(),
  gates: z.array(gate),
  state: z.enum(PAYMENT_REQUEST_STATES),
  paid: money,
  refunded: money,
  owed: money,
  inProgress: z.boolean(),
  fileId: id.nullable(),
  createdAt: z.date(),
  sentAt: z.date().nullable(),
  canceledAt: z.date().nullable(),
  canceledReason: z.string().nullable(),
});
const refund = z.object({
  id,
  paymentId: id,
  amount: money,
  reason: z.string(),
  state: z.enum(REFUND_STATES),
  stripeRefundId: z.string().nullable(),
  createdAt: z.date(),
});
const payment = z.object({
  id,
  payerPartyId: id,
  amount: money,
  receivedAt: z.date(),
  method: z.enum(PAYMENT_METHODS),
  source: z.discriminatedUnion("type", [
    z.object({ type: z.literal("stripe"), paymentIntentId: z.string(), checkoutSessionId: z.string() }),
    z.object({ type: z.literal("manual"), reference: z.string() }),
  ]),
  allocations: z.array(z.object({ id, paymentRequestId: id, amount: money, refunded: money })),
  refunded: money,
  unallocated: money,
  refunds: z.array(refund),
  disputes: z.array(
    z.object({
      id,
      paymentId: id,
      stripeDisputeId: z.string(),
      amount: money,
      state: z.enum(DISPUTE_STATES),
      createdAt: z.date(),
    }),
  ),
});
const checkout = z.object({
  id,
  paymentRequestId: id,
  stripeCheckoutSessionId: z.string(),
  amount: money,
  expiresAt: z.date(),
  state: z.enum(CHECKOUT_STATES),
});
const placement = { allocations: allocations.optional(), paymentRequestIds: ids.optional() };

/** Declares one operation, keeping its input and output types. */
const operation = <Input extends z.ZodType, Output extends z.ZodType>(declared: PaymentOperation<Input, Output>) =>
  declared;

/** The placement an input asks for: given amounts, requests in order, or none. */
function placementOf(input: {
  allocations?: z.infer<typeof allocations>;
  paymentRequestIds?: string[];
}): PaymentPlacement | undefined {
  if (input.allocations && input.paymentRequestIds) throw new PaymentRefusal("allocation-too-large");
  if (input.allocations) return { allocations: input.allocations };
  if (input.paymentRequestIds) return { paymentRequestIds: input.paymentRequestIds };
  return undefined;
}

/**
 * The payment operations, each declared once for an application's operation registry (its API routes, server
 * actions, OpenAPI and `llms.txt`): `payment-request-*` (list, read, create, schedule, update, send, cancel,
 * checkout-create, checkout-list) and `payment-*` (list, read, record, allocate, refund). Each names the way of the
 * Action it needs; the application decides which Action (`payment-request` or `payment`; a client paying their own
 * request: `own-work`, scoped to their Parties), asks for a fresh Authentication where the configuration says
 * (`payment:delete`, the refund), parses the input with `input`, and answers a `PaymentRefusal` as a refusal
 * (`{ "refused": reason }`). The webhook is not an operation: it is `createPaymentWebhookRoute`, proven by the
 * provider's signature. `options` are the company's currency, time zone, provider, methods, payer reader and events.
 *
 * @example
 * const operations = createPaymentOperations(options);
 * const send = operations["payment-request-send"];
 * const answer = await send.run(database, send.input.parse(body));
 */
export function createPaymentOperations(options: PaymentOptions) {
  return {
    "payment-request-list": operation({
      name: "payment-request-list",
      way: "read",
      description:
        "Lists payment requests soonest due first, optionally of one payer, some ids (a job's) or one state (draft, sent, overdue, partly-paid, paid, canceled), a page at a time.",
      input: z.object({
        payerPartyId: id.optional(),
        paymentRequestIds: ids.optional(),
        state: z.enum(PAYMENT_REQUEST_STATES).optional(),
        ...page,
      }),
      output: z.object({ items: z.array(paymentRequest), nextCursor: z.string().nullable() }),
      run: (database, input) => listPaymentRequests(database, input, options),
    }),
    "payment-request-read": operation({
      name: "payment-request-read",
      way: "read",
      description:
        "Reads one payment request: its amount, kind, due date, gates, state, what it holds and owes, and whether a payment is in progress.",
      input: z.object({ paymentRequestId: id }),
      output: paymentRequest,
      run: async (database, input) => {
        const found = await readPaymentRequest(database, input, options);
        if (!found) throw new PaymentRefusal("payment-request-missing");
        return found;
      },
    }),
    "payment-request-create": operation({
      name: "payment-request-create",
      way: "create",
      description:
        "Creates a draft payment request of a fixed amount or a percentage of a total (in whole cents and basis points), due by a date, optionally unblocking the start or the delivery.",
      input: z.object({
        payerPartyId: id,
        dueDate: day,
        amount: money.optional(),
        percentage: percentage.optional(),
        number: z.string().max(80).optional(),
        gates: z.array(gate).max(2).optional(),
      }),
      output: paymentRequest,
      run: (database, input) => createPaymentRequest(database, input, options),
    }),
    "payment-request-schedule": operation({
      name: "payment-request-schedule",
      way: "create",
      description:
        "Creates a payment schedule's draft requests for a total: each step a percentage (basis points adding up to 10,000), with its moment and gate, the shares adding up to the cent.",
      input: z.object({
        payerPartyId: id,
        total: money,
        steps: z
          .array(
            z.object({
              key: z.string().min(1).max(64),
              basisPoints: z.number().int(),
              when: z.enum(["acceptance", "before-delivery", "on-delivery"]),
              gate: gate.optional(),
              stepId: id.optional(),
            }),
          )
          .min(1)
          .max(12),
        dueDate: day,
        dueDates: z.record(z.string(), day).optional(),
      }),
      output: z.object({ items: z.array(paymentRequest) }),
      run: async (database, input) => ({ items: await createScheduledPaymentRequests(database, input, options) }),
    }),
    "payment-request-update": operation({
      name: "payment-request-update",
      way: "write",
      description:
        "Changes a payment request's amount (fixed, or a percentage of a total) or due date; never below what it already holds, never once canceled.",
      input: z.object({
        paymentRequestId: id,
        amount: money.optional(),
        percentage: percentage.optional(),
        dueDate: day.optional(),
      }),
      output: paymentRequest,
      run: (database, input) => updatePaymentRequest(database, input, options),
    }),
    "payment-request-send": operation({
      name: "payment-request-send",
      way: "write",
      description: "Marks a payment request sent, with the PDF sent (a file id): it can be paid from now on.",
      input: z.object({ paymentRequestId: id, fileId: id.optional() }),
      output: paymentRequest,
      run: (database, input) => sendPaymentRequest(database, input, options),
    }),
    "payment-request-cancel": operation({
      name: "payment-request-cancel",
      way: "delete",
      description: "Cancels a payment request with a reason; refused while money is on it (refund or move it first).",
      input: z.object({ paymentRequestId: id, reason }),
      output: paymentRequest,
      run: (database, input) => cancelPaymentRequest(database, input, options),
    }),
    "payment-request-checkout-create": operation({
      name: "payment-request-checkout-create",
      way: "write",
      description:
        "Makes a fresh provider checkout for what a sent payment request still owes, with the methods offered for that amount and payer (or the one picked), and answers the address to send the payer to.",
      input: z.object({
        paymentRequestId: id,
        method: z.enum(ONLINE_PAYMENT_METHODS).optional(),
        locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
        successUrl: z.url({ protocol: /^https?$/ }),
        cancelUrl: z.url({ protocol: /^https?$/ }),
      }),
      output: z.object({ checkout, url: z.url(), methods: z.array(z.enum(ONLINE_PAYMENT_METHODS)) }),
      run: (database, input) => createCheckout(database, input, options),
    }),
    "payment-request-checkout-list": operation({
      name: "payment-request-checkout-list",
      way: "read",
      description:
        "Lists a payment request's checkouts, newest first, with their states (open, in-progress, paid, failed, expired).",
      input: z.object({ paymentRequestId: id }),
      output: z.object({ items: z.array(checkout) }),
      run: async (database, { paymentRequestId }) => ({
        items: await readCheckouts(database, { paymentRequestId }, options.currency),
      }),
    }),
    "payment-list": operation({
      name: "payment-list",
      way: "read",
      description:
        "Lists payments, the latest received first, optionally of one payer or covering one payment request.",
      input: z.object({ payerPartyId: id.optional(), paymentRequestId: id.optional(), ...page }),
      output: z.object({ items: z.array(payment), nextCursor: z.string().nullable() }),
      run: (database, input) => listPayments(database, input, options),
    }),
    "payment-read": operation({
      name: "payment-read",
      way: "read",
      description: "Reads one payment: its method, source, allocations, refunds and disputes.",
      input: z.object({ paymentId: id }),
      output: payment,
      run: async (database, input) => {
        const found = await readPayment(database, input, options);
        if (!found) throw new PaymentRefusal("payment-missing");
        return found;
      },
    }),
    "payment-record": operation({
      name: "payment-record",
      way: "create",
      description:
        "Records money received by hand (cash, a transfer to the company's account, a credit used) with a reference, placed on requests: given amounts, or requests in order each filled to what it owes.",
      input: z.object({
        payerPartyId: id,
        amount: money,
        method: z.enum(PAYMENT_METHODS),
        reference: z.string().max(REFERENCE_MAXIMUM_LENGTH * 2),
        receivedAt: instant.optional(),
        ...placement,
      }),
      output: payment,
      run: (database, { allocations: given, paymentRequestIds, ...input }) =>
        recordPayment(database, { ...input, ...placementOf({ allocations: given, paymentRequestIds }) }, options),
    }),
    "payment-allocate": operation({
      name: "payment-allocate",
      way: "create",
      description: "Places what a payment still has unallocated on requests: given amounts, or requests in order.",
      input: z.object({ paymentId: id, ...placement }),
      output: payment,
      run: (database, { paymentId, ...input }) => {
        const placed = placementOf(input);
        if (!placed) throw new PaymentRefusal("payment-request-missing");
        return allocatePaymentToRequests(database, { paymentId, ...placed }, options);
      },
    }),
    "payment-refund": operation({
      name: "payment-refund",
      way: "delete",
      description:
        "Refunds part or all of a payment with a reason: through the provider for a payment made through it (pending until it confirms), at once for one recorded by hand. The requests it covered stay paid (their refunded amount grows); a refund never reopens one.",
      input: z.object({ paymentId: id, amount: money, reason }),
      output: refund,
      run: (database, input) => refundPayment(database, input, options),
    }),
  };
}
