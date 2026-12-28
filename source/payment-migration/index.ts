import { auditMigration } from "@sharadox/database-web-library/audit-migration";
import { checkIdentifier } from "@sharadox/database-web-library/identifier";
import type { Migration } from "@sharadox/database-web-library/migration/type";
import { createTypeCheck } from "@sharadox/database-web-library/type-check-create";
import { typeCountMigration } from "@sharadox/database-web-library/type-count-migration";
import { createTypeTable } from "@sharadox/database-web-library/type-table-create";
import type {
  PaymentMigrationOptions,
  PaymentOutsideReference,
} from "@sharadox/payment-web-library/payment-migration/type";

/** The table that records which payment migrations a database has applied, in the payments' schema. */
export const PAYMENT_MIGRATION_TABLE = "payment_migration";

/** Every table the payment migrations make (besides the migration records). */
export const PAYMENT_TABLES = [
  "payment_request",
  "payment_request_percentage",
  "payment_request_fixed",
  "payment_request_step",
  "payment_request_gate_start",
  "payment_request_gate_delivery",
  "payment_request_sent",
  "payment_request_canceled",
  "payment_request_file",
  "payment",
  "payment_card",
  "payment_mb_way",
  "payment_multibanco",
  "payment_bank_transfer",
  "payment_cash",
  "payment_credit",
  "payment_stripe",
  "payment_manual",
  "payment_allocation",
  "refund",
  "refund_stripe",
  "refund_succeeded",
  "refund_failed",
  "refund_allocation",
  "dispute",
  "dispute_won",
  "dispute_lost",
  "checkout",
  "checkout_completed",
  "checkout_expired",
  "checkout_failed",
  "provider_event",
  "stripe_customer",
] as const;

/**
 * The columns naming another library's things by id, without a foreign key, so this library depends on no other
 * domain library: an application composing them (the platform's link migrations) adds the keys, `RESTRICT` for the
 * payers (a party can't go while it has requests or payments) and for a request's file (the file is deleted first).
 */
export const PAYMENT_OUTSIDE_REFERENCES: readonly PaymentOutsideReference[] = [
  { table: "payment_request", column: "payer_party_id", references: "party" },
  { table: "payment_request_step", column: "payment_schedule_step_id", references: "payment_schedule_step" },
  { table: "payment_request_file", column: "file_id", references: "file" },
  { table: "payment", column: "payer_party_id", references: "party" },
  { table: "stripe_customer", column: "party_id", references: "party" },
];

/** An id column, the same in every table. */
const ID = "id uuid primary key default uuidv7() check (uuid_extract_version(id) = 7)";

/** Whole cents above zero. */
const amount = (table: string, column = "amount") =>
  `${column} bigint not null constraint ${table}_${column}_check check (${column} > 0)`;

/** A text a person typed, trimmed, from 1 to `maximum` characters. */
const typed = (table: string, column: string, maximum: number) =>
  `${column} text not null constraint ${table}_${column}_check check (${column} = btrim(${column}) and char_length(${column}) between 1 and ${maximum})`;

/** An identifier from a provider (`cs_test_…`, `pi_…`): plain letters, digits, `_` and `-`. */
const external = (table: string, column: string) =>
  `${column} text not null constraint ${table}_${column}_check check (${column} ~ '^[A-Za-z0-9_-]{1,255}$') unique`;

/** A table of the schema with an id, the thing it hangs on, its own columns and the audit columns. */
const table = (name: string, columns: string) => `
      create table ${name} (
        ${ID},
        ${columns}
      );
      select audit_columns('${name}');`;

/** A deferred constraint trigger running `check` after the given changes to each table. */
const checkOn = (name: string, tables: Record<string, string>) =>
  Object.entries(tables)
    .map(
      ([target, events]) => `
      create constraint trigger ${name} after ${events} on ${target}
        deferrable initially deferred for each row execute function ${name}();`,
    )
    .join("");

/** The first migration: every table, check and function of the payments. */
function paymentMigration(schema: string, actorTable: string): string {
  return `
      create schema if not exists ${schema};
      ${auditMigration({ schema, actorTable })}
      ${typeCountMigration(schema)}

      -- What is asked of a payer: a percentage of a total (frozen when made) or a fixed amount, by a date.
      ${table(
        "payment_request",
        `payer_party_id uuid not null,
        number text not null constraint payment_request_number_check check (number ~ '^[A-Za-z0-9][A-Za-z0-9/.-]{0,39}$'),
        ${amount("payment_request")},
        due_date date not null`,
      )}
      create unique index payment_request_number_key on payment_request (lower(number));
      create index payment_request_payer on payment_request (payer_party_id);
      ${table(
        "payment_request_percentage",
        `payment_request_id uuid not null unique references payment_request (id) on delete cascade,
        basis_points integer not null constraint payment_request_percentage_basis_points_check
          check (basis_points between 1 and 10000),
        ${amount("payment_request_percentage", "base_amount")}`,
      )}
      ${createTypeTable("payment_request_fixed", "payment_request")}
      ${createTypeCheck("payment_request", ["payment_request_percentage", "payment_request_fixed"], "exactly-one")}
      ${table(
        "payment_request_step",
        `payment_request_id uuid not null unique references payment_request (id) on delete cascade,
        payment_schedule_step_id uuid not null`,
      )}
      ${createTypeTable("payment_request_gate_start", "payment_request")}
      ${createTypeTable("payment_request_gate_delivery", "payment_request")}
      ${createTypeTable("payment_request_sent", "payment_request")}
      ${table(
        "payment_request_canceled",
        `payment_request_id uuid not null unique references payment_request (id) on delete cascade,
        ${typed("payment_request_canceled", "reason_text", 2000)}`,
      )}
      ${table(
        "payment_request_file",
        `payment_request_id uuid not null unique references payment_request (id) on delete cascade,
        file_id uuid not null`,
      )}

      -- Money received: by one method, through a provider or recorded by hand.
      ${table(
        "payment",
        `payer_party_id uuid not null,
        ${amount("payment")},
        received_at timestamptz not null`,
      )}
      create index payment_payer on payment (payer_party_id);
      ${["card", "mb_way", "multibanco", "bank_transfer", "cash", "credit"]
        .map((method) => createTypeTable(`payment_${method}`, "payment"))
        .join("")}
      ${createTypeCheck(
        "payment",
        [
          "payment_card",
          "payment_mb_way",
          "payment_multibanco",
          "payment_bank_transfer",
          "payment_cash",
          "payment_credit",
        ],
        "exactly-one",
        { name: "payment_method" },
      )}
      ${table(
        "payment_stripe",
        `payment_id uuid not null unique references payment (id) on delete cascade,
        ${external("payment_stripe", "payment_intent_id")},
        checkout_session_id text not null`,
      )}
      ${table(
        "payment_manual",
        `payment_id uuid not null unique references payment (id) on delete cascade,
        ${typed("payment_manual", "reference_text", 200)}`,
      )}
      ${createTypeCheck("payment", ["payment_stripe", "payment_manual"], "exactly-one", { name: "payment_record" })}
      ${table(
        "payment_allocation",
        `payment_id uuid not null references payment (id) on delete cascade,
        payment_request_id uuid not null references payment_request (id) on delete cascade,
        ${amount("payment_allocation")},
        constraint payment_allocation_key unique (payment_id, payment_request_id)`,
      )}
      create index payment_allocation_request on payment_allocation (payment_request_id);

      -- Money given back: a refund of a payment, given back from the requests it covered.
      ${table(
        "refund",
        `payment_id uuid not null references payment (id) on delete restrict,
        ${amount("refund")},
        ${typed("refund", "reason_text", 2000)}`,
      )}
      create index refund_payment on refund (payment_id);
      ${table(
        "refund_stripe",
        `refund_id uuid not null unique references refund (id) on delete cascade,
        ${external("refund_stripe", "stripe_refund_id")}`,
      )}
      ${createTypeTable("refund_succeeded", "refund")}
      ${createTypeTable("refund_failed", "refund")}
      ${createTypeCheck("refund", ["refund_succeeded", "refund_failed"], "at-most-one")}
      ${table(
        "refund_allocation",
        `refund_id uuid not null references refund (id) on delete cascade,
        payment_allocation_id uuid not null references payment_allocation (id) on delete cascade,
        ${amount("refund_allocation")},
        constraint refund_allocation_key unique (refund_id, payment_allocation_id)`,
      )}
      create index refund_allocation_allocation on refund_allocation (payment_allocation_id);

      -- A chargeback the payer's bank opened, and how it ended.
      ${table(
        "dispute",
        `payment_id uuid not null references payment (id) on delete cascade,
        ${external("dispute", "stripe_dispute_id")},
        ${amount("dispute")}`,
      )}
      ${createTypeTable("dispute_won", "dispute")}
      ${createTypeTable("dispute_lost", "dispute")}
      ${createTypeCheck("dispute", ["dispute_won", "dispute_lost"], "at-most-one")}

      -- Each Pay press: a provider's checkout for what was owed, and how it ended.
      ${table(
        "checkout",
        `payment_request_id uuid not null references payment_request (id) on delete cascade,
        ${external("checkout", "stripe_checkout_session_id")},
        ${amount("checkout")},
        expires_at timestamptz not null`,
      )}
      create index checkout_request on checkout (payment_request_id);
      ${createTypeTable("checkout_completed", "checkout")}
      ${createTypeTable("checkout_expired", "checkout")}
      ${createTypeCheck("checkout", ["checkout_completed", "checkout_expired"], "at-most-one")}
      ${createTypeTable("checkout_failed", "checkout")}

      -- The provider's events already handled (each once), and the payers' customers at Stripe (bank transfers).
      ${table(
        "provider_event",
        `provider_identifier text not null constraint provider_event_provider_identifier_check
          check (provider_identifier ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
        event_id text not null constraint provider_event_event_id_check check (char_length(event_id) between 1 and 255),
        constraint provider_event_key unique (provider_identifier, event_id)`,
      )}
      create index provider_event_created on provider_event (created_at);
      ${table(
        "stripe_customer",
        `party_id uuid not null unique,
        ${external("stripe_customer", "stripe_customer_id")}`,
      )}

      -- A canceled request takes no money.
      create function payment_allocation_open_check() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        if exists (select 1 from payment_request_canceled where payment_request_id = new.payment_request_id) then
          raise exception 'a canceled payment request takes no money' using errcode = '23514';
        end if;
        return new;
      end $$;
      create trigger payment_allocation_open_check before insert on payment_allocation
        for each row execute function payment_allocation_open_check();

      -- A checkout fails only after it completed unpaid (a Multibanco voucher or a transfer that never came).
      create function checkout_failed_check() returns trigger
      language plpgsql set search_path = ${schema} as $$
      begin
        if not exists (select 1 from checkout_completed where checkout_id = new.checkout_id) then
          raise exception 'a checkout fails only once completed' using errcode = '23514';
        end if;
        return new;
      end $$;
      create trigger checkout_failed_check before insert on checkout_failed
        for each row execute function checkout_failed_check();

      -- What a request's allocations hold, net of the refunds (not failed) given back from them.
      create function payment_request_held(target uuid) returns bigint
      language sql stable set search_path = ${schema} as $$
        select coalesce((select sum(amount) from payment_allocation where payment_request_id = target), 0)
          - coalesce((select sum(given.amount) from refund_allocation given
            join payment_allocation allocation on allocation.id = given.payment_allocation_id
            where allocation.payment_request_id = target
              and not exists (select 1 from refund_failed where refund_id = given.refund_id)), 0)
      $$;

      -- A payment covers no more than it brought, and a request holds no more than it asks. Checked at commit.
      create function payment_allocation_check() returns trigger
      language plpgsql set search_path = ${schema} as $$
      declare
        payment_target uuid;
        request_target uuid;
      begin
        if tg_table_name = 'payment_allocation' then
          payment_target := new.payment_id; request_target := new.payment_request_id;
        elsif tg_table_name = 'payment' then payment_target := new.id;
        elsif tg_table_name = 'payment_request' then request_target := new.id;
        elsif tg_table_name = 'refund_failed' then
          for request_target in select allocation.payment_request_id from refund_allocation given
            join payment_allocation allocation on allocation.id = given.payment_allocation_id
            where given.refund_id = new.refund_id loop
            if payment_request_held(request_target) > (select amount from payment_request where id = request_target) then
              raise exception 'an allocation holds more than the request asks' using errcode = '23514';
            end if;
          end loop;
          return null;
        end if;
        if payment_target is not null and (select coalesce(sum(amount), 0) from payment_allocation
            where payment_id = payment_target) > (select amount from payment where id = payment_target) then
          raise exception 'allocations hold more than the payment brought' using errcode = '23514';
        end if;
        if request_target is not null
          and payment_request_held(request_target) > (select amount from payment_request where id = request_target) then
          raise exception 'an allocation holds more than the request asks' using errcode = '23514';
        end if;
        return null;
      end $$;
      ${checkOn("payment_allocation_check", {
        payment_allocation: "insert or update",
        payment: "update",
        payment_request: "update",
        refund_failed: "insert",
      })}

      -- Refunds (not failed) give back no more than the payment brought; a refund's allocations no more than the
      -- refund, each from an allocation of the same payment, and never more than that allocation held.
      create function refund_check() returns trigger
      language plpgsql set search_path = ${schema} as $$
      declare
        payment_target uuid;
        refund_target uuid;
        allocation_target uuid;
      begin
        if tg_table_name = 'refund' then payment_target := new.payment_id; refund_target := new.id;
        elsif tg_table_name = 'refund_allocation' then
          refund_target := new.refund_id; allocation_target := new.payment_allocation_id;
          if (select payment_id from payment_allocation where id = allocation_target)
            <> (select payment_id from refund where id = refund_target) then
            raise exception 'a refund is given back from an allocation of another payment' using errcode = '23514';
          end if;
        else
          refund_target := old.refund_id;
          payment_target := (select payment_id from refund where id = refund_target);
        end if;
        if payment_target is not null and (select coalesce(sum(amount), 0) from refund
            where payment_id = payment_target and not exists (select 1 from refund_failed where refund_id = refund.id))
            > (select amount from payment where id = payment_target) then
          raise exception 'refunds give back more than the payment brought' using errcode = '23514';
        end if;
        if (select coalesce(sum(amount), 0) from refund_allocation where refund_id = refund_target)
            > (select amount from refund where id = refund_target) then
          raise exception 'a refund is given back from more than the allocation or the refund holds' using errcode = '23514';
        end if;
        if allocation_target is not null and (select coalesce(sum(given.amount), 0) from refund_allocation given
            where given.payment_allocation_id = allocation_target
              and not exists (select 1 from refund_failed where refund_id = given.refund_id))
            > (select amount from payment_allocation where id = allocation_target) then
          raise exception 'a refund is given back from more than the allocation holds' using errcode = '23514';
        end if;
        return null;
      end $$;
      ${checkOn("refund_check", {
        refund: "insert or update",
        refund_allocation: "insert or update",
        refund_failed: "delete",
      })}
`;
}

/**
 * payment-web-library's migrations, forward only, for `migrate` (or `migratePayment`, which runs them in the right
 * schema): the payment tables in `schema` (`platform` unless told) with the audit columns referencing `actorTable`
 * (`account.application_account`), the actor setting being `<schema>.actor`. The same options must be given every
 * time, or the migrations read as changed.
 *
 * @example
 * await migrate(database, createPaymentMigrations(), { table: PAYMENT_MIGRATION_TABLE });
 */
export function createPaymentMigrations({
  schema = "platform",
  actorTable = "account.application_account",
}: PaymentMigrationOptions = {}): Migration[] {
  checkIdentifier(schema, "schema");
  checkIdentifier(actorTable, "table", { qualified: true });
  return [{ name: "0001-payment", sql: paymentMigration(schema, actorTable) }];
}
