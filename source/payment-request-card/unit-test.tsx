// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider } from "@sharadox/interface-web-library/toast";
import { createMoney } from "@sharadox/money-web-library/money";
import { PaymentRequestCard } from "@sharadox/payment-web-library/payment-request-card";
import type { PaymentRequestCardProperties } from "@sharadox/payment-web-library/payment-request-card/type";
import type { PaymentRequest, PaymentRequestState } from "@sharadox/payment-web-library/payment/type";

afterEach(cleanup);

const euros = (cents: number) => createMoney(cents, "EUR");
const asked = (state: PaymentRequestState, extra: Partial<PaymentRequest> = {}): PaymentRequest => ({
  id: "r1",
  payerPartyId: "p1",
  number: "2027-0001",
  amount: euros(44_266),
  dueDate: "2027-01-12",
  kind: { type: "percentage", basisPoints: 5000, baseAmount: euros(88_531) },
  scheduleStepId: null,
  gates: ["start"],
  state,
  paid: euros(0),
  refunded: euros(0),
  owed: euros(44_266),
  inProgress: false,
  fileId: null,
  createdAt: new Date("2027-01-05T10:00:00Z"),
  sentAt: state === "draft" ? null : new Date("2027-01-05T10:00:00Z"),
  canceledAt: null,
  canceledReason: null,
  ...extra,
});
const card = (properties: Partial<PaymentRequestCardProperties>) => (
  <ToastProvider label="Communications" dismissLabel="Dismiss">
    <PaymentRequestCard locale="en" request={asked("sent")} {...properties} />
  </ToastProvider>
);
/** The card's button of that name, outside its dialogs. */
const button = (name: string) =>
  (screen.queryAllByRole("button", { name }).find((one) => !one.closest("dialog")) ?? null) as HTMLButtonElement | null;

test("while on its way, the card with skeletons and no actions", () => {
  render(card({ request: new Promise(() => {}), onPay: vi.fn(), onSend: vi.fn() }));
  expect(screen.getByRole("heading", { name: "Payment Request" })).toBeTruthy();
  expect(screen.getAllByRole("status", { name: "Loading…" }).length).toBeGreaterThan(0);
  expect(button("Card")).toBeNull();
});

test("without a request yet (a caller's fallback), its pending look: skeletons, no actions, no promise", () => {
  render(
    <ToastProvider label="Communications" dismissLabel="Dismiss">
      <PaymentRequestCard locale="en" onPay={vi.fn()} onSend={vi.fn()} onCancel={vi.fn()} />
    </ToastProvider>,
  );
  expect(screen.getByRole("heading", { name: "Payment Request" })).toBeTruthy();
  expect(screen.getAllByRole("status", { name: "Loading…" }).length).toBeGreaterThan(0);
  expect(screen.queryAllByRole("button")).toEqual([]);
});

test("shows the amount, its share, what is paid and owed, the day and the gate", async () => {
  await act(async () => render(card({ request: Promise.resolve(asked("sent")), title: "Deposit · Job 1024" })));
  expect(screen.getByRole("heading", { name: "Deposit · Job 1024" })).toBeTruthy();
  expect(screen.getByText("Sent")).toBeTruthy();
  expect(screen.getAllByText("€442.66")).toHaveLength(2);
  expect(screen.getByText("50% · €885.31")).toBeTruthy();
  expect(screen.getByText("€0.00")).toBeTruthy();
  expect(screen.getByText("12 Jan 2027")).toBeTruthy();
  expect(screen.getByText("Unblocks the Start")).toBeTruthy();
  render(card({ request: asked("draft", { kind: { type: "fixed" }, gates: ["delivery"] }), locale: "pt" }));
  expect(screen.getByText("Rascunho")).toBeTruthy();
  expect(screen.getByText("Desbloqueia a Entrega")).toBeTruthy();
});

test("a refunded request stays paid: it shows what was refunded, and no Pay button", async () => {
  const refunded = asked("paid", { paid: euros(44_266), refunded: euros(2_000), owed: euros(0) });
  await act(async () =>
    render(card({ request: Promise.resolve(refunded), onPay: vi.fn(), methods: Promise.resolve(["card"]) })),
  );
  expect(screen.getByText("Paid", { selector: "[data-tone] *, [data-tone]" })).toBeTruthy();
  expect(screen.getByText("Refunded · €20.00")).toBeTruthy();
  expect(screen.getByText("Refunded", { selector: "dt" }).nextElementSibling!.textContent).toBe("€20.00");
  expect(button("Card")).toBeNull();
  cleanup();
  await act(async () => render(card({ request: Promise.resolve(refunded), locale: "pt" })));
  expect(screen.getByText("Reembolsado · €20.00".replace("€20.00", "20,00 €"))).toBeTruthy();
  cleanup();
  await act(async () =>
    render(card({ request: Promise.resolve(asked("paid", { paid: euros(44_266), owed: euros(0) })) })),
  );
  expect(screen.queryByText("Refunded", { exact: false })).toBeNull();
});

test("Pay opens the provider's page with the method pressed; a refusal says why", async () => {
  const navigate = vi.fn();
  const onPay = vi.fn(async () => ({ url: "https://checkout.stripe.com/c/pay/cs_1" }));
  await act(async () => render(card({ methods: Promise.resolve(["card", "mb-way", "multibanco"]), onPay, navigate })));
  const group = screen.getByRole("group", { name: "Pay With" });
  expect(
    within(group)
      .getAllByRole("button")
      .map((one) => one.textContent),
  ).toEqual(["Card", "MB WAY", "Multibanco"]);
  await act(async () => fireEvent.click(button("MB WAY")!));
  expect(onPay).toHaveBeenCalledWith("mb-way");
  expect(navigate).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_1");
  cleanup();
  const refused = vi.fn(async () => ({ reason: "method-unavailable" }));
  render(card({ methods: ["card"], onPay: refused, navigate }));
  await act(async () => fireEvent.click(button("Card")!));
  expect(screen.getByText("That method can't be used for this amount.")).toBeTruthy();
  expect(button("Card")!.disabled).toBe(false);
});

test("goes to the provider's page by itself unless told", async () => {
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  render(card({ methods: ["card"], onPay: async () => ({ url: "https://checkout.stripe.com/x" }) }));
  await act(async () => fireEvent.click(button("Card")!));
  expect(assign).toHaveBeenCalledWith("https://checkout.stripe.com/x");
  assign.mockRestore();
});

test("the methods may still be on their way", async () => {
  render(card({ methods: new Promise(() => {}), onPay: vi.fn() }));
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
});

test("no method offered means paying another way", async () => {
  await act(async () => render(card({ methods: [], onPay: vi.fn() })));
  expect(screen.getByText("No Way to Pay Online")).toBeTruthy();
});

test("in progress, paid and canceled requests offer no Pay", () => {
  render(card({ request: asked("sent", { inProgress: true }), methods: ["card"], onPay: vi.fn() }));
  expect(screen.getByText("Payment in Progress")).toBeTruthy();
  cleanup();
  render(
    card({
      request: asked("paid", { inProgress: true, owed: euros(0), paid: euros(44_266) }),
      methods: ["card"],
      onPay: vi.fn(),
    }),
  );
  expect(screen.getByText("Thank you: this request is paid.")).toBeTruthy();
  expect(screen.queryByText("Payment in Progress")).toBeNull();
  expect(button("Card")).toBeNull();
  cleanup();
  render(card({ request: asked("canceled"), methods: ["card"], onPay: vi.fn(), onCancel: vi.fn() }));
  expect(button("Card")).toBeNull();
  expect(button("Cancel Request")).toBeNull();
});

test("Mark Sent shows at once; a refused Cancel Request goes back", async () => {
  const onSend = vi.fn(async () => null);
  const { rerender } = render(card({ request: asked("draft"), onSend }));
  await act(async () => fireEvent.click(button("Mark Sent")!));
  expect(screen.getByText("Sent")).toBeTruthy();
  expect(screen.getByText("Marked sent.")).toBeTruthy();
  const onCancel = vi.fn(async () => ({ reason: "payment-request-allocated" }));
  rerender(card({ request: asked("overdue"), onCancel }));
  await act(async () => fireEvent.click(button("Cancel Request")!));
  const dialog = screen.getByRole("dialog", { name: "Cancel Request" });
  fireEvent.change(within(dialog).getByLabelText("Reason"), { target: { value: " Duplicate. " } });
  await act(async () => fireEvent.submit(within(dialog).getByRole("textbox").closest("form")!));
  expect(onCancel).toHaveBeenCalledWith("Duplicate.");
  expect(screen.getByText("Money is on that request: refund or move it first.")).toBeTruthy();
  expect(screen.getByText("Overdue")).toBeTruthy();
  // Keep Request closes the dialog; a request with money on it offers no Cancel.
  await act(async () => fireEvent.click(button("Cancel Request")!));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Keep Request" })));
  rerender(card({ request: asked("partly-paid", { paid: euros(1) }), onCancel }));
  expect(button("Cancel Request")).toBeNull();
});

test("Cancel Request is a secondary button beside Mark Sent; the amounts read in one compact row", async () => {
  const { container } = render(card({ request: asked("draft"), onSend: vi.fn(), onCancel: vi.fn() }));
  const send = button("Mark Sent")!;
  const cancel = button("Cancel Request")!;
  expect(cancel.className).toContain("secondary");
  expect(cancel.parentElement).toBe(send.parentElement);
  expect(container.querySelector("dl")!.className).toContain("figures");
});

test("bare (a row of a sub-section): its title one level under the sub-section's, no card of its own", () => {
  const { container } = render(card({ request: asked("sent"), bare: true }));
  expect(container.querySelector("[data-card]")).toBeNull();
  expect(screen.getByRole("heading", { level: 4 })).toBeTruthy();
});
