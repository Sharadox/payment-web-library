# Changelog

What changed in each version of `@sharadox/payment-web-library`, newest first.

## 0.2.2

The Stripe client sends no telemetry (telemetry: false): no request timings, no machine description, no telemetry id file.

## 0.2.1

PaymentSection writes each payment's day on the company's clock (timeZone, UTC unless told), so a page drawn on the server hydrates without a mismatch.

## 0.2.0

Payment Requests and Payments are sub-sections (interface Section level 3) with no card around them: Add Request and Record Payment in their heading's row, a request's title one level under. No card inside a card: a job's payment requests are rows of one card (PaymentRequestCard bare), Add Request and Record Payment on the heading's line, Cancel Request and Refund secondary buttons, the amounts in one compact row. Then development's 0.1.16 (below) folded in. Then development's 0.1.17 (below) folded in. The payments sub-section is called Payments Received (Pagamentos Recebidos), never the same name as the page section around it.

## 0.1.17

interface-web-library 0.5.13: on a phone a card's buttons share the row even when drawn wide.

## 0.1.16

interface-web-library 0.5.12: a card's actions on one row, open lists never painted over.

## 0.1.15

One copy of each library: interface 0.5.11-development.80, money 0.1.10-development.36.

## 0.1.14

Titled cards and sections say what they are, in plain words (English and Portuguese); a unit test checks none goes without. Interface 0.5.10, money 0.1.9.

## 0.1.13

interface-web-library 0.5.9 (notifications above dialogs) and the builds using it.

## 0.1.12

Built with interface-web-library 0.5.8-development.69 and the newest file and money builds.

## 0.1.11

Add Request and Refund keep their forms open while the server answers (their button shows the loader): a refused one stays as typed, the refusal on its field, instead of closing and losing it.

## 0.1.10

A payment request's Cancel Request dialog fits a phone: its buttons wrap instead of reaching past the dialog's width. Uses interface-web-library 0.5.7-development.66 and money-web-library 0.1.6-development.24.

## 0.1.9

Uses the newest development builds (web-library 0.12.1-development.75, interface-web-library 0.5.5-development.59 and the libraries below them), so the Luis Pires Decor sites install one copy of each.

## 0.1.8

A refund never reopens a payment request: its state follows what was paid toward it, refunds aside, so the gates its payment opened stay open; the request carries `refunded` and its card shows "Refunded · €20.00" beside "Paid" (no Pay button). Refunds no longer announce payment-request-reopened.

## 0.1.7

Uses interface-web-library 0.5.4-development.56 (and money-web-library 0.1.4-development.17, file-web-library 0.1.7-development.25 where it uses them), so the platform installs one copy of each.

## 0.1.6

PaymentRequestCard accepts no request: its pending look (skeletons, no actions), for a caller's own fallback.

## 0.1.5

Stripe Checkout no longer offers a currency conversion (Adaptive Pricing off): payers pay in euros. Record Payment asks who paid (new payers and defaultPayerPartyId properties, sent as payerPartyId), offers every payment method, keeps what was typed when something can't be sent, and opens again as typed with the error in place when the server refuses.

## 0.1.4

interface-web-library 0.5.3: one copy.

## 0.1.3

isPaymentSignatureError recognizes the error by its name, so another bundled copy's PaymentSignatureError (Next.js bundles pages and routes apart) is recognized too.

## 0.1.2

PaymentSection puts Record Payment in a row of its own before the list (it overlapped the list at 320 px), and its buttons wrap. Moves to interface-web-library 0.5.2-development.50 and money-web-library 0.1.2-development.11, the one interface build every site shares.

## 0.1.1

Pins the platform's shared development builds: interface-web-library 0.5.0-development.43 and money-web-library 0.1.1-development.7, so every platform library gets one copy of each.

## 0.1.0

Payment requests (a fixed amount or a percentage of a total, due by a day, opening the start or the delivery), payment schedules split to the cent (Luis Pires Decor's 50% on acceptance and the rest before delivery is `TEST_PAYMENT_SCHEDULE`, a configuration, not a rule), payments by method (card, MB WAY, Multibanco, bank transfer, cash, credit) placed on requests, refunds, disputes and credits; a provider interface with a Stripe adapter (Checkout Sessions, refunds, customers, webhooks verified by signature) and a memory one for tests; webhooks handled once per event id; the methods offered for an amount and a payer; the operations for agents; and the screens (a request's card with Pay, the Payment Requests and Payments sections) in English and Portuguese. Started from the Sharadox library template.
