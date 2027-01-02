/** The taxes of countries and their parts, as staff edit them, and which of them someone pays. */
import { Array, Option, Order, pipe, Predicate, Schema, String, Struct } from "effect";

import { addressIn, type Whereabouts } from "./Address.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { memberStates } from "./EuropeanUnion.ts";
import { TaxClassId, TaxRuleId } from "./Ids.ts";
import { dividedBetween, india } from "./IndianTax.ts";
import { ModuleName } from "./Modules.ts";
import { expects, fitting } from "./Problem.ts";
import { Rate, Share, zero } from "./Rate.ts";
import type { Settings } from "./Settings.ts";
import {
  areFree,
  type Contained,
  hasSameTaxes,
  isFree,
  type Level,
  type Levels,
  levelsOf,
  none,
  type Place,
  Policy,
  type Ruled,
} from "./Tax.ts";
import { type Confirmable, confirmed, owesItself, read, TaxIdCheck } from "./TaxId.ts";
import { CountryCode, Line } from "./Text.ts";
import { type Translated, TranslatedLine } from "./Translated.ts";

/** A place can have two taxes, such as one of the country and one of the province. */
export const TaxLevel = Schema.Literals([1, 2]);
export type TaxLevel = typeof TaxLevel.Type;

export const isInUnion = (country: string | null): boolean => Array.some(memberStates, (state) => state === country);

/** Whether a country is another member state of the European Union than that of a company, which can be outside of it. */
export const isOtherState = (home: string | null, country: string): boolean => country !== home && isInUnion(country);

/** A country whose usual rate is published. */
export const MemberState = CountryCode.check(Schema.makeFilter(isInUnion, expects("whole_member_state")));

/**
 * Where the rate of a rule comes from: somebody has entered it, or it is the one that a member state of the European
 * Union has published, and changes as soon as the state changes it. That can be another state than the one that the rule
 * is for, such as that of a small company that charges the taxes of its own country everywhere. The tax of India is
 * entered as a whole, and divided by the states of the seller and the buyer. Where each city has a rate of its own, as in
 * the United States, a service is asked what the tax on each document is. The rate of the rule counts where it does not
 * answer, and is an estimate in lists of prices.
 */
export const RateSource = Schema.TaggedUnion({
  Fixed: { rate: Share },
  Published: { country: MemberState },
  Divided: { rate: Share },
  Asked: { rate: Share },
});
export type RateSource = typeof RateSource.Type;

/**
 * Without a country or an area it is for any, and without a class for everything. On each level the most specific rule
 * counts: one for the class before those for any, and among them one for the area before one for the country.
 */
export const TaxRuleInput = Schema.Struct({
  level: TaxLevel,
  name: TranslatedLine,
  taxClassId: Schema.NullOr(TaxClassId),
  country: Schema.NullOr(CountryCode),
  /** The area of an address, by its code where its country has a list of them. */
  area: Schema.NullOr(Line),
  source: RateSource,
}).check(
  fitting("area", "area_with_country", ({ country, area }) => Predicate.isNull(area) || Predicate.isNotNull(country)),
  fitting("source", "whole_member_state", ({ area, source }) => source._tag !== "Published" || Predicate.isNull(area)),
  fitting(
    "source",
    "whole_india",
    ({ area, country, level, source }) =>
      source._tag !== "Divided" || (country === india && Predicate.isNull(area) && level === 1),
  ),
  fitting(
    "source",
    "asked_in_country",
    ({ country, level, source }) => source._tag !== "Asked" || (Predicate.isNotNull(country) && level === 1),
  ),
);
export type TaxRuleInput = typeof TaxRuleInput.Type;

export const TaxRuleView = Schema.Struct({
  ...TaxRuleInput.fields,
  id: TaxRuleId,
  /** The rate that it has now. */
  rate: Rate,
  /** How many accounts are where it applies. Those without an address are where the operator is. */
  customers: Schema.Int,
});
export type TaxRuleView = typeof TaxRuleView.Type;

/** A service that computes the sales tax at each address. */
export const TaxServiceView = Schema.Struct({
  name: ModuleName,
  /** The countries whose taxes it computes. */
  countries: Schema.Array(CountryCode),
});
export type TaxServiceView = typeof TaxServiceView.Type;

/** What rules for the European Union can be added, by the usual name of the tax. */
export const UnionProposal = Schema.Struct({
  name: TranslatedLine,
  /** The states that have none. */
  countries: Schema.Array(CountryCode),
  /** The parts of states in which the tax is not charged and that have none. */
  areas: Schema.Array(Schema.Struct({ country: CountryCode, area: Line })),
});

/** What private customers in the other member states are charged. */
export const UnionWay = Schema.Literals([
  /** The tax of their own state, at the rate that it has published. */
  "theirs",
  /** That of the state of the operator, at the rate that it has published, as of a company that sells little to the others. */
  "ours",
  /** Nothing, as they cannot order. Companies can as soon as their VAT number is confirmed, since they owe the tax themselves. */
  "none",
]);
export type UnionWay = typeof UnionWay.Type;

export const UnionRules = Schema.Struct({ name: UnionProposal.fields.name, way: UnionWay });
export type UnionRules = typeof UnionRules.Type;

/** What decides which taxes someone pays. */
export interface Taxed extends Confirmable {
  /** As long as it is not known, they count as someone in the country of the operator. */
  readonly address: Whereabouts | null;
  readonly taxExempt: boolean;
}

interface Region {
  readonly country: CountryCode | null;
  readonly area: string;
}

/** What of a rule decides what somebody pays. */
export interface TaxRule extends Pick<TaxRuleView, "area" | "country" | "level" | "name" | "rate" | "taxClassId"> {
  /** The member state whose published rate it has, and so whose tax it is. */
  readonly follows: CountryCode | null;
  /** Whether its rate is that of the tax of India as a whole. */
  readonly divided: boolean;
  /** Whether a service computes the tax at each address. */
  readonly asked: boolean;
}

/** A rule as staff see it, as what it does to the taxes that somebody pays. */
export const applied = ({
  source,
  ...rule
}: Pick<TaxRule, "area" | "country" | "level" | "name" | "rate" | "taxClassId"> & {
  readonly source: RateSource;
}): TaxRule => ({
  ...rule,
  follows: source._tag === "Published" ? source.country : null,
  divided: source._tag === "Divided",
  asked: source._tag === "Asked",
});

type Scope = Pick<TaxRule, "area" | "country" | "taxClassId">;

const isFor =
  ({ area, country }: Region, taxClassId: TaxClassId | null) =>
  (rule: Scope): boolean =>
    (Predicate.isNull(rule.taxClassId) || rule.taxClassId === taxClassId) &&
    (Predicate.isNull(rule.country) || rule.country === country) &&
    (Predicate.isNull(rule.area) || String.toLowerCase(rule.area) === String.toLowerCase(area));

/** Puts a rule for a class before all others, and then one for an area before one for its country and one for everywhere. */
const specificFirst = Order.combineAll([
  Order.mapInput(Order.Boolean, ({ taxClassId }: Scope) => Predicate.isNull(taxClassId)),
  Order.mapInput(Order.Boolean, ({ area }: Scope) => Predicate.isNull(area)),
  Order.mapInput(Order.Boolean, ({ country }: Scope) => Predicate.isNull(country)),
]);

/** The rule of a level that counts somewhere for something of a class, or of none. */
export const ruleAt = <A extends Pick<TaxRule, "level"> & Scope>(
  rules: ReadonlyArray<A>,
  region: Region,
  wanted: TaxLevel,
  taxClassId: TaxClassId | null = null,
): Option.Option<A> =>
  pipe(
    Array.filter(rules, (rule) => rule.level === wanted && isFor(region, taxClassId)(rule)),
    Array.sortBy(specificFirst),
    Array.head,
  );

/** The other member states in which private customers pay no tax, only because no rule is for them. */
export const unruledStates = (
  rules: ReadonlyArray<Pick<TaxRule, "level"> & Scope>,
  home: string | null,
): ReadonlyArray<CountryCode> =>
  Array.filter(
    memberStates,
    (country) => isOtherState(home, country) && Option.isNone(ruleAt(rules, { country, area: "" }, 1)),
  );

/** Whether a company in the European Union has still to say what private customers in the other states pay. */
export const isUnionOpen = (
  rules: Parameters<typeof unruledStates>[0],
  { companyAddress, sellsInUnion, taxes }: Pick<Settings, "companyAddress" | "sellsInUnion" | "taxes">,
): boolean =>
  taxes &&
  sellsInUnion &&
  companyAddress !== null &&
  isInUnion(companyAddress.country) &&
  Array.isReadonlyArrayNonEmpty(unruledStates(rules, companyAddress.country));

/**
 * How the operator charges taxes: the rules, and what is set for all of them.
 * `reverseCharge` is what the law wants an invoice to say if its buyer owes
 * the tax, and `served` are the countries whose taxes a service computes that
 * is in use.
 */
export const taxation = (
  all: ReadonlyArray<TaxRule>,
  {
    companyAddress,
    sellsInUnion,
    taxCompound: compound,
    taxes,
    taxInclusive,
    taxPerLine: perLine,
  }: Pick<Settings, "sellsInUnion" | "taxCompound" | "taxes" | "taxInclusive" | "taxPerLine"> & {
    /** Whose taxes prices contain, and whoever has no address pays. */
    readonly companyAddress: Whereabouts | null;
  },
  reverseCharge: Translated,
  served: ReadonlyArray<CountryCode>,
) => {
  const rules = taxes ? all : [];
  const home: Region = companyAddress ?? { country: null, area: "" };
  /** Whether a service computes the first tax somewhere on something of a class. */
  const isAskedFor = (region: Region, taxClassId: TaxClassId | null): boolean =>
    Array.some(served, (country) => country === region.country) &&
    Option.exists(ruleAt(rules, region, 1, taxClassId), Struct.get("asked"));
  const levelsAt = (region: Region, taxClassId: TaxClassId | null): Ruled => {
    const first = ruleAt(rules, region, 1, taxClassId);
    const second = ruleAt(rules, region, 2, taxClassId);
    const levelOf = Option.match({
      onNone: () => none,
      onSome: ({ name, rate }: TaxRule): Level => ({ name, rate }),
    });
    const levels: Levels = Option.match(Option.filter(first, Struct.get("divided")), {
      onNone: () => ({ tax1: levelOf(first), tax2: levelOf(second) }),
      onSome: ({ rate }) => dividedBetween(home.country === india ? home.area : null, region.area, rate),
    });
    return { ...levels, isAsked: isAskedFor(region, taxClassId) };
  };
  /** The classes that a rule names, and may be taxed otherwise. */
  const classes = Array.dedupe(Array.filter(Array.map(rules, Struct.get("taxClassId")), Predicate.isNotNull));
  /** Whether a service computes the tax on anything that is sold there. */
  const isAskedAt = (region: Region): boolean => Array.some([null, ...classes], (id) => isAskedFor(region, id));
  /** Where somebody buys, if a service has to be told of that. */
  const placeOf = (where: Whereabouts | null, isExempt: boolean): Place | null => {
    const address = addressIn(where);
    return address !== null && isAskedAt(address) ? { address, isExempt } : null;
  };
  /** The country whose tax is charged there. One that is without a rate is none. */
  const taxedAt = (region: Region): CountryCode | null =>
    pipe(
      Array.map([null, ...classes], (id) => ruleAt(rules, region, 1, id)),
      Array.getSomes,
      Array.findFirst(({ asked, rate }) => asked || rate > 0),
      Option.match({ onNone: () => null, onSome: ({ country, follows }) => follows ?? country ?? home.country }),
    );
  const at = (address: Whereabouts | null): Policy => {
    const region = address ?? home;
    const usual = levelsAt(region, null);
    const levels = {
      ...usual,
      classes: pipe(
        Array.map(classes, (id) => ({ id, ...levelsAt(region, id) })),
        Array.filter((others) => !hasSameTaxes(usual, others)),
      ),
      place: placeOf(address, false),
      taxedIn: taxedAt(region),
    };
    // Who pays nothing is charged net amounts, whatever the prices in the list contain.
    return { ...levels, compound, perLine, inclusive: taxInclusive && !isFree(levels), reverseCharge: false };
  };
  const exempt: Policy = {
    tax1: none,
    tax2: none,
    isAsked: false,
    classes: [],
    place: null,
    taxedIn: null,
    compound,
    perLine,
    inclusive: false,
    reverseCharge: false,
  };
  const reversed: Policy = { ...exempt, tax1: { name: reverseCharge, rate: zero }, reverseCharge: true };
  const atHome = at(companyAddress);
  const contained = taxInclusive ? atHome : null;
  const isAbroad = (country: CountryCode) => home.country !== null && country !== home.country;

  /**
   * Whether someone is a company in another country, and so owes the tax there. Everybody can read the numbers of others,
   * so one says something only of whoever is where it is from.
   */
  const isReversed = (who: Taxed): boolean => {
    const { address } = who;
    return (
      taxes &&
      address !== null &&
      isAbroad(address.country) &&
      owesItself(address.country) &&
      Option.exists(confirmed(who), ({ country }) => country === address.country)
    );
  };
  const policyFor = (who: Taxed): Policy =>
    isReversed(who)
      ? reversed
      : who.taxExempt
        ? // A service is told of what it takes no tax on as well.
          { ...exempt, place: placeOf(who.address, true) }
        : at(who.address);

  return {
    /** The taxes of a company in another country, once its number is confirmed. */
    ofCompanyAbroad: taxes ? reversed : exempt,
    /** The taxes that prices contain, if they do: those of the country of the operator, where the prices were made. */
    contained,
    /** The taxes someone pays. */
    policyFor,
    /**
     * The taxes that come on top of what the operator buys, which are those of its own place. A company abroad charges
     * none, and the operator owes them.
     */
    ofSupplier: ({ country, isTaxed }: { readonly country: CountryCode; readonly isTaxed: boolean }): Policy =>
      !isTaxed ? exempt : !isAbroad(country) ? { ...atHome, inclusive: false, place: null } : taxes ? reversed : exempt,
    /** Whether the operator sells to someone. Who owes the tax themselves and who pays none can buy from everywhere. */
    isServed: (who: Taxed): boolean =>
      sellsInUnion ||
      who.taxExempt ||
      isReversed(who) ||
      Predicate.isNull(who.address) ||
      !isOtherState(home.country, who.address.country),
    /** Whether a service computes any tax that someone pays. */
    isAsked: (who: Taxed): boolean => !who.taxExempt && !isReversed(who) && isAskedAt(who.address ?? home),
    /** Whether someone pays taxes only because nobody has confirmed their number yet. */
    awaits: (who: Taxed): boolean => {
      const number = read(who.taxId, who.address?.country ?? null);
      const confirmedTaxId = Option.getOrNull(Option.map(number, ({ text }) => text));
      return !isFree(policyFor(who)) && isReversed({ ...who, confirmedTaxId });
    },
    /** What comes off the prices of what someone pays no taxes on, though they contain some. */
    reliefFor: (policy: Policy): Contained | null => {
      if (contained === null) return null;
      const off = (id: TaxClassId | null): Levels =>
        areFree(levelsOf(policy, id))
          ? Struct.pick(levelsOf(contained, id), ["tax1", "tax2"])
          : { tax1: none, tax2: none };
      const relief = { ...off(null), classes: Array.map(classes, (id) => ({ id, ...off(id) })), compound };
      return isFree(relief) ? null : relief;
    },
  };
};
export type Taxation = ReturnType<typeof taxation>;

/** Which taxes a customer pays now, and what decides about them. */
export const TaxStanding = Schema.Struct({
  policy: Policy,
  /** What a tax authority has said last about the number that the customer has now, if one has. */
  last: Schema.NullOr(TaxIdCheck),
  /** The day on which it is asked again, if it is. */
  nextOn: Schema.NullOr(CalendarDate),
  /** The service that computes them for the exact address. Nothing if none does. */
  service: Schema.NullOr(ModuleName),
});
export type TaxStanding = typeof TaxStanding.Type;
