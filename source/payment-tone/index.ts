import type { StatusTone } from "@sharadox/interface-web-library/status-badge/type";
import type { PaymentRequestState, RefundState } from "@sharadox/payment-web-library/payment/type";

/**
 * Each request state's tone, as a status badge's: a draft is neutral, sent is in progress, overdue is danger, partly
 * paid is a warning, paid is a success, canceled is neutral.
 *
 * @example
 * <StatusBadge tone={PAYMENT_REQUEST_TONE[request.state]}>…</StatusBadge>
 */
export const PAYMENT_REQUEST_TONE: Record<PaymentRequestState, StatusTone> = {
  draft: "neutral",
  sent: "accent",
  overdue: "danger",
  "partly-paid": "warning",
  paid: "success",
  canceled: "neutral",
};

/** Each refund state's tone: pending is in progress, refunded a success, failed danger. */
export const REFUND_TONE: Record<RefundState, StatusTone> = {
  pending: "accent",
  succeeded: "success",
  failed: "danger",
};
