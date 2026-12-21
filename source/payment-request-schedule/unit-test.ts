import { afterAll, beforeAll, expect, test } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { createScheduledPaymentRequests } from "@sharadox/payment-web-library/payment-request-schedule";
import { TEST_PAYMENT_OPTIONS, TEST_PAYMENT_SCHEDULE } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const euros = (cents: number) => createMoney(cents, "EUR");

test("creates a schedule's requests: half to accept (start), the rest before delivery (delivery)", async () => {
  const [deposit, remaining] = await createScheduledPaymentRequests(
    memory.database,
    {
      payerPartyId: PAYER,
      total: euros(88_531),
      steps: TEST_PAYMENT_SCHEDULE.map((step, index) => ({
        ...step,
        stepId: `0190f0b8-0000-7000-8000-00000000001${index}`,
      })),
      dueDates: { deposit: "2027-01-08" },
      dueDate: "2027-03-01",
    },
    TEST_PAYMENT_OPTIONS,
  );
  expect(deposit).toMatchObject({
    amount: euros(44_266),
    kind: { type: "percentage", basisPoints: 5000, baseAmount: euros(88_531) },
    scheduleStepId: "0190f0b8-0000-7000-8000-000000000010",
    gates: ["start"],
    dueDate: "2027-01-08",
    state: "draft",
  });
  expect(remaining).toMatchObject({
    amount: euros(44_265),
    gates: ["delivery"],
    dueDate: "2027-03-01",
    scheduleStepId: "0190f0b8-0000-7000-8000-000000000011",
  });
});

test("a step without a gate unblocks nothing; a bad schedule makes nothing", async () => {
  const [only] = await createScheduledPaymentRequests(
    memory.database,
    {
      payerPartyId: PAYER,
      total: euros(1_000),
      steps: [{ key: "all", basisPoints: 10_000, when: "on-delivery" }],
      dueDate: "2027-03-01",
    },
    TEST_PAYMENT_OPTIONS,
  );
  expect([only!.gates, only!.scheduleStepId]).toEqual([[], null]);
  await expect(
    createScheduledPaymentRequests(
      memory.database,
      {
        payerPartyId: PAYER,
        total: euros(1_000),
        steps: [{ key: "half", basisPoints: 5000, when: "acceptance" }],
        dueDate: "2027-03-01",
      },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "schedule-invalid" });
});
