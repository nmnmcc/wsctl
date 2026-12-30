/** What plugins decide in place of wsctl: which of them decide what, and what they have decided lately. */
import { Array, Option, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Empty } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { DecisionPoint } from "#domain/Decisions";

import { queries } from "../../Client.ts";
import { modulePlace } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DecisionRows } from "../logs/DecisionParts.ts";

const group = "decisions";

class ListDecisionPoints extends UiHttpApi.QueryService<ListDecisionPoints>()("staff/ListDecisionPoints", {
  ...queries,
  group,
  endpoint: "points",
}) {}
class ListDecisions extends UiHttpApi.QueryService<ListDecisions>()("staff/ListDecisions", {
  ...queries,
  group,
  endpoint: "list",
}) {}

export const Decisions = Html.component({
  name: "Decisions",
  props: Schema.Struct({ route: StaffRoute.subset(["Decisions"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    points: { query: ListDecisionPoints, args: () => ({}) },
    /** They name customers, so they are for those who may read the logs. */
    decisions: {
      query: ListDecisions,
      args: ({ props, reads: { visit } }) => (visit.may("logs") ? { query: props.route.search } : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { decisions: own, titles } = texts;
      const { format, messages } = words;
      const { before, ...filter } = h.props.route.search;
      const deciders = pipe(
        Option.getOrElse(AsyncResult.value(h.queries.points), () => []),
        Array.flatMap(({ modules }) => modules),
        Array.dedupeWith((one, other) => one.name === other.name),
      );

      return Page(h, {
        props: { title: titles.Decisions },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            Part(
              h,
              { title: own.who },
              Loaded(h, words, h.queries.points, (points) =>
                Table(h, words, {
                  rows: points,
                  key: ({ point }) => point,
                  empty: { add: null },
                  columns: [
                    { name: own.what, cell: ({ point }) => own.points[point] },
                    {
                      name: own.plugins,
                      cell: ({ modules }) =>
                        Array.isReadonlyArrayNonEmpty(modules)
                          ? h.ol.children(
                              ...Array.map(modules, ({ enabled, label, name }) =>
                                h.li
                                  .key(name)
                                  .children(
                                    h.a.attr("href", modulePlace.decider(name).href).children(words.translate(label)),
                                    !enabled && h.span.class("faint").children(` ${own.off}`),
                                  ),
                              ),
                            )
                          : h.span.class("faint").children(own.nobody),
                    },
                    {
                      name: own.lately,
                      isNumber: true,
                      cell: ({ modules }) => format.number(Array.reduce(modules, 0, (sum, { count }) => sum + count)),
                    },
                  ],
                }),
              ),
            ),
            visit.may("logs") &&
              Part(
                h,
                { title: own.made },
                Filter(
                  h,
                  FilterChoice({
                    label: own.what,
                    name: "point",
                    value: filter.point,
                    options: Array.map(DecisionPoint.literals, (value) => ({ value, label: own.points[value] })),
                  }),
                  FilterChoice({
                    label: own.plugin,
                    name: "by",
                    value: filter.by,
                    options: Array.map(deciders, ({ label, name }) => ({ value: name, label: words.translate(label) })),
                  }),
                ),
                Loaded(h, words, h.queries.decisions, (found) =>
                  h.div.class("stack").children(
                    Array.isReadonlyArrayNonEmpty(found.entries)
                      ? DecisionRows(h, h.reads, { rows: found.entries, isOfOne: false })
                      : Empty(h, {
                          text:
                            filter.point === undefined && filter.by === undefined
                              ? own.empty
                              : messages.common.notFound,
                        }),
                    Pager(h, before, found, (more) => StaffRoute.Decisions.href({ search: { ...filter, ...more } })),
                  ),
                ),
              ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListDecisionPoints.layer, ListDecisions.layer]));
