/**
 * What a provider's `readEvent` throws when a webhook isn't signed by the provider (or the signature is too old): the
 * route answers 400, and nothing is handled.
 *
 * @example
 * throw new PaymentSignatureError("No valid signature.");
 */
export class PaymentSignatureError extends Error {
  constructor(message = "The webhook's signature isn't the provider's.") {
    super(message);
    this.name = "PaymentSignatureError";
  }
}

/**
 * Whether something thrown is a `PaymentSignatureError`.
 *
 * @example
 * if (isPaymentSignatureError(error)) return new Response(null, { status: 400 });
 */
export function isPaymentSignatureError(error: unknown): error is PaymentSignatureError {
  return error instanceof PaymentSignatureError;
}
