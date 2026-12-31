/**
 * New prices, for the store or for what customers have already. A change is planned for a day. From then on every period
 * that begins costs the new price, so that nobody pays more for what is paid already, and customers can be told before.
 * Until it begins it can be edited and withdrawn.
 */
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  Array,
  Effect,
  Equal,
  HashMap,
  Match,
  Number,
  Option,
  Order,
  pipe,
  Predicate,
  Record,
  Result,
  Struct,
} from "effect";

import { Amount } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import * as Cycle from "#domain/Cycle";
import { agree, type Agreed } from "#domain/Discount";
import { NotFound } from "#domain/Errors";
import type { CustomerId, DomainId, MailId, PriceChangeId, ProductId, ServiceId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Currency, Quoted } from "#domain/Money";
import { oneMore, pageOf } from "#domain/Page";
import {
  changed,
  earliestOf,
  mostNamed,
  NewPrice,
  PriceChange,
  type PriceChangeChoices,
  type PriceChangeCounts,
  type PriceChangeDraft,
  type PriceChangeEntry,
  type PriceChangeFilter,
  type PriceChangeOrder,
  type PriceChangePreview,
  type PriceChangeQuestion,
  type PriceChangeSelection,
  type PriceChangeShare,
  type PriceChangeState,
  type PriceChangeTerms,
  type PriceChangeView,
  type PricedItem,
  PricedServiceStatus,
  type PriceNotice,
  type PriceStep,
  Repriced,
  type RepricedEntry,
  type RepricedFilter,
  type RepricedItem,
  type RepricedState,
  Unmoved,
} from "#domain/PriceChanges";
import type { CustomerName, DomainName } from "#domain/Reference";
import type { CurrencyCode, Extension } from "#domain/Text";
import { OpenDomainStatus } from "#domain/Vocabulary";

import { actingAdmin } from "./Actor.ts";
import * as Announcements from "./Announcements.ts";
import * as Currencies from "./Currencies.ts";
import { Database, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import * as tables from "./database/schema/index.ts";
import { after, given } from "./database/Search.ts";
import * as Domains from "./Domains.ts";
import { isIncluded, withIncluded } from "./IncludedDomains.ts";
import { mailKept } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { asked, audit, first, known, Office, officeWording } from "./Operation.ts";
import { type Coming, firstStart, isRepriced } from "./PlannedPrices.ts";
import * as Pricing from "./Pricing.ts";
import * as Products from "./Products.ts";
import * as Receipts from "./Receipts.ts";
import { ofCustomer, ofPayer, ofProduct, ofService, serviceName } from "./Reference.ts";
import * as Renewals from "./Renewals.ts";
import * as Templates from "./Templates.ts";

const { admins, currencies, customers, domains, priceChanges, priceNotices, repricedItems: items, services } = tables;

/** What can be chosen. */
export const choices = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  return {
    products: yield* read.query.products.findMany({
      columns: { id: true, name: true },
      orderBy: { position: "asc", id: "asc" },
    }),
    extensions: Array.map(
      yield* read.query.tlds.findMany({ columns: { tld: true }, orderBy: { position: "asc", tld: "asc" } }),
      Struct.get("tld"),
    ),
    currencies: yield* read.query.currencies.findMany({
      columns: { code: true, decimals: true },
      orderBy: { isDefault: "desc", code: "asc" },
    }),
    noticeDays: settings.priceNoticeDays,
    templates: Array.map(yield* Templates.wordingFor("Customer", "PricesChanged"), Struct.pick(["id", "name"])),
  } satisfies PriceChangeChoices;
}).pipe(Effect.withSpan("PriceChanges.choices"));

/** A service or a domain that a change is asked about, as far as that decides what becomes of its price. */
interface Held {
  readonly what:
    | { readonly serviceId: ServiceId; readonly domainId: null }
    | { readonly serviceId: null; readonly domainId: DomainId };
  readonly customerId: CustomerId;
  /** The language of its customer. */
  readonly language: Language;
  /** The currency of its customer. */
  readonly money: Quoted;
  /** The cycle of a service or the years of a domain, for which it is paid at once. */
  readonly term: Cycle.Recurring | number;
  readonly months: number;
  readonly quantity: number;
  readonly now: Agreed;
  /** What it costs by the list of now. Nothing if it is not sold like this. */
  readonly listed: Agreed | null;
  readonly isPremium: boolean;
  /** Whether it costs nothing instead, as a service includes it. */
  readonly isIncluded: boolean;
  readonly isPlanned: boolean;
  readonly isPromoted: boolean;
  readonly guaranteedUntil: CalendarDate.CalendarDate | null;
  readonly coming: Coming;
}

/** The same with what becomes of its price. */
interface Moved extends Held {
  readonly next: Agreed;
  /** The first day of a period that costs it. */
  readonly firstOn: CalendarDate.CalendarDate;
  /** Whether that is later than for others, as the price of now is guaranteed. */
  readonly isLater: boolean;
}

/** The same if it keeps its price. */
interface Left extends Held {
  readonly reason: Unmoved;
}

const quoted = Struct.pick(currencies, ["code", "decimals", "rate"]);

/** A list of which nothing is chosen leaves nothing out. */
const oneOf = (column: Parameters<typeof inArray>[0], chosen: ReadonlyArray<string>) =>
  chosen.length === 0 ? undefined : inArray(column, [...chosen]);

/** Which services or domains a change is asked about. */
const scopeOf = (change: PriceChange): Repriced =>
  PriceChange.match(change, {
    Held: ({ of }) => of,
    Product: ({ productId }) => Repriced.cases.Services.make({ products: [productId], cycles: [], statuses: [] }),
  });

const ofServices = ({ products, statuses }: Extract<Repriced, { _tag: "Services" }>) =>
  and(
    isNotNull(services.nextInvoice),
    oneOf(services.productId, products),
    oneOf(services.status, statuses.length === 0 ? PricedServiceStatus.literals : statuses),
  );

const ofDomains = ({ extensions, statuses }: Extract<Repriced, { _tag: "Domains" }>) =>
  and(
    oneOf(domains.extension, extensions),
    oneOf(domains.status, statuses.length === 0 ? OpenDomainStatus.literals : statuses),
  );

/** Whether a price is planned already for what a query is about, by another change than the one that is asked about. */
const hasPlanned = Effect.fnUntraced(function* (isAbout: SQL, instead: PriceChangeId | undefined) {
  const { read } = yield* Database;
  const planned = read
    .select({ one: sql`1` })
    .from(items)
    .where(and(isAbout, eq(items.state, "planned"), instead === undefined ? undefined : ne(items.changeId, instead)));
  return sql<boolean>`${exists(planned)}`;
});

/** What services cost by the list of now. Those that are alike are looked up once. */
const listedServices = Effect.fnUntraced(function* (
  found: ReadonlyArray<
    Pick<typeof services.$inferSelect, "choices" | "cycle" | "productId" | "quantity"> & Pick<Held, "money">
  >,
) {
  const wording = yield* officeWording;
  const kinds = Array.dedupe(
    Array.flatMap(found, ({ choices: chosen, cycle, money, productId, quantity }) =>
      productId === null ? [] : [{ choices: chosen, currency: money.code, cycle, productId, quantity }],
    ),
  );
  const sold = yield* Effect.forEach(Array.dedupe(Array.map(kinds, Struct.get("currency"))), (currency) =>
    Effect.map(
      Pricing.findProducts(Array.dedupe(Array.map(kinds, Struct.get("productId"))), currency),
      Array.map((product) => [{ currency, productId: product.id }, product] as const),
    ),
  );
  const products = HashMap.fromIterable(Array.flatten(sold));
  const prices = yield* Effect.forEach(kinds, ({ currency, productId, ...kind }) =>
    Option.match(HashMap.get(products, { currency, productId }), {
      onNone: () => Effect.succeedNone,
      onSome: (product) =>
        Pricing.list(product, { wording, seesHidden: true }, { ...kind, has: kind.choices }).pipe(
          Effect.map(({ fees }) => Option.some([{ currency, productId, ...kind }, agree(fees.price)] as const)),
          // It is not sold like this any more.
          Effect.catchTag("Refused", () => Effect.succeedNone),
        ),
    }),
  );
  return HashMap.fromIterable(Array.getSomes(prices));
});

const heldServices = Effect.fnUntraced(function* (
  scope: Extract<Repriced, { _tag: "Services" }>,
  { instead }: PriceChangeQuestion,
) {
  const { read } = yield* Database;
  const parents = alias(services, "parents");
  const found = yield* read
    .select({
      id: services.id,
      ...Struct.pick(services, [
        "customerId",
        "productId",
        "cycle",
        "quantity",
        "choices",
        "promotionId",
        "anchorDay",
        "nextInvoice",
        "completesOn",
        "endsOn",
        "priceGuaranteedUntil",
      ]),
      now: services.recurringAmount,
      language: customers.language,
      money: quoted,
      parentEndsOn: parents.endsOn,
      isPlanned: yield* hasPlanned(eq(items.serviceId, services.id), instead),
    })
    .from(services)
    .innerJoin(customers, eq(customers.id, services.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .leftJoin(parents, eq(parents.id, services.parentId))
    .where(ofServices(scope))
    .orderBy(services.id);
  const listed = yield* listedServices(found);
  return Array.flatMap(found, (service): ReadonlyArray<Held> => {
    const { anchorDay, choices: chosen, completesOn, cycle, nextInvoice, productId, quantity } = service;
    if (!Cycle.isRecurring(cycle) || nextInvoice === null) return [];
    const price =
      productId === null
        ? Option.none()
        : HashMap.get(listed, { choices: chosen, currency: service.money.code, cycle, productId, quantity });
    return [
      {
        what: { serviceId: service.id, domainId: null },
        ...Struct.pick(service, ["customerId", "language", "money", "quantity", "now", "isPlanned"]),
        term: cycle,
        months: Cycle.monthsOf(cycle),
        listed: Option.getOrNull(price),
        isPremium: false,
        isIncluded: false,
        isPromoted: Predicate.isNotNull(service.promotionId),
        guaranteedUntil: service.priceGuaranteedUntil,
        coming: {
          start: nextInvoice,
          next: (start) => Cycle.next(cycle, start, anchorDay),
          limits: [completesOn, service.endsOn, service.parentEndsOn],
        },
      },
    ];
  });
});

const heldDomains = Effect.fnUntraced(function* (
  scope: Extract<Repriced, { _tag: "Domains" }>,
  { instead }: PriceChangeQuestion,
) {
  const { read } = yield* Database;
  const found = yield* read
    .select({
      id: domains.id,
      ...Struct.pick(domains, ["customerId", "extension", "years", "premium", "nextInvoice", "priceGuaranteedUntil"]),
      now: domains.recurringAmount,
      language: customers.language,
      includedUntil: withIncluded.includedUntil(domains),
      money: quoted,
      groupId: customers.groupId,
      isPlanned: yield* hasPlanned(eq(items.domainId, domains.id), instead),
    })
    .from(domains)
    .innerJoin(customers, eq(customers.id, domains.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(ofDomains(scope))
    .orderBy(domains.id);
  const buyers = Array.dedupe(Array.map(found, ({ groupId, money: { code } }) => ({ currency: code, groupId })));
  const offered = HashMap.fromIterable(
    yield* Effect.forEach(buyers, (buyer) =>
      Effect.map(Pricing.findExtensions(buyer), (extensions) => [buyer, extensions] as const),
    ),
  );
  const listedFor = (buyer: (typeof buyers)[number], extension: Extension, years: number) =>
    pipe(
      HashMap.get(offered, buyer),
      Option.flatMap(Array.findFirst(({ tld }) => tld === extension)),
      Option.flatMap(({ prices }) => Array.findFirst(prices, (price) => price.years === years)),
      Option.flatMap(({ renew }) => Option.fromNullishOr(renew)),
      Option.map(agree),
      Option.getOrNull,
    );
  return Array.map(
    found,
    ({
      extension,
      groupId,
      id,
      includedUntil,
      nextInvoice,
      premium,
      priceGuaranteedUntil,
      years,
      ...domain
    }): Held => ({
      ...domain,
      what: { serviceId: null, domainId: id },
      term: years,
      months: 12 * years,
      quantity: 1,
      listed: listedFor({ currency: domain.money.code, groupId }, extension, years),
      isPremium: premium !== null,
      isIncluded: isIncluded({ includedUntil }, nextInvoice),
      isPromoted: false,
      guaranteedUntil: priceGuaranteedUntil,
      coming: Domains.comingOf({ nextInvoice, years }),
    }),
  );
});

/** What a change makes of a price, or why it is not about it. */
type Asked = Agreed | Unmoved;

/** Changes what customers have: what is in another currency, for another time or at another price is left alone. */
const askedOfHeld =
  ({ currency, of, present, price }: Extract<PriceChange, { _tag: "Held" }>) =>
  (held: Held): Asked => {
    const terms: ReadonlyArray<Held["term"]> = Repriced.match(of, {
      Services: ({ cycles }) => cycles,
      Domains: ({ years }) => years,
    });
    if (held.money.code !== currency) return "currency";
    if (terms.length > 0 && !Array.contains(terms, held.term)) return "term";
    if (present === null ? held.now === 0 : held.now !== agree(present)) return "price";
    if (held.listed === null && NewPrice.guards.Listed(price)) return "unsold";
    return changed(price, { now: held.now, listed: held.listed ?? held.now, decimals: held.money.decimals });
  };

/** Changes a service by as much as its product: once for each that somebody has of it. */
const askedOfProduct =
  (
    { prices }: Extract<PriceChange, { _tag: "Product" }>,
    listed: ReadonlyArray<{ readonly currency: CurrencyCode; readonly cycle: string; readonly price: Amount }>,
  ) =>
  (held: Held): Asked => {
    const isOwn = (price: { readonly currency: CurrencyCode; readonly cycle: string }) =>
      price.currency === held.money.code && price.cycle === held.term;
    return pipe(
      Option.all([Array.findFirst(prices, isOwn), Array.findFirst(listed, isOwn)]),
      Option.match({
        onNone: () => held.now,
        onSome: ([next, now]) => agree(Amount.make(Math.max(0, held.now + (next.price - now.price) * held.quantity))),
      }),
    );
  };

/** What the store asks for a product now. */
const listedNow = (id: ProductId) =>
  Database.use(({ read }) =>
    read.query.prices.findMany({
      where: { productId: id },
      columns: { currency: true, cycle: true, price: true },
    }),
  );

/** What becomes of each price that a change is asked about. */
const reckon = Effect.fnUntraced(function* (question: PriceChangeQuestion) {
  const { change, day, sparesPromoted, sparesUnlisted } = question;
  const scope = scopeOf(change);
  const isOnlyForStore = change._tag === "Product" && change.reach === "orders";
  // Whatever is to cost what the store asks costs something else now.
  const sparesOthers = sparesUnlisted && !(change._tag === "Held" && NewPrice.guards.Listed(change.price));
  const held = isOnlyForStore
    ? []
    : yield* Repriced.match(scope, {
        Services: (wanted) => heldServices(wanted, question),
        Domains: (wanted) => heldDomains(wanted, question),
      });
  const ask = change._tag === "Held" ? askedOfHeld(change) : askedOfProduct(change, yield* listedNow(change.productId));
  return Array.partition(
    Array.flatMap(held, (one): ReadonlyArray<Left | Moved> => {
      const left = (reason: Unmoved): ReadonlyArray<Left> => [{ ...one, reason }];
      const next = ask(one);
      if (Predicate.isString(next)) return left(next);
      if (next === one.now) return [];
      if (one.isIncluded) return left("included");
      if (one.isPremium) return left("premium");
      if (one.isPlanned) return left("planned");
      if (one.isPromoted ? sparesPromoted : sparesOthers && one.listed !== one.now)
        return left(one.isPromoted ? "promoted" : "unlisted");
      const now = { recurringAmount: one.now, priceGuaranteedUntil: one.guaranteedUntil };
      const firstOn = firstStart(one.coming, isRepriced(now, { day, next }));
      const isLater = firstOn !== firstStart(one.coming, (start) => start >= day);
      return firstOn === null ? left("ending") : [{ ...one, next, firstOn, isLater }];
    }),
    (one) => ("reason" in one ? Result.fail(one) : Result.succeed(one)),
  );
});

/** How much of it costs the same for the same time, and how many customers pay that. */
interface Paid extends Pick<Moved, "money" | "months" | "next" | "now"> {
  readonly count: number;
  readonly customers: number;
}

const customersOf = (moved: ReadonlyArray<Pick<Held, "customerId">>) =>
  new Set(Array.map(moved, Struct.get("customerId"))).size;

const tally = (moved: ReadonlyArray<Moved>): ReadonlyArray<Paid> =>
  Array.map(
    Record.values(Array.groupBy(moved, ({ money, months, next, now }) => `${money.code} ${months} ${now} ${next}`)),
    (alike) => ({
      ...Struct.pick(alike[0], ["money", "months", "now", "next"]),
      count: alike.length,
      customers: customersOf(alike),
    }),
  );

const asMoney = ({ code, decimals }: Currency, price: Agreed) => ({
  amount: Amount.make(price),
  currency: { code, decimals },
});

/** What some prices come to by the month, before and after a change, in the default currency. */
const monthlyIn =
  (own: Quoted) =>
  (paid: ReadonlyArray<Paid>): PriceChangeEntry["monthly"] => {
    const sum = (which: "next" | "now") => ({
      amount: Amount.make(
        Math.round(
          Number.sumAll(
            Array.map(
              paid,
              ({ count: times, money: from, months, [which]: price }) =>
                (((price * times) / months) * own.rate * 10 ** (own.decimals - from.decimals)) / from.rate,
            ),
          ),
        ),
      ),
      currency: Struct.pick(own, ["code", "decimals"]),
    });
    return { now: sum("now"), next: sum("next") };
  };

/** The prices of now with what they become, the most frequent first. */
const stepsOf = Effect.map(Currencies.standard, (own) => (paid: ReadonlyArray<Paid>): ReadonlyArray<PriceStep> => {
  const monthly = monthlyIn(own);
  const steps = Array.map(paid, (one) => ({
    ...Struct.pick(one, ["months", "count", "customers"]),
    now: asMoney(one.money, one.now),
    next: asMoney(one.money, one.next),
    monthly: monthly([one]),
  }));
  return Array.sortWith(steps, (step) => -step.count, Order.Number);
});

const byFirst = Order.mapInput(Order.String, ({ firstOn }: Moved) => firstOn);

/** The first and the last day on which one of them costs the new price for the first time. */
const beginsOf = (sorted: ReadonlyArray<{ readonly firstOn: CalendarDate.CalendarDate }>) =>
  Array.isReadonlyArrayNonEmpty(sorted) ? { first: sorted[0].firstOn, last: Array.lastNonEmpty(sorted).firstOn } : null;

/** As what something is invoiced again. */
const kindOf = ({ domainId, months }: { readonly domainId: DomainId | null; readonly months: number }) =>
  domainId !== null ? "domains" : months < 12 ? "months" : "years";

/** Something that costs a new price from a day on. */
interface Begun extends Pick<Moved, "customerId" | "firstOn" | "months"> {
  readonly domainId: DomainId | null;
}

/** So many are asked for, or written, at once. */
const most = 1000;

/** When the first invoice at a new price is issued, and until when a change of a day can be withdrawn. */
const courseOf = Effect.fnUntraced(function* (day: CalendarDate.CalendarDate, begun: ReadonlyArray<Begun>) {
  const { today } = yield* Office;
  if (day <= today) return { invoicedOn: null, withdrawnUntil: null };
  // Of all that a customer pays for in the same way, that which begins first is invoiced first.
  const firsts = Array.map(
    Record.values(Array.groupBy(begun, (one): string => `${one.customerId} ${kindOf(one)}`)),
    (alike) =>
      Array.min(
        alike,
        Order.mapInput(Order.String, ({ firstOn }: Begun) => firstOn),
      ),
  );
  const days = yield* Effect.forEach(
    Array.chunksOf(firsts, most),
    Effect.fnUntraced(function* (some) {
      const dayFor = yield* Renewals.invoiceDays(Array.dedupe(Array.map(some, Struct.get("customerId"))));
      return Array.map(some, (one) => dayFor(one.customerId)(kindOf(one), one.firstOn));
    }),
  );
  const invoicedOn = Array.match(Array.flatten(days), {
    onEmpty: () => null,
    onNonEmpty: (all) => Array.reduce(all, all[0], CalendarDate.min),
  });
  const begins = invoicedOn === null ? day : CalendarDate.min(day, invoicedOn);
  return { invoicedOn, withdrawnUntil: CalendarDate.max(today, CalendarDate.addDays(begins, -1)) };
});

/** What becomes of the prices, however many there are. */
const effectOf = Effect.fnUntraced(function* (day: CalendarDate.CalendarDate, moved: ReadonlyArray<Moved>) {
  const paid = tally(moved);
  return {
    count: moved.length,
    customers: customersOf(moved),
    monthly: monthlyIn(yield* Currencies.standard)(paid),
    begins: beginsOf(Array.sort(moved, byFirst)),
    prices: (yield* stepsOf)(paid),
    ...(yield* courseOf(
      day,
      Array.map(moved, ({ what: { domainId }, ...one }) => ({ ...one, domainId })),
    )),
  };
});

/** What a query of items asks for to name them. */
export const named = {
  customer: ofCustomer,
  service: ofService,
  domain: { columns: { id: true, name: true } },
} as const;

/** Whose it is and what it is called, which is a service or a domain, as the database sees to it. */
interface Named {
  readonly customer: typeof CustomerName.Type & { readonly money: Currency };
  readonly service: Parameters<typeof serviceName>[0] | null;
  readonly domain: typeof DomainName.Type | null;
}

/** Something that has a price, by name. */
export const pricedFrom = ({
  customer,
  domain,
  months,
  now,
  service,
}: Named & Pick<Held, "months" | "now">): ReadonlyArray<PricedItem> => {
  const { money: own, ...owner } = customer;
  const price = { customer: owner, months, now: asMoney(own, now) };
  if (service !== null) return [{ ...price, what: { _tag: "Service", service: serviceName(service) } }];
  return domain === null ? [] : [{ ...price, what: { _tag: "Domain", domain } }];
};

/** Something that gets another price, by name. */
const itemFrom = ({
  firstOn,
  next,
  ...one
}: Named & Pick<Moved, "firstOn" | "months" | "next" | "now">): ReadonlyArray<RepricedItem> =>
  Array.map(pricedFrom(one), (item) => ({ ...item, next: asMoney(one.customer.money, next), firstOn }));

/** So many are named before a change is planned. */
const shown = 10;

/** What some services and domains are called, and whose they are. */
const namesOf = Effect.fnUntraced(function* (some: ReadonlyArray<Held>) {
  const { read } = yield* Database;
  const those = <Key extends "domainId" | "serviceId">(which: Key) =>
    Array.filter(
      Array.map(some, ({ what }) => what[which]),
      Predicate.isNotNull,
    );
  const customer = { ...ofCustomer };
  const found = {
    services: yield* read.query.services.findMany({
      ...ofService,
      where: { id: { in: those("serviceId") } },
      with: { ...ofService.with, customer },
    }),
    domains: yield* read.query.domains.findMany({
      ...named.domain,
      where: { id: { in: those("domainId") } },
      with: { customer },
    }),
  };
  return ({ what }: Held): ReadonlyArray<Named> => {
    const service = Option.getOrNull(Array.findFirst(found.services, ({ id }) => id === what.serviceId));
    const domain = Option.getOrNull(Array.findFirst(found.domains, ({ id }) => id === what.domainId));
    const owner = (service ?? domain)?.customer;
    return owner === undefined
      ? []
      : [{ customer: owner, service, domain: domain === null ? null : Struct.pick(domain, ["id", "name"]) }];
  };
});

/** What a change would do. */
export const preview = Effect.fn("PriceChanges.preview")(function* (terms: PriceChangeQuestion) {
  const [moved, left] = yield* reckon(terms);
  const some = Array.take(Array.sort(moved, byFirst), shown);
  const nameOf = yield* namesOf(some);
  return {
    ...(yield* effectOf(terms.day, moved)),
    languages: new Set(Array.map(moved, Struct.get("language"))).size,
    guaranteed: Array.countBy(moved, Struct.get("isLater")),
    unmoved: Array.filterMap(Unmoved.literals, (reason) => {
      const number = Array.countBy(left, (one) => one.reason === reason);
      return number === 0 ? Result.failVoid : Result.succeed({ reason, count: number });
    }),
    items: Array.flatMap(some, (one) => Array.flatMap(nameOf(one), (names) => itemFrom({ ...one, ...names }))),
  } satisfies PriceChangePreview;
});

/** Names those that a number in a preview stands for, or some of them if there are many. */
export const share = Effect.fn("PriceChanges.share")(function* ({ of, question }: PriceChangeShare) {
  const [moved, left] = yield* reckon(question);
  const those = Match.valueTags(of, {
    All: (): ReadonlyArray<Held> => moved,
    Moved: (step) =>
      Array.filter(moved, ({ money, months, next, now }) =>
        Equal.equals(Struct.pick(step, ["months", "now", "next"]), {
          months,
          now: asMoney(money, now),
          next: asMoney(money, next),
        }),
      ),
    Unmoved: ({ reason: wanted }) => Array.filter(left, ({ reason }) => reason === wanted),
  });
  const some = Array.take(those, mostNamed);
  const nameOf = yield* namesOf(some);
  return Array.flatMap(some, (one) => Array.flatMap(nameOf(one), (names) => pricedFrom({ ...one, ...names })));
});

/** Whether the store gets new prices by a change, and not only what customers have. */
const isForStore = (change: PriceChange): change is Extract<PriceChange, { _tag: "Product" }> =>
  change._tag === "Product" && change.reach !== "services";

/** Has nobody invoice some customers until the operation ends, in an order that is always the same, so that no two wait for each other. */
const lock = Effect.fnUntraced(function* (ids: ReadonlyArray<CustomerId>) {
  const writer = yield* Writer;
  yield* Effect.forEach(
    Array.chunksOf(Array.sort(Array.dedupe(ids), Order.String), most),
    (some) =>
      writer
        .select({ id: customers.id })
        .from(customers)
        .where(inArray(customers.id, some))
        .orderBy(customers.id)
        .for("update"),
    { discard: true },
  );
});

/** Writes down for each customer how many of their prices a change is about, or was. */
const auditEach = (
  _tag: "PriceChangeWithdrawn" | "PricesChanged",
  { change, day }: Pick<PriceChangeTerms, "change" | "day">,
  owners: ReadonlyArray<CustomerId>,
) =>
  Effect.forEach(
    Record.values(Array.groupBy(owners, (id) => id)),
    (own) => audit({ _tag, of: scopeOf(change)._tag, count: own.length, day }, own[0]),
    { discard: true },
  );

/** Tells the customers of a change, each in one mail. */
const tell = Effect.fnUntraced(function* (changeId: PriceChangeId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { now: noticedAt } = yield* Office;
  const mails = yield* writer
    .insert(priceNotices)
    .select(
      read
        .select({
          changeId: items.changeId,
          customerId: items.customerId,
          mailId: sql<MailId>`uuidv7()`.as("mail_id"),
        })
        .from(items)
        .where(and(eq(items.changeId, changeId), eq(items.state, "planned")))
        .groupBy(items.changeId, items.customerId),
    )
    .returning({ customerId: priceNotices.customerId, mailId: priceNotices.mailId });
  yield* Effect.forEach(
    mails,
    ({ customerId, mailId }) => mailKept(mailId, customerId, { _tag: "PricesChanged", customerId, changeId }),
    { discard: true },
  );
  yield* writer.update(priceChanges).set({ noticedAt }).where(eq(priceChanges.id, changeId));
});

/** Whether something is to be done for a change today: to tell customers of it, or to put its prices into the store. */
const isDue = (today: CalendarDate.CalendarDate) =>
  and(
    isNull(priceChanges.withdrawnAt),
    isNull(priceChanges.drafted),
    or(
      and(isNull(priceChanges.noticedAt), lte(priceChanges.noticeOn, today)),
      and(isNull(priceChanges.listedAt), isListing, lte(priceChanges.day, today)),
    ),
  );

/** The same as `isForStore`, of a row. */
const isListing = sql`${priceChanges.change} ->> '_tag' = 'Product' and ${priceChanges.change} ->> 'reach' <> 'services'`;

/** The changes for which something is to be done today. */
export const due = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  return yield* read.select({ id: priceChanges.id }).from(priceChanges).where(isDue(today)).orderBy(priceChanges.id);
});

/** Does for a change what is to be done today. */
export const advance = Effect.fn("PriceChanges.advance")(function* (id: PriceChangeId) {
  const writer = yield* Writer;
  const { now: listedAt, today } = yield* Office;
  const change = yield* first(
    writer
      .select()
      .from(priceChanges)
      .where(and(eq(priceChanges.id, id), isDue(today)))
      .for("update"),
  );
  if (change === undefined) return;
  if (change.noticeOn !== null && change.noticedAt === null && change.noticeOn <= today) yield* tell(id);
  if (isForStore(change.change) && change.listedAt === null && change.day <= today) {
    yield* Products.reprice(change.change.productId, change.change.prices);
    yield* writer.update(priceChanges).set({ listedAt }).where(eq(priceChanges.id, id));
  }
  // From now on it is known, by a mail or in the store.
  yield* Announcements.release({ _tag: "PriceChange", id });
});

/** A change without the prices of the store that it leaves as they are. A price that is not there yet is none to change. */
const essential = Effect.fnUntraced(function* (change: PriceChange) {
  if (change._tag === "Held") return change;
  const listed = yield* listedNow(change.productId);
  const prices = yield* Effect.filter(change.prices, ({ currency, cycle, price }) =>
    Option.match(
      Array.findFirst(listed, (one) => one.currency === currency && one.cycle === cycle),
      { onNone: () => refuse("cycle_not_offered"), onSome: (now) => Effect.succeed(now.price !== price) },
    ),
  );
  return Array.isReadonlyArrayNonEmpty(prices) ? { ...change, prices } : yield* refuse("price_change_empty");
});

/** Those who have what a change is asked about. */
const ownersIn = Effect.fnUntraced(function* (change: PriceChange) {
  const { read } = yield* Database;
  return yield* Repriced.match(scopeOf(change), {
    Services: (some) =>
      Effect.map(
        read.selectDistinct({ id: services.customerId }).from(services).where(ofServices(some)),
        Array.map(Struct.get("id")),
      ),
    Domains: (some) =>
      Effect.map(
        read.selectDistinct({ id: domains.customerId }).from(domains).where(ofDomains(some)),
        Array.map(Struct.get("id")),
      ),
  });
});

/** Makes sure that the words that are wanted for the mail are there and are fit for it. */
const checkWording = (notice: PriceNotice | null) =>
  Templates.checkWording(notice?.templateId ?? null, "Customer", "PricesChanged");

/** The terms of an order. Whoever is told of them has the time to think about it that the operator wants to give. */
const termsOf = Effect.fnUntraced(function* (order: PriceChangeOrder) {
  const { settings, today } = yield* Office;
  if (order.day < earliestOf({ today, days: settings.priceNoticeDays }, order.notice))
    return yield* refuse("price_notice_short");
  yield* checkWording(order.notice);
  return { ...order, change: yield* essential(order.change) };
});

/** What gets another price. Nothing is planned if that is more or less than whoever orders it has seen. */
const expected = Effect.fnUntraced(function* (question: PriceChangeQuestion, { count: seen }: PriceChangeOrder) {
  const [moved] = yield* reckon(question);
  if (moved.length !== seen) return yield* refuse("price_change_outdated");
  if (Array.isReadonlyArrayEmpty(moved) && !isForStore(question.change)) return yield* refuse("price_change_empty");
  return moved;
});

/** What is kept of an order, and what it was reckoned to bring in. */
const keptOf = Effect.fnUntraced(function* (order: PriceChangeDraft, moved: ReadonlyArray<Moved>) {
  return {
    ...Struct.pick(order, ["change", "day", "sparesPromoted", "sparesUnlisted"]),
    monthly: monthlyIn(yield* Currencies.standard)(tally(moved)),
    noticeOn: order.notice?.on ?? null,
    reason: order.notice?.reason ?? {},
    templateId: order.notice?.templateId ?? null,
    adminId: yield* actingAdmin,
  };
});

/** Notes what gets another price by a change, and does at once what is to be done today. */
const settle = Effect.fnUntraced(function* (
  id: PriceChangeId,
  terms: Pick<PriceChangeTerms, "change" | "day">,
  moved: ReadonlyArray<Moved>,
) {
  const writer = yield* Writer;
  yield* Effect.forEach(
    // Lists begin with the newest record, and here with what gets its new price first.
    Array.chunksOf(Array.reverse(Array.sort(moved, byFirst)), most),
    (some) =>
      writer.insert(items).values(
        Array.map(some, ({ what, ...one }) => ({
          changeId: id,
          ...what,
          ...Struct.pick(one, ["customerId", "now", "next", "months", "firstOn"]),
        })),
      ),
    { discard: true },
  );
  yield* auditEach("PricesChanged", terms, Array.map(moved, Struct.get("customerId")));
  yield* advance(id);
});

export const plan = Effect.fn("PriceChanges.plan")(function* (wanted: PriceChangeOrder) {
  const writer = yield* Writer;
  const { now: createdAt } = yield* Office;
  const order = yield* termsOf(wanted);
  yield* lock(yield* ownersIn(order.change));
  const moved = yield* expected(order, order);
  const { id } = yield* known(
    first(
      writer
        .insert(priceChanges)
        .values({ ...(yield* keptOf(order, moved)), createdAt })
        .returning({ id: priceChanges.id }),
    ),
  );
  yield* settle(id, order, moved);
  return id;
});

/** What is kept of a draft, with what it would do if it were planned now. */
const draftOf = Effect.fnUntraced(function* (draft: PriceChangeDraft) {
  yield* checkWording(draft.notice);
  const [moved] = yield* reckon(draft);
  return { ...(yield* keptOf(draft, moved)), drafted: moved.length };
});

export const addDraft = Effect.fn("PriceChanges.addDraft")(function* (draft: PriceChangeDraft) {
  const writer = yield* Writer;
  const { now: createdAt } = yield* Office;
  const values = { ...(yield* draftOf(draft)), createdAt };
  const { id } = yield* known(first(writer.insert(priceChanges).values(values).returning({ id: priceChanges.id })));
  return id;
});

const isDraft = (id: PriceChangeId) => and(eq(priceChanges.id, id), isNotNull(priceChanges.drafted));

export const editDraft = Effect.fn("PriceChanges.editDraft")(function* (id: PriceChangeId, draft: PriceChangeDraft) {
  const writer = yield* Writer;
  const values = yield* draftOf(draft);
  yield* asked(first(writer.update(priceChanges).set(values).where(isDraft(id)).returning({ id: priceChanges.id })));
});

export const removeDraft = Effect.fn("PriceChanges.removeDraft")(function* (id: PriceChangeId) {
  const writer = yield* Writer;
  yield* asked(first(writer.delete(priceChanges).where(isDraft(id)).returning({ id: priceChanges.id })));
});

/** Whether there is something of a change in a state. */
const hasItems = (read: Database["Service"]["read"], state: RepricedState) =>
  exists(
    read
      .select({ one: sql`1` })
      .from(items)
      .where(and(eq(items.changeId, priceChanges.id), eq(items.state, state))),
  );

/** The state of a change, which follows from its day and from what became of its prices. */
const stateOf = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  return sql<PriceChangeState>`case when ${priceChanges.drafted} is not null then 'draft'
    when ${priceChanges.withdrawnAt} is not null then 'withdrawn'
    when ${priceChanges.day} > ${today} and not ${hasItems(read, "applied")} then 'planned'
    when ${hasItems(read, "planned")} or (${isListing} and ${priceChanges.listedAt} is null) then 'running'
    else 'done' end`;
});

/** A change that has not begun. Until the operation ends nobody invoices its customers, or the others who are named. */
const unbegun = Effect.fnUntraced(function* (id: PriceChangeId, others: ReadonlyArray<CustomerId>) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const change = yield* asked(first(writer.select().from(priceChanges).where(eq(priceChanges.id, id)).for("update")));
  const owners = yield* read.selectDistinct({ id: items.customerId }).from(items).where(eq(items.changeId, id));
  yield* lock([...Array.map(owners, Struct.get("id")), ...others]);
  const [now] = yield* writer
    .select({ state: yield* stateOf })
    .from(priceChanges)
    .where(eq(priceChanges.id, id));
  return now?.state === "planned" || now?.state === "draft" ? change : yield* refuse("price_change_begun");
});

/**
 * Plans a draft, or a change that has not begun anew, as if it had never been planned. Whoever was told of it is told again, or they
 * would go by a mail that is not true any more.
 */
export const edit = Effect.fn("PriceChanges.edit")(function* (id: PriceChangeId, wanted: PriceChangeOrder) {
  const writer = yield* Writer;
  const order = yield* termsOf(wanted);
  const former = yield* unbegun(id, yield* ownersIn(order.change));
  yield* former.noticedAt !== null && order.notice === null ? refuse("price_notice_again") : Effect.void;
  const moved = yield* expected({ ...order, instead: id }, order);
  const left = yield* writer
    .delete(items)
    .where(eq(items.changeId, id))
    .returning(Struct.pick(items, ["customerId", "state"]));
  yield* writer.delete(priceNotices).where(eq(priceNotices.changeId, id));
  yield* writer
    .update(priceChanges)
    .set({ ...(yield* keptOf(order, moved)), noticedAt: null, drafted: null })
    .where(eq(priceChanges.id, id));
  const spared = Array.filter(
    left,
    ({ customerId, state }) => state === "planned" && !Array.some(moved, (one) => one.customerId === customerId),
  );
  yield* auditEach("PriceChangeWithdrawn", former, Array.map(spared, Struct.get("customerId")));
  yield* settle(id, order, moved);
});

/** Withdraws a change that has not begun. What was planned is not any more, and the customers can be told of another one. */
export const withdraw = Effect.fn("PriceChanges.withdraw")(function* (id: PriceChangeId) {
  const writer = yield* Writer;
  const { now: withdrawnAt } = yield* Office;
  const change = yield* unbegun(id, []);
  // A draft was never planned, so there is nothing to withdraw.
  yield* change.drafted === null ? Effect.void : Effect.fail(new NotFound());
  const dropped = yield* writer
    .update(items)
    .set({ state: "dropped" })
    .where(and(eq(items.changeId, id), eq(items.state, "planned")))
    .returning({ customerId: items.customerId });
  yield* writer.update(priceChanges).set({ withdrawnAt }).where(eq(priceChanges.id, id));
  yield* auditEach("PriceChangeWithdrawn", change, Array.map(dropped, Struct.get("customerId")));
});

/** The prices of some changes with what they become, by change. */
const paidIn = Effect.fnUntraced(function* (ids: ReadonlyArray<PriceChangeId>) {
  const { read } = yield* Database;
  return yield* read
    .select({
      changeId: items.changeId,
      money: quoted,
      months: items.months,
      now: items.now,
      next: items.next,
      count: count(),
      customers: countDistinct(items.customerId),
    })
    .from(items)
    .innerJoin(customers, eq(customers.id, items.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(inArray(items.changeId, [...ids]))
    .groupBy(items.changeId, currencies.code, items.months, items.now, items.next);
});

/** What became of the mails of some changes, by change. */
const mailsOf = Effect.fnUntraced(function* (ids: ReadonlyArray<PriceChangeId>) {
  const { read } = yield* Database;
  const states = read.$with("states").as(
    read
      .select({ changeId: priceNotices.changeId, state: (yield* Receipts.outcomeOf(priceNotices.mailId)).as("state") })
      .from(priceNotices)
      .where(inArray(priceNotices.changeId, [...ids])),
  );
  return yield* read
    .with(states)
    .select({ changeId: states.changeId, state: states.state, count: count() })
    .from(states)
    .groupBy(states.changeId, states.state);
});

type Row = Pick<typeof priceChanges.$inferSelect, "change" | "day" | "drafted" | "id" | "monthly"> & {
  readonly state: PriceChangeState;
};

/** The price that stands for a change: the only one of what customers have, or the first of a product. */
const theOne = (change: PriceChange, steps: ReadonlyArray<PriceStep>): Option.Option<PriceStep> =>
  PriceChange.match(change, {
    Held: () => (steps.length === 1 ? Array.head(steps) : Option.none()),
    Product: ({ prices: [{ currency, cycle, price }] }) =>
      Array.findFirst(
        steps,
        ({ months, next }) =>
          months === Cycle.monthsOf(cycle) && next.currency.code === currency && next.amount === price,
      ),
  });

/** The currency in which the prices of a change are told. */
const currencyOf = PriceChange.match({ Held: ({ currency }) => currency, Product: ({ prices }) => prices[0].currency });

/** The products that a change names. */
const namedBy = (change: PriceChange) =>
  Repriced.match(scopeOf(change), { Services: ({ products }) => products, Domains: () => [] });

/** What the list says of some changes. */
const entriesOf = Effect.fnUntraced(function* (rows: ReadonlyArray<Row>) {
  const { read } = yield* Database;
  const ids = Array.map(rows, Struct.get("id"));
  const steps = yield* stepsOf;
  const paid = yield* paidIn(ids);
  const mails = yield* mailsOf(ids);
  const told = yield* read
    .select(Struct.pick(currencies, ["code", "decimals"]))
    .from(currencies)
    .where(inArray(currencies.code, Array.dedupe(Array.map(rows, ({ change }) => currencyOf(change)))));
  const products = yield* read.query.products.findMany({
    ...ofProduct,
    where: { id: { in: Array.dedupe(Array.flatMap(rows, ({ change }) => namedBy(change))) } },
    orderBy: { position: "asc", id: "asc" },
  });
  return yield* Effect.forEach(
    rows,
    Effect.fnUntraced(function* (row) {
      const { change } = row;
      const currency = yield* Effect.orDie(
        Effect.fromOption(Array.findFirst(told, ({ code }) => code === currencyOf(change))),
      );
      const own = Array.filter(paid, ({ changeId }) => changeId === row.id);
      return {
        ...Struct.pick(row, ["id", "change", "state", "day", "monthly"]),
        products: Array.filter(products, ({ id }) => Array.contains(namedBy(change), id)),
        count: row.drafted ?? Number.sumAll(Array.map(own, Struct.get("count"))),
        unreached: Number.sumAll(
          Array.map(
            Array.filter(
              mails,
              ({ changeId, state }) => changeId === row.id && (state === "failed" || state === "returned"),
            ),
            Struct.get("count"),
          ),
        ),
        currency,
        price: pipe(theOne(change, steps(own)), Option.map(Struct.pick(["now", "next"])), Option.getOrNull),
      } satisfies PriceChangeEntry;
    }),
  );
});

/** Whether a change is among those that are wanted. */
const meant = Effect.map(
  stateOf,
  (stands) =>
    ({ from, productId, state, until }: PriceChangeSelection) =>
      and(
        narrowed(state, (one) => eq(stands, one)),
        narrowed(
          productId,
          (one) => sql`(${priceChanges.change} ->> 'productId' = ${one}
            or ${priceChanges.change} -> 'of' -> 'products' @> jsonb_build_array(${one}::text))`,
        ),
        from === undefined ? undefined : gte(priceChanges.day, from),
        until === undefined ? undefined : lte(priceChanges.day, until),
      ),
);

/** The changes, the newest first. */
export const list = Effect.fn("PriceChanges.list")(function* ({ before, limit, ...selection }: PriceChangeFilter) {
  const { read } = yield* Database;
  const { entries, next } = pageOf(
    yield* read
      .select({
        ...Struct.pick(priceChanges, ["id", "change", "day", "drafted", "monthly"]),
        state: yield* stateOf,
      })
      .from(priceChanges)
      .where(and(before === undefined ? undefined : lt(priceChanges.id, before), (yield* meant)(selection)))
      .orderBy(desc(priceChanges.id))
      .limit(oneMore({ limit })),
    { limit },
  );
  return { entries: yield* entriesOf(entries), next };
});

/** So many of those that match at most, the newest first, with what each is for. */
export const newest = Effect.fnUntraced(function* (selection: PriceChangeSelection, mostOfThem: number) {
  const { read } = yield* Database;
  const { format, messages, translate } = yield* officeWording;
  const found = yield* read
    .select(Struct.pick(priceChanges, ["id", "change"]))
    .from(priceChanges)
    .where((yield* meant)(selection))
    .orderBy(desc(priceChanges.id))
    .limit(mostOfThem);
  const products = yield* read.query.products.findMany({
    ...ofProduct,
    where: { id: { in: Array.dedupe(Array.flatMap(found, ({ change }) => namedBy(change))) } },
  });
  return Array.map(found, ({ change, id }) => {
    const names = Repriced.match(scopeOf(change), {
      Services: (of) =>
        Array.filterMap(products, (product) =>
          Array.contains(of.products, product.id) ? Result.succeed(translate(product.name)) : Result.failVoid,
        ),
      Domains: ({ extensions }) => Array.map(extensions, format.host),
    });
    const all = messages.vocabulary.takenList[scopeOf(change)._tag === "Domains" ? "domains" : "services"];
    return { id, title: Array.isReadonlyArrayEmpty(names) ? all : format.list(names) };
  });
});

const none: PriceChangeCounts = { draft: 0, planned: 0, running: 0, done: 0, withdrawn: 0 };

/** How many changes that match there are in each state. */
export const counts = Effect.fn("PriceChanges.counts")(function* (selection: Omit<PriceChangeSelection, "state">) {
  const { read } = yield* Database;
  const states = read.$with("states").as(
    read
      .select({ state: (yield* stateOf).as("state") })
      .from(priceChanges)
      .where((yield* meant)(selection)),
  );
  const found = yield* read
    .with(states)
    .select({ state: states.state, number: count() })
    .from(states)
    .groupBy(states.state);
  return Array.reduce(found, none, (all, { number, state }): PriceChangeCounts => ({ ...all, [state]: number }));
});

const unsettled: PriceChangeView["states"] = { planned: 0, applied: 0, dropped: 0 };
const unsent: PriceChangeView["mails"] = { waiting: 0, ordered: 0, sent: 0, returned: 0, failed: 0 };

/** What becomes of the prices by a change that was planned, as it is noted. */
const plannedEffect = Effect.fnUntraced(function* (
  { day, id, monthly }: Pick<Row, "day" | "id" | "monthly">,
  isAhead: boolean,
) {
  const { read } = yield* Database;
  const paid = yield* paidIn([id]);
  const [of] = yield* read
    .select({
      customers: countDistinct(items.customerId),
      first: sql<CalendarDate.CalendarDate | null>`min(${items.firstOn})`,
      last: sql<CalendarDate.CalendarDate | null>`max(${items.firstOn})`,
    })
    .from(items)
    .where(eq(items.changeId, id));
  const begun = isAhead
    ? yield* read
        .select(Struct.pick(items, ["customerId", "domainId", "months", "firstOn"]))
        .from(items)
        .where(and(eq(items.changeId, id), eq(items.state, "planned")))
    : [];
  return {
    count: Number.sumAll(Array.map(paid, Struct.get("count"))),
    customers: of?.customers ?? 0,
    monthly,
    begins: of === undefined || of.first === null || of.last === null ? null : { first: of.first, last: of.last },
    prices: (yield* stepsOf)(paid),
    ...(isAhead ? yield* courseOf(day, begun) : { invoicedOn: null, withdrawnUntil: null }),
  };
});

export const view = Effect.fn("PriceChanges.view")(function* (id: PriceChangeId) {
  const { read } = yield* Database;
  const row = yield* asked(
    first(
      read
        .select({
          change: priceChanges,
          admin: admins.name,
          state: yield* stateOf,
        })
        .from(priceChanges)
        .leftJoin(admins, eq(admins.id, priceChanges.adminId))
        .where(eq(priceChanges.id, id)),
    ),
  );
  const { admin, change, state } = row;
  const [entry] = yield* entriesOf([{ ...change, state }]);
  /** What it does with the prices, or what a draft would do if it were planned now. */
  const effect =
    change.drafted === null
      ? yield* plannedEffect(change, state === "planned")
      : yield* Effect.flatMap(
          reckon(Struct.pick(change, ["change", "day", "sparesPromoted", "sparesUnlisted"])),
          ([moved]) => effectOf(change.day, moved),
        );
  const settled = yield* read
    .select({ state: items.state, number: count() })
    .from(items)
    .where(eq(items.changeId, id))
    .groupBy(items.state);
  const mails = Array.reduce(yield* mailsOf([id]), unsent, (all, mail): PriceChangeView["mails"] => ({
    ...all,
    [mail.state]: mail.count,
  }));
  return {
    ...(yield* known(Effect.succeed(entry))),
    ...effect,
    notice: change.noticeOn === null ? null : { on: change.noticeOn, ...Struct.pick(change, ["reason", "templateId"]) },
    states: Array.reduce(settled, unsettled, (all, { number, state: each }): PriceChangeView["states"] => ({
      ...all,
      [each]: number,
    })),
    mails:
      change.noticeOn === null || change.noticedAt !== null || change.withdrawnAt !== null
        ? mails
        : { ...mails, waiting: effect.customers },
    admin,
    ...Struct.pick(change, ["sparesUnlisted", "sparesPromoted", "createdAt", "noticedAt", "listedAt", "withdrawnAt"]),
  } satisfies PriceChangeView;
});

/** The services and domains of a change, those that get their new price first before the others. */
export const entries = Effect.fn("PriceChanges.entries")(function* (
  changeId: PriceChangeId,
  { before, limit, mail: wanted, state }: RepricedFilter,
) {
  const { read } = yield* Database;
  const change = yield* asked(
    read.query.priceChanges.findFirst({ where: { id: changeId }, columns: { noticeOn: true, noticedAt: true } }),
  );
  const outcome = yield* Receipts.outcomeOf(priceNotices.mailId);
  const mailed = (customerId: SQLWrapper) =>
    read
      .select({ one: sql`1` })
      .from(priceNotices)
      .where(and(eq(priceNotices.changeId, changeId), eq(priceNotices.customerId, customerId), eq(outcome, wanted)));
  const { entries: found, next } = pageOf(
    yield* read.query.repricedItems.findMany({
      where: {
        changeId,
        id: after(before),
        state: given(state),
        RAW: ({ customerId }) => given(wanted === undefined ? undefined : exists(mailed(customerId))),
      },
      with: named,
      orderBy: { id: "desc" },
      limit: oneMore({ limit }),
    }),
    { limit },
  );
  const mails = yield* read
    .select({ customerId: priceNotices.customerId, mailId: priceNotices.mailId, state: outcome })
    .from(priceNotices)
    .where(
      and(
        eq(priceNotices.changeId, changeId),
        inArray(priceNotices.customerId, Array.dedupe(Array.map(found, Struct.get("customerId")))),
      ),
    );
  const logOf = yield* Receipts.logsOf(Array.map(mails, Struct.get("mailId")));
  const mailOf = (customerId: CustomerId): Pick<RepricedEntry, "mail" | "mailId"> =>
    Option.match(
      Array.findFirst(mails, (mail) => mail.customerId === customerId),
      {
        onNone: () => ({
          mail: change.noticeOn !== null && change.noticedAt === null ? "waiting" : null,
          mailId: null,
        }),
        onSome: ({ mailId, state: became }) => ({ mail: became, mailId: logOf(mailId).mailId }),
      },
    );
  return {
    next,
    entries: Array.flatMap(found, (item) =>
      Array.map(itemFrom(item), (own): RepricedEntry => ({
        ...own,
        id: item.id,
        state: item.state,
        ...mailOf(item.customerId),
      })),
    ),
  };
});

/** A service with what else a mail says of its price. */
const ofTold = {
  columns: { ...ofService.columns, cycle: true, quantity: true },
  with: { product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } } },
} as const;

/** What a customer is told of a change, as long as it is planned: the services and domains that get another price. */
export const toldOf = Effect.fn("PriceChanges.toldOf")(function* (changeId: PriceChangeId, customerId: CustomerId) {
  const { read } = yield* Database;
  const change = yield* asked(
    read.query.priceChanges.findFirst({
      where: { id: changeId },
      columns: { day: true, reason: true, templateId: true },
    }),
  );
  const own = yield* read.query.repricedItems.findMany({
    where: { changeId, customerId, state: "planned" },
    with: {
      customer: ofPayer,
      service: ofTold,
      domain: named.domain,
    },
    orderBy: { firstOn: "asc", id: "asc" },
  });
  return { ...change, items: yield* asked(Effect.succeed(Array.isReadonlyArrayNonEmpty(own) ? own : undefined)) };
});
