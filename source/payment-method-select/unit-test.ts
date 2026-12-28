import { expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import {
  DEFAULT_PAYMENT_METHOD_OFFERS,
  PORTUGAL_PAYMENT_METHOD_OFFERS,
  selectPaymentMethods,
} from "@sharadox/payment-web-library/payment-method-select";
import type { PayerKind } from "@sharadox/payment-web-library/payment/type";

const euros = (cents: number) => createMoney(cents, "EUR");

test.each([
  // [cents, payer, methods]: Portugal's rules (Luis Pires Decor's).
  [100_000, "consumer", ["card", "mb-way", "multibanco"]],
  [50, "consumer", ["card", "mb-way", "multibanco"]],
  [49, "consumer", []],
  [100_001, "consumer", ["bank-transfer", "card"]],
  [50_000, "business", ["bank-transfer", "card"]],
  [2_000_000, "business", ["bank-transfer", "card"]],
] as const)("offers for %i cents to a %s: %j", (cents, payer, methods) => {
  expect(selectPaymentMethods(euros(cents), payer as PayerKind, PORTUGAL_PAYMENT_METHOD_OFFERS)).toEqual(methods);
});

test("the first offer that fits wins, then the provider's own limits apply", () => {
  const offers = [
    { minimum: 1_000, maximum: 2_000, methods: ["multibanco"] as const },
    { payer: "business" as const, methods: ["mb-way", "card"] as const },
    { methods: ["mb-way", "multibanco", "bank-transfer"] as const },
  ];
  expect(selectPaymentMethods(euros(1_500), "consumer", offers)).toEqual(["multibanco"]);
  // MB WAY is for consumers, and up to €5,000.
  expect(selectPaymentMethods(euros(3_000), "business", offers)).toEqual(["card"]);
  expect(selectPaymentMethods(euros(500_001), "consumer", offers)).toEqual(["multibanco", "bank-transfer"]);
  // Multibanco up to €99,999.
  expect(selectPaymentMethods(euros(9_999_901), "consumer", offers)).toEqual(["bank-transfer"]);
  // Nothing fits: nothing offered.
  expect(selectPaymentMethods(euros(1_500), "consumer", [{ payer: "business", methods: ["card"] }])).toEqual([]);
});

test("MB WAY, Multibanco and bank transfers are euros only; cards need half a unit", () => {
  const offers = [{ methods: ["card", "mb-way", "multibanco", "bank-transfer"] as const }];
  expect(selectPaymentMethods(createMoney(1_000, "GBP"), "consumer", offers)).toEqual(["card"]);
  expect(selectPaymentMethods(createMoney(10, "GBP"), "consumer", offers)).toEqual([]);
  expect(selectPaymentMethods(euros(1_000), "consumer", DEFAULT_PAYMENT_METHOD_OFFERS)).toEqual(["card"]);
});
