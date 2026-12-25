"use client";
import { Suspense, use, useMemo, useState } from "react";
import { Button } from "@sharadox/interface-web-library/button";
import { Card } from "@sharadox/interface-web-library/card";
import { Dialog } from "@sharadox/interface-web-library/dialog";
import { SkeletonValue } from "@sharadox/interface-web-library/skeleton-value";
import { StatusBadge } from "@sharadox/interface-web-library/status-badge";
import { TextArea } from "@sharadox/interface-web-library/text-area";
import { useScreenAction } from "@sharadox/interface-web-library/screen-action";
import { formatMoney } from "@sharadox/money-web-library/money-format";
import { REASON_MAXIMUM_LENGTH } from "@sharadox/payment-web-library/payment";
import { PAYMENT_REQUEST_TONE } from "@sharadox/payment-web-library/payment-tone";
import {
  explainPaymentRefusal,
  formatDay,
  methodWords,
  PAYMENT_LOCALE_TAGS,
  PAYMENT_WORDS,
  say,
  stateWords,
} from "@sharadox/payment-web-library/payment-words";
import styles from "./index.module.scss";
import type { PaymentRequestCardProperties } from "@sharadox/payment-web-library/payment-request-card/type";
import type {
  OnlinePaymentMethod,
  PaymentRequest,
  PaymentRequestState,
} from "@sharadox/payment-web-library/payment/type";

type Shown = Omit<PaymentRequestCardProperties, "request" | "methods"> & {
  request: PaymentRequest | undefined;
  methods: readonly OnlinePaymentMethod[] | undefined;
};

/** The card, with its values or (on their way) skeletons, and the actions its state allows. */
function CardView(properties: Shown) {
  const { locale, request, methods, title, bare, onPay, onSend, onCancel } = properties;
  const navigate = properties.navigate ?? ((url: string) => window.location.assign(url));
  const words = useMemo(
    () => ({
      done: say(PAYMENT_WORDS.common.done, locale),
      failed: say(PAYMENT_WORDS.common.failed, locale),
      explain: (refusal: { reason: string }) => explainPaymentRefusal(refusal, locale),
    }),
    [locale],
  );
  const run = useScreenAction(words);
  const [canceling, setCanceling] = useState(false);
  const [paying, setPaying] = useState<OnlinePaymentMethod | null>(null);
  // A state shown at once while the server answers, for as long as the request is still in the state it left.
  const [moving, setMoving] = useState<{ from: PaymentRequestState; to: PaymentRequestState } | null>(null);
  const state = request && moving?.from === request.state ? moving.to : request?.state;
  const pending = Boolean(request && moving?.from === request.state);
  const tag = PAYMENT_LOCALE_TAGS[locale];

  const move = async (to: PaymentRequestState, action: () => Promise<{ reason: string } | null>, done: string) => {
    setMoving({ from: request!.state, to });
    if (!(await run(action, done))) setMoving(null);
  };
  const pay = async (method: OnlinePaymentMethod) => {
    setPaying(method);
    const opened = await run(
      async () => {
        const answer = await onPay!(method);
        if (!("url" in answer)) return answer;
        navigate(answer.url);
        return null;
      },
      say(PAYMENT_WORDS.request.paying, locale),
    );
    if (!opened) setPaying(null);
  };
  const open = state === "sent" || state === "overdue" || state === "partly-paid";
  const payable = Boolean(request && open && request.owed.amount > 0 && onPay);
  const staff = request && (state === "draft" || open) && (
    <div className={styles.actions}>
      {state === "draft" && onSend && (
        <Button
          look="primary"
          disabled={pending}
          onClick={() => move("sent", onSend, say(PAYMENT_WORDS.request.sent, locale))}
        >
          {say(PAYMENT_WORDS.request.send, locale)}
        </Button>
      )}
      {onCancel && request.paid.amount === 0 && (
        <Button look="secondary" disabled={pending} onClick={() => setCanceling(true)}>
          {say(PAYMENT_WORDS.request.cancelRequest, locale)}
        </Button>
      )}
    </div>
  );
  const close = () => setCanceling(false);

  const heading = title ?? `${say(PAYMENT_WORDS.request.request, locale)} ${request?.number ?? ""}`.trim();
  const content = (
    <>
      {bare && <h4 className={styles.title}>{heading}</h4>}
      <div className={styles.request} aria-busy={pending || request === undefined || undefined}>
        {request ? (
          <div className={styles.actions}>
            <StatusBadge tone={PAYMENT_REQUEST_TONE[state!]}>{stateWords(state!, locale)}</StatusBadge>
            {request.refunded.amount > 0 && (
              <StatusBadge tone="neutral">
                {`${say(PAYMENT_WORDS.request.refunded, locale)} · ${formatMoney(request.refunded, tag)}`}
              </StatusBadge>
            )}
          </div>
        ) : (
          <SkeletonValue width="10ch" label={say(PAYMENT_WORDS.common.loading, locale)} />
        )}
        <dl className={styles.figures}>
          <div>
            <dt>{say(PAYMENT_WORDS.request.amount, locale)}</dt>
            <dd>{request ? formatMoney(request.amount, tag) : <SkeletonValue width="10ch" />}</dd>
          </div>
          {request?.kind.type === "percentage" && (
            <div>
              <dt>{say(PAYMENT_WORDS.request.share, locale)}</dt>
              <dd>
                {`${new Intl.NumberFormat(tag, { maximumFractionDigits: 2 }).format(request.kind.basisPoints / 100)}% · ${formatMoney(request.kind.baseAmount, tag)}`}
              </dd>
            </div>
          )}
          <div>
            <dt>{say(PAYMENT_WORDS.request.paid, locale)}</dt>
            <dd>{request ? formatMoney(request.paid, tag) : <SkeletonValue width="10ch" />}</dd>
          </div>
          {request && request.refunded.amount > 0 && (
            <div>
              <dt>{say(PAYMENT_WORDS.request.refunded, locale)}</dt>
              <dd>{formatMoney(request.refunded, tag)}</dd>
            </div>
          )}
          <div>
            <dt>{say(PAYMENT_WORDS.request.owed, locale)}</dt>
            <dd>{request ? formatMoney(request.owed, tag) : <SkeletonValue width="10ch" />}</dd>
          </div>
          <div>
            <dt>{say(PAYMENT_WORDS.request.dueDate, locale)}</dt>
            <dd>{request ? formatDay(request.dueDate, locale) : <SkeletonValue width="12ch" />}</dd>
          </div>
        </dl>
        {request && request.gates.length > 0 && (
          <div className={styles.actions}>
            {request.gates.map((gate) => (
              <StatusBadge key={gate} tone="neutral">
                {say(gate === "start" ? PAYMENT_WORDS.request.gateStart : PAYMENT_WORDS.request.gateDelivery, locale)}
              </StatusBadge>
            ))}
          </div>
        )}
        {request?.inProgress && state !== "paid" && (
          <>
            <StatusBadge tone="accent">{say(PAYMENT_WORDS.request.inProgress, locale)}</StatusBadge>
            <p className={styles.note}>{say(PAYMENT_WORDS.request.inProgressText, locale)}</p>
          </>
        )}
        {state === "paid" && onPay && <p className={styles.note}>{say(PAYMENT_WORDS.request.paidText, locale)}</p>}
        {payable && methods === undefined && (
          <SkeletonValue width="16ch" label={say(PAYMENT_WORDS.common.loading, locale)} />
        )}
        {payable &&
          methods !== undefined &&
          (methods.length === 0 ? (
            <p className={styles.note}>
              <strong>{say(PAYMENT_WORDS.request.noMethods, locale)}</strong>{" "}
              {say(PAYMENT_WORDS.request.noMethodsText, locale)}
            </p>
          ) : (
            <fieldset className={styles.methods}>
              <legend>{say(PAYMENT_WORDS.request.payWith, locale)}</legend>
              <div className={styles.actions}>
                {methods.map((method, index) => (
                  <Button
                    key={method}
                    look={index === 0 ? "primary" : "secondary"}
                    disabled={paying !== null}
                    pending={paying === method}
                    pendingLabel={say(PAYMENT_WORDS.request.paying, locale)}
                    onClick={() => pay(method)}
                  >
                    {methodWords(method, locale)}
                  </Button>
                ))}
              </div>
            </fieldset>
          ))}
        {staff}
      </div>
      <Dialog
        open={canceling}
        onClose={close}
        title={say(PAYMENT_WORDS.request.cancelRequest, locale)}
        closeLabel={say(PAYMENT_WORDS.common.close, locale)}
      >
        <form
          className={styles.form}
          onSubmit={async (event) => {
            event.preventDefault();
            const reason = String(new FormData(event.currentTarget).get("reason")).trim();
            close();
            await move("canceled", () => onCancel!(reason), say(PAYMENT_WORDS.request.canceled, locale));
          }}
        >
          <TextArea
            label={say(PAYMENT_WORDS.request.reason, locale)}
            name="reason"
            rows={3}
            required
            maxLength={REASON_MAXIMUM_LENGTH}
          />
          <div className={styles.buttons}>
            <Button type="button" look="plain" onClick={close}>
              {say(PAYMENT_WORDS.request.keep, locale)}
            </Button>
            <Button type="submit" look="danger">
              {say(PAYMENT_WORDS.request.cancelRequest, locale)}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
  if (bare) return <div className={styles.bare}>{content}</div>;
  return (
    <Card title={heading} description={null}>
      {content}
    </Card>
  );
}

/** The methods once they are there. */
function LoadedMethods({
  methods,
  ...properties
}: Omit<Shown, "methods"> & Pick<PaymentRequestCardProperties, "methods">) {
  return <CardView {...properties} methods={methods instanceof Promise ? use(methods) : methods} />;
}

/** The card once the request is there (the methods may still be on their way). */
function LoadedCard({ request, ...properties }: PaymentRequestCardProperties) {
  const shown = request instanceof Promise ? use(request) : request;
  return (
    <Suspense fallback={<CardView {...properties} request={shown} methods={undefined} />}>
      <LoadedMethods {...properties} request={shown} />
    </Suspense>
  );
}

/**
 * One payment request on a card: its state, amount (and share of a total), what is paid and still to pay, its due day,
 * the gates it opens, "Payment in Progress" while a Multibanco voucher or a transfer is on its way; on the client's page
 * a Pay button per method offered (the first the main one), which opens the provider's page; for staff, Mark Sent and
 * Cancel Request (with a reason, only while nothing is paid), shown when their handlers are given. A change shows at
 * once with a loader and goes back if the server refuses; every result shows a notification. While the request is on
 * its way, the card shows with skeletons and no actions; without a request at all (a caller's own fallback), the same.
 *
 * @example
 * <PaymentRequestCard locale="pt" request={read(id)} methods={methods(id)} onPay={(method) => pay(id, method)} />
 * <Suspense fallback={<PaymentRequestCard locale="pt" />}>…</Suspense>
 */
export function PaymentRequestCard(properties: PaymentRequestCardProperties) {
  if (properties.request === undefined) return <CardView {...properties} request={undefined} methods={undefined} />;
  return (
    <Suspense fallback={<CardView {...properties} request={undefined} methods={undefined} />}>
      <LoadedCard {...properties} />
    </Suspense>
  );
}
