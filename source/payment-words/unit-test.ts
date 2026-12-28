import { expect, test } from "vitest";
import {
  dateFieldWords,
  explainPaymentRefusal,
  formatDay,
  methodWords,
  PAYMENT_WORDS,
  refundStateWords,
  say,
  stateWords,
} from "@sharadox/payment-web-library/payment-words";

test("says every word in both languages, buttons and labels in Title Case", () => {
  expect(say(PAYMENT_WORDS.request.pay, "pt")).toBe("Pagar");
  expect(stateWords("partly-paid", "pt")).toBe("Pago em Parte");
  expect(methodWords("bank-transfer", "en")).toBe("Bank Transfer");
  expect(refundStateWords("failed", "pt")).toBe("Reembolso Falhado");
  expect(formatDay("2027-01-12", "en")).toBe("12 Jan 2027");
  expect(dateFieldWords("pt")).toEqual({
    chooseDate: "Escolher uma Data",
    previousMonth: "Mês Anterior",
    nextMonth: "Mês Seguinte",
  });
  for (const group of Object.values(PAYMENT_WORDS)) {
    for (const text of Object.values(group)) {
      expect(Object.keys(text).sort()).toEqual(["en", "pt"]);
    }
  }
});

test("explains a refusal: the application's words first, then the library's, else the reason", () => {
  expect(explainPaymentRefusal({ reason: "refund-too-large" }, "en")).toBe("That is more than is left to refund.");
  expect(
    explainPaymentRefusal({ reason: "rate-limited" }, "en", {
      "rate-limited": { en: "Slow down.", pt: "Mais devagar." },
    }),
  ).toBe("Slow down.");
  expect(explainPaymentRefusal({ reason: "unknown" }, "pt")).toBe("unknown");
});
