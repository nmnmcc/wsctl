/** One question to everything that the staff may see. */
import { Array, Option, Schema, String, Struct } from "effect";

import * as Amount from "./Amount.ts";
import { Publication } from "./Content.ts";
import { Cycle } from "./Cycle.ts";
import { DisputeState } from "./Disputes.ts";
import {
  ArticleId,
  BillableId,
  ExpenseId,
  ContactId,
  DisputeId,
  DomainId,
  ProjectId,
  QuoteId,
  ServerId,
  TicketId,
  TransactionId,
} from "./Ids.ts";
import { RecordId } from "./Matter.ts";
import { MistakeEntry } from "./Mistakes.ts";
import { Money } from "./Money.ts";
import { OrderState } from "./Orders.ts";
import { inParts, partOf } from "./Page.ts";
import type { Permission } from "./Permission.ts";
import { ProjectStatus } from "./Projects.ts";
import { CustomerName, InvoiceName, OrderName, ServiceName } from "./Reference.ts";
import { TicketNumber } from "./Support.ts";
import { HostName } from "./Text.ts";
import { TicketStatus } from "./TicketStatus.ts";
import { TranslatedLine } from "./Translated.ts";
import { CustomerStatus, DomainStatus, QuoteStage, ServiceStatus } from "./Vocabulary.ts";

/** A record that was found, with what one recognises it by. */
export const Hit = Schema.TaggedUnion({
  Customer: { customer: CustomerName, company: Schema.String, email: Schema.String, status: CustomerStatus },
  Contact: { id: ContactId, name: Schema.String, email: Schema.String, customer: CustomerName },
  Service: {
    service: ServiceName,
    status: ServiceStatus,
    /** Whether its panel could not set it up so far. */
    hasFailed: Schema.Boolean,
    /** What it costs in each period from now on. */
    recurring: Money,
    cycle: Cycle,
    customer: CustomerName,
  },
  Domain: {
    id: DomainId,
    name: HostName,
    status: DomainStatus,
    /** What it costs for so many years. */
    recurring: Money,
    years: Schema.Int,
    customer: CustomerName,
  },
  Invoice: { invoice: InvoiceName, total: Money, customer: CustomerName },
  Order: { order: OrderName, state: OrderState, total: Money, customer: CustomerName },
  Quote: {
    id: QuoteId,
    number: Schema.String,
    subject: Schema.String,
    stage: QuoteStage,
    /** Whether its last day has passed. */
    isExpired: Schema.Boolean,
    /** Whom it is for, with an account or without. */
    recipient: Schema.String,
    /** The account that it is for, if they have one. */
    customer: Schema.NullOr(CustomerName),
  },
  Ticket: {
    id: TicketId,
    number: TicketNumber,
    subject: Schema.String,
    status: TicketStatus,
    requester: Schema.String,
    /** The account of whoever asks, who can also have none. */
    customer: Schema.NullOr(CustomerName),
  },
  Project: {
    id: ProjectId,
    title: Schema.String,
    status: ProjectStatus,
    /** Work that began for nobody yet has none. */
    customer: Schema.NullOr(CustomerName),
  },
  Server: { id: ServerId, name: Schema.String, hostname: HostName },
  Payment: {
    id: TransactionId,
    reference: Schema.String,
    amount: Money,
    customer: CustomerName,
  },
  Billable: { id: BillableId, description: Schema.String, amount: Money, customer: CustomerName },
  /** What the operator itself has paid. */
  Expense: { id: ExpenseId, description: Schema.String, supplier: Schema.String, amount: Money },
  /** A payment that somebody disputes at the bank, by the name that the provider has for that. */
  Dispute: { id: DisputeId, reference: Schema.String, state: DisputeState, amount: Money, customer: CustomerName },
  /** A card that a customer keeps, by its last four digits. */
  Card: { label: Schema.String, customer: CustomerName },
  /** Something at which wsctl has failed, by the code that somebody was told. */
  Mistake: MistakeEntry.fields,
  /** An article of the help, by its title or what it says in any language. */
  Article: { id: ArticleId, title: TranslatedLine, state: Publication, category: TranslatedLine },
});
export type Hit = typeof Hit.Type;

/** Whose it is, if it belongs to anybody. A customer belongs to nobody. */
export const holderOf: (hit: Hit) => string | null = Hit.match({
  Customer: () => null,
  Contact: ({ customer }) => customer.name,
  Service: ({ customer }) => customer.name,
  Domain: ({ customer }) => customer.name,
  Invoice: ({ customer }) => customer.name,
  Order: ({ customer }) => customer.name,
  Quote: ({ recipient }) => recipient,
  Ticket: ({ requester }) => requester,
  Project: ({ customer }) => customer?.name ?? null,
  Server: () => null,
  Payment: ({ customer }) => customer.name,
  Billable: ({ customer }) => customer.name,
  Expense: ({ supplier }) => supplier,
  Dispute: ({ customer }) => customer.name,
  Card: ({ customer }) => customer.name,
  Mistake: () => null,
  Article: () => null,
});

/** The account that a record belongs to, or is, if there is one. */
export const accountOf = (hit: Hit): typeof CustomerName.Type | null => ("customer" in hit ? hit.customer : null);

/** The customer whom a record is about, whether it is theirs or they are it. */
export const customerOf = (hit: Hit): string | null => (hit._tag === "Customer" ? hit.customer.name : holderOf(hit));
export const HitKind = Schema.Literals(Struct.keys(Hit.cases));
export type HitKind = typeof HitKind.Type;

/** What somebody must be allowed to see so that records of a kind are found for them. */
export const needsOfHit: Readonly<Record<HitKind, Permission>> = {
  Customer: "customers",
  Contact: "customers",
  Service: "services",
  Domain: "services",
  Invoice: "billing",
  Order: "orders",
  Quote: "billing",
  Ticket: "support",
  Project: "projects",
  Server: "settings",
  Payment: "billing",
  Billable: "billing",
  Expense: "billing",
  Dispute: "billing",
  Card: "billing",
  Mistake: "logs",
  Article: "content",
};

/**
 * Whether a text says enough to look for it. With less, half of all records
 * would be found, and no index helps. A name in Chinese, Japanese or Korean
 * can be complete with two letters.
 */
export const isEnough = (search: string): boolean =>
  /[^\s]{3}/u.test(search) || /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]{2}/u.test(search);

export const Search = Schema.Struct({
  /** Each of its words has to be in the record. */
  q: Schema.String.check(Schema.isMaxLength(200)),
  /** How many of each kind are wanted. */
  each: Schema.optionalKey(
    Schema.FiniteFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 50 })),
  ),
});
export type Search = typeof Search.Type;

/**
 * The kinds of which something is found, customers first. A kind of which something is just what is looked for comes before
 * the others. Of each kind the best ones come first, with how many there are. Beyond a thousand of a kind nobody counts.
 */
export const Found = Schema.Array(Schema.Struct({ kind: HitKind, entries: Schema.Array(Hit), count: Schema.Int }));
export type Found = typeof Found.Type;

/** An amount by how many decimals its currency has. */
export interface Sum {
  readonly decimals: number;
  readonly amount: Amount.Amount;
}

/** The figures of an amount, which may have the sign or the code of its currency on either side. */
const figures = /^(?:[A-Z]{0,3}\p{Sc}|[A-Z]{3}\s)?\s?(\d+(?:[.,'’\s]\d{3})*(?:[.,]\d{1,4})?)\s?(?:\p{Sc}|[A-Z]{3})?$/u;

/** No currency has more. */
const mostDecimals = 4;

/**
 * The amounts that somebody means who writes this. The last point or comma can stand before the decimals or between the
 * thousands, so there may be several.
 *
 * **Example** (The same amount, as it is written in different places)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { sumsIn } from "#domain/Search";
 *
 * const euros = (text: string) => sumsIn(text).filter(({ decimals }) => decimals === 2);
 *
 * deepStrictEqual(euros("1,234.50"), [{ decimals: 2, amount: 123_450 }]);
 * deepStrictEqual(euros("1.234,50 €"), [{ decimals: 2, amount: 123_450 }]);
 * deepStrictEqual(euros("€268"), [{ decimals: 2, amount: 26_800 }]);
 * deepStrictEqual(euros("INV-268"), []);
 * deepStrictEqual(euros("9007199254740993"), []); // more than an amount can be
 * ```
 */
export const sumsIn = (search: string): ReadonlyArray<Sum> => {
  const [, found] = figures.exec(String.trim(search)) ?? [];
  if (found === undefined) return [];
  const digits = String.replaceAll(/\D/gu, "")(found);
  const [, after = ""] = /[.,](\d+)$/u.exec(found) ?? [];
  const isGrouped = after.length === 3 || after === "";
  const readings = Array.dedupe([...(isGrouped ? [0] : []), after.length]);
  return Array.flatMap(readings, (written) => {
    const point = digits.length - written;
    const number = `${String.slice(0, point)(digits)}.${String.slice(point)(digits)}`;
    return Array.flatMap(Array.range(0, mostDecimals), (decimals) =>
      Array.map(Option.toArray(Amount.parse(number, decimals)), (amount) => ({ decimals, amount })),
    );
  });
};

/**
 * How well something fits: 0 if it says just what is looked for, 1 if it begins with that, 2 if one of its words
 * does, and 3 if it is anywhere in it. The name of a person begins with each of its words. With 4 it is the customer who
 * fits, and not what they have.
 */
export const Closeness = Schema.Literals(["0", "1", "2", "3", "4"]);

/** A place among all that is found. What comes next fits less well, is of a later kind, or is older. */
const SearchPlace = Schema.TemplateLiteralParser([Closeness, "~", HitKind, "~", RecordId]);
export type SearchPlace = typeof SearchPlace.Type;

export const SearchFilter = Schema.Struct({
  q: Search.fields.q,
  kind: Schema.optionalKey(HitKind),
  ...inParts(SearchPlace),
});
export type SearchFilter = typeof SearchFilter.Type;

/** Of each kind no more than this many are looked for and counted. */
export const mostOfKind = 1000;

/** All that is found, of every kind, with what fits best first. */
export const SearchList = Schema.Struct({
  /** How many there are of each kind of which there are any, whatever kind is asked for. */
  counts: Schema.Array(Schema.Struct({ kind: HitKind, count: Schema.Int })),
  ...partOf(
    Schema.Struct({
      hit: Hit,
      /** When something was last done with it or, for a customer, with anything of theirs. */
      changedAt: Schema.DateTimeUtc,
    }),
    SearchPlace,
  ).fields,
});
export type SearchList = typeof SearchList.Type;
