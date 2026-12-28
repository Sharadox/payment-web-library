/** The languages the payment screens speak. */
export type PaymentLocale = "en" | "pt";

/** One text in every language of the screens. */
export type PaymentText = Record<PaymentLocale, string>;
