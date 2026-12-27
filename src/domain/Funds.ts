/** What registrars hold for the operator, beside what the next renewals there cost. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Money } from "./Money.ts";
import { DomainName } from "./Reference.ts";
import { Extension } from "./Text.ts";

/** So many domains and extensions are named. All of them have lists of their own. */
export const mostNamed = 10;

/** A domain that expires within 30 days. */
export const Expiring = Schema.Struct({
  ...DomainName.fields,
  expiresOn: CalendarDate,
  /** Whether it is renewed by itself, and so paid from the balance. */
  autoRenew: Schema.Boolean,
  /** What the registrar asks for its renewal, as far as it tells that. */
  cost: Schema.NullOr(Money),
});
export type Expiring = typeof Expiring.Type;

export const RegistrarFunds = Schema.Struct({
  /** What was left when the registrar was asked the last time, if it tells that. */
  balance: Schema.NullOr(Schema.Struct({ ...Money.fields, readAt: Schema.DateTimeUtc })),
  /** What the renewals of the next 30 days cost that happen by themselves, in each currency. */
  renewals: Schema.Array(Money),
  /** How many of those renewals have no known cost. */
  unknown: Schema.Int,
  /** The domains there that expire within 30 days, the next 10 of them by name. Only for those who may see domains. */
  domains: Schema.NullOr(Schema.Struct({ count: Schema.Int, first: Schema.Array(Expiring) })),
  /**
   * The extensions that go to this registrar with what it asks for a year, 10 of them by name. Only for those who may see
   * the catalogue.
   */
  extensions: Schema.NullOr(
    Schema.Struct({
      count: Schema.Int,
      first: Schema.Array(Schema.Struct({ extension: Extension, cost: Schema.NullOr(Money) })),
    }),
  ),
});
export type RegistrarFunds = typeof RegistrarFunds.Type;
