/** What can stand between the texts of a page of the operator, each as it is at the moment. */
import { Array, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { foreign } from "#components/Prose";
import { Words } from "#components/Words";
import { Slug } from "#domain/Text";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DomainsOnSale } from "../store/ExtensionPrices.ts";
import { listedIn, PriceList, TaxNote } from "../store/PriceList.ts";
import { ListExtensions, listLookOf, ShowSection } from "../store/Queries.ts";
import { Compared } from "../store/Shelf.ts";

/** What a section of the store sells, line by line or with everything that it is compared by. */
export const ProductsPart = Html.component({
  name: "ProductsPart",
  props: Schema.Struct({ group: Slug, isCompared: Schema.Boolean }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    section: {
      query: ShowSection,
      args: ({ props: { group }, reads: { visit } }) => ({ params: { slug: group }, query: listLookOf(visit.reading) }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { isCompared } = h.props;
      return Loaded(h, words, h.queries.section, ({ currency, extras, group, taxes }) => {
        const rows = listedIn([group]);
        return Array.isReadonlyArrayNonEmpty(rows)
          ? h.section
              .class("wide stack")
              .children(
                h.h2.attr("lang", foreign(words, group.name)).children(group.name.text),
                isCompared
                  ? Compared(h, words, texts.store, { currency, cycle: undefined, extras, group })
                  : PriceList(h, words, texts, { currency, rows }),
                TaxNote(h, words, texts.store, taxes),
              )
          : h.div.attr("hidden", "");
      });
    },
  })
  .pipe(Component.provide(ShowSection.layer));

/** The search for a domain, as long as any is sold. */
export const DomainsPart = Html.component({
  name: "DomainsPart",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    sold: { query: ListExtensions, args: ({ reads: { visit } }) => ({ query: listLookOf(visit.reading) }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      return Loaded(h, words, h.queries.sold, (sold) =>
        Array.isReadonlyArrayNonEmpty(sold.extensions)
          ? DomainsOnSale(h, words, texts, sold)
          : h.div.attr("hidden", ""),
      );
    },
  })
  .pipe(Component.provide(ListExtensions.layer));
