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
 * Whether something thrown is a `PaymentSignatureError`: any Error-like object (a `message` string) named
 * `PaymentSignatureError`, so it also recognizes another bundled copy's class (Next.js bundles pages and routes
 * apart, and `instanceof` fails across copies).
 *
 * @example
 * if (isPaymentSignatureError(error)) return new Response(null, { status: 400 });
 */
export function isPaymentSignatureError(error: unknown): error is PaymentSignatureError {
  if (typeof error !== "object" || error === null) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return name === "PaymentSignatureError" && typeof message === "string";
}
