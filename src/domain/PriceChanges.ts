/** New prices, for the store or for what customers have already: planned for a day, told before, and taken back until then. */
import { Predicate, Schema, Struct } from "effect";

import { orAllBut } from "./AllBut.ts";
import * as Amount from "./Amount.ts";
import * as CalendarDate from "./CalendarDate.ts";
import { MailState } from "./Campaigns.ts";
import { Years } from "./Cart.ts";
import { Ending, endingBelow, endingWith } from "./Costs.ts";
import { Recurring } from "./Cycle.ts";
import { agree, type Agreed } from "./Discount.ts";
import { EmailLogId, HeldId, PriceChangeId, ProductId, RepricedItemId, TemplateId } from "./Ids.ts";
import { Currency, Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import * as Rate from "./Rate.ts";
import { CustomerName, DomainName, ProductName, ServiceName } from "./Reference.ts";
import { OwnTemplateName } from "./Templates.ts";
import { CurrencyCode, Extension } from "./Text.ts";
import { TranslatedNotes } from "./Translated.ts";
import { BilledServiceStatus, OpenDomainStatus, ServiceStatus } from "./Vocabulary.ts";

/** A service that is billed, or will be once it is set up. */
export const PricedServiceStatus = ServiceStatus.pick(["pending", ...BilledServiceStatus.literals]);

/** What gets another price. A list that is empty leaves nothing out. */
export const Repriced = Schema.TaggedUnion({
  Services: {
    products: Schema.Array(ProductId),
    cycles: Schema.Array(Recurring),
    statuses: Schema.Array(PricedServiceStatus),
  },
  Domains: {
    extensions: Schema.Array(Extension),
    years: Schema.Array(Years),
    statuses: Schema.Array(OpenDomainStatus),
  },
});
export type Repriced = typeof Repriced.Type;

const rounded = {
  /**
   * What the prices end with, in hundredths of their currency, or nothing if they stay as they are reckoned. What is raised
   * goes up to the next such price, and what is lowered down to it.
   */
  ending: Schema.NullOr(Ending),
};

/** What each period costs from then on. */
export const NewPrice = Schema.TaggedUnion({
  Exactly: { amount: Amount.Price },
  Raised: { amount: Amount.Price, ...rounded },
  RaisedByShare: { rate: Rate.Rate, ...rounded },
  Lowered: { amount: Amount.Price, ...rounded },
  LoweredByShare: { rate: Rate.Share, ...rounded },
  /** What the store asks for the same when the change is planned. */
  Listed: {},
});
export type NewPrice = typeof NewPrice.Type;

/** Who pays the new price of a product: those who order it, those who have it, or both. */
export const PriceReach = Schema.Literals(["everybody", "orders", "services"]);
export type PriceReach = typeof PriceReach.Type;

export const PriceChange = Schema.TaggedUnion({
  /** The prices that were agreed for what customers have. The store stays as it is. */
  Held: {
    of: Repriced,
    /** The currency in which the customers pay. */
    currency: CurrencyCode,
    /** Only what costs this now. Otherwise everything that costs something, as what is free is meant to be free. */
    present: Schema.NullOr(Amount.Price),
    price: NewPrice,
  },
  /**
   * What a product costs in the store. A service becomes as much dearer or cheaper as its product does, so that it
   * still pays for its options.
   */
  Product: {
    productId: ProductId,
    prices: Schema.NonEmptyArray(Schema.Struct({ currency: CurrencyCode, cycle: Recurring, price: Amount.Price })),
    reach: PriceReach,
  },
});
export type PriceChange = typeof PriceChange.Type;

/**
 * A price after a change. Nothing costs less than nothing. What the store asks for the same counts only where the change
 * goes by that.
 *
 * **Example** (Five percent more, the same up to .90, five dollars less, and as in the store)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { Amount } from "#domain/Amount";
 * import { agree } from "#domain/Discount";
 * import { NewPrice, changed } from "#domain/PriceChanges";
 * import { Rate } from "#domain/Rate";
 *
 * const now = { now: agree(Amount.make(499)), listed: agree(Amount.make(599)), decimals: 2 };
 * const raised = { rate: Rate.make(5_000), ending: null };
 *
 * deepStrictEqual(changed(NewPrice.cases.RaisedByShare.make(raised), now), 524);
 * deepStrictEqual(changed(NewPrice.cases.RaisedByShare.make({ ...raised, ending: 90 }), now), 590);
 * deepStrictEqual(changed(NewPrice.cases.Lowered.make({ amount: Amount.make(500), ending: null }), now), 0);
 * deepStrictEqual(changed(NewPrice.cases.Listed.make({}), now), 599);
 * ```
 */
export const changed = (
  price: NewPrice,
  { decimals, listed, now }: { readonly now: Agreed; readonly listed: Agreed; readonly decimals: number },
): Agreed => {
  const old = Amount.Amount.make(now);
  const up = (amount: Amount.Amount, ending: Ending | null) =>
    Predicate.isNull(ending) ? amount : endingWith(amount, ending, decimals);
  const down = (amount: Amount.Amount, ending: Ending | null) =>
    Predicate.isNull(ending) ? amount : endingBelow(amount, ending, decimals);
  const amount = NewPrice.match(price, {
    Exactly: ({ amount: exact }) => exact,
    Raised: ({ amount: more, ending }) => up(Amount.sum(old, more), ending),
    RaisedByShare: ({ ending, rate }) => up(Amount.sum(old, Rate.of(old, rate)), ending),
    Lowered: ({ amount: less, ending }) => down(Amount.subtract(old, less), ending),
    LoweredByShare: ({ ending, rate }) => down(Amount.subtract(old, Rate.of(old, rate)), ending),
    Listed: () => Amount.Amount.make(listed),
  });
  return agree(Amount.max(Amount.zero, amount));
};

/** Why something that is asked about keeps its price. */
export const Unmoved = Schema.Literals([
  /** It is paid for another time than those that are asked about. */
  "term",
  "currency",
  /** It costs something else than what is asked about, or nothing. */
  "price",
  /** It costs something else than in the store. */
  "unlisted",
  /** The store does not have it any more, or not for this time, and the new price is that of the store. */
  "unsold",
  /** A promotion makes it cheaper. */
  "promoted",
  /** The registry says what the name costs. */
  "premium",
  /** It is a domain that costs nothing, as a service includes it. */
  "included",
  /** Another change is planned for it. */
  "planned",
  /** It ends before the new price counts. */
  "ending",
]);
export type Unmoved = typeof Unmoved.Type;

/** A change, and from when on it counts. */
export const PriceChangeTerms = Schema.Struct({
  change: PriceChange,
  /** The new price is paid for every period that begins on this day or later. */
  day: CalendarDate.CalendarDate,
  /** Whether what costs something else than in the store keeps its price. */
  sparesUnlisted: Schema.Boolean,
  /** Whether what a promotion makes cheaper keeps its price. Otherwise the promotion ends with it. */
  sparesPromoted: Schema.Boolean,
});
export type PriceChangeTerms = typeof PriceChangeTerms.Type;

/** Asks what a change would do that is not planned yet, or what one that is planned would do with other terms. */
export const PriceChangeQuestion = Schema.Struct({
  ...PriceChangeTerms.fields,
  /** The planned change that would get these terms. What it is for counts as if nothing were planned for it. */
  instead: Schema.optionalKey(PriceChangeId),
});
export type PriceChangeQuestion = typeof PriceChangeQuestion.Type;

/** What something brings in by the month before and after a change, in the default currency and without discounts. */
const Worth = { now: Money, next: Money };

/** How many pay the same price for the same time, and what becomes of that. */
export const PriceStep = Schema.Struct({
  /** For how many months it is paid at once. */
  months: Schema.Int,
  now: Money,
  next: Money,
  count: Schema.Int,
  /** How many customers have them. */
  customers: Schema.Int,
  /** What they bring in by the month. */
  monthly: Schema.Struct(Worth),
});
export type PriceStep = typeof PriceStep.Type;

/** A service or a domain with what it costs. */
export const PricedItem = Schema.Struct({
  customer: CustomerName,
  what: Schema.TaggedUnion({ Service: { service: ServiceName }, Domain: { domain: DomainName } }),
  /** For how many months it is paid at once. */
  months: Schema.Int,
  now: Money,
});
export type PricedItem = typeof PricedItem.Type;

/** The same with its price after a change. */
export const RepricedItem = Schema.Struct({
  ...PricedItem.fields,
  next: Money,
  /** The first day of the first period that costs the new price. */
  firstOn: CalendarDate.CalendarDate,
});
export type RepricedItem = typeof RepricedItem.Type;

const course = {
  /** The day on which the first invoice at a new price is issued. Nothing without one that is still to come. */
  invoicedOn: Schema.NullOr(CalendarDate.CalendarDate),
  /** The last day on which it can be withdrawn, before anybody has paid or is asked for a new price. */
  withdrawnUntil: Schema.NullOr(CalendarDate.CalendarDate),
};

/** What a change would do. */
export const PriceChangePreview = Schema.Struct({
  /** How many services or domains get another price, and how many customers have them. */
  count: Schema.Int,
  customers: Schema.Int,
  monthly: Schema.Struct(Worth),
  /** The first and the last day on which something is renewed at the new price for the first time. */
  begins: Schema.NullOr(Schema.Struct({ first: CalendarDate.CalendarDate, last: CalendarDate.CalendarDate })),
  ...course,
  /** In how many languages the customers are written to. */
  languages: Schema.Int,
  /** The prices of now with what they become, the most frequent first. */
  prices: Schema.Array(PriceStep),
  /** How many of them get the new price only once the price that they were guaranteed ends. */
  guaranteed: Schema.Int,
  /** What keeps its price, by the reason. */
  unmoved: Schema.Array(Schema.Struct({ reason: Unmoved, count: Schema.Int })),
  /** Some of what gets another price, that which gets it first before the others. */
  items: Schema.Array(RepricedItem),
});
export type PriceChangePreview = typeof PriceChangePreview.Type;

/** So many are named at most of those that a number stands for. */
export const mostNamed = 100;

/** Asks which services or domains a number in a preview stands for. */
export const PriceChangeShare = Schema.Struct({
  question: PriceChangeQuestion,
  of: Schema.TaggedUnion({
    /** Everything that gets another price. */
    All: {},
    /** What gets one price in the place of another. */
    Moved: Struct.pick(PriceStep.fields, ["months", "now", "next"]),
    /** What keeps its price for one reason. */
    Unmoved: { reason: Unmoved },
  }),
});
export type PriceChangeShare = typeof PriceChangeShare.Type;

/** The mail that tells customers of a change. */
export const PriceNotice = Schema.Struct({
  /** The day on which it goes out, at once if that is today. */
  on: CalendarDate.CalendarDate,
  /** Why, in the words of the operator. The mail says it. */
  reason: TranslatedNotes,
  /** The template of the operator's own whose words the mail has, if one was chosen. */
  templateId: Schema.NullOr(TemplateId),
});
export type PriceNotice = typeof PriceNotice.Type;

/** The first day from which on a change can count. Who is told of it has some days to think about it. */
export const earliestOf = (
  { today, days }: { readonly today: CalendarDate.CalendarDate; readonly days: number },
  notice: Pick<PriceNotice, "on"> | null,
): CalendarDate.CalendarDate =>
  notice === null ? today : CalendarDate.addDays(CalendarDate.max(today, notice.on), days);

/** A change that is kept without being planned. Its day may have gone by when somebody comes back to it. */
export const PriceChangeDraft = Schema.Struct({
  ...PriceChangeTerms.fields,
  /** Without one, nobody is told. */
  notice: Schema.NullOr(PriceNotice),
});
export type PriceChangeDraft = typeof PriceChangeDraft.Type;

export const PriceChangeOrder = Schema.Struct({
  ...PriceChangeDraft.fields,
  /** For how many services or domains it is. Nothing is planned if that is another number than somebody has seen. */
  count: Schema.Int,
});
export type PriceChangeOrder = typeof PriceChangeOrder.Type;

export const PriceChangeState = Schema.Literals([
  /** Somebody has kept it, and it does nothing before it is planned. */
  "draft",
  /** It has not begun, and can be withdrawn. */
  "planned",
  /** Some pay the new price already, and others will when they renew. */
  "running",
  "done",
  "withdrawn",
]);
export type PriceChangeState = typeof PriceChangeState.Type;

/** A change of prices as the list has it. */
export const PriceChangeEntry = Schema.Struct({
  id: PriceChangeId,
  change: PriceChange,
  /** The products that it names. */
  products: Schema.Array(ProductName),
  state: PriceChangeState,
  day: CalendarDate.CalendarDate,
  /** For how many services or domains it is. Of a draft it is as many as when it was kept. */
  count: Schema.Int,
  /** How many customers have not got the mail, although it was sent. */
  unreached: Schema.Int,
  /** The currency of its prices. Of a product with several it is the one of its first price. */
  currency: Currency,
  /**
   * The price of now, and what it becomes. Null if there is not one that stands for all: what customers have costs one
   * thing alone, and a product its first price.
   */
  price: Schema.NullOr(Schema.Struct({ now: Money, next: Money })),
  /** What the prices bring in by the month, as it was reckoned when it was planned. */
  monthly: Schema.Struct(Worth),
});
export type PriceChangeEntry = typeof PriceChangeEntry.Type;

/** Which changes are wanted. */
export const PriceChangeFilter = Schema.Struct({
  ...inParts(PriceChangeId),
  state: Schema.optionalKey(orAllBut(PriceChangeState)),
  /** Only those that are for this product by name. */
  productId: Schema.optionalKey(orAllBut(ProductId)),
  /** The first day from which on they may count. */
  from: Schema.optionalKey(CalendarDate.CalendarDate),
  /** The last day from which on they may count. */
  until: Schema.optionalKey(CalendarDate.CalendarDate),
});
export type PriceChangeFilter = typeof PriceChangeFilter.Type;

/** What a list of them is asked, wherever a part of it begins. */
export const PriceChangeSelection = Schema.Struct(Struct.omit(PriceChangeFilter.fields, ["before", "limit"]));
export type PriceChangeSelection = typeof PriceChangeSelection.Type;

export const PriceChangeCounts = Schema.Record(PriceChangeState, Schema.Int);
export type PriceChangeCounts = typeof PriceChangeCounts.Type;

/** What becomes of the price of one service or domain. */
export const RepricedState = Schema.Literals([
  "planned",
  /** The new price is agreed. */
  "applied",
  /** It got another price or plan before, has ended, or the change was withdrawn. */
  "dropped",
]);
export type RepricedState = typeof RepricedState.Type;

export const PriceChangeView = Schema.Struct({
  ...PriceChangeEntry.fields,
  customers: Schema.Int,
  prices: Schema.Array(PriceStep),
  begins: PriceChangePreview.fields.begins,
  ...course,
  ...Struct.pick(PriceChangeTerms.fields, ["sparesUnlisted", "sparesPromoted"]),
  notice: Schema.NullOr(PriceNotice),
  /** What became of the prices. */
  states: Schema.Record(RepricedState, Schema.Int),
  /** What became of the mails, by customer. */
  mails: Schema.Record(MailState, Schema.Int),
  createdAt: Schema.DateTimeUtc,
  /** Who planned it, or edited it last. */
  admin: Schema.NullOr(Schema.String),
  noticedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Since when the store has the new prices. */
  listedAt: Schema.NullOr(Schema.DateTimeUtc),
  withdrawnAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type PriceChangeView = typeof PriceChangeView.Type;

export const RepricedEntry = Schema.Struct({
  id: RepricedItemId,
  ...RepricedItem.fields,
  state: RepricedState,
  /** What became of the mail to its customer. Null if there was none. */
  mail: Schema.NullOr(MailState),
  /** The same mail in the log, once it is there. */
  mailId: Schema.NullOr(EmailLogId),
});
export type RepricedEntry = typeof RepricedEntry.Type;

export const RepricedFilter = Schema.Struct({
  ...inParts(RepricedItemId),
  state: Schema.optionalKey(RepricedState),
  mail: Schema.optionalKey(MailState),
});
export type RepricedFilter = typeof RepricedFilter.Type;

/** What staff choose from. */
export const PriceChangeChoices = Schema.Struct({
  products: Schema.Array(ProductName),
  extensions: Schema.Array(Extension),
  currencies: Schema.Array(Currency),
  /** For how many days customers are told before. */
  noticeDays: Schema.Int,
  /** The templates of the operator's own that the mail about a change can have in the place of its own words. */
  templates: Schema.Array(OwnTemplateName),
});
export type PriceChangeChoices = typeof PriceChangeChoices.Type;

/** A service or a domain whose price stays as it is until a day. */
export const GuaranteedPrice = Schema.Struct({
  id: HeldId,
  ...PricedItem.fields,
  /** The last day on which a period can begin that costs no more than now. */
  until: CalendarDate.CalendarDate,
});
export type GuaranteedPrice = typeof GuaranteedPrice.Type;

export const GuaranteedPriceFilter = Schema.Struct(inParts(HeldId));
export type GuaranteedPriceFilter = typeof GuaranteedPriceFilter.Type;
