"use client";
import { Suspense, use, useMemo, useRef, useState } from "react";
import { Button } from "@sharadox/interface-web-library/button";
import { Card } from "@sharadox/interface-web-library/card";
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
import { REASON_MAXIMUM_LENGTH, REFERENCE_MAXIMUM_LENGTH } from "@sharadox/payment-web-library/payment";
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
import type { PaymentSectionProperties } from "@sharadox/payment-web-library/payment-section/type";
import type { Payment, PaymentMethod } from "@sharadox/payment-web-library/payment/type";

type Shown = Omit<PaymentSectionProperties, "payments"> & { payments: readonly Payment[] | undefined };

const OLDEST_FIRST = "";
const DEFAULT_RECORD_METHODS: readonly PaymentMethod[] = ["cash", "bank-transfer", "credit"];

/** What a payment brought, net of refunds, can still be refunded. */
const refundable = (payment: Payment) => payment.amount.amount - payment.refunded.amount;

/** The card: Record Payment first, then each payment with its method, allocations, refunds and Refund. */
function SectionView(properties: Shown) {
  const { locale, currency, payments, requests = [], onRecord, onRefund } = properties;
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

  const record = (
    <form
      className={styles.form}
      onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const amount = createMoney(Number(data.get("amount")), currency);
        const method = String(data.get("method")) as PaymentMethod;
        const reference = String(data.get("reference")).trim();
        const placed = String(data.get("request") ?? OLDEST_FIRST);
        setRecording(false);
        recorded.current += 1;
        const shown: Payment = {
          id: `recording-${recorded.current}`,
          payerPartyId: "",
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
        await list.add(shown, () =>
          run(
            () =>
              onRecord!({ amount, method, reference, ...(placed !== OLDEST_FIRST && { paymentRequestId: placed }) }),
            say(PAYMENT_WORDS.payment.recorded, locale),
          ),
        );
      }}
    >
      <MoneyField
        label={say(PAYMENT_WORDS.request.amount, locale)}
        name="amount"
        currency={currency}
        locale={tag}
        invalidError={say(PAYMENT_WORDS.common.invalidAmount, locale)}
        required
      />
      <Select
        label={say(PAYMENT_WORDS.payment.method, locale)}
        name="method"
        options={methods.map((method) => ({ value: method, label: methodWords(method, locale) }))}
        defaultValue={methods[0]}
      />
      <TextField
        label={say(PAYMENT_WORDS.payment.reference, locale)}
        name="reference"
        required
        maxLength={REFERENCE_MAXIMUM_LENGTH}
      />
      {requests.length > 0 && (
        <Select
          label={say(PAYMENT_WORDS.payment.request, locale)}
          name="request"
          options={[
            { value: OLDEST_FIRST, label: say(PAYMENT_WORDS.payment.oldestFirst, locale) },
            ...requests.map(({ id, label }) => ({ value: id, label })),
          ]}
          defaultValue={OLDEST_FIRST}
        />
      )}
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
    <Button
      look="secondary"
      icon="plus"
      disabled={payments === undefined || recording}
      onClick={() => setRecording(true)}
    >
      {say(PAYMENT_WORDS.payment.record, locale)}
    </Button>
  );
  const close = () => setRefunding(null);
  return (
    <Card title={say(PAYMENT_WORDS.payment.payments, locale)}>
      {add && <div className={styles.tools}>{add}</div>}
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
                    new Intl.DateTimeFormat(tag, { dateStyle: "medium" }).format(payment.receivedAt),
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
                  <Button look="plain" disabled={pending} onClick={() => setRefunding(payment)}>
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
              close();
              await run(
                () =>
                  onRefund!(payment, {
                    amount: createMoney(Number(data.get("amount")), currency),
                    reason: String(data.get("reason")).trim(),
                  }),
                say(PAYMENT_WORDS.payment.refundedText, locale),
              );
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
            />
            <TextArea
              label={say(PAYMENT_WORDS.request.reason, locale)}
              name="reason"
              rows={3}
              required
              maxLength={REASON_MAXIMUM_LENGTH}
            />
            <div className={styles.buttons}>
              <Button type="button" look="plain" onClick={close}>
                {say(PAYMENT_WORDS.common.cancel, locale)}
              </Button>
              <Button type="submit" look="danger">
                {say(PAYMENT_WORDS.payment.refund, locale)}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </Card>
  );
}

/** The section once its payments are there. */
function LoadedSection({ payments, ...properties }: PaymentSectionProperties) {
  return <SectionView {...properties} payments={payments instanceof Promise ? use(payments) : payments} />;
}

/**
 * The Payments section (staff): Record Payment first (amount, method, reference, and the request to place it on or
 * the oldest open ones first), then each payment with its amount, method, day, reference, where it is placed, what is
 * not placed yet, its refunds and disputes, and Refund (an amount, the rest by default, and a reason) while anything
 * is left to refund. A recorded payment shows at once with a loader, taken back if the server refuses; every result
 * shows a notification. While the payments are on their way, the card shows with a skeleton and Record disabled.
 *
 * @example
 * <PaymentSection locale="pt" currency="EUR" payments={list(payer)} requests={open} onRecord={record} onRefund={refund} />
 */
export function PaymentSection(properties: PaymentSectionProperties) {
  return (
    <Suspense fallback={<SectionView {...properties} payments={undefined} />}>
      <LoadedSection {...properties} />
    </Suspense>
  );
}
