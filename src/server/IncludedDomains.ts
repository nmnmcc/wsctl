/** Which domains cost nothing because of the service that they came with, and what of them changes with that. */
import { and, eq, inArray, isNotNull, isNull, min, or, sql, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, Result } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Cycle } from "#domain/Cycle";
import { agree, type Agreed } from "#domain/Discount";
import { type AttachedDomain, comesWith, type IncludedDomain, type Inclusion } from "#domain/IncludedDomains";
import type { Money } from "#domain/Money";
import type { HostName } from "#domain/Text";
import { OpenDomainStatus, RunningServiceStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given } from "./database/Search.ts";
import { agreedFor, type Planned, type Priced } from "./PlannedPrices.ts";
import { ofService, serviceName } from "./Reference.ts";
import type * as Services from "./Services.ts";

const { cancelRequests, domains, services, tldPrices } = tables;

/** The last day of whatever does not end. */
const never = CalendarDate.make("9999-12-31");

type Columns = Pick<typeof domains, "customerId" | "includedIn">;

/**
 * Until when the service that a domain came with pays for it: the day on which that ends, or one far away if it goes on.
 * There is none if it has ended, stands still, or is somebody else's by now.
 */
const includedUntil = ({ customerId, includedIn }: Columns) =>
  sql<CalendarDate | null>`(
    select least(
      ${services.endsOn},
      (
        select min(${cancelRequests.endsOn}) from ${cancelRequests}
        where ${cancelRequests.serviceId} = ${services.id} and not ${cancelRequests.done}
      ),
      ${never}::date
    )
    from ${services}
    where ${services.id} = ${includedIn} and ${services.customerId} = ${customerId}
      and ${inArray(services.status, ["pending", ...RunningServiceStatus.literals])}
  )`.mapWith(services.endsOn);

/** What a query of domains asks for besides, to know what each of them costs. */
export const withIncluded = { includedUntil } as const;

interface Included {
  readonly includedUntil: CalendarDate | null;
}

/** Whether a term of a domain costs nothing that begins on a day. */
export const isIncluded = ({ includedUntil: until }: Included, start: CalendarDate): boolean =>
  until !== null && start < until;

/** What a term of a domain costs that begins on a day. */
export const termPrice = (domain: Included & Priced, later: Planned | null, start: CalendarDate): Agreed =>
  isIncluded(domain, start) ? agree(Amount.zero) : agreedFor(domain, later, start);

/** What the next term of a domain costs that nobody was invoiced for yet. */
export const nextPrice = (
  domain: Included & Pick<typeof domains.$inferSelect, "nextInvoice" | "recurringAmount">,
): Agreed => (isIncluded(domain, domain.nextInvoice) ? agree(Amount.zero) : domain.recurringAmount);

/** The same in a query, of the term that begins on a day. */
export const priceOn = (start: SQLWrapper) =>
  sql`case when ${start} < ${includedUntil(domains)} then 0 else ${domains.recurringAmount} end`;

/** What the page of a domain says of the service that includes it. */
export const inclusionOf = (
  domain: Included & {
    readonly nextInvoice: CalendarDate;
    readonly including: Parameters<typeof serviceName>[0] | null;
  },
  usual: Money,
): Inclusion | null =>
  domain.including === null || !isIncluded(domain, domain.nextInvoice)
    ? null
    : {
        service: serviceName(domain.including),
        until: domain.includedUntil === never ? null : domain.includedUntil,
        usual,
      };

/** The service of a domain with what names it. */
export const withIncluding = { including: ofService } as const;

const ofAttached = {
  columns: { id: true, name: true, years: true, nextInvoice: true, recurringAmount: true },
  extras: withIncluded,
} as const;

/** What somebody pays of what was agreed for a domain. */
type Due = (agreed: Agreed, domain: HostName) => Money;

/** A domain of a service as whoever has both sees it. */
const attached = (
  {
    id,
    name,
    nextInvoice,
    recurringAmount,
    years,
  }: Pick<typeof domains.$inferSelect, "id" | "name" | "nextInvoice" | "recurringAmount" | "years">,
  isFree: boolean,
  due: Due,
): AttachedDomain => ({ id, name, years, from: nextInvoice, isIncluded: isFree, usual: due(recurringAmount, name) });

/** The domains that came with a service and are still there. */
export const broughtBy = Effect.fn("IncludedDomains.broughtBy")(function* (
  { customerId, id }: Pick<Services.Service, "customerId" | "id">,
  due: Due,
) {
  const { read } = yield* Database;
  const found = yield* read.query.domains.findMany({
    ...ofAttached,
    where: { includedIn: id, customerId, status: { in: [...OpenDomainStatus.literals] } },
    orderBy: { name: "asc" },
  });
  return Array.map(found, (domain) => attached(domain, isIncluded(domain, domain.nextInvoice), due));
});

/** What a service is to become, as far as that decides which domain comes with it. */
interface Becoming {
  readonly includedDomain: IncludedDomain | null;
  readonly cycle: Cycle;
}

/**
 * The domains whose renewals cost something else once a service is another product or is billed for another time. What
 * comes with that for good costs nothing from its next term on, if it is the domain of the service, and what does not
 * come with it costs what it costs without.
 */
export const changedBy = Effect.fn("IncludedDomains.changedBy")(function* (
  { customerId, domain, id }: Pick<Services.Service, "customerId" | "domain" | "id">,
  { cycle, includedDomain }: Becoming,
) {
  const { read } = yield* Database;
  const shortest = (tld: SQLWrapper) =>
    read
      .select({ years: min(tldPrices.years) })
      .from(tldPrices)
      .where(and(eq(tldPrices.tld, tld), isNotNull(tldPrices.renew)));
  const found = yield* read.query.domains.findMany({
    where: {
      customerId,
      status: { in: [...OpenDomainStatus.literals] },
      premium: { isNull: true },
      RAW: ({ extension, includedIn, name, years }) =>
        given(
          or(
            eq(includedIn, id),
            domain === null ? undefined : and(isNull(includedIn), eq(name, domain), eq(years, shortest(extension))),
          ),
        ),
    },
    orderBy: { name: "asc" },
  });
  return Array.filterMap(found, (one) => {
    const comes = includedDomain?.lasts === "always" && comesWith(includedDomain, cycle, one);
    return comes === (one.includedIn === id) ? Result.failVoid : Result.succeed({ domain: one, isIncluded: comes });
  });
});

/** What such a change does to renewals, as whoever has the service sees it. */
export const changesIn = (
  changed: Effect.Success<ReturnType<typeof changedBy>>,
  due: Due,
): ReadonlyArray<AttachedDomain> =>
  Array.map(changed, ({ domain, isIncluded: isFree }) => attached(domain, isFree, due));
