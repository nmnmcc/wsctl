/** What customers ask to know of what is kept about them, or to have erased, the latest first. */
import { Array, Schema, Struct } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { Words } from "#components/Words";
import { DataRequestFilter, DataRequestKind } from "#domain/DataRequests";

import { StaffRoute } from "../../routes.ts";
import { Selection } from "../../Selection.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListDataRequests, RequestsTable } from "./RequestsTable.ts";

export const DataRequests = Html.component({
  name: "DataRequests",
  props: Schema.Struct({ route: StaffRoute.subset(["DataRequests"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { requests: { query: ListDataRequests, args: ({ props: { route } }) => ({ query: route.search }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { vocabulary } = words.messages;
      const { requests: own } = texts.customers;
      const { search } = h.props.route;
      return Page(h, {
        props: { title: texts.titles.DataRequests },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            Filter(
              h,
              FilterChoice({
                label: own.state,
                name: "state",
                value: search.state,
                options: Array.map(DataRequestFilter.fields.state.schema.literals, (value) => ({
                  value,
                  label: own[value],
                })),
              }),
              FilterChoice({
                label: own.kind,
                name: "kind",
                value: search.kind,
                options: Array.map(DataRequestKind.literals, (value) => ({
                  value,
                  label: vocabulary.dataRequestKind[value],
                })),
              }),
            ),
            Selection(h, {
              props: { customerId: search.customerId, by: [], whole: StaffRoute.DataRequests.href() },
            }),
            Loaded(h, words, h.queries.requests, (requests) =>
              h.div.class("stack").children(
                RequestsTable(h, h.reads, requests.entries),
                Pager(h, search.before, requests, (more) =>
                  StaffRoute.DataRequests.href({ search: { ...Struct.omit(search, ["before"]), ...more } }),
                ),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide(ListDataRequests.layer));
