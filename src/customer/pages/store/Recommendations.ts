/** What goes well with some products, below each other. Where nothing is recommended, nothing is there. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Lines } from "#components/Lines";
import { beginningOf, foreign } from "#components/Prose";
import { Part } from "#components/Record";
import { Words } from "#components/Words";
import { mostOthers } from "#domain/Cart";
import { ProductId } from "#domain/Ids";

import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { TaxNote } from "./PriceList.ts";
import { listLookOf, ShowRecommended } from "./Queries.ts";
import { priceOf } from "./Shelf.ts";

export const Recommendations = Html.component({
  name: "Recommendations",
  props: Schema.Struct({
    /** Those that somebody looks at, orders, or has ordered. */
    products: Schema.Array(ProductId),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    recommended: {
      query: ShowRecommended,
      args: ({ props: { products }, reads: { visit } }) =>
        Array.isReadonlyArrayEmpty(products)
          ? undefined
          : { query: { ...listLookOf(visit.reading), products: Array.take(Array.dedupe(products), mostOthers) } },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { store } = texts;
      const known = Option.filter(AsyncResult.value(h.queries.recommended), ({ products }) =>
        Array.isReadonlyArrayNonEmpty(products),
      );
      return Option.match(known, {
        onNone: () => h.div.attr("hidden", ""),
        onSome: ({ currency, products, taxes }) =>
          Part(
            h,
            { title: store.recommended },
            Lines(
              h,
              null,
              Array.map(products, ({ description, group, id, name, offers, reason, slug, tagline }) => ({
                key: id,
                name: name.text,
                lang: foreign(words, name),
                about: (reason ?? tagline)?.text ?? beginningOf(description.text),
                href: CustomerRoute.Product.href({ params: { group, product: slug } }),
                end: priceOf(words, currency, offers[0]),
              })),
            ),
            TaxNote(h, words, store, taxes),
          ),
      });
    },
  })
  .pipe(Component.provide(ShowRecommended.layer));
