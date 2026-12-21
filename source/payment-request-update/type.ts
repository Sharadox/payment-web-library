import type { Money } from "@sharadox/payment-web-library/payment/type";

/**
 * A change to a request: a fixed `amount`, or a `percentage` of a total (its amount that share unless `amount` is
 * given too), and its due date. Anything left out stays.
 */
export interface PaymentRequestUpdateInput {
  paymentRequestId: string;
  amount?: Money;
  percentage?: { basisPoints: number; baseAmount: Money };
  dueDate?: string;
}
