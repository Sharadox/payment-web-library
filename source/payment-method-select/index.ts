import type { Money } from "@sharadox/money-web-library/money/type";
import type { PaymentMethodOffer } from "@sharadox/payment-web-library/payment-method-select/type";
import type { OnlinePaymentMethod, PayerKind } from "@sharadox/payment-web-library/payment/type";

/** Cards only, for any amount and payer: what is offered unless a company says otherwise. */
export const DEFAULT_PAYMENT_METHOD_OFFERS: readonly PaymentMethodOffer[] = [{ methods: ["card"] }];

/**
 * Portugal's sensible offers through Stripe (Luis Pires Decor's): up to €1,000 a consumer gets cards, MB WAY and
 * Multibanco; above it, or a business, a bank transfer first (0.5%, at most €5) and then cards, as Multibanco's 2.95%
 * would cost too much and MB WAY is for consumers only.
 */
export const PORTUGAL_PAYMENT_METHOD_OFFERS: readonly PaymentMethodOffer[] = [
  { payer: "consumer", maximum: 100_000, methods: ["card", "mb-way", "multibanco"] },
  { methods: ["bank-transfer", "card"] },
];

/** Whether a method works for an amount and payer at the provider at all (Stripe's limits, in minor units). */
function available(method: OnlinePaymentMethod, { amount, currency }: Money, payer: PayerKind): boolean {
  if (amount < 50) return false;
  if (method === "card") return true;
  if (currency !== "EUR") return false;
  if (method === "mb-way") return payer === "consumer" && amount <= 500_000;
  if (method === "multibanco") return amount <= 9_999_900;
  return true;
}

/**
 * The payment methods offered for an amount and a payer (the plan's `methodsFor`): the methods of the first offer that
 * fits, in its order, keeping those the provider takes for it (cards from half a unit; MB WAY for consumers, €0.50 to
 * €5,000; Multibanco €0.50 to €99,999; bank transfers in euros). None fits: none offered.
 *
 * @example
 * selectPaymentMethods(createMoney(150_000, "EUR"), "consumer", PORTUGAL_PAYMENT_METHOD_OFFERS); // ["bank-transfer", "card"]
 */
export function selectPaymentMethods(
  amount: Money,
  payer: PayerKind,
  offers: readonly PaymentMethodOffer[],
): OnlinePaymentMethod[] {
  const offer = offers.find(
    ({ payer: kind, minimum, maximum }) =>
      (kind === undefined || kind === payer) &&
      (minimum === undefined || amount.amount >= minimum) &&
      (maximum === undefined || amount.amount <= maximum),
  );
  return (offer?.methods ?? []).filter((method) => available(method, amount, payer));
}
