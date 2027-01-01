/** Lists for mails in other programs: what such a program is told of whoever is on one, and how a list does. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { CustomerId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Money } from "./Money.ts";
import { CustomerName } from "./Reference.ts";
import { CountryCode, Email } from "./Text.ts";

/**
 * Whoever wants every mail with news and offers, by the address to which these go. Several accounts can have the same
 * address, and count together as far as they want them.
 */
export const Subscriber = Schema.Struct({
  /** The first account with the address. What is told of one alone, such as the name, is that of this one. */
  id: CustomerId,
  email: Email,
  name: Schema.String,
  /** Empty if there is none. */
  company: Schema.String,
  language: Language,
  country: Schema.NullOr(CountryCode),
  /** What the group of the customer is called. */
  group: Schema.NullOr(Schema.String),
  /** The products of which something runs, in the language of the operator. */
  products: Schema.Array(Schema.String),
  /** How many orders were accepted. */
  orders: Schema.Int,
  lastOrderOn: Schema.NullOr(CalendarDate),
  customerSince: CalendarDate,
  /** What was paid in all, less what went back, in the currency of the operator by the rates of each day. */
  paid: Money,
});
export type Subscriber = typeof Subscriber.Type;

/** So many addresses that a list did not take are named. */
export const mostRefusals = 20;

/** What a program elsewhere knows of customers, for those who may see customers. */
export const ListStanding = Schema.Struct({
  /** When it was compared with the customers the last time. */
  comparedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** How many are on the list. */
  subscribed: Schema.Int,
  /** How many were on it and left, here or there. */
  left: Schema.Int,
  /** How many addresses it did not take. */
  refused: Schema.Int,
  /** Some of these, with what it says against them. */
  refusals: Schema.Array(
    Schema.Struct({ email: Email, customer: Schema.NullOr(CustomerName), trouble: Schema.String }),
  ),
});
export type ListStanding = typeof ListStanding.Type;
