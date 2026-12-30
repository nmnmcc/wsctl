/** The domain that comes with a product and costs nothing beside it. */
import { Array, Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { type Cycle, isRecurring, Recurring } from "./Cycle.ts";
import { DomainId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { ServiceName } from "./Reference.ts";
import { Extension, HostName } from "./Text.ts";
import { DomainKind } from "./Vocabulary.ts";

/** Whether only its first term costs nothing, or each one for as long as the service runs. */
export const InclusionTerm = Schema.Literals(["first", "always"]);
export type InclusionTerm = typeof InclusionTerm.Type;

/**
 * Which domain comes with a product. It is the one that the product is ordered for, for the shortest time that its
 * extension is sold for. Names for which the registry wants more than for others do not come with anything.
 */
export const IncludedDomain = Schema.Struct({
  extensions: Schema.UniqueArray(Extension).check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  /** Whether it can be a new one, or one from another registrar. */
  kinds: Schema.UniqueArray(DomainKind).check(Schema.isMinLength(1)),
  /** The billing cycles with which it comes. None means all of them. */
  cycles: Schema.UniqueArray(Recurring),
  lasts: InclusionTerm,
});
export type IncludedDomain = typeof IncludedDomain.Type;

/** Whether a product brings a domain along if it is ordered like this. */
export const comesWith = (
  { cycles, extensions, kinds }: IncludedDomain,
  cycle: Cycle,
  domain: { readonly extension: Extension; readonly kind: DomainKind },
): boolean =>
  Array.contains(extensions, domain.extension) &&
  Array.contains(kinds, domain.kind) &&
  (cycles.length === 0 || (isRecurring(cycle) && Array.contains(cycles, cycle)));

/** The service that a domain costs nothing with, and what it costs without that. */
export const Inclusion = Schema.Struct({
  service: ServiceName,
  /** The day on which the service ends, if that is known. A term that begins on it or later costs what others pay. */
  until: Schema.NullOr(CalendarDate),
  /** What each renewal costs without it, counted as `recurring` of the domain. */
  usual: Money,
});
export type Inclusion = typeof Inclusion.Type;

/** A domain of a service, with what its renewals cost. */
export const AttachedDomain = Schema.Struct({
  id: DomainId,
  name: HostName,
  /** For how many years it is renewed. */
  years: Schema.Int,
  /** The first day of the next term. */
  from: CalendarDate,
  /** Whether that costs nothing, as the service includes it. */
  isIncluded: Schema.Boolean,
  /** What each renewal costs otherwise. */
  usual: Money,
});
export type AttachedDomain = typeof AttachedDomain.Type;
