/**
 * Stripe Tax, which computes the sales tax of each document for an address in the United States, whatever customers pay
 * through. Once that is paid, the same calculation is written down. Stripe forgets one after 90 days, and takes no tax that
 * somebody else has calculated: it calculates anew by then, which can be another tax than what was charged, and wsctl shows
 * staff both. What is given back is told as it was.
 */
import { Domain, Failure, Http, Money, TaxService } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Duration, Effect, Option, Record, Schema, String, Struct } from "effect";

import { addressOf, connect, listOf, once, RestrictedKey } from "./Client.ts";
import { fromStripe, toStripe } from "./Stripe.ts";

const { Amount } = Money;

const Made = Schema.Struct({ id: Schema.String.check(Schema.isPattern(/^tax(calc)?_\w+$/)) });

/** A line of a calculation, with the tax of the state, the city and everybody else together. */
const Calculated = Schema.Struct({ reference: Schema.String, amount_tax: Amount.Amount });

/** A line of what was written down. Its amount contains the tax if it is inclusive. */
const Written = Schema.Struct({
  ...Calculated.fields,
  id: Schema.String,
  tax_behavior: Schema.Literals(["exclusive", "inclusive"]),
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

const inUnits = ({ currency }: TaxService.Trade, amount: Money.Amount.Amount) => toStripe({ amount, currency });

/** An amount as the operator writes it. */
const inOwn = ({ code, decimals }: TaxService.Trade["currency"], units: Money.Amount.Amount) =>
  Money.toUnits(fromStripe(units, code), decimals);

export const taxes = TaxService.make({
  settings: Schema.Struct({ restrictedKey: RestrictedKey }),
  countries: [Domain.CountryCode.make("US")],
  open: ({ restrictedKey }) =>
    Effect.gen(function* () {
      const { verifying } = yield* Http.Http;
      const { get, post } = connect(verifying, restrictedKey);

      const calculate = Effect.fnUntraced(function* (
        trade: TaxService.Trade & { readonly sold: ReadonlyArray<TaxService.Priced> },
        {
          isExempt = false,
          isIncluded = false,
          name,
        }: { readonly isExempt?: boolean; readonly isIncluded?: boolean; readonly name?: string },
      ) {
        const { currency, on, sold, to } = trade;
        const day = yield* momentOf(on);
        const { id } = yield* post(
          Made,
          "/tax/calculations",
          {
            currency: String.toLowerCase(currency.code),
            tax_date: day,
            customer_details: {
              address: addressOf(to),
              address_source: "billing",
              taxability_override: isExempt ? "customer_exempt" : "none",
            },
            line_items: numbered(
              yield* Effect.forEach(sold, ({ amount, code, kind }) =>
                Effect.map(inUnits(trade, amount), (units) => ({
                  amount: units,
                  reference: kind,
                  tax_behavior: isIncluded ? "inclusive" : "exclusive",
                  // Without a code it is what the operator has chosen at Stripe.
                  ...(code !== "" && { tax_code: code ?? untaxed }),
                })),
              ),
            ),
          },
          name === undefined ? {} : once(`${name}/${day}/calculation`),
        );
        return id;
      });

      const enter = (number: string, calculation: string) =>
        post(
          Made,
          "/tax/transactions/create_from_calculation",
          { calculation, reference: number },
          once(`tax/${number}/${calculation}`),
        );

      const written = Effect.fnUntraced(function* (id: string, currency: TaxService.Sale["currency"]) {
        const { data } = yield* get(listOf(Written), `/tax/transactions/${id}/line_items`, { limit: 100 });
        const sum = Amount.sumAll(Array.map(data, Struct.get("amount_tax")));
        return { lines: data, tax: yield* inOwn(currency, Amount.max(sum, Amount.negate(sum))) };
      });

      return {
        trial: Effect.flatMap(get(State, "/tax/settings"), ({ status, status_details: { pending } }) =>
          status === "active"
            ? Effect.void
            : Failure.refused(
                `Stripe Tax is not set up yet. It lacks: ${Array.join(pending?.missing_fields ?? [], ", ")}.`,
              ),
        ),
        assess: Effect.fnUntraced(function* (question) {
          const { currency, isIncluded, sold } = question;
          const id = yield* calculate(question, { isIncluded });
          const { data } = yield* get(listOf(Calculated), `/tax/calculations/${id}/line_items`, { limit: 100 });
          const said = yield* Effect.forEach(sold, ({ kind }) =>
            Option.match(
              Array.findFirst(data, ({ reference }) => reference === kind),
              { onNone: () => Failure.undocumented, onSome: ({ amount_tax: tax }) => inOwn(currency, tax) },
            ),
          );
          return { reference: id, taxes: said };
        }),
        sold: Effect.fnUntraced(function* (sale) {
          const { assessed, currency, isExempt, number } = sale;
          const anew = Effect.flatMap(calculate(sale, { isExempt, name: `tax/${number}` }), (calculation) =>
            enter(number, calculation),
          );
          const { id } = yield* assessed === null
            ? anew
            : enter(number, assessed).pipe(Effect.catchIf(Failure.isRefusal, () => anew));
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
              const whole = line.tax_behavior === "inclusive" ? Amount.sum(amount, tax) : amount;
              return {
                original_line_item: line.id,
                reference: `${number}/${kind}`,
                amount: Amount.negate(yield* inUnits(note, whole)),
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
