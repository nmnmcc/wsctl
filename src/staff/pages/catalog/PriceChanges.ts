/** The changes of prices, the newest first, and the prices that none of them raises before a day. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice, FilterSpan } from "#components/Filter";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head, Part, PartLink } from "#components/Record";
import { Day } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { PriceChangeFilter } from "#domain/PriceChanges";
import type { ViewConditions } from "#domain/SavedViews";

import { queries } from "../../Client.ts";
import { nothingIn } from "../../Nothing.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { stateCondition, stateViews } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Guaranteeing } from "./Guaranteeing.ts";
import {
  changeOf,
  formOf,
  GetPriceChangeChoices,
  idOf,
  itemColumns,
  ListPriceChanges,
  PriceChangeBadge,
  pricesOf,
  subjectOf,
} from "./Repricing.ts";

const group = "priceChanges";

class CountPriceChanges extends UiHttpApi.QueryService<CountPriceChanges>()("staff/CountPriceChanges", {
  ...queries,
  group,
  endpoint: "counts",
}) {}
class ListGuaranteed extends UiHttpApi.QueryService<ListGuaranteed>()("staff/ListGuaranteedPrices", {
  ...queries,
  group,
  endpoint: "guaranteed",
}) {}

type Search = Extract<StaffRoute, { readonly _tag: "PriceChanges" }>["search"];

/** What the address says of the list, and not of what else is on the page. */
const filterOf = (search: Search): PriceChangeFilter => Struct.pick(search, Struct.keys(PriceChangeFilter.fields));

const at = (search: Search) => StaffRoute.PriceChanges.href({ search });

export const PriceChanges = Html.component({
  name: "PriceChanges",
  props: Schema.Struct({ route: StaffRoute.subset(["PriceChanges"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    changes: { query: ListPriceChanges, args: ({ props: { route } }) => ({ query: filterOf(route.search) }) },
    counts: {
      query: CountPriceChanges,
      args: ({ props: { route } }) => ({
        query: Struct.omit(filterOf(route.search), ["before", "limit", "state"]),
      }),
    },
    choices: { query: GetPriceChangeChoices, args: () => ({}) },
    guaranteed: {
      query: ListGuaranteed,
      args: ({
        props: {
          route: {
            search: { guaranteed: before },
          },
        },
      }) => ({ query: before === undefined ? {} : { before } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { priceChange: own } = texts.sales;
      const { format, translate } = words;
      const { search } = h.props.route;
      const { before, ...filter } = filterOf(search);
      // One thing at a time is in front of the page.
      const shown = Struct.omit(search, ["form", "saving"]);
      const add = { label: texts.titles.NewPriceChange, href: StaffRoute.NewPriceChange.href() };
      const products = Option.match(AsyncResult.value(h.queries.choices), {
        onNone: () => [],
        onSome: (choices) => choices.products,
      });
      const parts = [
        FilterChoice({
          label: texts.titles.Product,
          name: "productId",
          value: filter.productId,
          options: Array.map(products, ({ id, name }) => ({ value: id, label: translate(name) })),
        }),
        FilterSpan({
          label: own.day,
          from: { name: "from", value: filter.from },
          until: { name: "until", value: filter.until },
        }),
      ];
      const listed: ViewConditions = { _tag: "PriceChanges", filter };
      return Page(h, {
        props: { title: texts.titles.PriceChanges },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [Opening(h, { props: { ...add, look: "main", icon: "add" } })],
            }),
            h.div.class("stack").children(
              SavedViews(h, {
                props: {
                  label: texts.sales.state,
                  tabs: stateViews(words, {
                    names: own.state,
                    counts: Option.getOrElse(AsyncResult.value(h.queries.counts), () => ({})),
                    now: filter.state,
                    href: (state) => at(state === undefined ? {} : { state }),
                  }),
                  list: "PriceChanges",
                  asked: listed,
                  parts: [stateCondition("state", texts.sales.state, own.state), ...parts],
                  saving: search.saving,
                },
              }),
              Filter(h, ...parts),
              Loaded(h, words, h.queries.changes, (changes) =>
                h.div.class("stack").children(
                  Table(h, words, {
                    rows: changes.entries,
                    key: ({ id }) => id,
                    empty: nothingIn(words, filter, { text: texts.frame.none.priceChanges, add }),
                    columns: [
                      {
                        name: own.of,
                        cell: (change) =>
                          h.a
                            .attr(
                              "href",
                              // Whoever has kept one goes on with it. To others it is shown.
                              change.state === "draft" && visit.sees("NewPriceChange")
                                ? formOf(change.change, { edit: change.id })
                                : StaffRoute.PriceChange.href({ params: { id: change.id } }),
                            )
                            .children(subjectOf(words, texts, change)),
                      },
                      { name: own.now, cell: (change) => pricesOf(words, texts, change).now },
                      { name: own.next, cell: (change) => pricesOf(words, texts, change).next },
                      {
                        name: texts.sales.state,
                        isShort: true,
                        cell: (change) => PriceChangeBadge(h, texts, change.state),
                      },
                      { name: own.day, cell: ({ day }) => Day(h, words, day) },
                      { name: own.count, isNumber: true, cell: ({ count }) => format.number(count) },
                      {
                        name: own.unreached,
                        isNumber: true,
                        cell: ({ state, unreached }) => (state === "draft" ? null : format.number(unreached)),
                      },
                      {
                        name: own.difference,
                        isNumber: true,
                        cell: ({ monthly }) => changeOf(words, monthly),
                      },
                    ],
                  }),
                  Pager(h, before, changes, (more) => at({ ...filter, ...more }), { asked: listed }),
                ),
              ),
            ),
            Part(
              h,
              {
                title: own.guarantees.title,
                more:
                  visit.may("services.change") &&
                  PartLink(h, words, {
                    href: at({ ...shown, form: "guarantee" }),
                    label: words.messages.common.add,
                    of: own.guarantees.title,
                  }),
              },
              Loaded(h, words, h.queries.guaranteed, (guaranteed) =>
                h.div.class("stack").children(
                  Table(h, words, {
                    rows: guaranteed.entries,
                    key: idOf,
                    empty: { add: null },
                    columns: [
                      ...itemColumns(h, words, texts, visit),
                      { name: own.guarantees.until, cell: ({ until }) => Day(h, words, until) },
                    ],
                  }),
                  Pager(
                    h,
                    search.guaranteed,
                    guaranteed,
                    ({ before: place }) =>
                      at({
                        ...Struct.omit(shown, ["guaranteed"]),
                        ...(place === undefined ? {} : { guaranteed: place }),
                      }),
                    { about: own.guarantees.title },
                  ),
                ),
              ),
            ),
            Front(h, {
              props: { title: search.form === undefined ? null : own.guarantees.add, name: "form" },
              slots: { form: Guaranteeing(h, {}) },
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListPriceChanges.layer,
      CountPriceChanges.layer,
      GetPriceChangeChoices.layer,
      ListGuaranteed.layer,
    ]),
  );
