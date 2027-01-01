/**
 * The taxes of an invoice: up to two on each line, added to the prices or
 * contained in them, at rates that can differ by what is sold.
 */
import { Array, Equal, Option, pipe, Predicate, Record, Schema, Struct } from "effect";

import { Address } from "./Address.ts";
import * as Amount from "./Amount.ts";
import { TaxClassId } from "./Ids.ts";
import { Money } from "./Money.ts";
import * as Rate from "./Rate.ts";
import { languagesOf, type Translated, TranslatedNotes } from "./Translated.ts";

export const Level = Schema.Struct({
  /** In no language if there is no such tax. One of nothing at all has a name, such as the reason for it. */
  name: TranslatedNotes,
  rate: Rate.Rate,
});
export type Level = typeof Level.Type;

/** The first and the second tax on something. */
const Levels = Schema.Struct({ tax1: Level, tax2: Level });
export type Levels = typeof Levels.Type;

/** That there is no tax. */
export const none: Level = { name: {}, rate: Rate.zero };

/** Where something is sold, as a service for sales taxes is told of it. */
export const Place = Schema.Struct({
  address: Address,
  /** Whether nothing is charged there only because of who buys. */
  isExempt: Schema.Boolean,
});
export type Place = typeof Place.Type;

/** The taxes on everything, and on what is of a tax class that has others. */
export const Rates = Schema.Struct({
  ...Levels.fields,
  classes: Schema.Array(Schema.Struct({ id: TaxClassId, ...Levels.fields })),
  /** Is there if a service knows the rates of the address, which then is told of what was sold there. */
  place: Schema.NullOr(Place),
});
export type Rates = typeof Rates.Type;

export const Policy = Schema.Struct({
  ...Rates.fields,
  /** Whether the second tax is also charged on the first. */
  compound: Schema.Boolean,
  /** Whether prices contain the taxes. */
  inclusive: Schema.Boolean,
  /** Whether each tax is rounded for each line and then added up, and not once for the sum. */
  perLine: Schema.Boolean,
  /** Whether no tax is charged because the buyer, a company in another country, owes it there. */
  reverseCharge: Schema.Boolean,
});
export type Policy = typeof Policy.Type;

/** What is needed of a policy to tell how much of a price is taxes. */
export const Contained = Schema.Struct(Struct.pick(Policy.fields, ["classes", "compound", "tax1", "tax2"]));
export type Contained = typeof Contained.Type;

/** The taxes within the price of one thing. */
export const Within = Schema.Struct(Struct.omit(Contained.fields, ["classes"]));
export type Within = typeof Within.Type;

/** Whether something is taxed, and as what. */
export const Taxable = Schema.Struct({
  taxable: Schema.Boolean,
  /** The tax class whose taxes it has. Without one it is taxed as everything else. */
  taxClassId: Schema.NullOr(TaxClassId),
});
export type Taxable = typeof Taxable.Type;

/** The taxes on what is of a class. */
export const levelsOf = (rates: Pick<Rates, "classes" | keyof Levels>, taxClassId: string | null): Levels =>
  Option.getOrElse(
    Array.findFirst(rates.classes, ({ id }) => id === taxClassId),
    () => rates,
  );

export const within = (contained: Contained, taxClassId: TaxClassId | null): Within => ({
  ...levelsOf(contained, taxClassId),
  compound: contained.compound,
});

/** Whether these two take nothing. */
export const areFree = ({ tax1, tax2 }: Levels): boolean => tax1.rate === 0 && tax2.rate === 0;

/** Whether nothing is charged, whatever it is. */
export const isFree = (rates: Pick<Rates, "classes" | keyof Levels>): boolean =>
  areFree(rates) && Array.every(rates.classes, areFree);

export interface Line extends Taxable {
  readonly amount: Amount.Amount;
}

/** A tax as a document charges it, with the amount that it is charged on. Each has another name or rate, or is of the other level. */
export const Charge = Schema.Struct({
  /**
   * A tax is of the second level if it is charged beside another one on the same. All that is taxed is in one of the
   * first level, also what no tax takes anything of, which is there without a name.
   */
  level: Schema.Literals([1, 2]),
  ...Level.fields,
  base: Amount.Amount,
  amount: Amount.Amount,
});
export type Charge = typeof Charge.Type;

export const Totals = Schema.Struct({
  subtotal: Amount.Amount,
  charges: Schema.Array(Charge),
  total: Amount.Amount,
});
export type Totals = typeof Totals.Type;

const amountOf = (lines: ReadonlyArray<Pick<Line, "amount">>): Amount.Amount =>
  Amount.sumAll(Array.map(lines, ({ amount }) => amount));

/** All that is charged in taxes. */
export const taxesOf = ({ charges }: Pick<Totals, "charges">): Amount.Amount => amountOf(charges);

/** What is left of a price when the taxes within it are taken off. */
export const net = ({ compound, tax1, tax2 }: Within, gross: Amount.Amount): Amount.Amount =>
  compound ? Rate.net(Rate.net(gross, tax1.rate), tax2.rate) : Rate.net(gross, Rate.Rate.make(tax1.rate + tax2.rate));

/** The price that contains the taxes on what somebody wants to have left of it. */
export const gross = ({ compound, tax1, tax2 }: Within, left: Amount.Amount): Amount.Amount =>
  compound
    ? Rate.gross(Rate.gross(left, tax2.rate), tax1.rate)
    : Rate.gross(left, Rate.Rate.make(tax1.rate + tax2.rate));

type Ways = Pick<Policy, "compound" | "inclusive">;

/** Both taxes on an amount. */
const taxesOn = (
  { tax1: first, tax2: second }: Levels,
  { compound, inclusive }: Ways,
  taxable: Amount.Amount,
): readonly [tax1: Amount.Amount, tax2: Amount.Amount] => {
  const [rate1, rate2] = [first.rate, second.rate];
  if (!inclusive) {
    const tax1 = Rate.of(taxable, rate1);
    return [tax1, Rate.of(compound ? Amount.sum(taxable, tax1) : taxable, rate2)];
  }
  // The net amount is rounded once, and what is left is divided exactly, so
  // that the net amount and the taxes always add up to the price.
  const left = compound ? Rate.net(Rate.net(taxable, rate1), rate2) : Rate.net(taxable, Rate.Rate.make(rate1 + rate2));
  const weights = compound ? [rate1 * Rate.whole, rate2 * (Rate.whole + rate1)] : [rate1, rate2];
  const [tax1 = Amount.zero, tax2 = Amount.zero] = Amount.allocate(Amount.subtract(taxable, left), weights);
  return [tax1, tax2];
};

interface Named extends Level {
  readonly level: Charge["level"];
}

/** By what a charge is told from the others of its document. */
const nameOf = ({ level, name, rate }: Named): string =>
  Array.join(
    [`${level}`, `${rate}`, ...Array.flatMap(languagesOf(name), (language) => [language, name[language] ?? ""])],
    "\n",
  );

/** Whether there is anything to say of a tax. One of nothing stands there for its name. */
export const isSaid = ({ name, rate }: Level): boolean => rate > 0 || Array.isReadonlyArrayNonEmpty(Struct.keys(name));

/** The charges, those of one tax as one. */
const merged = (charges: ReadonlyArray<Charge>): ReadonlyArray<Charge> =>
  pipe(
    charges,
    Array.groupBy((charge) => nameOf(charge)),
    Record.values,
    Array.map((same) => ({
      ...same[0],
      base: Amount.sumAll(Array.map(same, ({ base }) => base)),
      amount: amountOf(same),
    })),
  );

/** Lines that are taxed alike, each with its place among all, and those taxes. */
interface Together {
  readonly levels: Levels;
  readonly lines: ReadonlyArray<{ readonly at: number; readonly amount: Amount.Amount }>;
}

/** The lines that are taxed, by the taxes on them. Classes with the same taxes are one, as if there were none. */
const alike = (policy: Rates, lines: ReadonlyArray<Line>): ReadonlyArray<Together> =>
  pipe(
    Array.map(lines, ({ amount, taxable, taxClassId }, at) => ({
      line: { at, amount },
      taxable,
      levels: levelsOf(policy, taxClassId),
    })),
    Array.filter(Struct.get("taxable")),
    Array.groupBy(({ levels: { tax1, tax2 } }) => `${nameOf({ level: 1, ...tax1 })}\n${nameOf({ level: 2, ...tax2 })}`),
    Record.values,
    Array.map((same) => ({ levels: same[0].levels, lines: Array.map(same, Struct.get("line")) })),
  );

/** What the two taxes on an amount come to, as a document charges them. */
export const charging = (
  { compound, tax1, tax2 }: Within,
  base: Amount.Amount,
  [amount1, amount2]: readonly [Amount.Amount, Amount.Amount],
): ReadonlyArray<Charge> => {
  const one = { ...tax1, base, amount: amount1 };
  const other = { ...tax2, base: compound ? Amount.sum(base, amount1) : base, amount: amount2 };
  const [first, second] = one.rate === 0 && other.rate > 0 ? [other, one] : [one, other];
  return [{ level: 1, ...first }, ...(isSaid(second) ? [{ level: 2 as const, ...second }] : [])];
};

/** The taxes on lines that are taxed alike. A sum that is not positive is not taxed. */
const chargesOn = (policy: Policy, { levels, lines }: Together): ReadonlyArray<Charge> => {
  const taxable = amountOf(lines);
  if (taxable <= 0) return [];
  const parts = policy.perLine ? Array.map(lines, Struct.get("amount")) : [taxable];
  const all = Array.map(parts, (part) => taxesOn(levels, policy, part));
  // Lines that nearly cancel each other out may leave less than nothing after rounding.
  const tax1 = Amount.max(Amount.zero, Amount.sumAll(Array.map(all, ([first]) => first)));
  const tax2 = Amount.max(Amount.zero, Amount.sumAll(Array.map(all, ([, second]) => second)));
  const base = policy.inclusive ? Amount.subtract(taxable, Amount.sum(tax1, tax2)) : taxable;
  return charging({ ...levels, compound: policy.compound }, base, [tax1, tax2]);
};

/** What lines come to, by the taxes on them. */
const totalsOf = ({ inclusive }: Ways, sum: Amount.Amount, charges: ReadonlyArray<Charge>): Totals => {
  const taxes = amountOf(charges);
  return inclusive
    ? { subtotal: Amount.subtract(sum, taxes), charges, total: sum }
    : { subtotal: sum, charges, total: Amount.sum(sum, taxes) };
};

/**
 * Taxes the sum of the lines that are taxed alike, and not each line, unless
 * the policy wants that: so the tax is the same however the lines are split,
 * and each tax is rounded once.
 */
export const compute = (policy: Policy, lines: ReadonlyArray<Line>): Totals =>
  totalsOf(
    policy,
    amountOf(lines),
    merged(Array.flatMap(alike(policy, lines), (together) => chargesOn(policy, together))),
  );

/** What of the taxes falls on each line, so that all of it is what `compute` says. */
export const byLine = (policy: Policy, lines: ReadonlyArray<Line>): ReadonlyArray<Amount.Amount> => {
  const shares = new Map(
    Array.flatMap(alike(policy, lines), (together) => {
      const parts = Array.map(together.lines, Struct.get("amount"));
      return Array.zip(
        Array.map(together.lines, Struct.get("at")),
        Amount.shares(amountOf(chargesOn(policy, together)), parts, Amount.sumAll(parts)),
      );
    }),
  );
  return Array.map(lines, (_, at) => shares.get(at) ?? Amount.zero);
};

/**
 * What falls on each line of the taxes that a document charges, all of them together. A credit note for an amount has rounded
 * them by itself.
 */
export const chargedByLine = (
  policy: Policy,
  lines: ReadonlyArray<Line>,
  { charges }: Pick<Totals, "charges">,
): ReadonlyArray<Amount.Amount> => {
  const usual = byLine(policy, lines);
  const isUsual = Amount.sumAll(usual) !== 0;
  const parts = isUsual ? usual : Array.map(lines, ({ amount, taxable }) => (taxable ? amount : Amount.zero));
  return Amount.shares(taxesOf({ charges }), parts, Amount.sumAll(parts));
};

/**
 * How much of each tax that a document charges falls on each line, in the order of the charges. All of them together are
 * what the document says.
 */
export const chargesByLine = (
  policy: Policy,
  lines: ReadonlyArray<Line>,
  { charges: all }: Pick<Totals, "charges">,
): ReadonlyArray<ReadonlyArray<Level & Pick<Charge, "amount">>> => {
  const parts = Array.map(all, ({ amount, level, name, rate }) => {
    const bearing = Array.map(lines, ({ taxClassId, taxable, ...line }) => {
      const { tax1, tax2 } = levelsOf(policy, taxClassId);
      return taxable && Equal.equals(level === 1 ? tax1 : tax2, { name, rate }) ? line.amount : null;
    });
    const known = Array.map(bearing, (part) => part ?? Amount.zero);
    const shares = Amount.shares(amount, known, Amount.sumAll(known));
    return Array.zipWith(bearing, shares, (part, share) => (part === null ? [] : [{ name, rate, amount: share }]));
  });
  return Array.map(lines, (_, at) => Array.flatMap(parts, (shares) => shares[at] ?? []));
};

/** What is to be paid for each line with its taxes, so that all of it is the total that `compute` says. */
export const dueByLine = (policy: Policy, lines: ReadonlyArray<Line>): ReadonlyArray<Amount.Amount> =>
  policy.inclusive
    ? Array.map(lines, Struct.get("amount"))
    : Array.zipWith(lines, byLine(policy, lines), ({ amount }, taxes) => Amount.sum(amount, taxes));

/** The rate of both taxes on each line together, if they are not the same on all lines that are taxed. */
export const ratesByLine = (policy: Policy, lines: ReadonlyArray<Taxable>): ReadonlyArray<Rate.Rate | null> => {
  const rates = Array.map(lines, ({ taxable, taxClassId }) => {
    const { compound, tax1, tax2 } = within(policy, taxClassId);
    return taxable
      ? Rate.Rate.make(tax1.rate + tax2.rate + (compound ? Rate.of(Amount.Amount.make(tax1.rate), tax2.rate) : 0))
      : null;
  });
  return Array.dedupe(Array.filter(rates, Predicate.isNotNull)).length > 1 ? rates : Array.map(rates, () => null);
};

/** The charges of two documents together. */
export const sum = (self: ReadonlyArray<Charge>, that: ReadonlyArray<Charge>): ReadonlyArray<Charge> =>
  merged([...self, ...that]);

/** What is left of the charges of a document without those of another. */
export const less = (self: ReadonlyArray<Charge>, that: ReadonlyArray<Charge>): ReadonlyArray<Charge> =>
  sum(
    self,
    Array.map(that, (charge) => ({
      ...charge,
      base: Amount.negate(charge.base),
      amount: Amount.negate(charge.amount),
    })),
  );

const isSame = (self: Charge, that: Charge): boolean => nameOf(self) === nameOf(that);

/** What each tax of a document was before it was corrected, and what it is since. */
export const changes = (was: ReadonlyArray<Charge>, now: ReadonlyArray<Charge>) =>
  Array.map(Array.dedupeWith([...was, ...now], isSame), (tax) => {
    const taken = (all: ReadonlyArray<Charge>) => amountOf(Array.filter(all, (charge) => isSame(charge, tax)));
    return { ...Struct.pick(tax, ["name", "rate"]), was: taken(was), now: taken(now) };
  });

/** A tax as a document shows it to its reader, with the amount that it is charged on. */
export const Charged = Schema.Struct({ ...Struct.omit(Charge.fields, ["level", "name"]), name: Schema.String });
export type Charged = typeof Charged.Type;

const amountIn = (all: ReadonlyArray<Charged>, part: "amount" | "base"): Amount.Amount =>
  Amount.sumAll(Array.map(all, Struct.get(part)));

/** Those that a reader takes for the same tax, as one. */
const alikeAsOne = (all: ReadonlyArray<Charged>): ReadonlyArray<Charged> =>
  pipe(
    all,
    Array.groupBy((tax) => `${tax.rate} ${tax.name}`),
    Record.values,
    Array.map((same) => ({ ...same[0], base: amountIn(same, "base"), amount: amountIn(same, "amount") })),
  );

/** The taxes of a document, one by one, with their names for the reader. */
export const charges = (
  { charges: all }: Pick<Totals, "charges">,
  translate: (name: Translated) => string,
): ReadonlyArray<Charged> =>
  alikeAsOne(
    Array.map(
      Array.filter(all, (charge) => charge.base > 0 && isSaid(charge)),
      ({ amount, base, name, rate }) => ({ name: translate(name), rate, base, amount }),
    ),
  );

/** The taxes that somebody pays, each once. */
export const taxesIn = (rates: Rates): ReadonlyArray<Level> =>
  pipe(
    [rates, ...rates.classes],
    Array.flatMap(({ tax1, tax2 }) => [tax1, tax2]),
    Array.filter(isSaid),
    Array.dedupeWith(Equal.equals),
  );

/** What of a sum is net, and which taxes are a part of it. */
export const Shares = Schema.Struct({
  subtotal: Amount.Amount,
  taxes: Schema.Array(Charged),
  /** Whether the prices contain the taxes. */
  taxInclusive: Schema.Boolean,
});
export type Shares = typeof Shares.Type;

/** What an invoice would come to. */
export const Invoiced = Schema.Struct({
  due: Money,
  /** The same less the taxes, if the prices contain them. */
  subtotal: Money,
  taxes: Shares.fields.taxes,
  taxInclusive: Shares.fields.taxInclusive,
});
export type Invoiced = typeof Invoiced.Type;

/** The same of several sums together. Null if some contain their taxes and others do not, as no reader could follow that. */
export const together = (all: Array.NonEmptyReadonlyArray<Shares>): Shares | null => {
  const [{ taxInclusive }] = all;
  if (Array.some(all, (other) => other.taxInclusive !== taxInclusive)) return null;
  const taxes = alikeAsOne(Array.flatten(Array.map(all, Struct.get("taxes"))));
  return { subtotal: Amount.sumAll(Array.map(all, Struct.get("subtotal"))), taxes, taxInclusive };
};
