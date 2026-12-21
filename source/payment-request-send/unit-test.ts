import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createMoney } from "@sharadox/money-web-library/money";
import { cancelPaymentRequest } from "@sharadox/payment-web-library/payment-request-cancel";
import { createPaymentRequest } from "@sharadox/payment-web-library/payment-request-create";
import { sendPaymentRequest } from "@sharadox/payment-web-library/payment-request-send";
import { TEST_PAYMENT_OPTIONS } from "@sharadox/payment-web-library/test-payment-configuration";
import { createTestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database";
import type { TestPaymentDatabase } from "@sharadox/payment-web-library/test-payment-database/type";

let memory: TestPaymentDatabase;
beforeAll(async () => {
  memory = await createTestPaymentDatabase();
});
afterAll(() => memory.close());

const PAYER = "0190f0b8-0000-7000-8000-000000000001";
const FILE = "0190f0b8-0000-7000-8000-000000000003";
const request = (dueDate = "2027-01-12") =>
  createPaymentRequest(
    memory.database,
    { payerPartyId: PAYER, amount: createMoney(100, "EUR"), dueDate },
    TEST_PAYMENT_OPTIONS,
  );

test("sends a request with its PDF; it is overdue once its day has passed", async () => {
  const onEvent = vi.fn(async () => {});
  const draft = await request();
  const sent = await sendPaymentRequest(
    memory.database,
    { paymentRequestId: draft.id, fileId: FILE },
    { ...TEST_PAYMENT_OPTIONS, onEvent },
  );
  expect(sent).toMatchObject({ state: "sent", fileId: FILE, sentAt: expect.any(Date) });
  expect(onEvent).toHaveBeenCalledWith({ name: "payment-request-sent", paymentRequestId: draft.id }, expect.anything());
  const late = await sendPaymentRequest(
    memory.database,
    { paymentRequestId: (await request("2027-01-04")).id },
    TEST_PAYMENT_OPTIONS,
  );
  expect([late.state, late.fileId]).toEqual(["overdue", null]);
  // Due today is not overdue yet.
  const today = await sendPaymentRequest(
    memory.database,
    { paymentRequestId: (await request("2027-01-05")).id },
    TEST_PAYMENT_OPTIONS,
  );
  expect(today.state).toBe("sent");
});

test("refuses one sent already, canceled or missing", async () => {
  const draft = await request();
  await sendPaymentRequest(memory.database, { paymentRequestId: draft.id }, TEST_PAYMENT_OPTIONS);
  await expect(
    sendPaymentRequest(memory.database, { paymentRequestId: draft.id }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({
    reason: "payment-request-sent",
  });
  const canceled = await request();
  await cancelPaymentRequest(
    memory.database,
    { paymentRequestId: canceled.id, reason: "Duplicate." },
    TEST_PAYMENT_OPTIONS,
  );
  await expect(
    sendPaymentRequest(memory.database, { paymentRequestId: canceled.id }, TEST_PAYMENT_OPTIONS),
  ).rejects.toMatchObject({ reason: "payment-request-canceled" });
  await expect(
    sendPaymentRequest(
      memory.database,
      { paymentRequestId: "0190f0b8-0000-7000-8000-00000000ffff" },
      TEST_PAYMENT_OPTIONS,
    ),
  ).rejects.toMatchObject({ reason: "payment-request-missing" });
});
