/** Which of some names are free, as staff look for them before they order one for somebody. */
import { Schema } from "effect";

import { DomainId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { CustomerName } from "./Reference.ts";
import { Extension, HostName } from "./Text.ts";

/** At most so many names are looked up at once, with all the extensions that are tried. */
export const mostLookedUp = 40;

export const DomainLookupFilter = Schema.Struct({
  /** Names with commas or spaces between them, such as `example, example.org`. */
  names: Schema.String.check(Schema.isMaxLength(1000)),
  /** The extensions with which names are tried that have none, such as `.com, .de`. Without it those that the store shows first. */
  extensions: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(300))),
});
export type DomainLookupFilter = typeof DomainLookupFilter.Type;

/** What is known of a name now. */
export const LookedUp = Schema.Struct({
  name: HostName,
  state: Schema.Literals(["available", "premium", "taken", "unknown"]),
  /** Whether it can be ordered here if nobody has it. */
  isOffered: Schema.Boolean,
  /** What the registrar asks for its first year, in the currency of the operator, if that is known. */
  cost: Schema.NullOr(Money),
  /** What its first year costs a customer without an account. Nothing if it is not on sale. */
  price: Schema.NullOr(Money),
  /** The domain here, if a customer has it. */
  domain: Schema.NullOr(Schema.Struct({ id: DomainId, customer: CustomerName })),
});
export type LookedUp = typeof LookedUp.Type;

export const DomainLookup = Schema.Struct({
  /** The extensions that were tried. */
  extensions: Schema.Array(Extension),
  names: Schema.Array(LookedUp),
  /** What cannot be a name. */
  others: Schema.Array(Schema.String),
});
export type DomainLookup = typeof DomainLookup.Type;
