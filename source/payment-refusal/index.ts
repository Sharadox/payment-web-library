import type { PaymentRefusalReason } from "@sharadox/payment-web-library/payment-refusal/type";

/**
 * What a payment function throws when it refuses: an expected answer for the caller (an API's 400 or 409, a screen's
 * notification), never a crash.
 *
 * @example
 * throw new PaymentRefusal("payment-request-canceled");
 */
export class PaymentRefusal extends Error {
  readonly reason: PaymentRefusalReason;
  constructor(reason: PaymentRefusalReason) {
    super(reason);
    this.name = "PaymentRefusal";
    this.reason = reason;
  }
}

/**
 * Whether something thrown is a `PaymentRefusal`.
 *
 * @example
 * if (isPaymentRefusal(error)) return { refused: error.reason };
 */
export function isPaymentRefusal(error: unknown): error is PaymentRefusal {
  return error instanceof PaymentRefusal;
}
