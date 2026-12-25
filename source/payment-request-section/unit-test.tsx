// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider } from "@sharadox/interface-web-library/toast";
import { createMoney } from "@sharadox/money-web-library/money";
import { PaymentRequestSection } from "@sharadox/payment-web-library/payment-request-section";
import type { PaymentRequestSectionProperties } from "@sharadox/payment-web-library/payment-request-section/type";
import type { PaymentRequest } from "@sharadox/payment-web-library/payment/type";

afterEach(cleanup);

const euros = (cents: number) => createMoney(cents, "EUR");
const asked = (id: string, extra: Partial<PaymentRequest> = {}): PaymentRequest => ({
  id,
  payerPartyId: "p1",
  number: `2027-000${id}`,
  amount: euros(10_000),
  dueDate: "2027-01-12",
  kind: { type: "fixed" },
  scheduleStepId: null,
  gates: [],
  state: "sent",
  paid: euros(0),
  refunded: euros(0),
  owed: euros(10_000),
  inProgress: false,
  fileId: null,
  createdAt: new Date("2027-01-05T10:00:00Z"),
  sentAt: new Date("2027-01-05T10:00:00Z"),
  canceledAt: null,
  canceledReason: null,
  ...extra,
});
const section = (properties: Partial<PaymentRequestSectionProperties>) => (
  <ToastProvider label="Communications" dismissLabel="Dismiss">
    <PaymentRequestSection locale="en" currency="EUR" today="2027-01-05" requests={[asked("1")]} {...properties} />
  </ToastProvider>
);
const button = (name: string) =>
  (screen.queryAllByRole("button", { name }).find((one) => !one.closest("dialog")) ?? null) as HTMLButtonElement | null;

test("while on their way, a skeleton and Add disabled; none says so", async () => {
  render(section({ requests: new Promise(() => {}), onCreate: vi.fn() }));
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
  expect(button("Add Request")!.disabled).toBe(true);
  cleanup();
  await act(async () => render(section({ requests: Promise.resolve([]) })));
  expect(screen.getByText("No Payment Requests")).toBeTruthy();
});

test("one card per request, with its title and the actions given", async () => {
  const onPay = vi.fn(async () => ({ reason: "provider-missing" }));
  const onSend = vi.fn(async () => null);
  const onCancel = vi.fn(async () => null);
  render(
    section({
      requests: [asked("1"), asked("2", { state: "draft", sentAt: null })],
      requestTitle: (request) => `Deposit ${request.number}`,
      methods: () => ["card"],
      onPay,
      onSend,
      onCancel,
    }),
  );
  expect(screen.getByRole("heading", { name: "Deposit 2027-0001" })).toBeTruthy();
  await act(async () => fireEvent.click(button("Card")!));
  expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }), "card");
  await act(async () => fireEvent.click(button("Mark Sent")!));
  expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ id: "2" }));
  await act(async () => fireEvent.click(button("Cancel Request")!));
  const dialog = screen.getAllByRole("dialog", { name: "Cancel Request" })[0]!;
  fireEvent.change(dialog.querySelector("textarea")!, { target: { value: "Wrong." } });
  await act(async () => fireEvent.submit(dialog.querySelector("form")!));
  expect(onCancel).toHaveBeenCalledWith(expect.objectContaining({ id: "1" }), "Wrong.");
});

test("no card inside a card: a sub-section of its page, its requests rows under it, Add Request in its heading's row", async () => {
  const { container } = render(section({ requests: [asked("1"), asked("2")], onCreate: vi.fn() }));
  expect(container.querySelectorAll("[data-card]")).toHaveLength(0);
  const heading = screen.getByRole("heading", { level: 3, name: "Payment Requests" });
  await act(async () => {});
  expect(heading.closest("header")!.contains(button("Add Request")!)).toBe(true);
  expect(screen.getAllByRole("heading", { level: 4 }).map((title) => title.textContent)).toEqual([
    "Payment Request 2027-0001",
    "Payment Request 2027-0002",
  ]);
});

test("Add Request asks an amount and a due day", async () => {
  const onCreate = vi.fn(async () => null);
  render(section({ onCreate, locale: "pt" }));
  await act(async () => fireEvent.click(button("Adicionar Pedido")!));
  fireEvent.change(screen.getByLabelText("Valor"), { target: { value: "120,50" } });
  await act(async () => fireEvent.submit(screen.getByLabelText("Valor").closest("form")!));
  expect(onCreate).toHaveBeenCalledWith({ amount: euros(12_050), dueDate: "2027-01-05" });
  expect(screen.getByText("Pedido adicionado.")).toBeTruthy();
  onCreate.mockResolvedValueOnce({ reason: "date-invalid" } as never);
  await act(async () => fireEvent.click(button("Adicionar Pedido")!));
  fireEvent.change(screen.getByLabelText("Valor"), { target: { value: "1" } });
  await act(async () => fireEvent.submit(screen.getByLabelText("Valor").closest("form")!));
  expect(
    screen.getAllByText("Escolha um dia válido (um pagamento não pode ser recebido no futuro).").length,
  ).toBeGreaterThan(0);
  // Refused: the form stays open as typed, the refusal on the field it is about.
  expect((screen.getByLabelText("Valor") as HTMLInputElement).value).toBe("1");
  expect(screen.getByLabelText("Pagar Até").getAttribute("aria-invalid")).toBe("true");
  await act(async () => fireEvent.click(button("Cancelar")!));
  expect(screen.queryByLabelText("Valor")).toBeNull();
});
