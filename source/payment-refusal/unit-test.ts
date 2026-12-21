import { expect, test } from "vitest";
import { isPaymentRefusal, PaymentRefusal } from "@sharadox/payment-web-library/payment-refusal";

test("a refusal carries its reason", () => {
  const refusal = new PaymentRefusal("payment-request-missing");
  expect([refusal.name, refusal.message, refusal.reason]).toEqual([
    "PaymentRefusal",
    "payment-request-missing",
    "payment-request-missing",
  ]);
  expect(isPaymentRefusal(refusal)).toBe(true);
  expect(isPaymentRefusal(new Error("payment-request-missing"))).toBe(false);
});
