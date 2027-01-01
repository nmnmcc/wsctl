/** What a product has cost in the store in one currency, and from when to when. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Table } from "#components/Table";
import { Within } from "#components/Views";
import { Words } from "#components/Words";

import { queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ListProductPrices extends UiHttpApi.QueryService<ListProductPrices>()("staff/ListProductPrices", {
  ...queries,
  group: "catalog",
  endpoint: "productPrices",
}) {}

export const PriceHistory = Html.component({
  name: "PriceHistory",
  props: Schema.Struct({ route: StaffRoute.subset(["ProductPrices"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    spans: {
      query: ListProductPrices,
      args: ({
        props: {
          route: {
            params,
            search: { before, currency },
          },
        },
      }) => ({
        params,
        query: { ...(before === undefined ? {} : { before }), ...(currency === undefined ? {} : { currency }) },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { params, search } = h.props.route;
      const own = texts.catalog.products;
      const { before, ...shown } = search;
      const at = (next: typeof search) => StaffRoute.ProductPrices.href({ params, search: { ...shown, ...next } });
      const { currencies } = visit.site;
      return Part(
        h,
        { title: own.priceHistory.title },
        currencies.length > 1 &&
          Within(
            h,
            texts.catalog.options.pricesIn,
            Array.map(currencies, ({ code }, index) => ({
              label: code,
              isCurrent: search.currency === undefined ? index === 0 : code === search.currency,
              href: at({ currency: code }),
            })),
          ),
        Loaded(h, words, h.queries.spans, (spans) =>
          h.div.children(
            Table(h, words, {
              rows: spans.entries,
              key: ({ id }) => id,
              empty: { text: own.priceHistory.none, add: null },
              columns: [
                { name: own.cycle, cell: ({ cycle }) => messages.vocabulary.cycle[cycle] },
                { name: own.priceHistory.price, isNumber: true, cell: ({ price }) => format.money(price) },
                { name: own.priceHistory.since, cell: ({ since }) => format.instant(since) },
                {
                  name: own.priceHistory.until,
                  cell: ({ until }) => (until === null ? "–" : format.instant(until)),
                },
              ],
            }),
            Pager(h, before, spans, at, { about: own.priceHistory.title }),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide(ListProductPrices.layer));
