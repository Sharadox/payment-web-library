import type { Money, PaymentMethod, PaymentSource } from "@sharadox/payment-web-library/payment/type";

/** Where a payment's money goes: given amounts on given requests, or requests in order, each filled to what it owes. */
export type PaymentPlacement =
  { allocations: readonly { paymentRequestId: string; amount: Money }[] } | { paymentRequestIds: readonly string[] };

/** A payment to write. */
export interface PaymentRow {
  payerPartyId: string;
  amount: Money;
  method: PaymentMethod;
  receivedAt: Date;
  source: PaymentSource;
}
