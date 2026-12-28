/** How the Stripe provider reaches Stripe. */
export interface StripePaymentProviderOptions {
  /** The account's secret key (`sk_test_…` on development, `sk_live_…` in production): a secret, from the environment. */
  secretKey: string;
  /** The webhook endpoint's signing secret (`whsec_…`, or the Stripe CLI's for `stripe listen`): a secret too. */
  webhookSecret: string;
  /** How long a checkout lasts, in minutes: 30 to 1,440 (Stripe's limits), 60 unless told. */
  checkoutMinutes?: number;
  /** The country of the bank transfers' virtual IBANs (`PT` unless told; Stripe's EU bank transfer countries). */
  bankTransferCountry?: string;
  /** The clock (the real one unless told). */
  now?: () => Date;
  /** How long a webhook's signature stays valid, in seconds (300, Stripe's default). */
  signatureTolerance?: number;
  /** The fetch Stripe's client sends its requests with (the global one unless told; tests pass their own). */
  fetch?: typeof fetch;
}
