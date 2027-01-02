/** What an order comes to while staff write it. Only the server knows prices, so it is asked for each change. */
import { Array, Option, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { explain, type Failure } from "#components/Failure";
import { Part } from "#components/Record";
import { Renewals } from "#components/Renewals";
import { Wrong } from "#components/Submission";
import { type Wording, Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { CustomerId } from "#domain/Ids";
import { GatewayName } from "#domain/Modules";
import { perhaps } from "#domain/Money";
import { SoldCart } from "#domain/Selling";
import type { CartQuote } from "#domain/Store";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { sumsOf } from "#localization/Sums";

import { queries } from "../../Client.ts";

export class QuoteOrder extends UiHttpApi.QueryService<QuoteOrder>()("staff/QuoteOrder", {
  ...queries,
  group: "selling",
  endpoint: "quoteOrder",
}) {}

export const Quoted = Html.component({
  name: "Quoted",
  props: Schema.Struct({
    id: CustomerId,
    /** What is filled in, if anything is. */
    cart: Schema.NullOr(SoldCart),
    gateway: Schema.NullOr(GatewayName),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
  queries: {
    quote: {
      query: QuoteOrder,
      args: ({ props: { cart, gateway, id }, reads: { words } }) =>
        cart === null
          ? undefined
          : {
              params: { id },
              query: {
                language: words.language,
                ...(words.format.region === null ? {} : { region: words.format.region }),
                ...(gateway === null ? {} : { gateway }),
              },
              payload: cart,
            },
      debounce: "300 millis",
    },
  },
}).make({ init: () => null, update: ($) => $.model, parts: ({ queries: { quote } }) => quote });

interface Line {
  readonly name: string;
  /** What else there is to say of it, such as for which time it is. */
  readonly details: ReadonlyArray<string>;
  readonly amount: string;
  /** What is missing of it. */
  readonly lacks: string | null;
}

/** Each line of what has a price. The first line of a product says that its domain is missing. */
const linesOf = (
  { format }: Wording,
  { currency, domains, products }: CartQuote,
  isUnnamed: (product: number) => boolean,
  unnamed: string,
): ReadonlyArray<Line> =>
  Array.flatMap([...products, ...domains], ({ lines }, item) =>
    Array.map(lines, ({ amount, details, name }, index) => ({
      name,
      details,
      amount: format.money({ amount, currency }),
      lacks: index === 0 && isUnnamed(item) ? unnamed : null,
    })),
  );

/** What is to be paid of it, as a button says that. */
export const totalOf = (words: Wording, quote: CartQuote): string =>
  words.format.money(perhaps(quote.isEstimate, { amount: quote.total, currency: quote.currency }));

/** What the order comes to as far as it is filled in, and what is missing. */
export const OrderSum = <M>(
  h: Html.H<M>,
  words: Wording,
  { sales: { sell } }: StaffTexts,
  {
    isUnnamed,
    note,
    open,
    quoted,
  }: {
    /** Whether the product at this place of the order still needs a domain. */
    readonly isUnnamed: (product: number) => boolean;
    readonly note: string | null;
    /** The names of what has no price yet, as it is not filled in. */
    readonly open: ReadonlyArray<string>;
    /** Nothing as long as nothing is filled in. */
    readonly quoted: AsyncResult.AsyncResult<CartQuote, Failure> | null;
  },
) => {
  const quote = quoted !== null && AsyncResult.isSuccess(quoted) ? quoted.value : null;
  const [totals, parts] = Array.partition(quote === null ? [] : sumsOf(quote, words), (sum) =>
    sum.isTotal ? Result.succeed(sum) : Result.fail(sum),
  );
  const taken = (name: string, off: Amount.Amount, { currency }: CartQuote): Line => ({
    name,
    details: [],
    amount: words.format.money({ amount: Amount.negate(off), currency }),
    lacks: null,
  });
  const lines: ReadonlyArray<Line> = [
    ...(quote === null ? [] : linesOf(words, quote, isUnnamed, sell.missing.domain)),
    ...Array.map(open, (name) => ({ name, details: [], amount: "", lacks: sell.missing.rest })),
    ...(quote === null ? [] : Array.map(quote.bundles, ({ name, off }) => taken(name, off, quote))),
    ...(quote === null || quote.promotion === null
      ? []
      : [taken(words.messages.document.discount, quote.promotion.off, quote)]),
    ...(quote === null
      ? []
      : Array.map(quote.adjustments, ({ amount, reason }) => ({
          name: reason,
          details: [],
          amount: words.format.money({ amount, currency: quote.currency }),
          lacks: null,
        }))),
    ...Array.map(parts, ({ label, value }) => ({ name: label, details: [], amount: value, lacks: null })),
  ];
  const failure = quoted === null ? Option.none() : AsyncResult.error(quoted);
  return Part(
    h,
    { title: sell.sum },
    quoted === null && Array.isReadonlyArrayEmpty(open)
      ? h.p.class("faint").children(sell.incomplete)
      : h.ul
          .class("brief")
          .children(
            ...Array.map(lines, ({ amount, details, lacks, name }, index) =>
              h.li
                .key(`${index}`)
                .children(
                  h.div.children(
                    h.span.class("written").children(name),
                    ...Array.map(details, (detail) => h.p.key(detail).class("faint small").children(detail)),
                    lacks !== null && h.p.class("faint small").children(lacks),
                  ),
                  h.span.class("number").children(amount),
                ),
            ),
          ),
    Option.getOrNull(Option.map(failure, (why) => Wrong(h, explain(why, words)))),
    h.div
      .attrs({
        "aria-live": "polite",
        "aria-atomic": "true",
        "aria-busy": quoted?.waiting === true ? "true" : undefined,
      })
      .children(
        ...Array.map(totals, ({ label, value }) =>
          h.p.key(label).class("sum-total").children(h.span(label), h.strong.class("figure").children(value)),
        ),
      ),
    quote !== null && Renewals(h, words, quote),
    note !== null && h.p.class("faint").children(note),
  ).attr("aria-label", sell.sum);
};
