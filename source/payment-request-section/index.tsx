"use client";
import { Suspense, use, useMemo, useState } from "react";
import { Button } from "@sharadox/interface-web-library/button";
import { Section } from "@sharadox/interface-web-library/section";
import { DateField } from "@sharadox/interface-web-library/date-field";
import { EmptyState } from "@sharadox/interface-web-library/empty-state";
import { SkeletonValue } from "@sharadox/interface-web-library/skeleton-value";
import { useScreenAction } from "@sharadox/interface-web-library/screen-action";
import { createMoney } from "@sharadox/money-web-library/money";
import { MoneyField } from "@sharadox/money-web-library/money-field";
import { PaymentRequestCard } from "@sharadox/payment-web-library/payment-request-card";
import {
  dateFieldWords,
  explainPaymentRefusal,
  PAYMENT_LOCALE_TAGS,
  PAYMENT_WORDS,
  say,
} from "@sharadox/payment-web-library/payment-words";
import styles from "./index.module.scss";
import type { PaymentRequestSectionProperties } from "@sharadox/payment-web-library/payment-request-section/type";
import type { PaymentRequest } from "@sharadox/payment-web-library/payment/type";
import type { ScreenAnswer } from "@sharadox/interface-web-library/screen-action/type";

/** The field each refusal of Add Request is about. */
const REFUSAL_FIELD: Record<string, "amount" | "due-date"> = {
  "amount-invalid": "amount",
  "date-invalid": "due-date",
};

type Shown = Omit<PaymentRequestSectionProperties, "requests"> & { requests: readonly PaymentRequest[] | undefined };

/** The section: Add Request first (staff), then one card per request. */
function SectionView(properties: Shown) {
  const { locale, currency, today, requests, requestTitle, methods, onPay, onCreate, onSend, onCancel } = properties;
  const words = useMemo(
    () => ({
      done: say(PAYMENT_WORDS.common.done, locale),
      failed: say(PAYMENT_WORDS.common.failed, locale),
      explain: (refusal: { reason: string }) => explainPaymentRefusal(refusal, locale),
    }),
    [locale],
  );
  const run = useScreenAction(words);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  // The server's refusal of the last Save, shown on the field it is about, everything typed kept.
  const [refusal, setRefusal] = useState<ScreenAnswer>(null);
  const errorOn = (field: "amount" | "due-date") =>
    refusal && REFUSAL_FIELD[refusal.reason] === field ? explainPaymentRefusal(refusal, locale) : null;
  const open = (shown: boolean) => {
    setRefusal(null);
    setAdding(shown);
  };

  const add = onCreate && (
    <Button look="secondary" icon="plus" disabled={requests === undefined || adding} onClick={() => open(true)}>
      {say(PAYMENT_WORDS.request.add, locale)}
    </Button>
  );
  return (
    <Section
      level={3}
      title={say(PAYMENT_WORDS.request.requests, locale)}
      description={say(PAYMENT_WORDS.request.requestsText, locale)}
      action={add}
    >
      {adding && (
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            // The form stays open, waiting: done, it closes; refused, it stays as typed.
            let answer = null as ScreenAnswer;
            setRefusal(null);
            setSaving(true);
            const done = await run(
              async () =>
                (answer = await onCreate!({
                  amount: createMoney(Number(data.get("amount")), currency),
                  dueDate: String(data.get("dueDate")),
                })),
              say(PAYMENT_WORDS.request.added, locale),
            );
            setSaving(false);
            setRefusal(answer);
            setAdding(!done);
          }}
        >
          <MoneyField
            label={say(PAYMENT_WORDS.request.amount, locale)}
            name="amount"
            currency={currency}
            locale={PAYMENT_LOCALE_TAGS[locale]}
            invalidError={say(PAYMENT_WORDS.common.invalidAmount, locale)}
            required
            error={errorOn("amount")}
          />
          <DateField
            label={say(PAYMENT_WORDS.request.dueDate, locale)}
            name="dueDate"
            words={dateFieldWords(locale)}
            locale={PAYMENT_LOCALE_TAGS[locale]}
            defaultValue={today}
            min={today}
            today={today}
            required
            error={errorOn("due-date")}
          />
          <div className={styles.buttons}>
            <Button type="button" look="plain" onClick={() => open(false)}>
              {say(PAYMENT_WORDS.common.cancel, locale)}
            </Button>
            <Button
              type="submit"
              look="primary"
              pending={saving}
              pendingLabel={say(PAYMENT_WORDS.common.saving, locale)}
            >
              {say(PAYMENT_WORDS.common.save, locale)}
            </Button>
          </div>
        </form>
      )}
      {requests === undefined ? (
        <SkeletonValue width="24ch" label={say(PAYMENT_WORDS.common.loading, locale)} />
      ) : requests.length === 0 ? (
        <EmptyState
          compact
          title={say(PAYMENT_WORDS.request.noRequests, locale)}
          description={say(PAYMENT_WORDS.request.noRequestsText, locale)}
        />
      ) : (
        <ul className={styles.list}>
          {requests.map((request) => (
            <li key={request.id}>
              <PaymentRequestCard
                bare
                locale={locale}
                request={request}
                title={requestTitle?.(request)}
                methods={methods?.(request)}
                onPay={onPay && ((method) => onPay(request, method))}
                onSend={onSend && (() => onSend(request))}
                onCancel={onCancel && ((reason) => onCancel(request, reason))}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** The section once its requests are there. */
function LoadedSection({ requests, ...properties }: PaymentRequestSectionProperties) {
  return <SectionView {...properties} requests={requests instanceof Promise ? use(requests) : requests} />;
}

/**
 * The Payment Requests sub-section (interface `Section` level 3, no card around it): Add Request in its heading's row
 * for staff (an amount and a due day), then one bare `PaymentRequestCard` row per request, soonest due first as listed, each with the actions given (Pay on the client's page; Mark Sent and
 * Cancel Request for staff). A request added shows once the server has numbered it, with a loader on Add Request
 * until then; every result shows a notification. While the requests are on their way, a skeleton and Add disabled.
 *
 * @example
 * <PaymentRequestSection locale="pt" currency="EUR" today="2027-01-05" requests={list(job)} onCreate={create} onSend={send} onCancel={cancel} />
 */
export function PaymentRequestSection(properties: PaymentRequestSectionProperties) {
  return (
    <Suspense fallback={<SectionView {...properties} requests={undefined} />}>
      <LoadedSection {...properties} />
    </Suspense>
  );
}
