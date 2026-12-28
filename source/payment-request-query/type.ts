import type { PaymentRequestState } from "@sharadox/payment-web-library/payment/type";

/** A request as `selectPaymentRequests` reads it, before `toPaymentRequest`. */
export interface PaymentRequestRow {
  id: string;
  payerPartyId: string;
  number: string;
  amount: string | number | bigint;
  dueDate: string;
  basisPoints: number | null;
  baseAmount: string | number | bigint | null;
  scheduleStepId: string | null;
  gateStart: boolean;
  gateDelivery: boolean;
  state: PaymentRequestState;
  held: string | number | bigint;
  allocated: string | number | bigint;
  inProgress: boolean;
  fileId: string | null;
  createdAt: Date;
  sentAt: Date | null;
  canceledAt: Date | null;
  canceledReason: string | null;
}
