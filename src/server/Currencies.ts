/**
 * The currencies on offer, and amounts that the operator sets once for
 * everyone, such as a fee, in the currency of a customer.
 */
import { and, type Column, count, eq, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, Effect, HashMap, Number, Option, pipe, Predicate, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { Charge } from "#domain/Charge";
import { type Cost, inCurrency } from "#domain/Costs";
import {
  type CurrencyEdit,
  type CurrencyInput,
  type ExchangeView,
  mostRepriced,
  type PublishedRate,
} from "#domain/Currencies";
import { Refused } from "#domain/Errors";
import { UnitPrice } from "#domain/Metering";
import type { ModuleName } from "#domain/Modules";
import { convert, type Quoted } from "#domain/Money";
import { converting, inAnother, type OwnAmount, worth } from "#domain/OwnAmount";
import { PaidCycle } from "#domain/Prices";
import * as Rate from "#domain/Rate";
import type { CountryCode, CurrencyCode } from "#domain/Text";

import { remembering } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { bank, ExchangeRates, joinedBy, type Quote, type RateSource } from "./modules/ExchangeRates.ts";
import { asked, audit, first, inquiry, KeptSettings, known, Office, office, operation } from "./Operation.ts";
import * as OwnAmounts from "./OwnAmounts.ts";
import { currencies as localCurrencies, everyCurrency, expectCurrency } from "./Places.ts";
import * as PriceSpans from "./PriceSpans.ts";
import * as Settings from "./Settings.ts";

const { currencies, prices, tldFees, tldPrices, usagePrices } = tables;

/** The currency in which the operator thinks. */
export const standard = Database.use(({ read }) =>
  known(read.query.currencies.findFirst({ where: { isDefault: true } })),
);

/** What an amount in the default currency is in another one. */
export const local = (amount: OwnAmount, currency: Quoted) =>
  Effect.map(standard, (own) => worth(amount, own, currency));

/** What a fee or commission on an amount is. A fixed one is set in the operator's currency. */
export const charge = (self: Charge, amount: Amount.Amount, currency: Quoted) =>
  Charge.match(self, {
    Share: ({ rate }) => Effect.succeed(Rate.of(amount, rate)),
    Fixed: (fixed) => local(fixed.amount, currency),
  });

/** All currencies, the default one first. */
export const list = remembering<ReadonlyArray<typeof currencies.$inferSelect>>()(
  "list",
  Database.use(({ read }) => read.query.currencies.findMany({ orderBy: { isDefault: "desc", code: "asc" } })).pipe(
    Effect.orDie,
    Effect.withSpan("Currencies.list"),
  ),
);

type Currency = Effect.Success<typeof list>[number];

/** A currency that somebody names, if it is on offer. */
export const onOffer = Effect.fnUntraced(function* (code: CurrencyCode) {
  const found = Array.findFirst(yield* list, (each) => each.code === code);
  return Option.isNone(found)
    ? yield* new Refused({ rule: "currency_not_offered" })
    : Struct.pick(found.value, ["code", "decimals"]);
});

/**
 * The currency in which somebody sees prices: the one that they want, or else what is paid with in the country where they
 * are, if it is on offer, or else the default one. There is none before wsctl is set up.
 */
export const preferred = Effect.fn("Currencies.preferred")(function* (
  wanted: CurrencyCode | null | undefined,
  country: CountryCode | null = null,
) {
  const all = yield* list;
  const offered = (one: CurrencyCode | null | undefined) => Array.findFirst(all, ({ code }) => code === one);
  return pipe(
    offered(wanted),
    Option.orElse(() => offered(country === null ? null : localCurrencies[country])),
    Option.orElse(() => Array.head(all)),
  );
});

/** The same where something is on sale, which needs one. */
export const chosen = (wanted: CurrencyCode | null | undefined, country: CountryCode | null = null) =>
  known(Effect.map(preferred(wanted, country), Option.getOrUndefined));

/** Those beside the default one. */
export const others = Effect.map(
  list,
  Array.filter(({ isDefault }) => !isDefault),
);

/** What something from outside costs in one of the currencies. Nothing if it has no cost, or no rate for its currency. */
export const exchange =
  (all: ReadonlyArray<Currency>) =>
  (cost: Cost | null, to: Quoted): Amount.Amount | null =>
    Predicate.isNull(cost)
      ? null
      : Option.match(
          Array.findFirst(all, ({ code }) => code === cost.currency),
          { onNone: () => null, onSome: (from) => inCurrency(cost, from, to) },
        );

export const add = Effect.fn("Currencies.add")(function* (input: CurrencyInput) {
  const writer = yield* Writer;
  yield* expectCurrency(input.code);
  yield* writer.insert(currencies).values(input);
  yield* audit({ _tag: "RecordSaved", record: "currency", name: input.code });
});

export const edit = Effect.fn("Currencies.edit")(function* (code: CurrencyCode, { decimals, rate }: CurrencyEdit) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer
        .update(currencies)
        .set({ decimals, rate: sql`case when ${currencies.isDefault} then 1 else ${rate}::float8 end` })
        .where(eq(currencies.code, code))
        .returning({ code: currencies.code }),
    ),
  );
  yield* audit({ _tag: "RecordSaved", record: "currency", name: code });
});

/** Deletes a currency without customers and prices. */
export const remove = Effect.fn("Currencies.remove")(function* (code: CurrencyCode) {
  const writer = yield* Writer;
  yield* asked(first(writer.delete(currencies).where(eq(currencies.code, code)).returning({ code: currencies.code })));
  yield* audit({ _tag: "RecordDeleted", record: "currency", name: code });
});

/**
 * Makes another currency the one in which the operator thinks. The rates are
 * told in it from then on, and the fees that the operator has set are
 * converted, so that nobody is charged anything else than before.
 */
export const makeStandard = Effect.fn("Currencies.makeStandard")(function* (code: CurrencyCode) {
  const writer = yield* Writer;
  const all = yield* writer.select().from(currencies).orderBy(currencies.code).for("update");
  const find = (matches: (currency: (typeof all)[number]) => boolean) =>
    Effect.succeed(Option.getOrUndefined(Array.findFirst(all, matches)));
  const next = yield* asked(find((currency) => currency.code === code));
  const before = yield* known(find(({ isDefault }) => isDefault));
  if (next.isDefault) return;

  yield* writer.update(currencies).set({ isDefault: false }).where(eq(currencies.code, before.code));
  yield* writer
    .update(currencies)
    .set({ rate: sql`${currencies.rate} / ${next.rate}::float8`, isDefault: sql`${currencies.code} = ${code}` });

  const converted = (amount: Amount.Amount) => convert(amount, before, next);
  // Every step of a price by use has one in the default currency, from which all others are made.
  const byUse = yield* writer.select().from(usagePrices).where(eq(usagePrices.currency, before.code));
  if (Array.isReadonlyArrayNonEmpty(byUse)) {
    yield* writer
      .insert(usagePrices)
      .values(
        Array.map(byUse, (row) => ({
          ...row,
          currency: code,
          price: UnitPrice.make(converted(Amount.Amount.make(row.price))),
        })),
      )
      .onConflictDoNothing();
  }
  yield* Settings.restate((settings) =>
    Effect.orDie(Effect.fromOption(inAnother(KeptSettings)(settings, converting(before, next)))),
  );
  yield* OwnAmounts.convertAll(before, next);
  yield* audit({ _tag: "RecordSaved", record: "currency", name: code });
});

/** What an amount in the default currency becomes in another, rounded as `convert` rounds it. Nothing stays nothing. */
const following = (amount: Column, from: Quoted, to: Quoted) =>
  sql`round((${amount} * ${to.rate}::float8 * ${10 ** (to.decimals - from.decimals)}::float8)::numeric)::bigint`;

/** Whether a row is about the same as another one, whose parts may be absent. */
const same = (...pairs: ReadonlyArray<readonly [Column, Column]>) =>
  and(...Array.map(pairs, ([left, right]) => sql`${left} is not distinct from ${right}`));

/** Whether any amount of a row is not yet what it becomes. */
const differs = (from: Quoted, to: Quoted, ...pairs: ReadonlyArray<readonly [Column, Column]>) =>
  or(...Array.map(pairs, ([own, base]) => sql`${own} is distinct from ${following(base, from, to)}`));

/** Makes the prices in a currency from those in the default one, and answers how many changed. */
const follow = Effect.fnUntraced(function* (from: Quoted, to: Quoted) {
  const writer = yield* Writer;
  const product = alias(prices, "base");
  const domain = alias(tldPrices, "base");
  const fees = alias(tldFees, "base");
  const use = alias(usagePrices, "base");
  const changed = yield* Effect.all([
    writer
      .update(prices)
      .set({ price: following(product.price, from, to), setupFee: following(product.setupFee, from, to) })
      .from(product)
      .where(
        and(
          eq(prices.currency, to.code),
          eq(prices.isFixed, false),
          eq(product.currency, from.code),
          eq(product.cycle, prices.cycle),
          same([product.productId, prices.productId], [product.valueId, prices.valueId]),
          differs(from, to, [prices.price, product.price], [prices.setupFee, product.setupFee]),
        ),
      )
      .returning({ id: prices.id }),
    writer
      .update(tldPrices)
      .set({
        register: following(domain.register, from, to),
        transfer: following(domain.transfer, from, to),
        renew: following(domain.renew, from, to),
      })
      .from(domain)
      .where(
        and(
          eq(tldPrices.currency, to.code),
          eq(domain.currency, from.code),
          eq(domain.tld, tldPrices.tld),
          eq(domain.years, tldPrices.years),
          same([domain.groupId, tldPrices.groupId]),
          differs(
            from,
            to,
            [tldPrices.register, domain.register],
            [tldPrices.transfer, domain.transfer],
            [tldPrices.renew, domain.renew],
          ),
        ),
      )
      .returning({ id: tldPrices.id }),
    writer
      .update(tldFees)
      .set({
        idProtection: following(fees.idProtection, from, to),
        records: following(fees.records, from, to),
        forwards: following(fees.forwards, from, to),
        grace: following(fees.grace, from, to),
        redemption: following(fees.redemption, from, to),
      })
      .from(fees)
      .where(
        and(
          eq(tldFees.currency, to.code),
          eq(fees.currency, from.code),
          eq(fees.tld, tldFees.tld),
          same([fees.groupId, tldFees.groupId]),
          differs(
            from,
            to,
            [tldFees.idProtection, fees.idProtection],
            [tldFees.records, fees.records],
            [tldFees.forwards, fees.forwards],
            [tldFees.grace, fees.grace],
            [tldFees.redemption, fees.redemption],
          ),
        ),
      )
      .returning({ id: tldFees.id }),
    writer
      .update(usagePrices)
      .set({ price: following(use.price, from, to) })
      .from(use)
      .where(
        and(
          eq(usagePrices.currency, to.code),
          eq(use.currency, from.code),
          eq(use.productId, usagePrices.productId),
          eq(use.metric, usagePrices.metric),
          eq(use.fromQuantity, usagePrices.fromQuantity),
          differs(from, to, [usagePrices.price, use.price]),
        ),
      )
      .returning({ id: usagePrices.productId }),
  ]);
  return Number.sumAll(Array.map(changed, (rows) => rows.length));
});

/**
 * What the sources have published last for the currencies on offer. One is asked after the other as long as a currency has no
 * rate, first those that the operator has set up and then the central bank. If one does not answer, nothing is known, so
 * that no currency gets the rate of another source for a day.
 */
const published = Effect.gen(function* () {
  const { today } = yield* office;
  const { own, sources, wanted } = yield* inquiry(
    Effect.all({
      own: standard,
      sources: Modules.rateSources,
      wanted: Effect.map(list, Array.map(Struct.get("code"))),
    }),
  );
  const { latest } = yield* ExchangeRates;
  const all: ReadonlyArray<{ readonly name: ModuleName | null } & Pick<RateSource, "latest">> = [
    ...Array.map(sources, ({ name, source }) => ({ name, latest: source.latest })),
    { name: null, latest },
  ];
  return yield* Effect.reduce(
    all,
    () => HashMap.empty<CurrencyCode, Quote<ModuleName | null>>(),
    (found, { latest: asking, name }) =>
      Array.every(wanted, (code) => HashMap.has(found, code))
        ? Effect.succeed(found)
        : asking.pipe(
            Modules.logged(name ?? bank, "rates", today, Modules.nothing),
            Effect.map((answer) => joinedBy(name, answer, own.code)(found)),
          ),
  );
});

/**
 * Asks which rates were published last, and notes them beside the currencies. Nothing costs anything else by that.
 */
export const lookUp = Effect.gen(function* () {
  if (Array.isReadonlyArrayEmpty(yield* inquiry(others))) return;
  const rates = yield* published;
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* Effect.forEach(
        yield* writer.select({ code: currencies.code }).from(currencies).orderBy(currencies.code).for("update"),
        ({ code }) => {
          const { by, day, rate } = Option.getOrElse(HashMap.get(rates, code), () => ({
            by: null,
            day: null,
            rate: null,
          }));
          return writer
            .update(currencies)
            .set({ published: rate, publishedOn: day, publishedBy: by })
            .where(eq(currencies.code, code));
        },
        { discard: true },
      );
    }),
  );
}).pipe(Effect.withSpan("Currencies.lookUp"));

/** What one unit of the default currency is worth in another by what was published. Nothing if one of them has no rate. */
const asPublished =
  (own: Pick<Currency, "published">) =>
  (other: Pick<Currency, "published">): number | null =>
    Predicate.isNull(own.published) || Predicate.isNull(other.published) ? null : other.published / own.published;

/**
 * Takes the rates that were published last for the currencies that have one; the others keep theirs.
 * Prices that follow the rates are made anew, also if the rates are those of the last time, as they may have been changed
 * by hand since.
 */
export const takeRates = Effect.gen(function* () {
  const writer = yield* Writer;
  const { settings } = yield* Office;
  const all = yield* writer.select().from(currencies).orderBy(currencies.code).for("update");
  const own = yield* known(Effect.succeed(Option.getOrUndefined(Array.findFirst(all, Struct.get("isDefault")))));
  const { publishedOn: day } = own;
  if (Predicate.isNull(day)) return yield* new Refused({ rule: "currency_not_published" });
  const rateOf = asPublished(own);
  const taken = Array.filterMap(all, (currency) => {
    const rate = rateOf(currency);
    return currency.isDefault || Predicate.isNull(rate) ? Result.failVoid : Result.succeed({ before: currency, rate });
  });
  const changed = Array.filter(taken, ({ before, rate }) => rate !== before.rate);
  yield* Effect.forEach(
    changed,
    ({ before, rate }) => writer.update(currencies).set({ rate }).where(eq(currencies.code, before.code)),
    { discard: true },
  );
  const followed = settings.pricesFollowRates
    ? Number.sumAll(yield* Effect.forEach(taken, ({ before, rate }) => follow(own, { ...before, rate })))
    : 0;
  if (followed > 0) yield* PriceSpans.note();
  if (Array.isReadonlyArrayNonEmpty(changed) || followed > 0) {
    yield* audit({ _tag: "ExchangeRatesTaken", day, pricesFollowed: settings.pricesFollowRates });
  }
  return undefined;
}).pipe(Effect.withSpan("Currencies.takeRates"));

/** A rate as it was published, if there is one. */
const publishedAs = ({ by, day, rate }: { readonly [Key in keyof PublishedRate]: PublishedRate[Key] | null }) =>
  Predicate.isNull(rate) || Predicate.isNull(day) ? null : { rate, day, by };

/** The products whose shortest cycle would have another price by other rates of some currencies. */
const repriced = Effect.fnUntraced(function* (own: Currency, next: ReadonlyArray<Currency>) {
  if (Array.isReadonlyArrayEmpty(next)) return [];
  const { read } = yield* Database;
  const found = yield* read.query.products.findMany({
    where: { status: { ne: "retired" } },
    columns: { id: true, name: true },
    with: { prices: { columns: { currency: true, cycle: true, price: true, isFixed: true } } },
    orderBy: { position: "asc" },
  });
  return Array.flatMap(found, ({ id, name, prices: listed }) => {
    const priceIn = (cycle: PaidCycle, code: CurrencyCode) =>
      Array.findFirst(listed, (one) => one.cycle === cycle && one.currency === code);
    const shortest = Array.findFirst(PaidCycle.literals, (cycle) =>
      Option.map(priceIn(cycle, own.code), ({ price }) => ({ cycle, price })),
    );
    return Array.flatMap(Array.fromOption(shortest), ({ cycle, price }) => {
      const changes = Array.flatMap(next, (currency) =>
        Array.flatMap(Array.fromOption(priceIn(cycle, currency.code)), (now) => {
          const then = convert(price, own, currency);
          const { code, decimals } = currency;
          return now.isFixed || then === now.price
            ? []
            : [
                {
                  now: { amount: now.price, currency: { code, decimals } },
                  next: { amount: then, currency: { code, decimals } },
                },
              ];
        }),
      );
      return Array.isReadonlyArrayEmpty(changes) ? [] : [{ productId: id, name, cycle, changes }];
    });
  });
});

/** The currencies with the rates that were published for them, and what would cost something else by these. */
export const exchangeView = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { customers } = tables;
  const all = yield* list;
  const own = yield* standard;
  const rateOf = asPublished(own);
  const paying = yield* read
    .select({ currency: customers.currency, count: count() })
    .from(customers)
    .groupBy(customers.currency);
  const next = Array.filterMap(all, (currency) => {
    const rate = rateOf(currency);
    return currency.isDefault || Predicate.isNull(rate) ? Result.failVoid : Result.succeed({ ...currency, rate });
  });
  const changing = settings.pricesFollowRates ? yield* repriced(own, next) : [];
  return {
    currencies: Array.map(
      all,
      ({ code, decimals, isDefault, publishedBy: by, publishedOn: day, rate, ...currency }) => ({
        code,
        decimals,
        isDefault,
        rate,
        customers: Option.match(
          Array.findFirst(paying, (one) => one.currency === code),
          { onNone: () => 0, onSome: Struct.get("count") },
        ),
        published: isDefault ? null : publishedAs({ rate: rateOf(currency), day, by }),
      }),
    ),
    others: Array.difference(everyCurrency, Array.map(all, Struct.get("code"))),
    prices: Array.take(changing, mostRepriced),
    repriced: changing.length,
  } satisfies ExchangeView;
}).pipe(Effect.withSpan("Currencies.exchangeView"));
