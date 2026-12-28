/** What an order comes to: its lines, what is due for them, and what is paid again and again after that. */
import { Array, Option, pipe } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import * as Cycle from "#domain/Cycle";
import { type CartQuote, dueOf } from "#domain/Store";
import type { CountryCode } from "#domain/Text";

import { toCart } from "../../CartSheet.ts";
import { type Line, LineEntry, type Removable } from "./Lines.ts";
import { Entry } from "./Quoted.ts";
import type { StoreTexts } from "./Shelf.ts";

/** The taxes of a visitor with the country in which they are taken to be. The account of a customer says where they are. */
export const taxesIn = ({ format }: Wording, { taxIn }: StoreTexts, taxes: string, country: CountryCode | null) =>
  country === null ? taxes : taxIn(taxes, format.country(country));

/** What the taxes of an order are called, whether they are in its prices or come on top. */
export const taxName = (
  words: Wording,
  texts: StoreTexts,
  { taxedIn, taxInclusive }: Pick<CartQuote, "taxedIn" | "taxInclusive">,
  { name, rate }: CartQuote["taxes"][number],
): string => {
  // The name of one that nobody pays says why.
  const tax = rate === 0 ? name : texts.tax(name, words.format.rate(rate));
  return taxesIn(words, texts, taxInclusive ? texts.taxed(tax) : tax, taxedIn);
};

/** How often something is paid, such as "Monthly". Domains can be had for more years than anything else. */
const everyText = ({ format, messages }: Wording, { bill }: StoreTexts, months: number): string =>
  pipe(
    Array.findFirst(Cycle.Recurring.literals, (cycle) => Cycle.monthsOf(cycle) === months),
    Option.match({
      onNone: () => bill.years(format.count(months / 12)),
      onSome: (cycle) => messages.vocabulary.cycle[cycle],
    }),
  );

const laterText = (words: Wording, texts: StoreTexts, { from, months, until }: CartQuote["later"][number]): string => {
  const every = everyText(words, texts, months);
  if (from === null) return texts.bill.onceExpired(every);
  return until === null
    ? texts.bill.from(every, words.format.day(from))
    : texts.bill.during(every, words.format.span({ from, until }));
};

/** What is paid again and again, and what all of the first year comes to, where a page tells more about that. */
export const Later = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  { currency, later, year }: CartQuote,
  toYear: string | null = null,
) => {
  const money = (amount: Amount.Amount) => words.format.money({ amount, currency });
  return (
    Array.isReadonlyArrayNonEmpty(later) &&
    h.div.children(
      h.p.class("faint small").children(texts.bill.renewals),
      h.ul
        .class("brief")
        .children(
          ...Array.map(later, (each, index) => Entry(h, `${index}`, laterText(words, texts, each), money(each.amount))),
          toYear !== null &&
            h.li
              .key("year")
              .children(
                h.a.attr("href", toYear).children(texts.bill.year),
                h.span.class("number").children(money(year.total)),
              ),
        ),
    )
  );
};

/** What a promotion takes off, if it counts, what the taxes are, and what the credit of the account pays. */
export const Changes = <M>(h: Html.H<M>, words: Wording, texts: StoreTexts, quote: CartQuote) => {
  const { credit, currency, promotion, taxedIn, taxes, total } = quote;
  const money = (amount: Amount.Amount) => words.format.money({ amount, currency });
  return [
    promotion !== null &&
      promotion.refusal === null &&
      Entry(h, "promotion", promotion.code, money(Amount.negate(promotion.off)), [
        ...(Array.isReadonlyArrayNonEmpty(promotion.lowers) ? [words.format.list(promotion.lowers)] : []),
        ...(promotion.rate === null ? [] : [words.format.rate(promotion.rate)]),
      ]),
    ...Array.map(taxes, (tax, index) =>
      Entry(h, `tax ${index}`, taxName(words, texts, quote, tax), money(tax.amount)).class("faint"),
    ),
    Array.isReadonlyArrayEmpty(taxes) &&
      total > 0 &&
      Entry(h, "no taxes", taxesIn(words, texts, texts.noTaxes, taxedIn), money(Amount.zero)).class("faint"),
    credit > 0 && Entry(h, "credit", words.messages.document.fromCredit, money(Amount.negate(credit))),
  ] as const;
};

/** What the button says that orders, with what is paid for that at once. */
export const payLabel = (
  { format }: Wording,
  { checkout }: StoreTexts,
  quote: Pick<CartQuote, "credit" | "currency" | "total"> | null,
): string => {
  if (quote === null || quote.total === 0) return checkout.orderFree;
  const { credit, currency, total } = quote;
  const due = dueOf(quote);
  return due === 0
    ? checkout.payFromCredit(format.money({ amount: Amount.min(credit, total), currency }))
    : checkout.pay(format.money({ amount: due, currency }));
};

/** What there is to pay now. */
export const Due = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { bill }: StoreTexts,
  quote: Pick<CartQuote, "credit" | "currency" | "total"> | null,
  isWaiting: boolean,
) =>
  h.p
    .class("order-due")
    .attrs({ "aria-live": "polite", "aria-busy": isWaiting ? "true" : undefined })
    .children(
      h.span(bill.due),
      h.strong(quote === null ? "–" : format.money({ amount: dueOf(quote), currency: quote.currency })),
    );

export const OrderSum = <M, R extends Removable, C extends View.Children<M>, P extends View.Children<M>[number] = null>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  {
    isWaiting,
    lines,
    onRemove = null,
    place,
    quote,
    referral = null,
    isCart = false,
    toYear = null,
  }: {
    readonly lines: ReadonlyArray<Line<R>>;
    /** What asks where the customer is, as long as nothing else does. It decides the taxes, so it comes before them. */
    readonly place?: P;
    /** What takes one of them out, where the page can do that. */
    readonly onRemove?: ((removal: R) => M) | null;
    /** Nothing as long as nobody can say what it costs. */
    readonly quote: CartQuote | null;
    readonly isWaiting: boolean;
    /** Who has brought the customer, and what takes that back. */
    readonly referral?: { readonly code: string; readonly removed: M } | null | undefined;
    /** Whether it is all that is in the cart, where it can be changed. */
    readonly isCart?: boolean;
    /** Where the costs of the first year are told one by one. */
    readonly toYear?: string | null;
  },
  ...ways: C
) => {
  const { bill, cart } = texts;
  const { common } = words.messages;
  const brought = referral === null ? null : bill.referral(referral.code);
  return h.section
    .class("order-sum")
    .attr("aria-label", bill.title)
    .children(
      isCart
        ? h.div.class("row-apart").children(h.h2(bill.title), h.a.attrs(toCart).children(common.edit))
        : h.h2(bill.title),
      place,
      (quote !== null || Array.isReadonlyArrayNonEmpty(lines)) &&
        h.ul
          .class("brief")
          .children(
            ...Array.map(lines, (line) => LineEntry(h, words, texts, line, onRemove)),
            referral !== null &&
              brought !== null &&
              h.li
                .key("referral")
                .children(
                  h.span.class("written").children(brought),
                  Button(h, { label: common.takeOut, look: "text", onPress: referral.removed }).attr(
                    "aria-label",
                    cart.remove(brought),
                  ),
                ),
            ...(quote === null ? [] : Changes(h, words, texts, quote)),
          ),
      Due(h, words, texts, quote, isWaiting),
      quote !== null && Later(h, words, texts, quote, toYear),
      ...ways,
    );
};
