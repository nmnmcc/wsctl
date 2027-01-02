/**
 * The end of an account. Its owner closes it once nothing is left in it, and staff choose a day on which it closes and
 * one on which what is known of the customer is erased.
 */
import { Array, Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { OpenDispute } from "./Disputes.ts";
import type { Rule } from "./Errors.ts";
import { CancelRequestId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { fitting } from "./Problem.ts";
import { DomainName, InvoiceName, OrderName, ServiceName } from "./Reference.ts";
import { mostAtOnce } from "./Several.ts";
import { ChosenEndCause, DomainStatus, isLiveService, ServiceStatus } from "./Vocabulary.ts";

/** The day on which it is over, if it ends by itself. */
const End = Schema.NullOr(CalendarDate);

export const ClosingView = Schema.Struct({
  /** One that is still to be set up is not ended, but goes with its order. */
  services: Schema.Array(Schema.Struct({ ...ServiceName.fields, endsOn: End, status: ServiceStatus })),
  domains: Schema.Array(Schema.Struct({ ...DomainName.fields, endsOn: End })),
  orders: Schema.Array(OrderName),
  /** Those that nobody has paid yet, with what is left of them. */
  invoices: Schema.Array(Schema.Struct({ ...InvoiceName.fields, balance: Money })),
  /** What the account holds for its customer. */
  credit: Money,
  /** Whether money is still to be sent to the bank account of the customer. */
  hasPayout: Schema.Boolean,
  /** Whether a dispute about a payment is not decided. */
  hasDispute: Schema.Boolean,
  /** How many people get into the account until then. */
  members: Schema.Int,
});
export type ClosingView = typeof ClosingView.Type;

/** What has no end yet, so many as can be given one at once. Whoever has more finds the others there afterwards. */
const endless = <Id>(all: ReadonlyArray<{ readonly endsOn: CalendarDate | null; readonly id: Id }>) =>
  Array.take(
    Array.flatMap(all, ({ endsOn, id }) => (endsOn === null ? [id] : [])),
    mostAtOnce,
  );

/** What goes on by itself and can be given an end. */
export const endable = ({ domains, services }: Pick<ClosingView, "domains" | "services">) => ({
  services: endless(Array.filter(services, ({ status }) => isLiveService(status))),
  domains: endless(domains),
});

/** What the owner wants besides when they close the account. */
export const ClosingWish = Schema.Struct({
  /** Whether staff are asked to erase what is kept of them. */
  erases: Schema.Boolean,
});
export type ClosingWish = typeof ClosingWish.Type;

/** Why the account cannot be closed yet. Nothing if it can. */
export const obstacleOf = ({
  credit,
  domains,
  hasDispute,
  hasPayout,
  invoices,
  orders,
  services,
}: ClosingView): Rule | null =>
  services.length + domains.length + orders.length + invoices.length > 0
    ? "account_in_use"
    : credit.amount > 0
      ? "account_has_credit"
      : hasPayout
        ? "account_has_payouts"
        : hasDispute
          ? "account_disputed"
          : null;

/** When an account closes or has closed, why, and what becomes of the data of its customer. */
export const Closure = Schema.Struct({
  closesOn: CalendarDate,
  /** The day on which what is known of the customer is erased, or nothing if that is left to staff. */
  erasesOn: Schema.NullOr(CalendarDate),
  cause: ChosenEndCause,
  /** Whether the customer gets a mail: at once if the account closes later, and when it has closed. */
  isMailed: Schema.Boolean,
}).check(fitting("erasesOn", "erased_after", ({ closesOn, erasesOn }) => erasesOn === null || erasesOn >= closesOn));
export type Closure = typeof Closure.Type;

/** What is still open in an account that staff close, as far as they may see it. */
export const ClosureView = Schema.Struct({
  /** The first day on which it can close: today if nothing runs in it, or once the last service and domain are over. */
  firstDay: CalendarDate,
  /** Services and domains that go on by themselves until then get an end when the account is to close. */
  services: Schema.Array(
    Schema.Struct({
      ...ServiceName.fields,
      status: ServiceStatus,
      /** The day on which it ends, or up to which it is paid. */
      until: Schema.NullOr(CalendarDate),
      /** Whether it ends then anyway. */
      isEnding: Schema.Boolean,
    }),
  ),
  domains: Schema.Array(
    Schema.Struct({
      ...DomainName.fields,
      status: DomainStatus,
      until: Schema.NullOr(CalendarDate),
      isEnding: Schema.Boolean,
    }),
  ),
  /** They are cancelled when the account closes. */
  orders: Schema.Array(OrderName),
  /** For whoever may see billing. */
  money: Schema.optionalKey(
    Schema.Struct({
      /** Those that nobody has paid yet, with what is left of them. They are cancelled when the account closes. */
      invoices: Schema.Array(Schema.Struct({ ...InvoiceName.fields, balance: Money })),
      /** Those that are not decided. Nothing is erased before they are. */
      disputes: Schema.Array(OpenDispute),
      /** Whether credit is still to be sent to the bank account of the customer. Nothing is erased before it is. */
      hasPayout: Schema.Boolean,
    }),
  ),
  /** How many tickets are not done, for whoever may see them. */
  tickets: Schema.optionalKey(Schema.Int),
  /** What the customer said when they asked for the end of a service. */
  requests: Schema.Array(
    Schema.Struct({ id: CancelRequestId, service: ServiceName, reason: Schema.String, at: Schema.DateTimeUtc }),
  ),
  /** How many people get into the account until then. */
  members: Schema.Int,
});
export type ClosureView = typeof ClosureView.Type;

/** The day on which the data of a customer whose account has closed is erased, or nothing if that is left to staff. */
export const ErasureDay = Schema.Struct({ day: Schema.NullOr(CalendarDate) });
export type ErasureDay = typeof ErasureDay.Type;

/** How many records of each kind are erased with a customer, and how many the books keep. */
export const ErasureView = Schema.Struct({
  gone: Schema.Struct({
    contacts: Schema.Int,
    tickets: Schema.Int,
    /** Those that were sent. */
    mails: Schema.Int,
    /** Notes, files and orders together. */
    papers: Schema.Int,
    payMethods: Schema.Int,
    activities: Schema.Int,
  }),
  kept: Schema.Struct({ invoices: Schema.Int, payments: Schema.Int }),
  /** Until when copies of the database have what is erased today, or nothing if wsctl makes none. */
  copiesUntil: Schema.NullOr(CalendarDate),
  /** The addresses of the people who get into no other account. */
  people: Schema.Array(Schema.String),
});
export type ErasureView = typeof ErasureView.Type;
