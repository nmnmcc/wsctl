/**
 * What is agreed for later: the price that a service or a domain has from the day of a planned change on, and until when
 * the present one is guaranteed.
 */
import { eq } from "drizzle-orm";
import { Effect, Iterable, Option, pipe, Predicate } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { Agreed } from "#domain/Discount";
import type { Money } from "#domain/Money";
import type { PlannedPrice } from "#domain/Prices";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import type { Renewable } from "./Invoices.ts";

const planned = {
  columns: { id: true, next: true, firstOn: true },
  with: { change: { columns: { day: true } } },
} as const;

/** What a query of services or domains asks for besides, to know what each costs later. */
export const withPlanned = { planned } as const;

export interface Planned {
  readonly next: Agreed;
  /** The first day of the first period that costs it. */
  readonly firstOn: CalendarDate.CalendarDate;
  readonly change: { readonly day: CalendarDate.CalendarDate };
}

/** What a service or a domain costs. */
export interface Priced {
  readonly recurringAmount: Agreed;
  /** The last day on which a period can begin that costs no more than that. */
  readonly priceGuaranteedUntil: CalendarDate.CalendarDate | null;
}

/** Whether a period that begins on a day costs no more than what is agreed. */
export const isGuaranteed = (
  { priceGuaranteedUntil }: Pick<Priced, "priceGuaranteedUntil">,
  start: CalendarDate.CalendarDate,
): boolean => priceGuaranteedUntil !== null && start <= priceGuaranteedUntil;

/** Whether a period that begins on a day costs a new price. A lower one is in the way of no guarantee. */
export const isRepriced =
  (now: Priced, { day, next }: { readonly day: CalendarDate.CalendarDate; readonly next: Agreed }) =>
  (start: CalendarDate.CalendarDate): boolean =>
    start >= day && (next < now.recurringAmount || !isGuaranteed(now, start));

/** What a period costs that begins on a day. */
export const agreedFor = (now: Priced, later: Planned | null, start: CalendarDate.CalendarDate): Agreed =>
  later !== null && isRepriced(now, { day: later.change.day, next: later.next })(start)
    ? later.next
    : now.recurringAmount;

/** What somebody is told of it who has the service or domain. */
export const plannedView = (later: Planned | null, due: (agreed: Agreed) => Money): PlannedPrice | null =>
  later === null ? null : { price: due(later.next), from: later.firstOn };

/** What is planned for a service or a domain. */
export const plannedFor = (what: Renewable) =>
  Database.use(({ read }) => read.query.repricedItems.findFirst({ where: { ...what, state: "planned" }, ...planned }));

/** The periods of a service or a domain that nobody was invoiced for yet, by the days on which they begin. */
export interface Coming {
  readonly start: CalendarDate.CalendarDate | null;
  readonly next: (start: CalendarDate.CalendarDate) => Option.Option<CalendarDate.CalendarDate>;
  /** Days from which on nothing is billed any more. */
  readonly limits: ReadonlyArray<CalendarDate.CalendarDate | null>;
}

/** The last day on which a period can begin that is billed, before any of some days on which billing stops. */
export const lastStart = (limits: ReadonlyArray<CalendarDate.CalendarDate | null>, last: CalendarDate.CalendarDate) =>
  pipe(
    limits,
    Iterable.filter(Predicate.isNotNull),
    Iterable.reduce(last, (soonest, day) => CalendarDate.min(soonest, CalendarDate.addDays(day, -1))),
  );

/** The first day of a period for which something is so, if there is one before billing stops. */
export const firstStart = (
  { limits, next, start }: Coming,
  isSo: (start: CalendarDate.CalendarDate) => boolean,
): CalendarDate.CalendarDate | null =>
  pipe(
    Iterable.unfold(Option.fromNullOr(start), (from) => Option.map(from, (begins) => [begins, next(begins)] as const)),
    Iterable.findFirst(isSo),
    Option.filter((begins) => begins <= lastStart(limits, begins)),
    Option.getOrNull,
  );

/**
 * Sets down anew when a new price that is planned begins, as the periods of its service or domain or what is guaranteed
 * for it have changed. If billing stops before, it stays as it was, as whatever is to end can still go on.
 */
export const follow = Effect.fnUntraced(function* (what: Renewable, now: Priced, coming: Coming) {
  const later = yield* plannedFor(what);
  if (later === undefined) return;
  const { change, id, next } = later;
  const firstOn = firstStart(coming, isRepriced(now, { day: change.day, next }));
  const { repricedItems: items } = tables;
  if (firstOn !== null) {
    yield* Writer.use((writer) => writer.update(items).set({ firstOn }).where(eq(items.id, id)));
  }
});
