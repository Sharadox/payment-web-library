/**
 * Why a payment function refused (a reason key; words for it come from `PAYMENT_WORDS` or the application):
 *
 * - `payment-request-missing`, `payment-missing`, `refund-missing`, `checkout-missing`: no such thing;
 * - `amount-invalid`, `basis-points-invalid`, `date-invalid`, `reason-invalid`, `reference-invalid`,
 *   `number-invalid`, `schedule-invalid`, `method-invalid`: a value that isn't one (an amount that isn't whole cents
 *   above zero or is in another currency, percentages of a schedule not adding up to 100%);
 * - `number-taken`: another request has that number;
 * - `payment-request-canceled`: the request is canceled; `payment-request-sent`: it was sent already;
 *   `payment-request-not-sent`: it isn't sent yet (nothing to pay); `payment-request-paid`: nothing is owed;
 *   `payment-request-allocated`: money is on it (refund or move it first); `amount-below-paid`: less than it holds;
 * - `allocation-too-large`: more than the payment has unplaced, or the request owes;
 * - `refund-too-large`: more than the payment has left to give back;
 * - `method-unavailable`: the method isn't offered for this amount and payer;
 * - `provider-missing`: the options have no provider, or none that made this payment;
 * - `payer-missing`: the options can't read the payer.
 */
export type PaymentRefusalReason =
  | "payment-request-missing"
  | "payment-missing"
  | "refund-missing"
  | "checkout-missing"
  | "amount-invalid"
  | "basis-points-invalid"
  | "date-invalid"
  | "reason-invalid"
  | "reference-invalid"
  | "number-invalid"
  | "schedule-invalid"
  | "method-invalid"
  | "number-taken"
  | "payment-request-canceled"
  | "payment-request-sent"
  | "payment-request-not-sent"
  | "payment-request-paid"
  | "payment-request-allocated"
  | "amount-below-paid"
  | "allocation-too-large"
  | "refund-too-large"
  | "method-unavailable"
  | "provider-missing"
  | "payer-missing";
