import type { PaymentPlacement } from "@sharadox/payment-web-library/payment-place/type";
import type { Money, PaymentMethod } from "@sharadox/payment-web-library/payment/type";

/** Money received outside the provider, recorded by Finance (cash, a transfer to the company's account, a credit used). */
export type PaymentRecordInput = {
  payerPartyId: string;
  amount: Money;
  method: PaymentMethod;
  /** What identifies it (a receipt, a transfer's reference, the credit's payout). */
  reference: string;
  /** When it came (now unless told; never in the future). */
  receivedAt?: Date;
} & (PaymentPlacement | { allocations?: undefined; paymentRequestIds?: undefined });
