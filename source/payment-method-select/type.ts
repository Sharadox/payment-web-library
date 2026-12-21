import type { OnlinePaymentMethod, PayerKind } from "@sharadox/payment-web-library/payment/type";

/**
 * Methods offered when an amount and a payer fit: a payer kind (any unless told), and amounts in minor units from
 * `minimum` to `maximum` (both included; no bound unless told). The methods are offered in their order.
 */
export interface PaymentMethodOffer {
  payer?: PayerKind;
  minimum?: number;
  maximum?: number;
  methods: readonly OnlinePaymentMethod[];
}
