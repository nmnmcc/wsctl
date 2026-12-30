/** Products and domains that are sold together at a price of their own. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Heading } from "#components/Editing";
import { Filter, FilterText } from "#components/Filter";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Several } from "#components/Several";
import { Empty } from "#components/Show";
import { Words } from "#components/Words";

import { queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { periodOf, PromotionState } from "./PromotionParts.ts";

class ListBundles extends UiHttpApi.QueryService<ListBundles>()("staff/ListBundles", {
  ...queries,
  group: "staffBundles",
  endpoint: "list",
}) {}

export const Bundles = Html.component({
  name: "Bundles",
  props: Schema.Struct({ route: StaffRoute.subset(["Bundles"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { bundles: { query: ListBundles, args: ({ props: { route } }) => ({ query: route.search }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { catalog, titles } = texts;
      const { format, messages } = words;
      const own = catalog.bundles;
      const { promotions } = catalog;
      const { before, ...search } = h.props.route.search;
      const add = { label: titles.NewBundle, href: StaffRoute.NewBundle.href() };
      return Page(h, {
        props: { title: titles.Bundles },
        view: (heading) =>
          h.section.class("stack").children(
            Heading(h, heading.title(h.h1), add),
            Filter(h, FilterText({ label: own.sought, name: "search", value: search.search })),
            Loaded(h, words, h.queries.bundles, (bundles) =>
              h.div.class("stack").children(
                Array.isReadonlyArrayEmpty(bundles.entries) && before === undefined && search.search === undefined
                  ? Empty(h, { text: texts.frame.none.bundles, add })
                  : Several(
                      h,
                      words,
                      { rows: bundles.entries, name: ({ name }) => words.translate(name), actions: false },
                      List(h, words, {
                        label: titles.Bundles,
                        rows: bundles.entries,
                        name: ({ name }) => words.translate(name),
                        title: ({ name }) => words.translate(name),
                        href: ({ id }) => StaffRoute.Bundle.href({ params: { id } }),
                        empty: messages.common.notFound,
                        first: { name: catalog.name },
                        columns: [
                          {
                            name: own.contents,
                            cell: (_, { parts }) =>
                              format.list(
                                Array.map(parts, (part) => (part === null ? titles.Domain : words.translate(part))),
                              ),
                          },
                          {
                            name: catalog.products.group,
                            cell: (_, { group }) => (group === null ? "–" : words.translate(group)),
                          },
                          { name: promotions.period, cell: (_, one) => periodOf(words, catalog, one) },
                          {
                            name: promotions.uses,
                            isNumber: true,
                            cell: (_, { maxUses, uses }) =>
                              maxUses === null
                                ? format.number(uses)
                                : promotions.usesOf(format.number(uses), format.number(maxUses)),
                          },
                          {
                            name: catalog.state,
                            isShort: true,
                            cell: (row, { standing }) => PromotionState(row, catalog, standing),
                          },
                        ],
                      }),
                    ),
                Pager(h, before, bundles, (more) => StaffRoute.Bundles.href({ search: { ...search, ...more } })),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListBundles.layer]));
