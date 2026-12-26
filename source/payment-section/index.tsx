"use client";
import { Suspense, use, useMemo, useRef, useState } from "react";
import { Button } from "@sharadox/interface-web-library/button";
import { Section } from "@sharadox/interface-web-library/section";
import { Dialog } from "@sharadox/interface-web-library/dialog";
import { EmptyState } from "@sharadox/interface-web-library/empty-state";
import { Select } from "@sharadox/interface-web-library/select";
import { SkeletonValue } from "@sharadox/interface-web-library/skeleton-value";
import { StatusBadge } from "@sharadox/interface-web-library/status-badge";
import { TextArea } from "@sharadox/interface-web-library/text-area";
import { TextField } from "@sharadox/interface-web-library/text-field";
import { useOptimisticList } from "@sharadox/interface-web-library/optimistic-list";
import { useScreenAction } from "@sharadox/interface-web-library/screen-action";
import { createMoney } from "@sharadox/money-web-library/money";
import { MoneyField } from "@sharadox/money-web-library/money-field";
import { formatMoney } from "@sharadox/money-web-library/money-format";
import {
  PAYMENT_METHODS,
  REASON_MAXIMUM_LENGTH,
  REFERENCE_MAXIMUM_LENGTH,
} from "@sharadox/payment-web-library/payment";
import { REFUND_TONE } from "@sharadox/payment-web-library/payment-tone";
import {
  explainPaymentRefusal,
  methodWords,
  PAYMENT_LOCALE_TAGS,
  PAYMENT_WORDS,
  refundStateWords,
  say,
} from "@sharadox/payment-web-library/payment-words";
import styles from "./index.module.scss";
import type { ScreenAnswer } from "@sharadox/interface-web-library/screen-action/type";
import type { Money } from "@sharadox/money-web-library/money/type";
import type { PaymentSectionProperties } from "@sharadox/payment-web-library/payment-section/type";
import type { Payment, PaymentMethod } from "@sharadox/payment-web-library/payment/type";

type Shown = Omit<PaymentSectionProperties, "payments"> & { payments: readonly Payment[] | undefined };

const OLDEST_FIRST = "";
/** Every method, cash first: what staff record by hand most. */
const DEFAULT_RECORD_METHODS: readonly PaymentMethod[] = [
  "cash",
  ...PAYMENT_METHODS.filter((method) => method !== "cash"),
];

/** Where Record Payment shows a refusal: beside its field, or at the form's end. */
type RecordField = "amount" | "method" | "reference" | "request" | "payer" | "form";

/** The field each refusal of `payment-record` is about; any other shows at the form's end. */
const REFUSAL_FIELDS: Readonly<Record<string, RecordField>> = {
  "amount-invalid": "amount",
  "allocation-too-large": "amount",
  "reference-invalid": "reference",
  "method-invalid": "method",
  "method-unavailable": "method",
  "payment-request-missing": "request",
  "payment-request-canceled": "request",
  "payment-request-not-sent": "request",
  "payment-request-paid": "request",
  "payer-missing": "payer",
};

/** What was typed into Record Payment, kept to open the form again as it was when the server refuses. */
interface RecordDraft {
  amount: Money;
  method: PaymentMethod;
  reference: string;
  request: string;
}

/** What a payment brought, net of refunds, can still be refunded. */
const refundable = (payment: Payment) => payment.amount.amount - payment.refunded.amount;

/** The sub-section: Record Payment in its heading's row, then each payment with its method, allocations, refunds and Refund. */
function SectionView(properties: Shown) {
  const { locale, currency, payments, requests = [], onRecord, onRefund, timeZone = "UTC" } = properties;
  const tag = PAYMENT_LOCALE_TAGS[locale];
  const words = useMemo(
    () => ({
      done: say(PAYMENT_WORDS.common.done, locale),
      failed: say(PAYMENT_WORDS.common.failed, locale),
      explain: (refusal: { reason: string }) => explainPaymentRefusal(refusal, locale),
    }),
    [locale],
  );
  const run = useScreenAction(words);
  const list = useOptimisticList(payments ?? [], (payment) => payment.id);
  const [recording, setRecording] = useState(false);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const recorded = useRef(0);
  const requestWords = (id: string) => requests.find((request) => request.id === id)?.label ?? id;
  const methods = properties.recordMethods ?? DEFAULT_RECORD_METHODS;
  const { payers } = properties;
  const firstPayer = properties.defaultPayerPartyId ?? payers?.[0]?.partyId;
  const [payer, setPayer] = useState(firstPayer);
  const [draft, setDraft] = useState<RecordDraft | null>(null);
  const [recordError, setRecordError] = useState<{ field: RecordField; message: string } | null>(null);
  const errorOf = (field: RecordField) => (recordError?.field === field ? recordError.message : null);
  const errorLine = (field: RecordField) =>
    recordError?.field === field && (
      <p className={styles.error} role="alert">
        {recordError.message}
      </p>
    );
  const forget = () => setRecordError(null);
  const offered = requests.filter(
    (request) => payers === undefined || request.payerPartyId === undefined || request.payerPartyId === payer,
  );
  const begin = () => {
    setDraft(null);
    setRecordError(null);
    setPayer(firstPayer);
    setRecording(true);
  };

  const record = (
    <form
      className={styles.form}
      onChange={forget}
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const amount = createMoney(Number(data.get("amount")), currency);
        const method = String(data.get("method")) as PaymentMethod;
        const reference = String(data.get("reference")).trim();
        const placed = String(data.get("request") ?? OLDEST_FIRST);
        // What can't be sent never leaves the form: it stays open as typed, the error on its field.
        if (!(amount.amount > 0)) {
          setRecordError({ field: "amount", message: say(PAYMENT_WORDS.refusal["amount-invalid"], locale) });
          return;
        }
        if (reference === "" || reference.length > REFERENCE_MAXIMUM_LENGTH) {
          setRecordError({ field: "reference", message: say(PAYMENT_WORDS.refusal["reference-invalid"], locale) });
          return;
        }
        const chosen = payer;
        setRecordError(null);
        setRecording(false);
        recorded.current += 1;
        const shown: Payment = {
          id: `recording-${recorded.current}`,
          payerPartyId: chosen ?? "",
          amount,
          receivedAt: new Date(),
          method,
          source: { type: "manual", reference },
          allocations: [],
          refunded: createMoney(0, currency),
          unallocated: amount,
          refunds: [],
          disputes: [],
        };
        const answered: { answer?: ScreenAnswer } = {};
        const kept = await list.add(shown, () =>
          run(
            async () =>
              (answered.answer = await onRecord!({
                ...(chosen !== undefined && { payerPartyId: chosen }),
                amount,
                method,
                reference,
                ...(placed !== OLDEST_FIRST && { paymentRequestId: placed }),
              })),
            say(PAYMENT_WORDS.payment.recorded, locale),
          ),
        );
        if (kept) return;
        // Refused (or failed): the row went with a notification; the form opens again as typed, the error in place.
        const { answer } = answered;
        setDraft({ amount, method, reference, request: placed });
        setPayer(chosen);
        setRecordError(
          answer
            ? { field: REFUSAL_FIELDS[answer.reason] ?? "form", message: words.explain(answer) }
            : { field: "form", message: words.failed },
        );
        setRecording(true);
      }}
    >
      {payers && (
        <>
          <Select
            label={say(PAYMENT_WORDS.payment.payer, locale)}
            options={payers.map(({ partyId, name }) => ({ value: partyId, label: name }))}
            value={payer}
            onChange={(value) => {
              setPayer(value);
              forget();
            }}
          />
          {errorLine("payer")}
        </>
      )}
      <MoneyField
        label={say(PAYMENT_WORDS.request.amount, locale)}
        name="amount"
        currency={currency}
        locale={tag}
        {...(draft && { defaultValue: draft.amount })}
        invalidError={say(PAYMENT_WORDS.common.invalidAmount, locale)}
        error={errorOf("amount")}
        required
      />
      <Select
        label={say(PAYMENT_WORDS.payment.method, locale)}
        name="method"
        options={methods.map((method) => ({ value: method, label: methodWords(method, locale) }))}
        defaultValue={draft?.method ?? methods[0]}
        onChange={forget}
      />
      {errorLine("method")}
      <TextField
        label={say(PAYMENT_WORDS.payment.reference, locale)}
        name="reference"
        defaultValue={draft?.reference}
        error={errorOf("reference")}
        required
        maxLength={REFERENCE_MAXIMUM_LENGTH}
      />
      {offered.length > 0 && (
        <>
          <Select
            key={payer}
            label={say(PAYMENT_WORDS.payment.request, locale)}
            name="request"
            options={[
              { value: OLDEST_FIRST, label: say(PAYMENT_WORDS.payment.oldestFirst, locale) },
              ...offered.map(({ id, label }) => ({ value: id, label })),
            ]}
            defaultValue={offered.some((request) => request.id === draft?.request) ? draft!.request : OLDEST_FIRST}
            onChange={forget}
          />
          {errorLine("request")}
        </>
      )}
      {errorLine("form")}
      <div className={styles.buttons}>
        <Button type="button" look="plain" onClick={() => setRecording(false)}>
          {say(PAYMENT_WORDS.common.cancel, locale)}
        </Button>
        <Button type="submit" look="primary">
          {say(PAYMENT_WORDS.common.save, locale)}
        </Button>
      </div>
    </form>
  );

  const add = onRecord && (
    <Button look="secondary" icon="plus" disabled={payments === undefined || recording} onClick={begin}>
      {say(PAYMENT_WORDS.payment.record, locale)}
    </Button>
  );
  // The server answering Refund, and its refusal, shown on the field it is about with everything typed kept.
  const [refundSaving, setRefundSaving] = useState(false);
  const [refundRefusal, setRefundRefusal] = useState<ScreenAnswer>(null);
  const refundError = (field: "amount" | "reason") =>
    refundRefusal && REFUND_REFUSAL_FIELD[refundRefusal.reason] === field
      ? explainPaymentRefusal(refundRefusal, locale)
      : null;
  const close = () => {
    setRefundRefusal(null);
    setRefunding(null);
  };
  return (
    <Section
      level={3}
      title={say(PAYMENT_WORDS.payment.payments, locale)}
      description={say(PAYMENT_WORDS.payment.paymentsText, locale)}
      action={add || undefined}
    >
      {recording && record}
      {payments === undefined ? (
        <SkeletonValue width="24ch" label={say(PAYMENT_WORDS.common.loading, locale)} />
      ) : list.items.length === 0 ? (
        <EmptyState
          compact
          title={say(PAYMENT_WORDS.payment.noPayments, locale)}
          description={say(PAYMENT_WORDS.payment.noPaymentsText, locale)}
        />
      ) : (
        <ul className={styles.list}>
          {list.items.map(({ item: payment, pending }) => (
            <li
              key={payment.id}
              className={pending ? `${styles.item} ${styles.pending}` : styles.item}
              aria-busy={pending || undefined}
            >
              <div className={styles.text}>
                <strong>{`${formatMoney(payment.amount, tag)} · ${methodWords(payment.method, locale)}`}</strong>
                <small>
                  {[
                    new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeZone }).format(payment.receivedAt),
                    payment.source.type === "manual" ? payment.source.reference : payment.source.paymentIntentId,
                  ].join(" · ")}
                </small>
                {payment.allocations.map((allocation) => (
                  <small key={allocation.id}>
                    {`${requestWords(allocation.paymentRequestId)}: ${formatMoney(allocation.amount, tag)}`}
                  </small>
                ))}
                {payment.unallocated.amount > 0 && (
                  <small>{`${say(PAYMENT_WORDS.payment.unallocated, locale)}: ${formatMoney(payment.unallocated, tag)}`}</small>
                )}
                {(payment.refunds.length > 0 || payment.disputes.length > 0) && (
                  <span className={styles.badges}>
                    {payment.refunds.map((refund) => (
                      <StatusBadge key={refund.id} tone={REFUND_TONE[refund.state]}>
                        {`${refundStateWords(refund.state, locale)} · ${formatMoney(refund.amount, tag)}`}
                      </StatusBadge>
                    ))}
                    {payment.disputes.map((dispute) => (
                      <StatusBadge key={dispute.id} tone={dispute.state === "won" ? "neutral" : "danger"}>
                        {`${say(PAYMENT_WORDS.payment.disputed, locale)} · ${formatMoney(dispute.amount, tag)}`}
                      </StatusBadge>
                    ))}
                  </span>
                )}
              </div>
              {onRefund && refundable(payment) > 0 && (
                <div className={styles.buttons}>
                  <Button look="secondary" disabled={pending} onClick={() => setRefunding(payment)}>
                    {say(PAYMENT_WORDS.payment.refund, locale)}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={refunding !== null}
        onClose={close}
        title={say(PAYMENT_WORDS.payment.refundTitle, locale)}
        closeLabel={say(PAYMENT_WORDS.common.close, locale)}
      >
        {refunding && (
          <form
            className={styles.form}
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const payment = refunding;
              // The form stays open, waiting: done, it closes; refused, it stays as typed.
              let answer = null as ScreenAnswer;
              setRefundRefusal(null);
              setRefundSaving(true);
              const done = await run(
                async () =>
                  (answer = await onRefund!(payment, {
                    amount: createMoney(Number(data.get("amount")), currency),
                    reason: String(data.get("reason")).trim(),
                  })),
                say(PAYMENT_WORDS.payment.refundedText, locale),
              );
              setRefundSaving(false);
              setRefundRefusal(answer);
              setRefunding((open) => (done ? null : open));
            }}
          >
            <MoneyField
              label={say(PAYMENT_WORDS.request.amount, locale)}
              name="amount"
              currency={currency}
              locale={tag}
              defaultValue={createMoney(refundable(refunding), currency)}
              invalidError={say(PAYMENT_WORDS.common.invalidAmount, locale)}
              required
              error={refundError("amount")}
            />
            <TextArea
              label={say(PAYMENT_WORDS.request.reason, locale)}
              name="reason"
              rows={3}
              required
              maxLength={REASON_MAXIMUM_LENGTH}
              error={refundError("reason")}
            />
            <div className={styles.buttons}>
              <Button type="button" look="plain" onClick={close}>
                {say(PAYMENT_WORDS.common.cancel, locale)}
              </Button>
              <Button
                type="submit"
                look="danger"
                pending={refundSaving}
                pendingLabel={say(PAYMENT_WORDS.common.saving, locale)}
              >
                {say(PAYMENT_WORDS.payment.refund, locale)}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </Section>
  );
}

/** The section once its payments are there. */
function LoadedSection({ payments, ...properties }: PaymentSectionProperties) {
  return <SectionView {...properties} payments={payments instanceof Promise ? use(payments) : payments} />;
}

/** The field each refusal of a refund is about. */
const REFUND_REFUSAL_FIELD: Record<string, "amount" | "reason"> = {
  "amount-invalid": "amount",
  "allocation-too-large": "amount",
  "reason-invalid": "reason",
};
/**
 * The Payments section (staff): Record Payment first (the payer, when `payers` are given, the default first; amount;
 * method, every one unless `recordMethods` says otherwise; reference; and the request to place it on, the payer's own,
 * or the oldest open ones first), then each payment with its amount, method, day, reference, where it is placed, what is
 * not placed yet, its refunds and disputes, and Refund (an amount, the rest by default, and a reason) while anything
 * is left to refund. A recorded payment shows at once with a loader, taken back if the server refuses; every result
 * shows a notification. An amount or reference that can't be sent keeps the form open with its error; after a refusal
 * the form opens again as typed, the refusal beside its field or at the form's end. Refund's form stays open while the
 * server answers: done, it closes; refused, it stays as typed, the refusal on its field. A sub-section (interface `Section` level 3, no card around it), Record Payment in its heading's row. While the payments are on their way, it shows with a skeleton and Record disabled.
 *
 * @example
 * <PaymentSection locale="pt" currency="EUR" timeZone="Europe/Lisbon" payments={list(payer)} requests={open} onRecord={record} onRefund={refund} />
 * <PaymentSection locale="en" currency="EUR" payments={payments} payers={[{ partyId, name: "Ana Silva" }]}
 *   defaultPayerPartyId={partyId} requests={[{ id, label: "2027-0001", payerPartyId: partyId }]} onRecord={record} />
 */
export function PaymentSection(properties: PaymentSectionProperties) {
  return (
    <Suspense fallback={<SectionView {...properties} payments={undefined} />}>
      <LoadedSection {...properties} />
    </Suspense>
  );
}
