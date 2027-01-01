/** What came of something that brings orders, such as a promotion, as the pages of all such things tell it. */
import { Array } from "effect";
import type { AsyncResult } from "effect/reactivity";
import type { Component } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Columns } from "#components/Chart";
import type { Failure } from "#components/Failure";
import { Loaded } from "#components/Loaded";
import { Part, PartLink } from "#components/Record";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { Money } from "#domain/Money";
import type { StaffOrderEntry } from "#domain/Orders";
import type { PromotionUse } from "#domain/Promotions";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import type { Visit } from "../../Visit.ts";

/** What was sold, with an amount beside what it brought in. */
type Sold = Pick<PromotionUse["sold"][number], "cycle" | "extension" | "income" | "orders" | "product" | "years">;

/** How often something happened on each day, or in each month if it has gone on for long. */
export const Span = <M, Counted extends { readonly from: PromotionUse["span"]["parts"][number]["from"] }>(
  h: Html.H<M>,
  words: Wording,
  { parts, step }: { readonly parts: ReadonlyArray<Counted>; readonly step: PromotionUse["span"]["step"] },
  {
    byDay,
    byMonth,
    countOf,
    label,
  }: {
    readonly byDay: string;
    readonly byMonth: string;
    readonly label: string;
    readonly countOf: (part: Counted) => number;
  },
) =>
  Array.some(parts, (part) => countOf(part) > 0) &&
  Part(
    h,
    { title: step === "day" ? byDay : byMonth },
    Columns(
      h,
      words,
      label,
      Array.map(parts, (part) => ({
        label: step === "day" ? words.format.dayInShort(part.from) : words.format.monthInShort(part.from),
        value: countOf(part),
        written: words.format.number(countOf(part)),
      })),
    ),
  );

/** What was sold, product by product, and what that came to. */
export const SoldTable = <M, Row extends Sold>(
  h: Html.H<M>,
  words: Wording,
  { catalog, titles }: StaffTexts,
  { income, sold }: { readonly income: Money; readonly sold: ReadonlyArray<Row> },
  other: { readonly name: string; readonly all: Money; readonly of: (row: Row) => Money },
) => {
  const { format, messages } = words;
  return Table(h, words, {
    rows: sold,
    key: ({ cycle, extension, product, years }) =>
      `${product === null ? "" : words.translate(product)} ${extension ?? ""} ${cycle ?? ""} ${years ?? ""}`,
    empty: { text: messages.common.none, add: null },
    columns: [
      {
        name: titles.Product,
        cell: ({ extension, product }) =>
          product !== null ? words.translate(product) : extension === null ? "–" : format.host(extension),
      },
      {
        name: catalog.products.cycle,
        cell: ({ cycle, years }) =>
          cycle !== null
            ? messages.vocabulary.cycle[cycle]
            : years === null
              ? "–"
              : catalog.extensions.years(format.count(years)),
      },
      { name: titles.Orders, isNumber: true, cell: ({ orders }) => format.number(orders) },
      { name: other.name, isNumber: true, cell: (row) => format.money(other.of(row)) },
      { name: catalog.promotions.income, isNumber: true, cell: (row) => format.money(row.income) },
    ],
    sums: Array.isReadonlyArrayNonEmpty(sold)
      ? [
          { label: other.name, value: format.money(other.all), isTotal: false },
          { label: catalog.promotions.income, value: format.money(income), isTotal: true },
        ]
      : [],
  });
};

/** As many of its orders are shown. The list of orders has them all. */
export const latest = 5;

/** The orders that it brought last. */
export const LatestOrders = <M>(
  h: Html.H<M>,
  words: Wording,
  { catalog, sales, titles }: StaffTexts,
  visit: Component.Shared.Value<typeof Visit>,
  orders: AsyncResult.AsyncResult<{ readonly entries: ReadonlyArray<StaffOrderEntry> }, Failure>,
  search: Extract<StaffRoute, { readonly _tag: "Orders" }>["search"],
) =>
  Part(
    h,
    {
      title: titles.Orders,
      more: PartLink(h, words, {
        href: StaffRoute.Orders.href({ search }),
        label: words.messages.common.seeAll,
        of: titles.Orders,
      }),
    },
    Loaded(h, words, orders, ({ entries }) =>
      Table(h, words, {
        rows: entries,
        key: (order) => order.id,
        empty: { text: words.messages.common.none, add: null },
        columns: [
          {
            name: titles.Order,
            cell: (order) =>
              h.a.attr("href", StaffRoute.Order.href({ params: { id: order.id } })).children(order.number),
          },
          { name: titles.Customer, cell: ({ customer }) => CustomerLink(h, words, visit, customer) },
          { name: sales.orderedOn, cell: ({ placedOn }) => words.format.day(placedOn) },
          { name: catalog.charges.amount, isNumber: true, cell: ({ total }) => words.format.money(total) },
        ],
      }),
    ),
  );
