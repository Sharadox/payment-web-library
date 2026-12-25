import type { ScreenAnswer, ScreenRefusal } from "@sharadox/interface-web-library/screen-action/type";
import type { PaymentLocale } from "@sharadox/payment-web-library/payment-words/type";
import type { OnlinePaymentMethod, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

export interface PaymentRequestCardProperties {
  locale: PaymentLocale;
  /**
   * The request, or its promise (the card shows at once, its values streaming in). Absent, the card has its pending
   * look (skeletons, no actions): what a caller's `Suspense` fallback draws, with no promise that never settles.
   */
  request?: Promise<PaymentRequest> | PaymentRequest;
  /** Its title, in Title Case ("Deposit · Job 1024"); "Payment Request <number>" unless told. */
  title?: string;
  /** A row of a sub-section (the job's Payment Requests): its title (a level-4 heading) and values, no card of its own. */
  bare?: boolean;
  /** The methods offered for what is owed (the client's page), or their promise: Pay shows for each when given. */
  methods?: Promise<readonly OnlinePaymentMethod[]> | readonly OnlinePaymentMethod[];
  /** Pay with a method: makes a checkout and answers where to send the payer, or why not. */
  onPay?: (method: OnlinePaymentMethod) => Promise<{ url: string } | ScreenRefusal>;
  /** Goes to the provider's page (`window.location.assign` unless told). */
  navigate?: (url: string) => void;
  /** Staff actions, each shown when given (and when the state allows it). */
  onSend?: () => Promise<ScreenAnswer>;
  onCancel?: (reason: string) => Promise<ScreenAnswer>;
}
