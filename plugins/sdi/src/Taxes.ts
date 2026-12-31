/**
 * How each line of a document is taxed in the words of FatturaPA: with one of the rates of Italy, or with none and the
 * reason (Natura). What the lines have in common is summed up by both.
 */
import { Domain, Failure, type InvoiceSystem, Money } from "@nmnmcc/wsctl/plugin";
import { Array, BigDecimal, Effect, Option, pipe, String } from "effect";

const { Amount, Rate } = Money;

export type Line = InvoiceSystem.Document["lines"][number];

/** The schemes of taxes (regime fiscale) that a company which sells services of the internet can be in. */
export const schemes = ["RF01", "RF02", "RF17", "RF18", "RF19"] as const;

/** Those in which no VAT is charged. */
const free: ReadonlyArray<string> = ["RF02", "RF19"];

/** What of the settings decides about the taxes. */
export interface Terms {
  readonly regime: (typeof schemes)[number];
  readonly isOneStop: boolean;
}

/** Under what a line is summed up. */
export interface Taxation {
  readonly rate: Money.Rate.Rate;
  /** Why there is no tax, by its code, and in words. */
  readonly nature: { readonly code: string; readonly norm: string } | null;
}

export interface Taxed {
  readonly line: Line;
  readonly taxation: Taxation;
  /** Without the taxes, in euros. */
  readonly net: Money.Amount.Amount;
}

/** The taxes of a document that are the same, summed up in euros. */
export interface Sum extends Taxation {
  readonly taxable: Money.Amount.Amount;
  readonly tax: Money.Amount.Amount;
}

export const italy = Domain.CountryCode.make("IT");

/** The rates of Italy, of which the last one is the usual one. */
const rates = Array.map([4000, 5000, 10_000, 22_000], (rate) => Rate.Rate.make(rate));
const usual = Rate.Rate.make(22_000);

/** What an amount of the document is in euros, by the rate that stands on it, to the cent. */
export const euros =
  ({ currency, exchange }: InvoiceSystem.Document) =>
  (amount: Money.Amount.Amount): Money.Amount.Amount => {
    const exact = BigDecimal.multiply(
      BigDecimal.make(BigInt(amount), currency.decimals),
      BigDecimal.fromNumberUnsafe(exchange.rate),
    );
    const cents = BigDecimal.scale(BigDecimal.round(exact, { scale: 2, mode: "half-from-zero" }), 2).value;
    return Amount.Amount.make(globalThis.Number(cents));
  };

/** What is owed to another state of the Union, and is declared there. */
export const isForeign = ({ nature }: Taxation): boolean => nature?.code === "N7";

const untaxed = (code: string, norm: string): Taxation => ({ rate: Rate.zero, nature: { code, norm } });

/** The rate of a line on which no tax was charged, as the lines with its rate come to nothing or less. */
const rateBeside = (lines: ReadonlyArray<Line>): Money.Rate.Rate =>
  pipe(
    lines,
    Array.filter(({ category }) => category === "S"),
    Array.flatMap(({ taxes }) => taxes),
    Array.head,
    Option.match({ onNone: () => usual, onSome: ({ rate }) => rate }),
  );

const taxationOf = (
  { category, description, taxes }: Line,
  { buyer, lines, reason }: InvoiceSystem.Document,
  { isOneStop, regime }: Terms,
) => {
  const isHere = buyer.address.country === italy;
  const isInUnion = !isHere && Array.contains(Domain.memberStates, buyer.address.country);
  const because = (words: string) => (reason === "" ? words : reason);
  const taxedWith: Readonly<Record<Line["category"], () => Effect.Effect<Taxation, Failure.ModuleError>>> = {
    S: () => {
      if (taxes.length > 1) {
        return Failure.refused(`“${description}” has more than one tax. In Italy a line has one rate of VAT.`);
      }
      if (isOneStop && isInUnion) {
        return Effect.succeed(untaxed("N7", "IVA assolta in altro Stato UE (regime OSS)"));
      }
      const rate = Option.match(Array.head(taxes), { onNone: () => rateBeside(lines), onSome: (tax) => tax.rate });
      return Array.contains(rates, rate)
        ? Effect.succeed({ rate, nature: null })
        : Failure.refused(
            `“${description}” is taxed with ${Rate.format(rate)} %, which is no rate of VAT in Italy.${
              isInUnion ? " If that VAT is declared through the one-stop shop, say so in the settings of SdI." : ""
            }`,
          );
    },
    Z: () =>
      Failure.refused(
        `“${description}” is taxed with 0 %, which Italy does not have. Make what it belongs to exempt or outside the scope of VAT.`,
      ),
    AE: () => Effect.succeed(untaxed(isHere ? "N6.9" : "N2.1", "Inversione contabile")),
    E: () => Effect.succeed(untaxed(Array.contains(free, regime) ? "N2.2" : "N4", because("Operazione esente"))),
    O: () =>
      Effect.succeed(
        isHere ? untaxed("N2.2", because("Operazione non soggetta")) : untaxed("N2.1", "Operazione non soggetta"),
      ),
  };
  return taxedWith[category]();
};

/** The lines of a document with what each is taxed with. */
export const taxed = (document: InvoiceSystem.Document, terms: Terms) =>
  Effect.forEach(document.lines, (line) =>
    Effect.map(taxationOf(line, document, terms), (taxation): Taxed => ({
      line,
      taxation,
      net: euros(document)(line.net),
    })),
  );

/** What the lines charge in taxes as it stands on the document, in euros. */
export const chargedBy = (document: InvoiceSystem.Document, lines: ReadonlyArray<Taxed>): Money.Amount.Amount =>
  euros(document)(Amount.sumAll(Array.flatMap(lines, ({ line }) => Array.map(line.taxes, ({ amount }) => amount))));

const cent = 1;

/**
 * The lines summed up. The tax is the one that stands on the document if SdI takes it, which allows it to be a cent away
 * from what the rate makes of the sum, and otherwise what the rate makes.
 */
export const summedUp = (document: InvoiceSystem.Document, lines: ReadonlyArray<Taxed>): ReadonlyArray<Sum> =>
  pipe(
    Array.dedupeWith(
      lines,
      (one, other) =>
        one.taxation.rate === other.taxation.rate && one.taxation.nature?.code === other.taxation.nature?.code,
    ),
    Array.map(({ taxation }) => {
      const those = Array.filter(
        lines,
        (one) => one.taxation.rate === taxation.rate && one.taxation.nature?.code === taxation.nature?.code,
      );
      const taxable = Amount.sumAll(Array.map(those, ({ net }) => net));
      const calculated = Rate.of(taxable, taxation.rate);
      const charged = chargedBy(document, those);
      return {
        ...taxation,
        taxable,
        tax: taxation.nature === null && Math.abs(charged - calculated) <= cent ? charged : calculated,
      };
    }),
  );

/** What is dutiable, and the sum above which it is, in cents. */
const dutiable: ReadonlyArray<string> = ["N2.1", "N2.2", "N4"];
const threshold = 77_47;

/** Whether a stamp duty (imposta di bollo) is owed, as for what is not taxed. */
export const isStamped = (sums: ReadonlyArray<Sum>): boolean =>
  Amount.sumAll(
    Array.map(
      Array.filter(sums, ({ nature }) => nature !== null && Array.contains(dutiable, nature.code)),
      ({ taxable }) => taxable,
    ),
  ) > threshold;

/** A rate with two decimals, such as `22.00`. */
export const percent = (rate: Money.Rate.Rate): string => Amount.format(Amount.Amount.make(Math.round(rate / 10)), 2);

/** What the VAT of another state is called in what stands beside a line, such as `22.00 %, 1.10 EUR`. */
export const foreignTaxOf = (document: InvoiceSystem.Document, { line }: Taxed): string =>
  pipe(
    line.taxes,
    Array.map(({ amount, rate }) => `${percent(rate)} %, ${Amount.format(euros(document)(amount), 2)} EUR`),
    Array.join("; "),
    String.slice(0, 60),
  );
