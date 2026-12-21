import type { ScreenAnswer, ScreenRefusal } from "@sharadox/interface-web-library/screen-action/type";
import type { Money } from "@sharadox/money-web-library/money/type";
import type { PaymentLocale } from "@sharadox/payment-web-library/payment-words/type";
import type { OnlinePaymentMethod, PaymentRequest } from "@sharadox/payment-web-library/payment/type";

export interface PaymentRequestSectionProperties {
  locale: PaymentLocale;
  /** The company's currency. */
  currency: string;
  /** Today in the company's time zone (`yyyy-mm-dd`): Add Request's first due day. */
  today: string;
  /** The payer's (or a job's) requests, or their promise (the section shows at once, its values streaming in). */
  requests: Promise<readonly PaymentRequest[]> | readonly PaymentRequest[];
  /** Each request's title ("Deposit · Job 1024"); "Payment Request <number>" unless told. */
  requestTitle?: (request: PaymentRequest) => string;
  /** The client's page: the methods offered for each request, and Pay. */
  methods?: (request: PaymentRequest) => Promise<readonly OnlinePaymentMethod[]> | readonly OnlinePaymentMethod[];
  onPay?: (request: PaymentRequest, method: OnlinePaymentMethod) => Promise<{ url: string } | ScreenRefusal>;
  /** Staff actions, each shown when given. */
  onCreate?: (request: { amount: Money; dueDate: string }) => Promise<ScreenAnswer>;
  onSend?: (request: PaymentRequest) => Promise<ScreenAnswer>;
  onCancel?: (request: PaymentRequest, reason: string) => Promise<ScreenAnswer>;
}
