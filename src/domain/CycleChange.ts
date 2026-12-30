/** Another billing cycle for several services at once, in which each of them has a price of its own. */
import { Array, Schema } from "effect";

import { Price } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { Recurring } from "./Cycle.ts";
import { ServiceId } from "./Ids.ts";
import { Currency, Money } from "./Money.ts";
import { expects } from "./Problem.ts";
import { CustomerName, ServiceName } from "./Reference.ts";
import { mostAtOnce, some } from "./Several.ts";

/** The services that are to be billed in a cycle. */
export const CycleChoice = Schema.Struct({ services: some(ServiceId), cycle: Recurring });
export type CycleChoice = typeof CycleChoice.Type;

/** What a service costs now, and what it would cost in the other cycle. Both are before the discount of a customer's group. */
export const CycleOffer = Schema.Struct({
  service: ServiceName,
  customer: CustomerName,
  currency: Currency,
  cycle: Recurring,
  price: Money,
  /** The day on which the next period begins that no invoice is for yet. There is none before it is set up. */
  begins: Schema.NullOr(CalendarDate),
  /** What the catalogue asks for each period. Nothing if it is not sold in that cycle. */
  listed: Schema.NullOr(Price),
});
export type CycleOffer = typeof CycleOffer.Type;

export const CycleChange = Schema.Struct({
  cycle: Recurring,
  /**
   * The day from which all of them are billed in that cycle. The days until then are billed as they are now. Without one
   * each changes with its next period.
   */
  startsOn: Schema.NullOr(CalendarDate),
  services: Schema.NonEmptyArray(
    Schema.Struct({
      id: ServiceId,
      /** What each period costs, in the currency of the account. Without it that is what the catalogue asks for. */
      price: Schema.NullOr(Price),
    }),
  ).check(
    Schema.isMaxLength(mostAtOnce),
    Schema.makeFilter(
      (services) => Array.dedupe(Array.map(services, ({ id }) => id)).length === services.length,
      expects("unique"),
    ),
  ),
  /** Whether each customer is told by mail what changes. */
  isTold: Schema.Boolean,
});
export type CycleChange = typeof CycleChange.Type;
