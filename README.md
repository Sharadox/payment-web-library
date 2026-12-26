# @sharadox/payment-web-library

Payments for web applications: payment requests by percentage or amount, payment schedules, payments by method,
allocations, refunds, disputes and credits, behind a provider interface with a Stripe adapter (cards, MB WAY,
Multibanco, bank transfer) and webhooks verified by signature and handled once per event.

- **Generic:** nothing names a company. The company's rules are `PaymentOptions` (currency, time zone, provider,
  the methods offered, how numbers are made) and the schedules it passes: Luis Pires Decor's "50% to accept, the rest
  before collection or delivery" is `TEST_PAYMENT_SCHEDULE`, one configuration among any.
- **Money** is `@sharadox/money-web-library`'s `Money` (whole minor units and a currency): shares split to the cent
  (`splitMoney`), payments placed in order (`allocatePayment`). Never a float.
- **The Database rules:** Postgres tables built with `@sharadox/database-web-library`'s helpers: UUIDv7 ids, the audit
  columns on every table, one table per type (a request's kind, a payment's method and source), presence tables for
  facts (sent, canceled, refund succeeded…), and triggers that refuse at commit what money can't do (placing more than
  a payment brought or a request asks, refunding more than was paid).
- **No other domain library:** payers are party-web-library's Parties, files file-web-library's, schedule steps the
  quotation's, all named by id only (`PAYMENT_OUTSIDE_REFERENCES`); the application composing them adds the foreign
  keys. Invoices, gates, commissions and emails are the application's: every change calls the injected `onEvent` in
  its own transaction.
- **Agent-first:** every action is a declared operation (`createPaymentOperations`) with zod schemas; the webhook is a
  route handler proven by the provider's signature.
- **Screens:** a request's card (the client's payment page, with Pay per method), the Payment Requests and Payments Received
  sections (staff: add, send, cancel, record, refund), in English and Portuguese, made of
  `@sharadox/interface-web-library`'s pieces.

## Install

```sh
pnpm add @sharadox/payment-web-library
pnpm add -D @electric-sql/pglite   # for createTestPaymentDatabase in tests
```

The screens need React 19 (client components); everything else runs on the server with Kysely. The Stripe adapter uses
the official `stripe` package (a dependency).

## Configuration

Where the tables go is given to `migratePayment`:

| Option       | Default                       | Meaning                                                       |
| ------------ | ----------------------------- | ------------------------------------------------------------- |
| `schema`     | `platform`                    | The schema of the tables (made when missing)                  |
| `actorTable` | `account.application_account` | Whoever acts, which the audit columns `created_by`… reference |

Give the same options every time: the migrations are checksummed and recorded in `<schema>.payment_migration`. Who acts
is the transaction setting `<schema>.actor` (account-web-library's `asActor` sets it); unset means a system job. The
functions run with the schema first in the connection's search path (`createDatabase({ schema: "platform" })`).

The functions take `PaymentOptions`:

```ts
import { createStripePaymentProvider } from "@sharadox/payment-web-library/stripe-payment-provider";
import {
  PORTUGAL_PAYMENT_METHOD_OFFERS,
  selectPaymentMethods,
} from "@sharadox/payment-web-library/payment-method-select";

const options: PaymentOptions = {
  currency: "EUR",
  timeZone: "Europe/Lisbon",
  provider: createStripePaymentProvider({
    secretKey: process.env.STRIPE_SECRET_KEY!,
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
  }),
  branch: process.env.VERCEL_GIT_COMMIT_REF, // ignore other deployments' events on a shared Stripe account
  methods: (amount, payer) => selectPaymentMethods(amount, payer, PORTUGAL_PAYMENT_METHOD_OFFERS),
  readPayer: async (transaction, partyId) => ({ partyId, kind: "consumer", name: "…", email: "…" }), // the Parties
  onEvent: async (event, transaction) => {
    // "payment-request-paid": issue the invoice, open the gate, earn the referral's commission…
  },
};
```

## Example

```ts
import { migratePayment } from "@sharadox/payment-web-library/payment-migrate";
import { createScheduledPaymentRequests } from "@sharadox/payment-web-library/payment-request-schedule";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import { createCheckout } from "@sharadox/payment-web-library/checkout-create";
import { createPaymentWebhookRoute } from "@sharadox/payment-web-library/payment-webhook-route";

await migratePayment(database); // a deploy step

// A quotation of 885,31 € is accepted: 50% now (opens the start), the rest before the delivery.
const steps = [
  { key: "deposit", basisPoints: 5000, when: "acceptance", gate: "start" },
  { key: "remaining", basisPoints: 5000, when: "before-delivery", gate: "delivery" },
] as const;
const [deposit] = await createScheduledPaymentRequests(
  database,
  {
    payerPartyId,
    total: { amount: 88_531, currency: "EUR" },
    steps,
    dueDate: "2027-03-01",
    dueDates: { deposit: "2027-01-08" },
  },
  options,
); // 442,66 € and 442,65 €
await sendPaymentRequest(database, { paymentRequestId: deposit!.id, fileId: pdfFileId }, options);

// The client presses Pay with MB WAY on the payment page.
const { url } = await createCheckout(
  database,
  { paymentRequestId: deposit!.id, method: "mb-way", locale: "pt", successUrl, cancelUrl },
  options,
);
// … redirect to url; Stripe calls the webhook when the money arrives:
export const POST = createPaymentWebhookRoute({ database, options }); // src/app/api/stripe/webhook/route.ts
```

## States

A request is `draft` until sent; then `sent`, `overdue` (past its due day in the company's time zone while owing),
`partly-paid`, or `paid` once its allocations (what was paid toward it, refunds aside) reach its amount; `canceled` (with a reason) only while
nothing is on it. A payment brings an amount by a method and is placed on requests (allocations); what isn't placed
is its credit, placed later or refunded. A refund gives back the unplaced money first, then the latest allocations,
and the requests they covered stay paid: a refund never reopens a request nor closes again a gate its payment
opened; the request's `refunded` shows what was given back (the card shows "Refunded · €20.00" beside "Paid", and no
Pay button). Through the provider a refund is `pending` until the provider confirms
(`succeeded` or `failed`). A checkout is `open`, `in-progress` (a Multibanco voucher or a transfer on its way),
`paid`, `failed` or `expired`.

## Tables

All in the schema given, each with `id` (UUIDv7) and `created_at`, `created_by`, `last_updated_at`, `last_updated_by`.

| Table                                                                          | Columns                                                                             | Rule                                                                      |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `payment_request`                                                              | `payer_party_id`, `number` (unique on `lower`), `amount` (> 0), `due_date`          | `payer_party_id` keyed by the application                                 |
| `payment_request_percentage` / `_fixed`                                        | `basis_points`, `base_amount` / nothing                                             | Exactly one per request                                                   |
| `payment_request_step`                                                         | `payment_schedule_step_id` (unique)                                                 | The quotation's step it bills, keyed by the application                   |
| `payment_request_gate_start` / `_gate_delivery`                                | `payment_request_id` (unique)                                                       | Paid, it opens the start or the delivery (`onEvent`)                      |
| `payment_request_sent` / `_canceled` / `_file`                                 | `payment_request_id`; `reason_text` (1–2,000); `file_id`                            | No allocation on a canceled request                                       |
| `payment`                                                                      | `payer_party_id`, `amount` (> 0), `received_at`                                     |                                                                           |
| `payment_card`, `_mb_way`, `_multibanco`, `_bank_transfer`, `_cash`, `_credit` | `payment_id` (unique)                                                               | Exactly one method                                                        |
| `payment_stripe` / `payment_manual`                                            | `stripe_payment_intent_id` (unique), `stripe_checkout_session_id` / `reference`     | Exactly one source                                                        |
| `payment_allocation`                                                           | `payment_id`, `payment_request_id` (unique pair), `amount` (> 0)                    | Never more than the payment brought, net of refunds, nor the request asks |
| `refund`                                                                       | `payment_id` **RESTRICT**, `amount`, `reason_text`                                  | Never more than the payment brought                                       |
| `refund_stripe`, `refund_succeeded` / `refund_failed`                          | `stripe_refund_id` (unique); `refund_id`                                            | At most one outcome                                                       |
| `refund_allocation`                                                            | `refund_id`, `payment_allocation_id`, `amount`                                      | What each allocation gave back                                            |
| `dispute`, `dispute_won` / `dispute_lost`                                      | `payment_id`, `stripe_dispute_id` (unique), `amount`                                | At most one outcome                                                       |
| `checkout`, `checkout_completed` / `_expired` / `_failed`                      | `payment_request_id`, `stripe_checkout_session_id` (unique), `amount`, `expires_at` | Failed only once completed                                                |
| `provider_event`                                                               | `provider_identifier`, `event_id` (unique pair)                                     | Each event handled once; swept after 90 days                              |
| `stripe_customer`                                                              | `party_id` (unique), `stripe_customer_id` (unique)                                  | Kept for bank transfers (a customer balance)                              |

## API

Each export has its own entry point (`@sharadox/payment-web-library/<name>`). Functions take a
`Kysely<PaymentDatabase>` and throw `PaymentRefusal` (with a `reason`) when they refuse; anything else thrown is a
crash. Each runs in the caller's transaction when given one.

### Database

- **`payment-migration`** `createPaymentMigrations(options?)` → `Migration[]`; `PAYMENT_MIGRATION_TABLE`
  (`payment_migration`); `PAYMENT_TABLES`; `PAYMENT_OUTSIDE_REFERENCES`.
- **`payment-migrate`** `migratePayment(database, options?)` → names applied.
- **`payment-database`** (types) `PaymentDatabase` and each table's row type.
- **`test-payment-database`** `createTestPaymentDatabase()` → `{ database, close, createActor }` (PGlite, migrated).

### Payment requests

- **`payment-request-create`** `createPaymentRequest(database, { payerPartyId, dueDate, amount | percentage, number?, gates? }, options)` → `PaymentRequest` (a draft).
- **`payment-request-schedule`** `createScheduledPaymentRequests(database, { payerPartyId, total, steps, dueDate, dueDates? }, options)` → `PaymentRequest[]`.
- **`payment-schedule-plan`** `planPaymentSchedule(total, steps)` → each step's amount, split to the cent (the last takes the rest).
- **`payment-request-update`** `updatePaymentRequest(database, { paymentRequestId, amount? | percentage?, dueDate? }, options)`.
- **`payment-request-send`** `sendPaymentRequest(database, { paymentRequestId, fileId? }, options)`.
- **`payment-request-cancel`** `cancelPaymentRequest(database, { paymentRequestId, reason }, options)`.
- **`payment-request-read`** `readPaymentRequest(database, { paymentRequestId }, options)` → `PaymentRequest | undefined`.
- **`payment-request-list`** `listPaymentRequests(database, { payerPartyId?, paymentRequestIds?, state?, cursor?, limit? }, options)` → `{ items, nextCursor }`, soonest due first.

### Payments and refunds

- **`payment-record`** `recordPayment(database, { payerPartyId, amount, method, reference, receivedAt?, allocations? | paymentRequestIds? }, options)` → `Payment` (money received by hand).
- **`payment-allocate`** `allocatePaymentToRequests(database, { paymentId, allocations | paymentRequestIds }, options)` → `Payment`.
- **`payment-read`** `readPayment(database, { paymentId }, options)`; **`payment-list`** `listPayments(database, { payerPartyId?, paymentRequestId?, cursor?, limit? }, options)`, the latest first.
- **`refund-create`** `refundPayment(database, { paymentId, amount, reason }, options)` → `Refund` (through the provider for a payment made through it).

### Checkouts, providers and webhooks

- **`payment-method-select`** `selectPaymentMethods(amount, payer, offers)` → the methods offered (the first offer
  that fits, within Stripe's limits); `DEFAULT_PAYMENT_METHOD_OFFERS` (card), `PORTUGAL_PAYMENT_METHOD_OFFERS`.
- **`checkout-create`** `createCheckout(database, { paymentRequestId, method?, locale, successUrl, cancelUrl }, options)` → `{ checkout, url, methods }`.
- **`checkout-query`** `readCheckouts(database, { checkoutIds } | { paymentRequestId }, currency)`.
- **`payment-provider`** (types) `PaymentProvider` { `identifier`, `createCheckoutSession`, `createRefund`,
  `createCustomer`, `readEvent` } and `ProviderEvent`, `ProviderChange`.
- **`stripe-payment-provider`** `createStripePaymentProvider({ secretKey, webhookSecret, checkoutMinutes? (30–1440, 60), bankTransferCountry? ("PT"), signatureTolerance? (300 s), now?, fetch? })`; `STRIPE_METHOD_TYPES`.
- **`memory-payment-provider`** `createMemoryPaymentProvider({ secret?, baseUrl?, now?, refundState? })`: the same
  interface in memory, with `pay`, `settle`, `expire`, `updateRefund`, `dispute`, `closeDispute` answering signed
  webhooks (`MEMORY_SIGNATURE_HEADER`), for tests and development without keys.
- **`provider-event-handle`** `handleProviderEvent(database, event, options)` → `"handled" | "duplicate" | "ignored"`.
- **`payment-webhook-route`** `createPaymentWebhookRoute({ database, options })` → `(request) => Response` (200, 400 for
  a bad signature, 503 to be sent again).
- **`provider-event-sweep`** `sweepProviderEvents(database, { now, days? })` (a daily job; `PROVIDER_EVENT_KEPT_DAYS` 90).
- **`payment-signature-error`** `PaymentSignatureError`, `isPaymentSignatureError` (by the error's `name`, so another bundled copy's class is recognized too).

### Operations, words and screens

- **`payment-operation`** `createPaymentOperations(options)`: `payment-request-list`, `-read`, `-create`, `-schedule`,
  `-update`, `-send`, `-cancel`, `-checkout-create`, `-checkout-list`, `payment-list`, `-read`, `-record`, `-allocate`,
  `-refund`, each `{ name, way, description, input, output, run }`.
- **`payment-words`** `PAYMENT_WORDS`, `say`, `explainPaymentRefusal`, `stateWords`, `methodWords`,
  `refundStateWords`, `formatDay`, `dateFieldWords`, `PAYMENT_LOCALE_TAGS`; **`payment-tone`** `PAYMENT_REQUEST_TONE`,
  `REFUND_TONE`.
- **`payment-request-card`** `<PaymentRequestCard locale request? methods? onPay? navigate? onSend? onCancel? title? />`.
  Without `request`, its pending look (skeletons, no actions), for a caller's own `Suspense` fallback.
- **`payment-request-section`** `<PaymentRequestSection locale currency today requests … onCreate? />` (Add Request's
  form stays open while the server answers; refused, it stays as typed, the refusal on its field). A sub-section
  (interface `Section` level 3) with no card around it: Add Request in its heading's row, each request a bare row.
- **`payment-section`** `<PaymentSection locale currency timeZone? payments requests? payers? defaultPayerPartyId? recordMethods? onRecord? onRefund? />` (each payment's day on the company's clock, `timeZone`, `UTC` unless told, so the server's draw hydrates as is; Refund's form stays open while the server answers; refused, it stays as typed, the
  refusal on its field). A sub-section with no card around it, Record Payment in its heading's row.
  Record Payment asks, when `payers` (`{ partyId, name }[]`) are given, who paid (`defaultPayerPartyId`, else the first)
  and sends `payerPartyId` in `onRecord`'s record; it then offers only the chosen payer's `requests` (each may carry its
  `payerPartyId`) and those without one. It offers every method (`PAYMENT_METHODS`, cash first) unless
  `recordMethods` says otherwise. An amount or reference that can't be sent keeps the form open with its error; a
  refused record goes from the list with an error notification, and the form opens again as typed, the refusal beside
  its field (amount, method, reference, request, payer) or at the form's end.
- **`payment-refusal`** `PaymentRefusal`, `isPaymentRefusal`; **`payment`** the constants and types.

## Events

`onEvent` receives ids only: `payment-request-created`, `-updated`, `-sent`, `-canceled`, `-paid` (its allocations,
refunds aside, reached its amount), `-reopened` (its amount was raised above what was paid; never a refund), `payment-recorded` (by hand),
`payment-allocated`, `refund-created`, `-succeeded`, `-failed`, `dispute-created`, `-won`, `-lost`,
`checkout-created`, `-completed` (the money arrived through the provider), `-expired`, `-failed`. A lost dispute
doesn't reopen a request by itself: staff decide (refund, or record the money again).

## Stripe

Checkout Sessions with `allowed_payment_method_types` (API `2026-12-16`): card, `mb_way`, `multibanco` and
`customer_balance` (an EU bank transfer to the customer's virtual IBAN); each method must be turned on in the Stripe
Dashboard. Adaptive Pricing is turned off in every session (`adaptive_pricing: { enabled: false }`), so the payer
pays in the request's currency (euros), never a converted amount. Every session carries the checkout, request and branch in its metadata; every call an idempotency key
(`checkout-<id>`, `refund-<id>`, `customer-<party id>`). The webhook reads `checkout.session.completed`,
`.async_payment_succeeded`, `.async_payment_failed`, `.expired`, `payment_intent.succeeded`, `.processing`,
`.payment_failed`, `charge.refunded`, `refund.updated`, `refund.failed`, `charge.dispute.created` and `.closed`; any
other event is answered and ignored.
