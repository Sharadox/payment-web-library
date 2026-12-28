import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { cancelPaymentRequest } from "@sharadox/payment-web-library/payment-request-cancel";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { recordPayment } from "@sharadox/payment-web-library/payment-record";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const euros = (cents: number) => createMoney(cents, "EUR");
const request = () =>
  createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: euros(100), dueDate: "2027-01-12" },
    TEST_PAYMENT_OPTIONS,
  );

test("cancels a request with its reason: nothing is owed any more", async () => {
  const onEvent = vi.fn(async () => {});
  const draft = await request();
  const canceled = await cancelPaymentRequest(
    memory.database,
    { paymentRequestId: draft.id, reason: "  Replaced by a new request. " },
    { ...TEST_PAYMENT_OPTIONS, onEvent },
  );
  expect(canceled).toMatchObject({
    state: "canceled",
    owed: euros(0),
    canceledReason: "Replaced by a new request.",
    canceledAt: expect.any(Date),
  });
  expect(onEvent).toHaveBeenCalledWith(
    { name: "payment-request-canceled", paymentRequestId: draft.id },
    expect.anything(),
  );
  await expect(
    cancelPaymentRequest(memory.database, { paymentRequestId: draft.id, reason: "Again." }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({ reason: "payment-request-canceled" });
});

test("refuses a request with money on it, a reason that isn't one, or no request", async () => {
  const paid = await request();
  await recordPayment(
    memory.database,
    { payerPartyId: PAYER, amount: euros(50), method: "cash", reference: "Receipt", paymentRequestIds: [paid.id] },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(
    cancelPaymentRequest(memory.database, { paymentRequestId: paid.id, reason: "No." }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({ reason: "payment-request-allocated" });
  await expect(
    cancelPaymentRequest(memory.database, { paymentRequestId: paid.id, reason: "   " }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({ reason: "reason-invalid" });
  await expect(
    cancelPaymentRequest(
      memory.database,
      { paymentRequestId: "0190f0b8-0000-7000-8000-00000000ffff", reason: "Gone." },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "payment-request-missing" });
});
