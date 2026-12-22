// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider } from "@sharadox/interface-web-library/toast";
import { createMoney } from "@sharadox/money-web-library/money";
import { PaymentSection } from "@sharadox/payment-web-library/payment-section";
import type { PaymentSectionProperties } from "@sharadox/payment-web-library/payment-section/type";
import type { Payment } from "@sharadox/payment-web-library/payment/type";

afterEach(cleanup);

const euros = (cents: number) => createMoney(cents, "EUR");
const card: Payment = {
  id: "p1",
  payerPartyId: "a",
  amount: euros(44_266),
  receivedAt: new Date("2027-01-05T10:00:00Z"),
  method: "card",
  source: { type: "stripe", paymentIntentId: "pi_1", checkoutSessionId: "cs_1" },
  allocations: [{ id: "l1", paymentRequestId: "r1", amount: euros(40_000), refunded: euros(0) }],
  refunded: euros(1_000),
  unallocated: euros(3_266),
  refunds: [
    {
      id: "f1",
      paymentId: "p1",
      amount: euros(1_000),
      reason: "Fee",
      state: "pending",
      stripeRefundId: "re_1",
      createdAt: new Date(),
    },
  ],
  disputes: [
    { id: "d1", paymentId: "p1", stripeDisputeId: "dp_1", amount: euros(500), state: "open", createdAt: new Date() },
    { id: "d2", paymentId: "p1", stripeDisputeId: "dp_2", amount: euros(200), state: "won", createdAt: new Date() },
  ],
};
const cash: Payment = {
  ...card,
  id: "p2",
  method: "cash",
  amount: euros(100),
  source: { type: "manual", reference: "Receipt 7" },
  allocations: [{ id: "l2", paymentRequestId: "unknown", amount: euros(100), refunded: euros(100) }],
  refunded: euros(100),
  unallocated: euros(0),
  refunds: [],
  disputes: [],
};
const section = (properties: Partial<PaymentSectionProperties>) => (
  <ToastProvider label="Communications" dismissLabel="Dismiss">
    <PaymentSection
      locale="en"
      currency="EUR"
      payments={[card, cash]}
      requests={[{ id: "r1", label: "2027-0001 · Deposit" }]}
      {...properties}
    />
  </ToastProvider>
);
const button = (name: string) =>
  (screen.queryAllByRole("button", { name }).find((one) => !one.closest("dialog")) ?? null) as HTMLButtonElement | null;

test("while on their way, a skeleton and Record disabled", () => {
  render(section({ payments: new Promise(() => {}), onRecord: vi.fn() }));
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
  expect(button("Record Payment")!.disabled).toBe(true);
});

test("each payment with where it is placed, refunds, disputes and Refund while anything is left", async () => {
  await act(async () => render(section({ payments: Promise.resolve([card, cash]), onRefund: vi.fn() })));
  expect(screen.getByText("€442.66 · Card")).toBeTruthy();
  expect(screen.getByText("5 Jan 2027 · pi_1")).toBeTruthy();
  expect(screen.getByText("2027-0001 · Deposit: €400.00")).toBeTruthy();
  expect(screen.getByText("Not Placed: €32.66")).toBeTruthy();
  expect(screen.getByText("Refund Pending · €10.00")).toBeTruthy();
  expect(screen.getByText("Disputed · €5.00")).toBeTruthy();
  expect(screen.getByText("Disputed · €2.00")).toBeTruthy();
  expect(screen.getByText("unknown: €1.00")).toBeTruthy();
  expect(screen.getByText("5 Jan 2027 · Receipt 7")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Refund" }).filter((one) => !one.closest("dialog"))).toHaveLength(1);
  expect(button("Record Payment")).toBeNull();
});

test("none yet says so", () => {
  render(section({ payments: [], locale: "pt" }));
  expect(screen.getByText("Ainda sem Pagamentos")).toBeTruthy();
});

test("Record Payment shows the payment at once and places it where chosen", async () => {
  const onRecord = vi.fn(async () => null);
  render(section({ payments: [], onRecord }));
  await act(async () => fireEvent.click(button("Record Payment")!));
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "50.00" } });
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: " Receipt 8 " } });
  await act(async () => fireEvent.submit(screen.getByLabelText("Reference").closest("form")!));
  expect(onRecord).toHaveBeenCalledWith({ amount: euros(5_000), method: "cash", reference: "Receipt 8" });
  expect(screen.getByText("Payment recorded.")).toBeTruthy();
  expect(screen.getByText("€50.00 · Cash")).toBeTruthy();
  // Cancel closes the form; without requests to place on, no request to choose.
  cleanup();
  render(section({ payments: [], requests: [], recordMethods: ["bank-transfer"], onRecord }));
  await act(async () => fireEvent.click(button("Record Payment")!));
  expect(screen.queryByText("Oldest Open First")).toBeNull();
  await act(async () => fireEvent.click(button("Cancel")!));
  expect(screen.queryByLabelText("Reference")).toBeNull();
  await act(async () => fireEvent.click(button("Record Payment")!));
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "2.00" } });
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Transfer 9" } });
  await act(async () => fireEvent.submit(screen.getByLabelText("Reference").closest("form")!));
  expect(onRecord).toHaveBeenLastCalledWith({ amount: euros(200), method: "bank-transfer", reference: "Transfer 9" });
});

test("Record Payment on a chosen request; a refusal takes it back", async () => {
  const onRecord = vi.fn(async () => ({ reason: "allocation-too-large" }));
  render(section({ payments: [], onRecord }));
  await act(async () => fireEvent.click(button("Record Payment")!));
  const form = screen.getByLabelText("Reference").closest("form")!;
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1.00" } });
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Transfer" } });
  (form.querySelector("input[name=request]") as HTMLInputElement).value = "r1";
  await act(async () => fireEvent.submit(form));
  expect(onRecord).toHaveBeenCalledWith({
    amount: euros(100),
    method: "cash",
    reference: "Transfer",
    paymentRequestId: "r1",
  });
  expect(screen.getByText("That is more than the payment has or the request asks.")).toBeTruthy();
  expect(screen.queryByText("€1.00 · Cash")).toBeNull();
});

test("Refund asks an amount (the rest by default) and a reason", async () => {
  const onRefund = vi.fn(async () => null);
  render(section({ onRefund }));
  await act(async () => fireEvent.click(button("Refund")!));
  const dialog = screen.getByRole("dialog", { name: "Refund Payment" });
  expect((within(dialog).getByLabelText("Amount") as HTMLInputElement).value).toBe("432.66");
  fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: " Overpaid. " } });
  await act(async () => fireEvent.submit(within(dialog).getByLabelText("Reason").closest("form")!));
  expect(onRefund).toHaveBeenCalledWith(card, { amount: euros(43_266), reason: "Overpaid." });
  expect(screen.getByText("Refund asked for.")).toBeTruthy();
  await act(async () => fireEvent.click(button("Refund")!));
  await act(async () =>
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Refund Payment" })).getByRole("button", { name: "Cancel" }),
    ),
  );
});

test("Record Payment comes before the list, in a row of its own, never beside it", async () => {
  await act(async () => render(section({ onRecord: vi.fn(async () => null) })));
  const button = screen.getByRole("button", { name: "Record Payment" });
  const list = screen.getByRole("list");
  expect(button.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(button.closest(".tools")).toBeTruthy();
  expect(button.closest(".action")).toBeNull();
});
