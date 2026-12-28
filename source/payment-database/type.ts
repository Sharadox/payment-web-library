import type { ColumnType, Generated } from "kysely";

/** The four audit columns every table has, kept by the audit trigger. */
export interface AuditColumns {
  created_at: ColumnType<Date, Date | string | undefined, never>;
  created_by: ColumnType<string | null, string | null | undefined, never>;
  last_updated_at: ColumnType<Date | null, never, never>;
  last_updated_by: ColumnType<string | null, never, never>;
}

/** A row's own id: a UUIDv7 the database makes unless given. */
export interface Row extends AuditColumns {
  id: Generated<string>;
}

/**
 * Whole cents in a `bigint` column: Postgres drivers read it back as text or a number (always read with `Number()`),
 * and take a number.
 */
export type AmountColumn = ColumnType<string | number | bigint, number, number>;

/** A day (`yyyy-mm-dd`). */
export type DayColumn = ColumnType<Date | string, string, string>;

export interface PaymentRequestTable extends Row {
  payer_party_id: string;
  number: string;
  amount: AmountColumn;
  due_date: DayColumn;
}

/** A table holding nothing but the payment request it marks (a kind, a gate or a fact). */
export interface PaymentRequestMark extends Row {
  payment_request_id: string;
}

export interface PaymentRequestPercentageTable extends PaymentRequestMark {
  basis_points: number;
  base_amount: AmountColumn;
}

export interface PaymentRequestStepTable extends PaymentRequestMark {
  payment_schedule_step_id: string;
}

export interface PaymentRequestCanceledTable extends PaymentRequestMark {
  reason_text: string;
}

export interface PaymentRequestFileTable extends PaymentRequestMark {
  file_id: string;
}

export interface PaymentTable extends Row {
  payer_party_id: string;
  amount: AmountColumn;
  received_at: ColumnType<Date, Date | string, Date | string>;
}

/** A table holding nothing but the payment it marks (its method, or how it was recorded). */
export interface PaymentMark extends Row {
  payment_id: string;
}

export interface PaymentStripeTable extends PaymentMark {
  payment_intent_id: string;
  checkout_session_id: string;
}

export interface PaymentManualTable extends PaymentMark {
  reference_text: string;
}

export interface PaymentAllocationTable extends PaymentMark {
  payment_request_id: string;
  amount: AmountColumn;
}

export interface RefundTable extends PaymentMark {
  amount: AmountColumn;
  reason_text: string;
}

/** A table holding nothing but the refund it marks (a fact). */
export interface RefundMark extends Row {
  refund_id: string;
}

export interface RefundStripeTable extends RefundMark {
  stripe_refund_id: string;
}

export interface RefundAllocationTable extends RefundMark {
  payment_allocation_id: string;
  amount: AmountColumn;
}

export interface DisputeTable extends PaymentMark {
  stripe_dispute_id: string;
  amount: AmountColumn;
}

export interface DisputeMark extends Row {
  dispute_id: string;
}

export interface CheckoutTable extends Row {
  payment_request_id: string;
  stripe_checkout_session_id: string;
  amount: AmountColumn;
  expires_at: ColumnType<Date, Date | string, Date | string>;
}

export interface CheckoutMark extends Row {
  checkout_id: string;
}

export interface ProviderEventTable extends Row {
  provider_identifier: string;
  event_id: string;
}

export interface StripeCustomerTable extends Row {
  party_id: string;
  stripe_customer_id: string;
}

/** The payment tables, as Kysely sees them (the schema first in the search path). */
export interface PaymentDatabase {
  payment_request: PaymentRequestTable;
  payment_request_percentage: PaymentRequestPercentageTable;
  payment_request_fixed: PaymentRequestMark;
  payment_request_step: PaymentRequestStepTable;
  payment_request_gate_start: PaymentRequestMark;
  payment_request_gate_delivery: PaymentRequestMark;
  payment_request_sent: PaymentRequestMark;
  payment_request_canceled: PaymentRequestCanceledTable;
  payment_request_file: PaymentRequestFileTable;
  payment: PaymentTable;
  payment_card: PaymentMark;
  payment_mb_way: PaymentMark;
  payment_multibanco: PaymentMark;
  payment_bank_transfer: PaymentMark;
  payment_cash: PaymentMark;
  payment_credit: PaymentMark;
  payment_stripe: PaymentStripeTable;
  payment_manual: PaymentManualTable;
  payment_allocation: PaymentAllocationTable;
  refund: RefundTable;
  refund_stripe: RefundStripeTable;
  refund_succeeded: RefundMark;
  refund_failed: RefundMark;
  refund_allocation: RefundAllocationTable;
  dispute: DisputeTable;
  dispute_won: DisputeMark;
  dispute_lost: DisputeMark;
  checkout: CheckoutTable;
  checkout_completed: CheckoutMark;
  checkout_expired: CheckoutMark;
  checkout_failed: CheckoutMark;
  provider_event: ProviderEventTable;
  stripe_customer: StripeCustomerTable;
}
