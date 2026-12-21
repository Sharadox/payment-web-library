import type { Checkout, OnlinePaymentMethod } from "@sharadox/payment-web-library/payment/type";

/** A press of Pay on a request's page. */
export interface CheckoutCreateInput {
  paymentRequestId: string;
  /** Only this method (one the payer picked on the page); every method offered unless told. */
  method?: OnlinePaymentMethod;
  /** The page's language (`pt`, `en`), for the provider's page. */
  locale: string;
  /** Where the payer goes once they paid (the request's page again). */
  successUrl: string;
  /** Where the payer goes back without paying. */
  cancelUrl: string;
}

/** The checkout made, and where to send the payer. */
export interface CheckoutCreated {
  checkout: Checkout;
  url: string;
  methods: OnlinePaymentMethod[];
}
