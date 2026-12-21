import type { Kysely } from "kysely";
import type { z } from "zod";
import type { PaymentDatabase } from "@sharadox/payment-web-library/payment-database/type";

/** The four ways of an Action in the account system. */
export type PaymentOperationWay = "create" | "read" | "write" | "delete";

/**
 * One operation an API (and an agent) can call, declared once: its name (`<object>-<verb>`, served at
 * `/api/<object>/<verb>`), the way of the Action it needs (the application picks the Action: `payment-request`,
 * `payment`, or a client's `own-work` for paying their own request), what it does, its input and output schemas, and
 * what runs it with the parsed input.
 */
export interface PaymentOperation<Input extends z.ZodType = z.ZodType, Output extends z.ZodType = z.ZodType> {
  name: string;
  way: PaymentOperationWay;
  description: string;
  input: Input;
  output: Output;
  run: (database: Kysely<PaymentDatabase>, input: z.infer<Input>) => Promise<z.infer<Output>>;
}
