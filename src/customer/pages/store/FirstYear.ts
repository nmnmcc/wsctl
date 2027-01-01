/** What an order costs in its first twelve months: each thing by how often it is paid, and all payments by their days. */
import { Array, Equal, Option, pipe, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { CalledByHeading } from "#components/Called";
import { Part } from "#components/Record";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { Cycle } from "#domain/Cycle";
import { type Money, perhaps } from "#domain/Money";
import type { CartQuote } from "#domain/Store";

import { taxName } from "./OrderSum.ts";
import type { StoreTexts } from "./Shelf.ts";

/** An order as it costs when it is paid in one cycle. */
export interface Paid {
  readonly cycle: Cycle;
  readonly quote: CartQuote;
}

const amountOf = <A extends { readonly amount: Amount.Amount }>(
  found: Option.Option<A>,
): Option.Option<Amount.Amount> => Option.map(found, Struct.get("amount"));

/** The same for what a service is asked about each time that something is paid. */
const perhapsOf = ({ quote }: Paid, amount: Amount.Amount): Money =>
  perhaps(quote.year.isEstimate, { amount, currency: quote.currency });

export const FirstYear = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  /** The cycle that is chosen, and others to compare it with. */
  [chosen, ...others]: Array.NonEmptyReadonlyArray<Paid>,
) => {
  const { format, messages } = words;
  const { document, vocabulary } = messages;
  const { year: own } = texts;
  const { payments } = chosen.quote.year;
  const all = [chosen, ...others];
  const { currency } = chosen.quote;
  const money = (isEstimate: boolean, amount: Amount.Amount) => format.money(perhaps(isEstimate, { amount, currency }));
  const exactly = ({ quote }: Paid, amount: Amount.Amount): Money => ({ amount, currency: quote.currency });
  /** A line with what it comes to in each cycle. What cannot be had in one has nothing there. */
  const line = (
    key: string,
    name: string,
    amount: (paid: Paid) => Option.Option<Amount.Amount>,
    told: typeof exactly = exactly,
  ) =>
    h.tr.key(key).children(
      h.th.attr("scope", "row").children(name),
      ...Array.map(all, (paid) =>
        h.td
          .key(paid.cycle)
          .class("number")
          .children(
            Option.match(amount(paid), { onNone: () => "–", onSome: (known) => format.money(told(paid, known)) }),
          ),
      ),
    );
  return h.div.class("stack stack-l").children(
    Part(
      h,
      { title: own.span },
      h.div.class("scroll").children(
        h.table
          .class("list list-fixed")
          .onMount(CalledByHeading())
          .children(
            h.thead(
              h.tr(
                h.th.attr("scope", "col").children(own.item),
                ...Array.map(all, ({ cycle }) =>
                  h.th.key(cycle).attr("scope", "col").class("number").children(vocabulary.cycle[cycle]),
                ),
              ),
            ),
            h.tbody(
              ...Array.map(chosen.quote.year.items, ({ name }, index) =>
                line(`${index}`, name, ({ quote }) =>
                  amountOf(Array.findFirst(quote.year.items, (item) => item.name === name)),
                ),
              ),
              chosen.quote.year.off > 0 &&
                line("off", document.discount, ({ quote }) => Option.some(Amount.negate(quote.year.off))),
              ...Array.map(chosen.quote.year.taxes, (tax, index) =>
                line(
                  `tax ${index}`,
                  taxName(words, texts, chosen.quote, tax),
                  ({ quote }) =>
                    amountOf(
                      Array.findFirst(quote.year.taxes, (other) =>
                        Equal.equals([other.name, other.rate], [tax.name, tax.rate]),
                      ),
                    ),
                  perhapsOf,
                ),
              ),
            ),
            h.tfoot(
              line("total", document.total, ({ quote }) => Option.some(quote.year.total), perhapsOf).class("totals"),
            ),
          ),
      ),
    ),
    pipe(
      payments,
      Array.match({
        onEmpty: () => null,
        onNonEmpty: (rows) =>
          Part(
            h,
            { title: own.dates(vocabulary.cycle[chosen.cycle]) },
            Rows(h, words, {
              rows,
              key: ({ from }) => from,
              columns: [
                {
                  name: document.day,
                  cell: ({ count, from, until }) => (count === 1 ? format.day(from) : format.span({ from, until })),
                },
                { name: own.count, cell: ({ count }) => format.number(count), isNumber: true },
                { name: own.each, cell: ({ each, isEstimate }) => money(isEstimate, each), isNumber: true },
                {
                  name: document.amount,
                  cell: ({ count, each, isEstimate }) => money(isEstimate, Amount.times(each, count)),
                  isNumber: true,
                },
              ],
            }),
          ),
      }),
    ),
  );
};
