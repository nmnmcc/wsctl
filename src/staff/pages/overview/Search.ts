/** All that was found: records of every kind, with what fits best first, and pages of the staff. */
import { Array, Number, Schema, String, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterText } from "#components/Filter";
import { Lines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import { Day } from "#components/Show";
import { Table } from "#components/Table";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { isEnough, mostOfKind } from "#domain/Search";

import { queries } from "../../Client.ts";
import { amountOf, HitBadge, kindNames, nounOfHit, shown } from "../../Hits.ts";
import { HolderLink } from "../../Links.ts";
import { countOf, Pager } from "../../Pager.ts";
import { pagesFound, pluginsFor, pluginsIn } from "../../PagesFound.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListPlugins } from "../setup/Parts.ts";

class ListFound extends UiHttpApi.QueryService<ListFound>()("staff/ListFound", {
  ...queries,
  group: "overview",
  endpoint: "searchList",
}) {}

export const Search = Html.component({
  name: "Search",
  props: Schema.Struct({ route: StaffRoute.subset(["Search"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    found: {
      query: ListFound,
      args: ({ props: { route } }) => {
        const { kind, q = "", ...part } = route.search;
        // How many there are of each kind is asked for the pages, too.
        return isEnough(q)
          ? { query: { q, ...part, ...(kind === undefined || kind === "Page" ? {} : { kind }) } }
          : undefined;
      },
    },
    plugins: {
      query: ListPlugins,
      args: ({ props: { route }, reads: { visit } }) => pluginsFor(visit, route.search.q ?? ""),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { before, kind, q = "" } = h.props.route.search;
      const own = texts.search;
      const [plurals, nouns, show] = [kindNames(texts), nounOfHit(texts), shown(words)];
      const at = (part: Omit<typeof h.props.route.search, "q">) => StaffRoute.Search.href({ search: { q, ...part } });
      // Beyond that nobody has counted.
      const counted = (count: number) =>
        count < mostOfKind ? format.number(count) : own.atLeast(format.number(count));
      const pages = pagesFound({ texts, words, visit, plugins: pluginsIn(h.queries.plugins) }, q);
      const allPages = Lines(
        h,
        own.pages,
        Array.map(pages, ({ about, href, icon, name }) => ({ key: href, name, icon, about, href })),
      );
      return Page(h, {
        props: { title: texts.titles.Search },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            Filter(h, FilterText({ label: own.label, name: "q", value: q })),
            String.trim(q) === ""
              ? null
              : !isEnough(q)
                ? // Too little to look for records can be the whole name of a page.
                  Array.isReadonlyArrayEmpty(pages)
                  ? h.p(own.tooShort)
                  : allPages
                : Loaded(h, words, h.queries.found, ({ counts, entries, next }) => {
                    const records = Number.sumAll(Array.map(counts, Struct.get("count")));
                    const kinds = [
                      {
                        label: words.messages.common.all,
                        count: counted(records + pages.length),
                        isCurrent: kind === undefined,
                        href: at({}),
                      },
                      ...Array.map(counts, ({ count, kind: each }) => ({
                        label: plurals[each],
                        count: counted(count),
                        isCurrent: each === kind,
                        href: at({ kind: each }),
                      })),
                      ...(kind === "Page" || Array.isReadonlyArrayNonEmpty(pages)
                        ? [
                            {
                              label: own.pages,
                              count: format.number(pages.length),
                              isCurrent: kind === "Page",
                              href: at({ kind: "Page" }),
                            },
                          ]
                        : []),
                    ];
                    const isAll = kind === undefined && before === undefined && Array.isReadonlyArrayNonEmpty(pages);
                    return h.div.class("stack").children(
                      Views(h, texts.overview.queue.kind, kinds),
                      kind === "Page"
                        ? Array.isReadonlyArrayEmpty(pages)
                          ? h.p.class("empty").attr("role", "status").children(words.messages.common.notFound)
                          : allPages
                        : (!isAll || Array.isReadonlyArrayNonEmpty(entries)) &&
                            Table(h, words, {
                              rows: entries,
                              key: ({ hit }) => `${show(hit).href} ${show(hit).name}`,
                              empty: { text: words.messages.common.notFound, add: null },
                              columns: [
                                {
                                  name: texts.customers.fields.name,
                                  cell: ({ hit }) => {
                                    const { about, href, name } = show(hit);
                                    return h.div(
                                      h.a.attr("href", href).children(name),
                                      about !== "" && h.div.class("faint small").children(about),
                                    );
                                  },
                                },
                                { name: texts.overview.queue.kind, isShort: true, cell: ({ hit }) => nouns[hit._tag] },
                                {
                                  name: texts.titles.Customer,
                                  cell: ({ hit }) =>
                                    hit._tag === "Customer" ? null : HolderLink(h, words, visit, hit),
                                },
                                {
                                  name: texts.customers.list.status,
                                  cell: ({ hit }) => HitBadge(h, { texts, words }, hit),
                                },
                                { name: own.changed, cell: ({ changedAt }) => Day(h, words, format.dayOf(changedAt)) },
                                {
                                  name: words.messages.document.amount,
                                  isNumber: true,
                                  cell: ({ hit }) => amountOf(h, { texts, words }, hit),
                                },
                              ],
                            }),
                      kind !== "Page" &&
                        Pager(
                          h,
                          before,
                          { entries, next },
                          (more) => at({ ...(kind === undefined ? {} : { kind }), ...more }),
                          { all: kind === undefined ? counted(records) : countOf(kinds) },
                        ),
                      isAll && Part(h, { title: own.pages }, allPages),
                    );
                  }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListFound.layer, ListPlugins.layer]));
