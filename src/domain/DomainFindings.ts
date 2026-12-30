/** Where registrars know something else of domains than what is recorded here, and which side is right. */
import { Array, Equal, Order, Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { DomainFindingId } from "./Ids.ts";
import { RegistrarName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { expects } from "./Problem.ts";
import { CustomerName, DomainName } from "./Reference.ts";
import { HostName } from "./Text.ts";
import { DomainStatus } from "./Vocabulary.ts";

/** What both sides have on record of a domain. */
export const DomainFacts = Schema.Struct({
  expiresOn: Schema.NullOr(CalendarDate),
  status: DomainStatus,
  nameservers: Schema.Array(HostName),
});
export type DomainFacts = typeof DomainFacts.Type;

/** One of these, which can differ while the others are the same. */
export const DomainFact = Schema.Literals(["expiresOn", "status", "nameservers"]);
export type DomainFact = typeof DomainFact.Type;

const onBothSides = <const S extends Schema.Top>(value: S) => ({
  /** What the record says. */
  recorded: value,
  /** What the registrar says. */
  found: value,
});

/** One fact that is not the same on both sides. */
export const DomainDifference = Schema.TaggedUnion({
  expiresOn: onBothSides(DomainFacts.fields.expiresOn),
  status: onBothSides(DomainFacts.fields.status),
  nameservers: onBothSides(DomainFacts.fields.nameservers),
});
export type DomainDifference = typeof DomainDifference.Type;

/** What is not the same in the record of a domain and at its registrar. The order of name servers means nothing. */
export const differencesOf = (recorded: DomainFacts, found: DomainFacts): ReadonlyArray<DomainDifference> => {
  const sorted = ({ nameservers }: DomainFacts) => Array.sort(nameservers, Order.String);
  const all = [
    DomainDifference.cases.expiresOn.make({ recorded: recorded.expiresOn, found: found.expiresOn }),
    DomainDifference.cases.status.make({ recorded: recorded.status, found: found.status }),
    DomainDifference.cases.nameservers.make({ recorded: sorted(recorded), found: sorted(found) }),
  ];
  return Array.filter(all, (one) => !Equal.equals<unknown, unknown>(one.recorded, one.found));
};

/** What the record of a domain says once it follows its registrar in one of them. */
export const following = (facts: DomainFacts, difference: DomainDifference): DomainFacts =>
  DomainDifference.match(difference, {
    expiresOn: ({ found }) => ({ ...facts, expiresOn: found }),
    status: ({ found }) => ({ ...facts, status: found }),
    nameservers: ({ found }) => ({ ...facts, nameservers: found }),
  });

/** Which side is right about a difference. */
export const FindingSide = Schema.Literals([
  /** The record follows the registrar. */
  "registrar",
  /** The record stays. The registrar is led to its name servers; nobody can tell it another day or another state. */
  "record",
]);
export type FindingSide = typeof FindingSide.Type;

/** A difference between the record of a domain and its registrar, and what became of it. */
export const DomainFinding = Schema.Struct({
  id: DomainFindingId,
  domain: DomainName,
  customer: CustomerName,
  registrar: Schema.NullOr(RegistrarName),
  difference: DomainDifference,
  /** Which side was right. Nothing as long as staff have to decide. */
  side: Schema.NullOr(FindingSide),
  foundAt: Schema.DateTimeUtc,
  decidedAt: Schema.NullOr(Schema.DateTimeUtc),
  /**
   * What the next invoice for the domain comes to if it was renewed elsewhere, taxes included, as the time that was added
   * there has not been paid for here.
   */
  toBill: Schema.NullOr(Money),
});
export type DomainFinding = typeof DomainFinding.Type;

export const DomainFindingFilter = Schema.Struct({
  /** Those that staff have to decide about, or those that are settled. */
  state: Schema.optionalKey(Schema.Literals(["open", "settled"])),
  ...inParts(DomainFindingId),
});
export type DomainFindingFilter = typeof DomainFindingFilter.Type;

/** How the records of domains stand to their registrars. */
export const FindingCounts = Schema.Struct({
  /** How many differences wait for a decision, and how many are settled. */
  open: Schema.Int,
  settled: Schema.Int,
  /** How many domains are at registrars, and at which. */
  domains: Schema.Int,
  registrars: Schema.Array(RegistrarName),
  /** When a registrar was last asked about one of them. */
  syncedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** In what the records follow their registrars without a decision. */
  follows: Schema.Array(DomainFact),
});
export type FindingCounts = typeof FindingCounts.Type;

/** At most so many differences are settled at once. */
export const mostDecisions = 100;

/** Which side is right about some differences, each of them once. */
export const FindingDecisions = Schema.Array(Schema.Struct({ id: DomainFindingId, side: FindingSide })).check(
  Schema.isMaxLength(mostDecisions),
  Schema.makeFilter(
    (decisions) => Array.dedupe(Array.map(decisions, Struct.get("id"))).length === decisions.length,
    expects("unique"),
  ),
);
export type FindingDecisions = typeof FindingDecisions.Type;
