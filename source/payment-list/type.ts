import type { PageInput } from "@sharadox/interface-web-library/page/type";

/** Which payments to list: a payer's, or those covering a request; a page at a time. */
export interface PaymentListInput extends PageInput {
  payerPartyId?: string;
  paymentRequestId?: string;
}
