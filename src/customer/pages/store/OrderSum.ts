/** What an order comes to: its lines, what is due for them, and what is paid again and again after that. */
import { Array } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Renewals } from "#components/Renewals";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import { perhaps } from "#domain/Money";
import { type CartQuote, dueOf, type ListedTaxes, type Payable } from "#domain/Store";

import { toCart } from "../../CartSheet.ts";
import { type Line, LineEntry, type Removable } from "./Lines.ts";
import { Entry } from "./Quoted.ts";
import type { StoreTexts } from "./Shelf.ts";

/** The taxes of a visitor with the country in which they are taken to be. The account of a customer says where they are. */
export const taxesIn = (
  { format }: Wording,
  { byAddress, taxIn }: StoreTexts,
  taxes: string,
  { country, followAddress }: Pick<ListedTaxes, "country" | "followAddress">,
) => {
  const there = country === null ? taxes : taxIn(taxes, format.country(country));
  return followAddress ? byAddress(there) : there;
};

const placeOf = ({ taxedIn, taxesFollowAddress }: Pick<CartQuote, "taxedIn" | "taxesFollowAddress">) => ({
  country: taxedIn,
  followAddress: taxesFollowAddress,
});

/** What the taxes of an order are called, whether they are in its prices or come on top. */
export const taxName = (
  words: Wording,
  texts: StoreTexts,
  { taxInclusive, ...quote }: Pick<CartQuote, "taxedIn" | "taxesFollowAddress" | "taxInclusive">,
  { name, rate }: CartQuote["taxes"][number],
): string => {
  // The name of one that nobody pays says why, and a service says no rate.
  const tax = rate === 0 || rate === null ? name : texts.tax(name, words.format.rate(rate));
  return taxesIn(words, texts, taxInclusive ? texts.taxed(tax) : tax, placeOf(quote));
};

/** What a promotion and bundles take off, if they count, what else changes the sum, what the taxes are, and what the credit of the account pays. */
export const Changes = <M>(h: Html.H<M>, words: Wording, texts: StoreTexts, quote: CartQuote) => {
  const { adjustments, bundles, credit, currency, isEstimate, promotion, taxes, total } = quote;
  const money = (amount: Amount.Amount) => words.format.money({ amount, currency });
  return [
    ...Array.flatMap(bundles, ({ bundleId, name, off, set }) =>
      off === 0 ? [] : [Entry(h, `${bundleId} ${set}`, name, money(Amount.negate(off)))],
    ),
    promotion !== null &&
      promotion.refusal === null &&
      Entry(h, "promotion", promotion.code, money(Amount.negate(promotion.off)), [
        ...(Array.isReadonlyArrayNonEmpty(promotion.lowers) ? [words.format.list(promotion.lowers)] : []),
        ...(promotion.rate === null ? [] : [words.format.rate(promotion.rate)]),
      ]),
    ...Array.map(adjustments, ({ amount, reason }, index) => Entry(h, `adjustment ${index}`, reason, money(amount))),
    ...Array.map(taxes, (tax, index) =>
      Entry(
        h,
        `tax ${index}`,
        taxName(words, texts, quote, tax),
        words.format.money(perhaps(isEstimate, { amount: tax.amount, currency })),
      ).class("faint"),
    ),
    Array.isReadonlyArrayEmpty(taxes) &&
      total > 0 &&
      Entry(h, "no taxes", taxesIn(words, texts, texts.noTaxes, placeOf(quote)), money(Amount.zero)).class("faint"),
    credit > 0 && Entry(h, "credit", words.messages.document.fromCredit, money(Amount.negate(credit))),
  ] as const;
};

/** What the button says that orders, with what is paid for that at once. */
export const payLabel = ({ format }: Wording, { checkout }: StoreTexts, quote: Payable | null): string => {
  if (quote === null || quote.total === 0) return checkout.orderFree;
  const { credit, currency, total } = quote;
  const due = dueOf(quote);
  return due.amount === 0
    ? checkout.payFromCredit(format.money({ amount: Amount.min(credit, total), currency }))
    : checkout.pay(format.money(due));
};

/** What there is to pay now. */
export const Due = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { bill }: StoreTexts,
  quote: Payable | null,
  isWaiting: boolean,
) =>
  h.p
    .class("order-due")
    .attrs({ "aria-live": "polite", "aria-atomic": "true", "aria-busy": isWaiting ? "true" : undefined })
    .children(h.span(bill.due), h.strong(quote === null ? "–" : format.money(dueOf(quote))));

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
    awaits = null,
    toYear = null,
  }: {
    readonly lines: ReadonlyArray<Line<R>>;
    /** What asks where the customer is, as long as nothing else does. It decides the taxes, so it comes before them. */
    readonly place?: P;
    /** What takes one of them out, where the page can do that. */
    readonly onRemove?: ((removal: R) => M) | null;
    /** Nothing as long as nobody can say what it costs. */
    readonly quote: CartQuote | null;
    /** What has to be chosen before, if that is known. */
    readonly awaits?: string | null;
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
        ? h.div
            .class("row-apart")
            .children(
              h.h2(bill.title),
              h.a.attrs({ ...toCart, "aria-label": common.about(common.edit, bill.title) }).children(common.edit),
            )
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
      quote === null && awaits !== null && h.p.class("faint small").children(awaits),
      quote !== null &&
        Renewals(
          h,
          words,
          quote,
          toYear !== null &&
            h.li
              .key("year")
              .children(
                h.a.attr("href", toYear).children(bill.year),
                h.span
                  .class("number")
                  .children(
                    words.format.money(
                      perhaps(quote.year.isEstimate, { amount: quote.year.total, currency: quote.currency }),
                    ),
                  ),
              ),
        ),
      ...ways,
    );
};
