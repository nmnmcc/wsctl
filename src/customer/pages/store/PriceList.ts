/** What is on sale, line by line, with what it costs by the month and by the year. */
import { Array, Option, pipe, Record, String, Struct } from "effect";
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { beginningOf, foreign } from "#components/Prose";
import { Part } from "#components/Record";
import { Status } from "#components/Show";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import type { Currency } from "#domain/Money";
import type { ListedTaxes, Offer, StoreExtra, StoreGroup, Storefront } from "#domain/Store";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { CustomerRoute } from "../../routes.ts";
import { taxesIn } from "./OrderSum.ts";
import { Limits, priceOf, type StoreTexts } from "./Shelf.ts";

export type Listed = StoreGroup["products"][number] & { readonly group: Pick<StoreGroup, "name" | "slug" | "traits"> };

/** Every product with the section that it stands in. */
export const listedIn = (groups: Storefront["groups"]): ReadonlyArray<Listed> =>
  Array.flatMap(groups, ({ name, products, slug, traits }) =>
    Array.map(products, (product) => ({ ...product, group: { name, slug, traits } })),
  );

/** Whether it is called like what somebody looks for. */
export const isNamed = ({ name }: Listed, wanted: string): boolean =>
  String.includes(String.toLowerCase(wanted))(String.toLowerCase(name.text));

/** The taxes on the prices above, and whether these contain them, or that there are none and why. */
export const TaxNote = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  { areIncluded, country, levels }: ListedTaxes,
) => {
  const { format } = words;
  const charged = Array.filter(levels, ({ rate }) => rate > 0);
  const reasons = Array.map(levels, Struct.get("name"));
  const taxes = Array.isReadonlyArrayNonEmpty(charged)
    ? (areIncluded ? texts.taxed : texts.untaxed)(
        format.list(Array.map(charged, ({ name, rate }) => texts.tax(name, format.rate(rate)))),
      )
    : Array.isReadonlyArrayNonEmpty(reasons)
      ? format.list(reasons)
      : texts.noTaxes;
  return h.p.class("faint small").children(taxesIn(words, texts, taxes, country));
};

/** What stands in the first column: what a month costs, or else what is paid as often as it is at the shortest. */
const shortestOf = (offers: ReadonlyArray<Offer>) =>
  pipe(
    Array.findFirst(offers, ({ cycle }) => cycle === "monthly"),
    Option.orElse(() => Option.filter(Array.head(offers), ({ cycle }) => cycle !== "annually")),
  );

const yearlyOf = (offers: ReadonlyArray<Offer>) => Array.findFirst(offers, ({ cycle }) => cycle === "annually");

/** The cycles that the column says, or that need no word. */
const isSaid = ({ cycle }: Offer) => cycle === "monthly" || cycle === "annually" || cycle === "free";

/** A price, with what is paid once besides. */
const Costs = <M>(h: Html.H<M>, words: Wording, texts: StoreTexts, currency: Currency, offered: Option.Option<Offer>) =>
  Option.isSome(offered) &&
  h.div
    .class(!isSaid(offered.value) && "price-other")
    .children(
      isSaid(offered.value)
        ? words.format.money({ amount: offered.value.price, currency })
        : priceOf(words, texts, currency, offered.value),
      offered.value.setupFee > 0 &&
        h.div
          .class("faint small")
          .children(texts.setupFee(words.format.money({ amount: offered.value.setupFee, currency }))),
    );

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
  const { cycle } = words.messages.vocabulary;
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
            // A price without an end is another one than that of something that is over after some days.
            ...Limits(h, words, store, row),
          ),
      },
      {
        name: store.category,
        cell: ({ group }) => h.span.class("words").attr("lang", foreign(words, group.name)).children(group.name.text),
      },
      // Words like "Arbeitsspeicher" in the one, and a fee for the setup below the price in the other.
      { name: store.specifications, cell: (row) => inShort(store, row), room: 8 },
      {
        name: cycle.monthly,
        isNumber: true,
        room: 7.5,
        cell: ({ offers }) => Costs(h, words, store, currency, shortestOf(offers)),
      },
      {
        name: cycle.annually,
        isNumber: true,
        cell: ({ offers }) => Costs(h, words, store, currency, yearlyOf(offers)),
      },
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
  const { cycle } = words.messages.vocabulary;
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
        {
          name: cycle.monthly,
          isNumber: true,
          isBeside: true,
          cell: ({ offers }) => Costs(h, words, store, currency, shortestOf(offers)),
        },
        {
          name: cycle.annually,
          isNumber: true,
          cell: ({ offers }) => Costs(h, words, store, currency, yearlyOf(offers)),
        },
      ],
    }),
  );
};
