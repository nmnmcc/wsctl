/** The taxes of countries and their parts: what staff see and change of them. `Taxes.ts` applies them. */
import { count, eq, sql } from "drizzle-orm";
import { Array, Effect, HashMap, Number, Option, Predicate, Record } from "effect";

import type { Address } from "#domain/Address";
import type { OwnTaxes } from "#domain/CompanyStart";
import { Refused } from "#domain/Errors";
import { database, memberStates, untaxedAreas } from "#domain/EuropeanUnion";
import type { TaxRuleId } from "#domain/Ids";
import { type Rate, zero } from "#domain/Rate";
import { companyCountry } from "#domain/Settings";
import {
  isInUnion,
  type RateSource,
  ruleAt,
  type TaxRuleInput,
  type TaxRuleView,
  type UnionRules,
  type UnionWay,
} from "#domain/TaxRules";
import type { CountryCode } from "#domain/Text";
import type { Translated } from "#domain/Translated";
import { catalogs } from "#localization/Catalogs";

import { logged } from "./Catalog.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { customers, taxRules } from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { refused } from "./modules/ModuleError.ts";
import { StandardRates } from "./modules/StandardRates.ts";
import { asked, audit, first, inquiry, known, Office, office, operation } from "./Operation.ts";
import { verifyPlace } from "./Places.ts";
import * as Settings from "./Settings.ts";

type Kept = typeof taxRules.$inferSelect;

/** Where a rule has its rate from. */
const sourceOf = ({
  asked: isAsked,
  divided,
  follows,
  rate,
}: Pick<Kept, "asked" | "divided" | "follows" | "rate">): RateSource =>
  follows === null
    ? { _tag: divided ? "Divided" : isAsked ? "Asked" : "Fixed", rate }
    : { _tag: "Published", country: follows };

/** The same as it is kept, beside the rate. */
const keptOf = (source: RateSource) => ({
  asked: source._tag === "Asked",
  divided: source._tag === "Divided",
  follows: source._tag === "Published" ? source.country : null,
});

/** How many accounts are at each place. Those without an address count where the operator is. */
const residents = Database.use(({ read }) => {
  const country = sql<CountryCode | null>`${customers.address} ->> 'country'`;
  const area = sql<string | null>`${customers.address} ->> 'area'`;
  return read.select({ country, area, count: count() }).from(customers).groupBy(country, area);
});

/** All rules, those of a country together, with how many accounts each applies to. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* office;
  const [rules, regions] = yield* Effect.all(
    [read.query.taxRules.findMany({ orderBy: { country: "asc", area: "asc", level: "asc" } }), residents],
    { concurrency: "unbounded" },
  );
  const home = settings.companyAddress ?? { country: null, area: "" };
  return Array.map(rules, ({ asked: isAsked, divided, follows, ...rule }): TaxRuleView => ({
    ...rule,
    source: sourceOf({ asked: isAsked, divided, follows, rate: rule.rate }),
    customers: Number.sumAll(
      Array.map(regions, ({ area, count: accounts, country }) =>
        Option.exists(
          ruleAt(rules, country === null ? home : { country, area: area ?? "" }, rule.level, rule.taxClassId),
          ({ id }) => id === rule.id,
        )
          ? accounts
          : 0,
      ),
    ),
  }));
}).pipe(Effect.withSpan("TaxRules.list"));

/** The rates that the member states of the European Union have today. */
const published = Effect.gen(function* () {
  const { on } = yield* StandardRates;
  const { today } = yield* office;
  return yield* on(today).pipe(Modules.logged(database, "rates", today, Modules.nothing));
});

/** The rate that a state has published for today. */
const rateOf = Effect.fnUntraced(function* (country: CountryCode) {
  const found = HashMap.get(yield* published, country);
  return yield* Effect.mapError(Effect.fromOption(found), () => new Refused({ rule: "tax_rate_not_published" }));
});

/** A rule as it is kept, with its country checked with its area, as that of an address is. */
const placed = Effect.fnUntraced(function* ({ source, ...input }: TaxRuleInput) {
  const kept = { ...input, ...keptOf(source) };
  // A rule for everywhere has no area either.
  if (input.country === null) return { ...kept, country: null, area: null };
  const { area, country } = yield* verifyPlace({ country: input.country, area: input.area ?? "" });
  return { ...kept, country, area: input.area === null ? null : area };
});

const insert = Effect.fnUntraced(function* (input: TaxRuleInput, rate: Rate) {
  const writer = yield* Writer;
  const rule = yield* placed(input);
  const { id } = yield* known(
    first(
      writer
        .insert(taxRules)
        .values({ ...rule, rate })
        .returning({ id: taxRules.id }),
    ),
  );
  yield* logged("RecordSaved", "taxRule", input.name);
  return id;
});

/** Adds a rule. The rate of one that follows a state is asked for before. */
export const add = Effect.fn("TaxRules.add")(function* (input: TaxRuleInput) {
  const { source } = input;
  const rate = source._tag === "Published" ? yield* rateOf(source.country) : source.rate;
  return yield* operation(insert(input, rate));
});

export const edit = Effect.fn("TaxRules.edit")(function* (id: TaxRuleId, input: TaxRuleInput) {
  const { source } = input;
  const before = yield* inquiry(Database.use(({ read }) => asked(read.query.taxRules.findFirst({ where: { id } }))));
  const given =
    source._tag !== "Published"
      ? { rate: source.rate }
      : // The rate of a state that it follows already is left to the daily work.
        before.follows === source.country
        ? {}
        : { rate: yield* rateOf(source.country) };
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const rule = { ...(yield* placed(input)), ...given };
      yield* asked(first(writer.update(taxRules).set(rule).where(eq(taxRules.id, id)).returning({ id: taxRules.id })));
      yield* logged("RecordSaved", "taxRule", input.name);
    }),
  );
});

export const remove = Effect.fn("TaxRules.remove")(function* (id: TaxRuleId) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.delete(taxRules).where(eq(taxRules.id, id)).returning({ name: taxRules.name })),
  );
  yield* logged("RecordDeleted", "taxRule", name);
});

/** The first tax on everything that has no taxes of its own. */
const usual = { level: 1, taxClassId: { isNull: true } } as const;

/** What the European Union lacks: the states without a rule for their first tax, and the same for its untaxed areas. */
const missing = Database.use(({ read }) =>
  Effect.map(read.query.taxRules.findMany({ where: { ...usual, country: { isNotNull: true } } }), (rules) => ({
    countries: Array.filter(
      memberStates,
      (state) => !Array.some(rules, ({ area, country }) => country === state && Predicate.isNull(area)),
    ),
    areas: Array.filter(
      untaxedAreas,
      (place) => !Array.some(rules, ({ area, country }) => country === place.country && area === place.area),
    ),
  })),
);

/** What the tax is called that most countries have. */
const valueAddedTax = Record.map(catalogs, ({ document }) => document.valueAddedTax);

/** Adds a rule whose rate stays as it is until staff change it, as a part of an operation. */
export const addFixed = (rule: Omit<TaxRuleInput, "source">, rate: Rate) =>
  insert({ ...rule, source: { _tag: "Fixed", rate } }, rate);

/** Adds the value added tax of the country in which the operator is. */
export const addOwn = (country: CountryCode, rate: Rate) =>
  addFixed({ level: 1, taxClassId: null, name: valueAddedTax, country, area: null }, rate);

export const unionProposal = Effect.map(missing, (places) => ({ name: valueAddedTax, ...places })).pipe(
  Effect.withSpan("TaxRules.unionProposal"),
);

/** Adds a rule for every member state of the European Union that has none, and one for each part of them without taxes. */
const addMissing = Effect.fnUntraced(function* (
  name: Translated,
  /** The rate of a state and whom it follows, if anybody knows it. */
  rateIn: (country: CountryCode) => Option.Option<Pick<Kept, "follows" | "rate">>,
) {
  const writer = yield* Writer;
  const { areas, countries } = yield* missing;
  const states = yield* Effect.forEach(countries, (country) => verifyPlace({ country, area: "" }));
  const untaxed = yield* Effect.forEach(areas, (place) => verifyPlace(place));
  const rules = [
    ...Array.getSomes(
      Array.map(states, ({ country }) => Option.map(rateIn(country), (rate) => ({ ...rate, country, area: null }))),
    ),
    ...Array.map(untaxed, (place) => ({ ...place, rate: zero, follows: null })),
  ];
  if (!Array.isReadonlyArrayNonEmpty(rules)) return;
  yield* writer.insert(taxRules).values(Array.map(rules, (rule) => ({ ...rule, name, level: 1 as const })));
  yield* audit({ _tag: "UnionRulesAdded", rules: rules.length });
});

/**
 * Says what private customers in the other member states of the European Union pay: every state that has no rule gets one,
 * with its own rate or with that of the state of the operator, or they cannot order. Rules that are there stay as they are.
 */
export const addUnion = Effect.fn("TaxRules.addUnion")(function* ({ name, way }: UnionRules) {
  if (way === "none") return yield* Effect.asVoid(operation(Settings.save({ sellsInUnion: false })));
  const { settings } = yield* inquiry(office);
  const rates = yield* published;
  const home = way === "ours" ? Option.fromNullOr(companyCountry(settings)) : Option.none();
  if (way === "ours" && !Option.exists(home, (country) => HashMap.has(rates, country))) {
    return yield* new Refused({ rule: "tax_rate_not_published" });
  }
  return yield* operation(
    Effect.gen(function* () {
      yield* Settings.save({ sellsInUnion: true });
      yield* addMissing(name, (country) => {
        const follows = Option.getOrElse(home, () => country);
        return Option.map(HashMap.get(rates, follows), (rate) => ({ rate, follows }));
      });
    }),
  );
});

/** The rates that the member states have published for today, each with its state. */
export const publishedRates = Effect.gen(function* () {
  yield* beyond;
  return Array.map(HashMap.toEntries(yield* published), ([country, rate]) => ({ country, rate }));
}).pipe(Effect.withSpan("TaxRules.publishedRates"));

/** The first tax of whole countries, which is what most operators charge. */
const usualRules = Database.use(({ read }) => read.query.taxRules.findMany({ where: usual }));

/** The rules of the other states of the European Union. */
const elsewhere = (rules: ReadonlyArray<Kept>, home: string) =>
  Array.filter(
    rules,
    ({ area, country }) => area === null && country !== null && country !== home && isInUnion(country),
  );

/** What the operator charges at home, and what private customers in the other states pay, unless that is of several kinds. */
export const ownTaxes = Effect.gen(function* () {
  const { settings } = yield* Office;
  if (!settings.taxes) return null;
  const rules = yield* usualRules;
  const home = settings.companyAddress ?? { country: null, area: "" };
  const own = ruleAt(rules, home, 1);
  const rate = Option.match(own, { onNone: () => zero, onSome: (rule) => rule.rate });
  const others = home.country === null ? [] : elsewhere(rules, home.country);
  const inUnion = (): UnionWay | null => {
    if (!isInUnion(home.country)) return null;
    if (!settings.sellsInUnion) return "none";
    if (Array.every(others, (rule) => rule.rate === rate && rule.follows !== rule.country)) return "ours";
    return Array.every(others, ({ country, follows }) => follows === country) ? "theirs" : null;
  };
  return { rate, inclusive: settings.taxInclusive, elsewhere: inUnion() } satisfies OwnTaxes;
});

/** The published rates as far as somebody needs them. Whoever has one rate for all buyers can do without. */
export const ratesFor = ({ elsewhere: way }: OwnTaxes) =>
  way === "theirs" ? published : Effect.orElseSucceed(published, () => HashMap.empty<CountryCode, Rate>());

/**
 * Has the operator charge a rate at home, and in the other states of the European Union that of each or their own one. A
 * rate that is the published one follows it from then on.
 */
export const settle = Effect.fn("TaxRules.settle")(function* (
  home: Pick<Address, "area" | "country">,
  { elsewhere: way, rate }: OwnTaxes,
  rates: HashMap.HashMap<CountryCode, Rate>,
) {
  const writer = yield* Writer;
  const { country } = yield* verifyPlace({ country: home.country, area: "" });
  const rules = yield* usualRules;
  const change = Effect.fnUntraced(function* (rule: Kept, next: Pick<Kept, "follows" | "rate">) {
    if (rule.rate === next.rate && rule.follows === next.follows) return;
    yield* writer.update(taxRules).set(next).where(eq(taxRules.id, rule.id));
    yield* logged("RecordSaved", "taxRule", rule.name);
  });
  const isPublished = Option.exists(HashMap.get(rates, country), (one) => one === rate);
  const wanted = { rate, follows: isPublished ? country : null };
  const own = Option.getOrNull(ruleAt(rules, home, 1));
  const kept = own?.rate === rate ? { rate, follows: own.follows } : wanted;
  // The rule for everywhere is not only for those at home.
  yield* own === null || (own.country === null && own.rate !== rate)
    ? insert(
        {
          level: 1,
          taxClassId: null,
          name: valueAddedTax,
          country,
          area: null,
          source: wanted.follows === null ? { _tag: "Fixed", rate } : { _tag: "Published", country },
        },
        rate,
      )
    : change(own, kept);
  if (way === null || way === "none" || !isInUnion(country)) return;
  const rateIn = (state: CountryCode) =>
    way === "theirs"
      ? Option.map(HashMap.get(rates, state), (one) => ({ rate: one, follows: state }))
      : Option.some(kept);
  yield* Effect.forEach(
    elsewhere(rules, country),
    (rule) =>
      Option.match(Option.flatMap(Option.fromNullOr(rule.country), rateIn), {
        onNone: () => Effect.void,
        onSome: (next) => change(rule, next),
      }),
    { discard: true },
  );
  yield* addMissing(own?.name ?? valueAddedTax, rateIn);
});

/** The rules that follow the published rates. */
export const followers = Database.use(({ read }) =>
  read.query.taxRules.findMany({ where: { follows: { isNotNull: true } }, orderBy: { id: "asc" } }),
);

/**
 * Gives the rules that follow the published rates those of today, and answers how many these are. Nobody is asked if
 * there are none.
 */
export const follow = Effect.gen(function* () {
  const following = (yield* inquiry(followers)).length;
  if (following === 0) return 0;
  const rates = yield* published;
  const without = yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const all = yield* followers;
      const states = Array.dedupe(Array.getSomes(Array.map(all, ({ follows }) => Option.fromNullOr(follows))));
      const left = yield* Effect.forEach(states, (country) =>
        Option.match(HashMap.get(rates, country), {
          onNone: () => Effect.succeedSome(country),
          onSome: Effect.fnUntraced(function* (rate) {
            const late = Array.findFirst(all, (rule) => rule.follows === country && rule.rate !== rate);
            if (Option.isNone(late)) return Option.none();
            yield* writer.update(taxRules).set({ rate }).where(eq(taxRules.follows, country));
            yield* audit({ _tag: "TaxRateChanged", country, before: late.value.rate, rate });
            return Option.none();
          }),
        }),
      );
      return Array.getSomes(left);
    }),
  );
  yield* Effect.when(
    refused(`TEDB does not tell the usual rate of ${Array.join(without, ", ")}.`),
    Effect.succeed(without.length > 0),
  );
  return following;
}).pipe(Effect.withSpan("TaxRules.follow"));
