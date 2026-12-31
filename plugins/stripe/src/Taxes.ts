/**
 * Stripe Tax, which knows the sales tax of each address in the United States, whatever customers pay through. What it is
 * told of a sale it calculates itself, as it takes no tax that somebody else has calculated: that can be a cent more or
 * less than what was charged, and wsctl shows staff both. What is given back is told as it was.
 */
import { Domain, Failure, Http, Money, Setting, TaxService } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Duration, Effect, Option, Record, Schema, String, Struct } from "effect";

import { addressOf, connect, listOf, once } from "./Client.ts";
import { fromStripe, toStripe } from "./Stripe.ts";

const { Amount } = Money;

const Made = Schema.Struct({ id: Schema.String.check(Schema.isPattern(/^tax(calc)?_\w+$/)) });

/** A line of a calculation, with the tax of the state, the city and everybody else. */
const Calculated = Schema.Struct({
  amount: Amount.Amount,
  reference: Schema.String,
  tax_breakdown: Schema.NullOr(
    Schema.Array(
      Schema.Struct({
        taxable_amount: Amount.Amount,
        tax_rate_details: Schema.NullOr(Schema.Struct({ percentage_decimal: Schema.FiniteFromString })),
      }),
    ),
  ),
});

/** A line of what was written down. */
const Written = Schema.Struct({
  id: Schema.String,
  reference: Schema.String,
  amount_tax: Amount.Amount,
});

const State = Schema.Struct({
  status: Schema.String,
  status_details: Schema.Struct({
    pending: Schema.optionalKey(
      Schema.NullOr(Schema.Struct({ missing_fields: Schema.NullOr(Schema.Array(Schema.String)) })),
    ),
  }),
});

/** What nobody taxes, by the code that Stripe has for it. */
const untaxed = "txcd_00000000";

/** A price of which the rate is asked: high enough that a part of it that is not taxed shows. */
const price = Amount.Amount.make(1_000_00);

/** Stripe takes no day for the rates that is longer ago. */
const reach = Duration.days(30);

/** The moment that stands for a day, which is the same however often it is asked for. */
const momentOf = Effect.fnUntraced(function* (day: Domain.CalendarDate) {
  const earliest = DateTime.startOf(DateTime.subtractDuration(yield* DateTime.now, reach), "day");
  const noon = DateTime.add(DateTime.makeUnsafe(`${day}T00:00:00Z`), { hours: 12 });
  return Math.round(DateTime.toEpochMillis(DateTime.max(earliest, noon)) / 1000);
});

/** Several of the same, as Stripe reads them in a form. */
const numbered = <A>(items: ReadonlyArray<A>): Readonly<Record<string, A>> =>
  Record.fromEntries(Array.map(items, (item, at) => [`${at}`, item]));

/** What all of them take of a price together, in percent. Of some prices, some take only a part. */
const shareOf = ({ amount, tax_breakdown }: typeof Calculated.Type) =>
  Array.reduce(
    tax_breakdown ?? [],
    0,
    (percent, { tax_rate_details, taxable_amount }) =>
      percent + ((tax_rate_details?.percentage_decimal ?? 0) * taxable_amount) / amount,
  );

const inUnits = ({ currency }: TaxService.Sale, amount: Money.Amount.Amount) => toStripe({ amount, currency });

export const taxes = TaxService.make({
  settings: Schema.Struct({ secretKey: Setting.Secret }),
  countries: [Domain.CountryCode.make("US")],
  open: ({ secretKey }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const { get, post } = connect(verifying, secretKey);

      const calculate = Effect.fnUntraced(function* (
        { on, to }: TaxService.Trade,
        currency: Domain.CurrencyCode,
        lines: ReadonlyArray<{ readonly kind: string; readonly code: string | null; readonly amount: number }>,
        isExempt: boolean,
        name: string | null,
      ) {
        const day = yield* momentOf(on);
        const { id } = yield* post(
          Made,
          "/tax/calculations",
          {
            currency: String.toLowerCase(currency),
            tax_date: day,
            customer_details: {
              address: addressOf(to),
              address_source: "billing",
              taxability_override: isExempt ? "customer_exempt" : "none",
            },
            line_items: numbered(
              Array.map(lines, ({ amount, code, kind }) => ({
                amount,
                reference: kind,
                tax_behavior: "exclusive",
                // Without a code it is what the operator has chosen at Stripe.
                ...(code !== "" && { tax_code: code ?? untaxed }),
              })),
            ),
          },
          name === null ? {} : once(`${name}/${day}/calculation`),
        );
        return { id, day };
      });

      const written = Effect.fnUntraced(function* (id: string, currency: TaxService.Sale["currency"]) {
        const { data } = yield* get(listOf(Written), `/tax/transactions/${id}/line_items`, { limit: 100 });
        const sum = Amount.sumAll(Array.map(data, Struct.get("amount_tax")));
        const told = fromStripe(Amount.max(sum, Amount.negate(sum)), currency.code);
        return { lines: data, tax: yield* Money.toUnits(told, currency.decimals) };
      });

      return {
        trial: Effect.flatMap(get(State, "/tax/settings"), ({ status, status_details: { pending } }) =>
          status === "active"
            ? Effect.void
            : Failure.refused(
                `Stripe Tax is not set up yet. It lacks: ${Array.join(pending?.missing_fields ?? [], ", ")}.`,
              ),
        ),
        rates: Effect.fnUntraced(function* (trade, codes) {
          const lines = Array.map(codes, (code, at) => ({ kind: `${at}`, code, amount: price }));
          const { id } = yield* calculate(trade, Domain.CurrencyCode.make("USD"), lines, false, null);
          const { data } = yield* get(listOf(Calculated), `/tax/calculations/${id}/line_items`, {
            limit: 100,
            "expand[]": ["data.tax_breakdown"],
          });
          return yield* Effect.forEach(lines, ({ kind }) =>
            Option.match(
              Array.findFirst(data, ({ reference }) => reference === kind),
              { onNone: () => Failure.undocumented, onSome: (line) => TaxService.rateOf(shareOf(line)) },
            ),
          );
        }),
        sold: Effect.fnUntraced(function* (sale) {
          const { currency, isExempt, number } = sale;
          const lines = yield* Effect.forEach(sale.sold, ({ amount, code, kind }) =>
            Effect.map(inUnits(sale, amount), (units) => ({ kind, code, amount: units })),
          );
          const name = `tax/${number}`;
          const { day, id: calculation } = yield* calculate(sale, currency.code, lines, isExempt, name);
          const { id } = yield* post(
            Made,
            "/tax/transactions/create_from_calculation",
            { calculation, reference: number },
            once(`${name}/${day}`),
          );
          const { tax } = yield* written(id, currency);
          return { reference: id, tax };
        }),
        returned: Effect.fnUntraced(function* (note, { reference }) {
          const { currency, number } = note;
          const { lines } = yield* written(reference, currency);
          const items = yield* Effect.forEach(note.sold, ({ amount, kind, tax }) =>
            Effect.gen(function* () {
              const line = yield* Effect.fromOption(
                Array.findFirst(lines, (one) => one.reference === kind),
                () => new Failure.ModuleError({ reason: "Refused", detail: `Nothing of ${number} was in the sale.` }),
              );
              // Of a tax that Stripe has rounded down, no more can come back.
              const back = Amount.min(yield* inUnits(note, tax), line.amount_tax);
              return {
                original_line_item: line.id,
                reference: `${number}/${kind}`,
                amount: Amount.negate(yield* inUnits(note, amount)),
                amount_tax: Amount.negate(back),
              };
            }),
          );
          const { id } = yield* post(
            Made,
            "/tax/transactions/create_reversal",
            { mode: "partial", original_transaction: reference, reference: number, line_items: numbered(items) },
            once(`tax/${number}`),
          );
          const { tax } = yield* written(id, currency);
          return { reference: id, tax };
        }),
      };
    }),
});
