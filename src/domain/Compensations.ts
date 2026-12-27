/** Credit for those whom trouble with a server has hit: a share of what their services there cost in a month. */
import { Schema } from "effect";

import { CustomerId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { Share } from "./Rate.ts";
import { Line } from "./Text.ts";

/** Of what each service costs in a month. */
const CreditedShare = Share.check(Schema.isGreaterThan(0));

export const CompensationInput = Schema.Struct({
  share: CreditedShare,
  /** What stands beside the credit. The customers read it. */
  note: Line,
  /** Whether each of them gets a mail about it. */
  isMailed: Schema.Boolean,
});
export type CompensationInput = typeof CompensationInput.Type;

export const CompensationQuery = Schema.Struct({
  /** How much of what each service costs in a month, in thousandths of a percent: `50000` is half of it. */
  share: CreditedShare,
});

/** So many of those who would get credit are named. */
export const mostNamed = 50;

/** Who would get how much, as things are now. */
export const CompensationOutlook = Schema.Struct({
  /** Those who get most first, not more than 50. */
  customers: Schema.Array(Schema.Struct({ id: CustomerId, name: Schema.String, services: Schema.Int, amount: Money })),
  /** How many customers there are in all. */
  count: Schema.Int,
  /** What it comes to, in each currency. */
  totals: Schema.Array(Money),
});
export type CompensationOutlook = typeof CompensationOutlook.Type;

/** The credit that was given for an issue. It is given once. */
export const CompensationView = Schema.Struct({
  ...CompensationInput.fields,
  /** How many customers get it, and how many of them have it already. */
  customers: Schema.Int,
  given: Schema.Int,
  totals: Schema.Array(Money),
  createdAt: Schema.DateTimeUtc,
  /** Who gave it, unless they are not there any more. */
  author: Schema.NullOr(Schema.String),
});
export type CompensationView = typeof CompensationView.Type;
