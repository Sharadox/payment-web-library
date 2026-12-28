import type { PageInput } from "@sharadox/interface-web-library/page/type";
import type { PaymentRequestState } from "@sharadox/payment-web-library/payment/type";

/** Which requests to list: a payer's, some by id (a job's, for the application), in a state; a page at a time. */
export interface PaymentRequestListInput extends PageInput {
  payerPartyId?: string;
  paymentRequestIds?: readonly string[];
  state?: PaymentRequestState;
}
