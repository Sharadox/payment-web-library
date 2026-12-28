import { expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { planPaymentSchedule } from "@sharadox/payment-web-library/payment-schedule-plan";
import { TEST_PAYMENT_SCHEDULE } from "@sharadox/payment-web-library/test-payment-configuration";

const euros = (cents: number) => createMoney(cents, "EUR");

test("splits a total by the schedule's percentages, adding up to the cent", () => {
  expect(planPaymentSchedule(euros(88_531), TEST_PAYMENT_SCHEDULE)).toEqual([
    { key: "deposit", basisPoints: 5000, amount: euros(44_266), when: "acceptance", gate: "start" },
    { key: "remaining", basisPoints: 5000, amount: euros(44_265), when: "before-delivery", gate: "delivery" },
  ]);
  expect(
    planPaymentSchedule(euros(10_000), [
      { key: "deposit", basisPoints: 3000, when: "acceptance", stepId: "0190f0b8-0000-7000-8000-000000000001" },
      { key: "rest", basisPoints: 7000, when: "on-delivery" },
    ]),
  ).toEqual([
    {
      key: "deposit",
      basisPoints: 3000,
      amount: euros(3_000),
      when: "acceptance",
      stepId: "0190f0b8-0000-7000-8000-000000000001",
    },
    { key: "rest", basisPoints: 7000, amount: euros(7_000), when: "on-delivery" },
  ]);
});

test.each([
  ["percentages short of 100%", [{ key: "a", basisPoints: 5000, when: "acceptance" }]],
  [
    "a step of nothing",
    [
      { key: "a", basisPoints: 10_000, when: "acceptance" },
      { key: "b", basisPoints: 0, when: "on-delivery" },
    ],
  ],
  [
    "a key twice",
    [
      { key: "a", basisPoints: 5000, when: "acceptance" },
      { key: "a", basisPoints: 5000, when: "on-delivery" },
    ],
  ],
  ["no steps", []],
] as const)("refuses %s", (_, steps) => {
  expect(() => planPaymentSchedule(euros(10_000), steps)).toThrow(
    expect.objectContaining({ reason: "schedule-invalid" }),
  );
});

test("refuses a total that isn't above zero", () => {
  expect(() => planPaymentSchedule(euros(0), TEST_PAYMENT_SCHEDULE)).toThrow(
    expect.objectContaining({ reason: "amount-invalid" }),
  );
});
