/** What is on sale, line by line, with what it costs by the month and by the year. */
import { Array, Option, pipe, Record, String, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { beginningOf, foreign } from "#components/Prose";
import { Part } from "#components/Record";
import { Status } from "#components/Show";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import type { Amount } from "#domain/Amount";
import { Cycle } from "#domain/Cycle";
import type { Currency } from "#domain/Money";
import type { ListedTaxes, Offer, ProductOffer, StoreExtra, StoreGroup, Storefront } from "#domain/Store";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { CustomerRoute } from "../../routes.ts";
import { taxesIn } from "./OrderSum.ts";
import { Before, Limits, type StoreTexts } from "./Shelf.ts";

export type Listed = StoreGroup["products"][number] & { readonly group: Pick<StoreGroup, "name" | "slug" | "traits"> };

/** Every product with the section that it stands in. */
export const listedIn = (groups: Storefront["groups"]): ReadonlyArray<Listed> =>
  Array.flatMap(groups, ({ name, products, slug, traits }) =>
    Array.map(products, (product) => ({ ...product, group: { name, slug, traits } })),
  );

/** Whether it is called like what somebody looks for. */
export const isNamed = ({ name }: Pick<Listed, "name">, wanted: string): boolean =>
  String.includes(String.toLowerCase(wanted))(String.toLowerCase(name.text));

/** The taxes on the prices above, and whether these contain them, or that there are none and why. */
export const TaxNote = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  { areIncluded, kinds, ...place }: ListedTaxes,
) => {
  const { format } = words;
  const named = (levels: ListedTaxes["kinds"][number]) =>
    format.list(Array.map(levels, ({ name, rate }) => (rate === null ? name : texts.tax(name, format.rate(rate)))));
  const charged = Array.map(
    kinds,
    Array.filter(({ rate }) => rate !== 0),
  );
  const reasons = Array.dedupe(Array.map(Array.flatten(kinds), Struct.get("name")));
  const taxes = Array.some(charged, Array.isReadonlyArrayNonEmpty)
    ? (areIncluded ? texts.taxed : texts.untaxed)(
        kinds.length === 1
          ? named(Array.flatten(charged))
          : texts.byProduct(format.either(Array.map(Array.filter(kinds, Array.isReadonlyArrayNonEmpty), named))),
      )
    : Array.isReadonlyArrayNonEmpty(reasons)
      ? format.list(reasons)
      : texts.noTaxes;
  return h.p.class("faint small").children(taxesIn(words, texts, taxes, place));
};

/** Only a product can have become cheaper, and not what comes with it. */
type Seen = Offer & Partial<ProductOffer>;

/** What stands on a line: what a month costs, or else what is paid as often as it is at the shortest, and what a year costs. */
const listedOf = (offers: ReadonlyArray<Seen>): ReadonlyArray<Seen> => {
  const monthly = Array.findFirst(offers, ({ cycle }) => cycle === "monthly");
  const shortest = Option.orElse(monthly, () => Array.head(offers));
  const yearly = Array.findFirst(offers, ({ cycle }) => cycle === "annually");
  return Array.dedupe(Array.getSomes([shortest, yearly]));
};

/** What costs nothing costs that every month. */
const termOf = ({ cycle }: Offer): Cycle => (cycle === "free" ? "monthly" : cycle);

/** A column for each term in which something on the list is paid, so that no price stands below another one than its own. */
const priceColumns = <M, Row extends { readonly offers: ReadonlyArray<Seen> }>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  currency: Currency,
  rows: ReadonlyArray<Row>,
) => {
  const money = (amount: Amount) => words.format.money({ amount, currency });
  const terms = Array.flatMap(rows, ({ offers }) => Array.map(listedOf(offers), termOf));
  return pipe(
    Cycle.literals,
    Array.filter((term) => Array.contains(terms, term)),
    Array.map((term) => ({
      name: words.messages.vocabulary.cycle[term],
      isNumber: true,
      // The term is told in a narrow window as well.
      isBeside: false,
      room: 7.5,
      cell: ({ offers }: Row) =>
        Option.getOrNull(
          Option.map(
            Array.findFirst(listedOf(offers), (offer) => termOf(offer) === term),
            ({ before = null, price, setupFee }) =>
              h.div.children(
                money(price),
                before !== null && h.div(Before(h, words, texts, currency, before, price)),
                // What is paid once besides.
                setupFee > 0 && h.div.class("faint small").children(texts.setupFee(money(setupFee))),
              ),
          ),
        ),
    })),
  );
};

/** What one has with a product in a few words: how much of the first things that its section compares, or what it is for. */
const inShort = (texts: StoreTexts, { description, group, traits }: Listed): string => {
  const had = Array.flatMap(group.traits, ({ id, name }) =>
    Option.toArray(
      Option.map(Record.get(traits, id), (value) => (value === null ? name.text : texts.trait(name.text, value.text))),
    ),
  );
  return Array.isReadonlyArrayNonEmpty(had) ? Array.join(Array.take(had, 3), " · ") : beginningOf(description.text);
};

export const PriceList = <M>(
  h: Html.H<M>,
  words: Wording,
  { home, store }: CustomerTexts,
  { currency, rows }: { readonly currency: Currency; readonly rows: Array.NonEmptyReadonlyArray<Listed> },
) => {
  const isOneSection = Array.every(rows, ({ group }) => group.slug === rows[0].group.slug);
  const to = ({ group, slug }: Listed) => CustomerRoute.Product.href({ params: { group: group.slug, product: slug } });
  return Rows(h, words, {
    rows,
    key: ({ id }) => id,
    columns: [
      {
        name: home.product,
        cell: (row) =>
          h.div.children(
            h.a.attrs({ href: to(row), lang: foreign(words, row.name) }).children(row.name.text),
            row.tagline !== null &&
              h.p.class("faint small").attr("lang", foreign(words, row.tagline)).children(row.tagline.text),
            // A price without an end is another one than that of something that is over after some days.
            ...Limits(h, words, store, row),
          ),
      },
      ...(isOneSection
        ? []
        : [
            {
              name: store.category,
              cell: ({ group }: Listed) =>
                // Its products stand side by side there, with what they have.
                h.a
                  .class("words")
                  .attrs({
                    href: CustomerRoute.ProductGroup.href({ params: { group: group.slug } }),
                    lang: foreign(words, group.name),
                  })
                  .children(group.name.text),
            },
          ]),
      // Words like "Arbeitsspeicher" in the one, and a fee for the setup below the price in the other.
      { name: store.specifications, cell: (row) => inShort(store, row), room: 8 },
      ...priceColumns(h, words, store, currency, rows),
      {
        name: null,
        room: 8,
        isShort: true,
        cell: (row) =>
          row.isSoldOut
            ? Status(h, "quiet", store.soldOut)
            : LinkButton(h, { label: store.order, href: to(row) }).attr("aria-label", store.orderOne(row.name.text)),
      },
    ],
  });
};

/** What some of the products can have for more money. */
export const ExtraList = <M>(
  h: Html.H<M>,
  words: Wording,
  { home, store }: CustomerTexts,
  {
    currency,
    products,
    rows,
  }: {
    readonly currency: Currency;
    readonly products: ReadonlyArray<Listed>;
    readonly rows: Array.NonEmptyReadonlyArray<StoreExtra>;
  },
) => {
  return Part(
    h,
    { title: store.addons },
    Rows(h, words, {
      rows,
      key: ({ id }) => id,
      columns: [
        {
          name: store.name,
          cell: ({ name, value }) =>
            h.span
              .attr("lang", foreign(words, name))
              .children(value === null ? name.text : store.trait(name.text, value.text)),
        },
        {
          name: home.product,
          cell: ({ products: having }) =>
            words.format.list(
              Array.flatMap(products, ({ id, name }) => (Array.contains(having, id) ? [name.text] : [])),
            ),
        },
        ...priceColumns(h, words, store, currency, rows),
      ],
    }),
  );
};
