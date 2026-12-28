import { expect, test } from "vitest";

import { isPaymentSignatureError, PaymentSignatureError } from "@sharadox/payment-web-library/payment-signature-error";

test("PaymentSignatureError names itself and keeps its message", () => {
  const error = new PaymentSignatureError("No valid signature.");
  expect(error.name).toBe("PaymentSignatureError");
  expect(error.message).toBe("No valid signature.");
  expect(new PaymentSignatureError().message).toBe("The webhook's signature isn't the provider's.");
});

test("isPaymentSignatureError recognizes this copy's error", () => {
  expect(isPaymentSignatureError(new PaymentSignatureError())).toBe(true);
});

test("isPaymentSignatureError recognizes another bundled copy's error by its name", () => {
  class OtherCopyPaymentSignatureError extends Error {
    constructor() {
      super("From another bundle.");
      this.name = "PaymentSignatureError";
    }
  }
  expect(isPaymentSignatureError(new OtherCopyPaymentSignatureError())).toBe(true);
  expect(isPaymentSignatureError({ name: "PaymentSignatureError", message: "Plain object." })).toBe(true);
});

test("isPaymentSignatureError refuses other errors and non-errors", () => {
  expect(isPaymentSignatureError(new Error("Another failure."))).toBe(false);
  expect(isPaymentSignatureError(new TypeError("PaymentSignatureError"))).toBe(false);
  expect(isPaymentSignatureError({ name: "PaymentSignatureError" })).toBe(false);
  expect(isPaymentSignatureError("PaymentSignatureError")).toBe(false);
  expect(isPaymentSignatureError(null)).toBe(false);
  expect(isPaymentSignatureError(undefined)).toBe(false);
});
