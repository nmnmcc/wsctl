/** What the store says of a product, alone and beside the others of its section. */
import { Array, Option, Record } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { CalledByHeading } from "#components/Called";
import { Icon } from "#components/Icon";
import { PictureBeside } from "#components/Pictures";
import { foreign } from "#components/Prose";
import { Status } from "#components/Show";
import type { Wording } from "#components/Words";
import type { Amount } from "#domain/Amount";
import type { Currency } from "#domain/Money";
import type { Offer, StoreExtra, StoreGroup, StoreProduct } from "#domain/Store";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { priceWithTerm } from "#localization/Priced";

import { CustomerRoute } from "../../routes.ts";

export type StoreTexts = CustomerTexts["store"];

/** What something on sale costs, and how often. */
export const priceOf = (words: Wording, currency: Currency, { cycle, price }: Pick<Offer, "cycle" | "price">): string =>
  priceWithTerm(words, { amount: price, currency }, cycle);

/** What something cost before it became cheaper, and by how much it did. */
export const Before = <M>(
  h: Html.H<M>,
  { format }: Wording,
  texts: StoreTexts,
  currency: Currency,
  before: Amount,
  price: Amount,
) =>
  h.span
    .class("before small")
    .children(
      h.s(format.money({ amount: before, currency })),
      " ",
      h.b(format.shareChange(before, price)),
      " ",
      h.span.class("faint").children(texts.lowestBefore),
    );

/** The words that set a product apart from the others of its section. */
export const Label = <M>(h: Html.H<M>, words: Wording, label: StoreProduct["label"]) =>
  label !== null && h.span.class("tag").attr("lang", foreign(words, label)).children(label.text);

/** How long it is to be paid for, and how long it lasts, where that has an end. */
export const Limits = <M>(
  h: Html.H<M>,
  { format }: Wording,
  texts: StoreTexts,
  { periods, termDays }: Pick<StoreGroup["products"][number], "periods" | "termDays">,
) => [
  periods !== null &&
    h.p
      .key("periods")
      .class("faint small")
      .children(texts.payments(format.count(periods))),
  termDays !== null &&
    h.p
      .key("term")
      .class("faint small")
      .children(texts.endsAfter(format.count(termDays))),
];

type Traits = StoreProduct["traits"];

/** A sign that is read out as a word. */
const Sign = <M>(h: Html.H<M>, drawn: View.Content<M>, said: string) =>
  h.span.class("sign").children(drawn, h.span.class("unseen").children(said));

const Lacking = <M>(h: Html.H<M>, { without }: StoreTexts) =>
  Sign(h, h.span.attr("aria-hidden", "true").children("–"), without);

/** How much something has of a trait, or whether it has it at all. */
const Had = <M>(h: Html.H<M>, words: Wording, texts: StoreTexts, had: Option.Option<Traits[number]["value"]>) =>
  Option.match(had, {
    onNone: () => Lacking(h, texts),
    onSome: (value) =>
      value === null
        ? Sign(h, Icon(h, "check"), texts.included)
        : h.span.attr("lang", foreign(words, value)).children(value.text),
  });

/**
 * The products of a section in columns, with a line for everything that they are compared by. What a narrow screen has
 * no room for beside each other can be moved there.
 */
export const Compared = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  {
    currency,
    cycle,
    extras,
    group,
  }: {
    readonly currency: Currency;
    /** How often one wants to pay. What cannot be paid for like that shows how it can. */
    readonly cycle: Offer["cycle"] | undefined;
    readonly extras: ReadonlyArray<StoreExtra>;
    readonly group: StoreGroup;
  },
) => {
  const { format, messages } = words;
  const { products, slug: section, traits } = group;
  const offerOf = <O extends Offer>(offers: ReadonlyArray<O> & { readonly 0: O }) =>
    Option.getOrElse(
      Array.findFirst(offers, (offer) => offer.cycle === cycle),
      () => offers[0],
    );
  const Line = <C extends View.Content<M>>(
    key: string,
    /** Nothing for a line that only has buttons. */
    name: { readonly text: string; readonly lang?: string | undefined } | null,
    cell: (product: StoreGroup["products"][number]) => C,
  ) =>
    h.tr
      .key(key)
      .children(
        name === null ? h.td() : h.th.attrs({ scope: "row", lang: name.lang }).children(name.text),
        ...Array.map(products, (product) => h.td.key(product.id).children(cell(product))),
      );
  return h.div.class("scroll").children(
    h.table
      .class("compared")
      .style({ "--products": `${products.length}` })
      .onMount(CalledByHeading())
      .children(
        h.thead(
          h.tr(
            h.td(),
            ...Array.map(products, ({ id, label, name, picture }) =>
              h.th
                .key(id)
                .attr("scope", "col")
                .children(
                  picture !== null && PictureBeside(h, picture),
                  h.span.attr("lang", foreign(words, name)).children(name.text),
                  Label(h, words, label),
                ),
            ),
          ),
        ),
        h.tbody(
          Array.some(products, ({ tagline }) => tagline !== null) &&
            Line("tagline", null, ({ tagline }) =>
              h.span.attr("lang", tagline === null ? undefined : foreign(words, tagline)).children(tagline?.text ?? ""),
            ),
          Line("price", { text: texts.domain.price }, ({ offers }) => {
            const { before, price, setupFee } = offerOf(offers);
            return h.div(
              h.div.class("compared-price").children(format.shortMoney({ amount: price, currency })),
              before !== null && Before(h, words, texts, currency, before, price),
              setupFee > 0 &&
                h.div.class("faint small").children(texts.setupFee(format.money({ amount: setupFee, currency }))),
            );
          }),
          Line("cycle", { text: texts.billed }, ({ offers, periods, termDays }) => {
            const { cycle: billed } = offerOf(offers);
            return h.div(
              billed === "free" && termDays !== null ? format.days(termDays) : messages.vocabulary.cycle[billed],
              ...Limits(h, words, texts, { periods, termDays: billed === "free" ? null : termDays }),
            );
          }),
          ...Array.map(traits, ({ id, name }) =>
            Line(id, { text: name.text, lang: foreign(words, name) }, ({ traits: own }) =>
              Had(h, words, texts, Record.get(own, id)),
            ),
          ),
          ...Array.map(extras, ({ id, name, offers, products: having, value }) =>
            Line(
              id,
              { text: value === null ? name.text : texts.trait(name.text, value.text), lang: foreign(words, name) },
              (product) =>
                Array.contains(having, product.id)
                  ? h.span(priceOf(words, currency, offerOf(offers)))
                  : Lacking(h, texts),
            ),
          ),
          Line("order", null, ({ id, isSoldOut, name, slug }) => {
            const href = CustomerRoute.Product.href({
              params: { group: section, product: slug },
              search: cycle === undefined ? {} : { cycle },
            });
            return isSoldOut
              ? h.a
                  .key(id)
                  .attr("href", href)
                  .children(Status(h, "quiet", texts.soldOut))
              : LinkButton(h, { label: texts.order, href }).attr("aria-label", texts.orderOne(name.text));
          }),
        ),
      ),
  );
};
