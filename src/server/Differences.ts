/** What staff see of the differences between the records of domains and their registrars, and how they settle them. */
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Order, pipe, Predicate, Struct } from "effect";

import {
  DomainFacts,
  type DomainFinding,
  type DomainFindingFilter,
  type FindingCounts,
  type FindingDecisions,
  following,
} from "#domain/DomainFindings";
import type { DomainOutcome } from "#domain/Domains";
import { reasonOf, type Refused } from "#domain/Errors";
import type { CustomerId, DomainFindingId, DomainId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import { ComingDomainStatus, LiveDomainStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after } from "./database/Search.ts";
import * as Domains from "./Domains.ts";
import * as Management from "./Management.ts";
import type { ModuleError } from "./modules/ModuleError.ts";
import { asked, audit, auditAccount, first, inquiry, ofAccount, Office, operation } from "./Operation.ts";
import { ofCustomer } from "./Reference.ts";
import * as Renewals from "./Renewals.ts";

const { domainFindings, domains } = tables;

const withDomain = {
  domain: { columns: { id: true, name: true, registrar: true }, with: { customer: ofCustomer } },
} as const;

/** What a domain that was renewed elsewhere will cost its customer here. */
const costAt = (customerId: CustomerId, id: DomainId) =>
  ofAccount(customerId)(Renewals.costOfNext(id)).pipe(Effect.catchTag("NotFound", () => Effect.succeed(null)));

/** What was found, the latest first. */
export const list = Effect.fn("Differences.list")(function* ({ before, limit, state }: DomainFindingFilter) {
  const { read } = yield* Database;
  const found = yield* read.query.domainFindings.findMany({
    where: {
      id: after(before),
      ...(state === undefined ? {} : { side: state === "open" ? { isNull: true } : { isNotNull: true } }),
    },
    columns: { id: true, difference: true, side: true, foundAt: true, decidedAt: true },
    with: withDomain,
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  const entries = yield* Effect.forEach(
    found,
    Effect.fnUntraced(function* ({ domain: { customer, registrar, ...domain }, ...finding }) {
      const { difference, side } = finding;
      const isLonger =
        difference._tag === "expiresOn" &&
        difference.found !== null &&
        (difference.recorded === null || difference.found > difference.recorded);
      return {
        ...finding,
        domain,
        customer,
        registrar,
        toBill: side === null && isLonger ? yield* costAt(customer.id, domain.id) : null,
      } satisfies DomainFinding;
    }),
  );
  return pageOf(entries, { limit });
});

/** The domains that a registrar has, or gets. */
const atRegistrars = and(
  isNotNull(domains.registrar),
  inArray(domains.status, [...LiveDomainStatus.literals, ...ComingDomainStatus.literals]),
);

export const counts = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const all = yield* read
    .select({ registrar: domains.registrar, syncedAt: domains.syncedAt })
    .from(domains)
    .where(atRegistrars);
  return {
    open: yield* read.$count(domainFindings, isNull(domainFindings.side)),
    settled: yield* read.$count(domainFindings, isNotNull(domainFindings.side)),
    domains: all.length,
    registrars: pipe(
      Array.filter(Array.map(all, Struct.get("registrar")), Predicate.isNotNull),
      Array.dedupe,
      Array.sortBy(Order.String),
    ),
    syncedAt: pipe(
      Array.filter(Array.map(all, Struct.get("syncedAt")), Predicate.isNotNull),
      Array.sortBy(DateTime.Order),
      Array.last,
      Option.getOrNull,
    ),
    follows: settings.followRegistrars,
  } satisfies FindingCounts;
}).pipe(Effect.withSpan("Differences.counts"));

/** Has the registrars of all domains asked again, one after the other. */
export const askAnew = Effect.gen(function* () {
  const writer = yield* Writer;
  const all = yield* writer
    .update(domains)
    .set({ syncAskedAt: null })
    .where(atRegistrars)
    .returning({ id: domains.id });
  yield* audit({ _tag: "DomainSyncsOrdered", domains: all.length });
}).pipe(Effect.withSpan("Differences.askAnew"));

/** Settles a difference. What the registrar is to be led back to, it is told first, so that a difference stays open if it refuses. */
const settle = Effect.fnUntraced(function* (
  id: DomainFindingId,
  side: FindingDecisions[number]["side"],
  { customerId, id: domainId, nameservers }: Pick<Domains.Domain, "customerId" | "id" | "nameservers">,
) {
  const finding = yield* inquiry(
    Effect.flatMap(Database, ({ read }) =>
      asked(read.query.domainFindings.findFirst({ where: { id, side: { isNull: true } } })),
    ),
  );
  if (side === "record" && finding.fact === "nameservers" && Array.isReadonlyArrayNonEmpty(nameservers)) {
    yield* Management.applyNameservers({ customerId, id: domainId }, nameservers);
  }
  yield* operation(
    Domains.withOwnerOf(domainId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now } = yield* Office;
        const { difference } = yield* asked(
          first(
            writer
              .update(domainFindings)
              .set({ side, decidedAt: now })
              .where(and(eq(domainFindings.id, id), isNull(domainFindings.side)))
              .returning(),
          ),
        );
        const domain = yield* Domains.domainFrom(domainId);
        if (side === "registrar") {
          yield* Domains.followRegistrar(
            domain,
            following(Struct.pick(domain, Struct.keys(DomainFacts.fields)), difference),
          );
        }
        yield* auditAccount({ _tag: "DomainDifferenceSettled", ...Domains.reference(domain), difference, side });
      }),
    ),
  );
});

/** Settles some differences, and tells how it went with each. What one registrar refuses does not keep the others open. */
export const decide = Effect.fn("Differences.decide")(function* (
  decisions: FindingDecisions,
  said: <A, E, R>(effect: Effect.Effect<A, E | ModuleError, R>) => Effect.Effect<A, E | Refused, R>,
) {
  const of = yield* inquiry(
    Effect.flatMap(Database, ({ read }) =>
      read.query.domainFindings.findMany({
        columns: { id: true },
        where: { id: { in: Array.map(decisions, Struct.get("id")) } },
        with: { domain: { columns: { id: true, name: true, customerId: true, nameservers: true } } },
      }),
    ),
  );
  const wanted = Array.flatMap(decisions, ({ id, side }) =>
    Array.flatMap(of, (one) => (one.id === id ? [{ id, side, domain: one.domain }] : [])),
  );
  // One domain may differ in several ways, so that its registrar is asked one thing after the other.
  return yield* Effect.forEach(wanted, ({ domain, id, side }) =>
    said(settle(id, side, domain)).pipe(
      Effect.as(null),
      Effect.catchTags({
        Refused: (refusal) => Effect.succeed(reasonOf(refusal)),
        // Somebody else has settled it in the meantime.
        NotFound: () => Effect.succeed(null),
      }),
      Effect.map((refused): DomainOutcome => ({ id: domain.id, name: domain.name, refused })),
    ),
  );
});
