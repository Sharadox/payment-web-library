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
  expect(screen.getAllByText("That is more than the payment has or the request asks.").length).toBeGreaterThan(0);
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

test("a sub-section with no card around it: Record Payment in its heading's row; Refund is a secondary button", async () => {
  const { container } = await act(async () =>
    render(section({ onRecord: vi.fn(async () => null), onRefund: vi.fn(async () => null) })),
  );
  // "Payments Received": never the same name as the page's Payments section around it.
  const heading = screen.getByRole("heading", { level: 3, name: "Payments Received" });
  expect(heading.closest("header")!.contains(screen.getByRole("button", { name: "Record Payment" }))).toBe(true);
  expect(container.querySelectorAll("[data-card]")).toHaveLength(0);
  expect(screen.getAllByRole("button", { name: "Refund" })[0]!.className).toContain("secondary");
});

const open = async () => act(async () => fireEvent.click(button("Record Payment")!));
const submit = async () => act(async () => fireEvent.submit(screen.getByLabelText("Reference").closest("form")!));
const optionsOf = async (label: string) => {
  await act(async () => fireEvent.click(screen.getByRole("combobox", { name: label })));
  const shown = screen.getAllByRole("option").map((option) => option.textContent);
  await act(async () => fireEvent.click(screen.getByRole("combobox", { name: label })));
  return shown;
};
/** A notification has its Dismiss button; a field's error doesn't. */
const notified = (element: HTMLElement) => element.querySelector("button[aria-label=Dismiss]") !== null;
const alerts = () =>
  screen
    .queryAllByRole("alert")
    .filter((alert) => !notified(alert))
    .map((alert) => alert.textContent);
const toasts = () =>
  [...screen.queryAllByRole("alert"), ...screen.queryAllByRole("status")]
    .filter(notified)
    .map((toast) => toast.textContent);

test("Record Payment offers every method the library has, in English and Portuguese, cash first", async () => {
  render(section({ payments: [], onRecord: vi.fn(async () => null) }));
  await open();
  expect(await optionsOf("Method")).toEqual(["Cash", "Card", "MB WAY", "Multibanco", "Bank Transfer", "Credit"]);
  expect(screen.getByRole("combobox", { name: "Method" }).textContent).toBe("Cash");
  cleanup();
  render(section({ payments: [], locale: "pt", onRecord: vi.fn(async () => null) }));
  await act(async () => fireEvent.click(button("Registar Pagamento")!));
  expect(await optionsOf("Método")).toEqual([
    "Numerário",
    "Cartão",
    "MB WAY",
    "Multibanco",
    "Transferência Bancária",
    "Crédito",
  ]);
});

test("Record Payment asks who pays, the default first, and offers only that payer's requests", async () => {
  const onRecord = vi.fn(async () => null);
  render(
    section({
      payments: [],
      payers: [
        { partyId: "a", name: "Ana Silva" },
        { partyId: "b", name: "Bruno Costa" },
      ],
      defaultPayerPartyId: "b",
      requests: [
        { id: "r1", label: "2027-0001 · Ana Silva", payerPartyId: "a" },
        { id: "r2", label: "2027-0002 · Bruno Costa", payerPartyId: "b" },
        { id: "r3", label: "2027-0003" },
      ],
      onRecord,
    }),
  );
  await open();
  expect(screen.getByRole("combobox", { name: "Payer" }).textContent).toBe("Bruno Costa");
  expect(await optionsOf("Payer")).toEqual(["Ana Silva", "Bruno Costa"]);
  expect(await optionsOf("Request")).toEqual(["Oldest Open First", "2027-0002 · Bruno Costa", "2027-0003"]);
  await act(async () => fireEvent.click(screen.getByRole("combobox", { name: "Payer" })));
  await act(async () => fireEvent.click(screen.getByRole("option", { name: "Ana Silva" })));
  expect(await optionsOf("Request")).toEqual(["Oldest Open First", "2027-0001 · Ana Silva", "2027-0003"]);
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "3.00" } });
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Receipt 3" } });
  await submit();
  expect(onRecord).toHaveBeenCalledWith({
    payerPartyId: "a",
    amount: euros(300),
    method: "cash",
    reference: "Receipt 3",
  });
  // Without a default, the first payer.
  cleanup();
  render(section({ payments: [], payers: [{ partyId: "c", name: "Carla" }], onRecord }));
  await open();
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1.00" } });
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Receipt 4" } });
  await submit();
  expect(onRecord).toHaveBeenLastCalledWith({
    payerPartyId: "c",
    amount: euros(100),
    method: "cash",
    reference: "Receipt 4",
  });
});

test("an amount or reference that can't be sent keeps the form open with what was typed and the field's error", async () => {
  const onRecord = vi.fn(async () => null);
  render(section({ payments: [], onRecord }));
  await open();
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Receipt 5" } });
  await submit();
  expect(onRecord).not.toHaveBeenCalled();
  expect(screen.getByText("Type an amount above zero.")).toBeTruthy();
  expect((screen.getByLabelText("Reference") as HTMLInputElement).value).toBe("Receipt 5");
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "2.00" } });
  expect(screen.queryByText("Type an amount above zero.")).toBeNull();
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "   " } });
  await submit();
  expect(onRecord).not.toHaveBeenCalled();
  expect(screen.getByText("Type a reference, in up to 200 characters.")).toBeTruthy();
  expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("2.00");
});

test.each([
  ["reference-invalid", "Reference", "Type a reference, in up to 200 characters."],
  ["method-invalid", "Method", "Choose a payment method."],
  ["payment-request-paid", "Request", "Nothing is left to pay."],
  ["payer-missing", "Payer", "The payer can't be found."],
  ["Choose the request it pays.", undefined, "Choose the request it pays."],
])(
  "a refused record (%s) goes from the list, says so, and opens the form again as typed, the error in its place",
  async (reason, field, words) => {
    const onRecord = vi.fn(async () => ({ reason }));
    render(section({ payments: [], payers: [{ partyId: "a", name: "Ana Silva" }], onRecord }));
    await open();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "7.00" } });
    fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Receipt 7" } });
    await act(async () => fireEvent.click(screen.getByRole("combobox", { name: "Method" })));
    await act(async () => fireEvent.click(screen.getByRole("option", { name: "Bank Transfer" })));
    await submit();
    expect(screen.queryByText("€7.00 · Bank Transfer")).toBeNull();
    expect(toasts().some((text) => text?.includes(words))).toBe(true);
    expect(toasts().some((text) => text?.includes("Payment recorded."))).toBe(false);
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("7.00");
    expect((screen.getByLabelText("Reference") as HTMLInputElement).value).toBe("Receipt 7");
    expect(screen.getByRole("combobox", { name: "Method" }).textContent).toBe("Bank Transfer");
    if (field === "Reference") {
      expect(screen.getByLabelText("Reference").getAttribute("aria-invalid")).toBe("true");
      expect(alerts()).toContain(words);
    } else {
      const alert = screen.getAllByRole("alert").find((one) => !notified(one) && one.textContent === words)!;
      expect(alert).toBeTruthy();
      if (field) expect(alert.previousElementSibling!.textContent).toContain(field);
      else expect(alert.closest("form")).toBeTruthy();
    }
    // Typing again clears the error.
    fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Receipt 8" } });
    expect(alerts().filter((text) => text === words)).toEqual([]);
  },
);

test("a record that fails without an answer goes from the list and opens the form again as typed", async () => {
  const onRecord = vi.fn(async () => {
    throw new Error("offline");
  });
  render(section({ payments: [], onRecord }));
  await open();
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "9.00" } });
  fireEvent.change(screen.getByLabelText("Reference"), { target: { value: "Receipt 9" } });
  await submit();
  expect(screen.queryByText("€9.00 · Cash")).toBeNull();
  expect((screen.getByLabelText("Reference") as HTMLInputElement).value).toBe("Receipt 9");
  expect(alerts()).toContain("That didn't work. Please try again.");
  // Cancel, then open again: a fresh form.
  await act(async () => fireEvent.click(button("Cancel")!));
  await open();
  expect((screen.getByLabelText("Reference") as HTMLInputElement).value).toBe("");
  expect(alerts()).not.toContain("That didn't work. Please try again.");
});

test("a refused refund keeps its form open as typed, the refusal on its field; done, it closes", async () => {
  const onRefund = vi.fn(async (): Promise<{ reason: string } | null> => ({ reason: "amount-invalid" }));
  render(section({ onRefund, locale: "pt" }));
  await act(async () => fireEvent.click(button("Reembolsar")!));
  const dialog = screen.getByRole("dialog", { name: "Reembolsar Pagamento" });
  fireEvent.change(within(dialog).getByLabelText("Motivo"), { target: { value: "Pago a mais." } });
  await act(async () => fireEvent.submit(within(dialog).getByLabelText("Motivo").closest("form")!));
  expect(onRefund).toHaveBeenCalled();
  expect((within(dialog).getByLabelText("Motivo") as HTMLTextAreaElement).value).toBe("Pago a mais.");
  expect(within(dialog).getByLabelText("Valor").getAttribute("aria-invalid")).toBe("true");
  onRefund.mockImplementation(async () => ({ reason: "reason-invalid" }));
  await act(async () => fireEvent.submit(within(dialog).getByLabelText("Motivo").closest("form")!));
  expect(within(dialog).getByLabelText("Motivo").getAttribute("aria-invalid")).toBe("true");
  expect(within(dialog).getByLabelText("Valor").getAttribute("aria-invalid")).toBeNull();
  onRefund.mockImplementation(async () => null);
  await act(async () => fireEvent.submit(within(dialog).getByLabelText("Motivo").closest("form")!));
  expect(screen.queryByLabelText("Motivo")).toBeNull();
});

// The section is drawn on the server, then hydrated in the browser: a payment's day written on the process's clock
// differs between the two near midnight (React's hydration error #418), so it is written on the company's clock.
test.each(["UTC", "Asia/Singapore"])(
  "a payment's day is on the company's clock, whatever the process's (%s)",
  async (zone) => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      const late = { ...card, receivedAt: new Date("2027-01-05T22:30:00Z") };
      await act(async () =>
        render(<PaymentSection locale="en" currency="EUR" payments={[late]} timeZone="Europe/Lisbon" />),
      );
      expect(screen.getByText("5 Jan 2027 · pi_1")).toBeTruthy();
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  },
);
