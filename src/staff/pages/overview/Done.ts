/** What the staff did on a day, the latest first. */
import { Array, DateTime, Number, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Filter, FilterChoice, FilterDay, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ActivityId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";
import { deedOf, thingOf } from "../../Deeds.ts";
import { CustomerLink } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { ofNewTodo, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListAssignees } from "../planning/Assignees.ts";
import { NewTodo, NewTodoButton } from "../planning/NewTodo.ts";
import { Shelves } from "./Shelves.ts";

class ListDone extends UiHttpApi.QueryService<ListDone>()("staff/ListDone", {
  ...queries,
  group: "planning",
  endpoint: "queueDone",
}) {}

class UndoDeed extends UiHttpApi.CommandService<UndoDeed>()("staff/UndoDeed", {
  ...commands,
  group: "planning",
  endpoint: "undo",
}) {}

const UndoButton = Action.make("UndoButton", ActivityId, { command: UndoDeed, args: (id) => ({ params: { id } }) });

export const Done = Html.component({
  name: "Done",
  props: Schema.Struct({ route: StaffRoute.subset(["Done"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    done: {
      query: ListDone,
      args: ({ props: { route } }) => ({ query: Struct.omit(route.search, Struct.keys(ofNewTodo)) }),
    },
    colleagues: { query: ListAssignees, args: () => ({ query: {} }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { queue: own } = texts.overview;
      const { common, vocabulary } = words.messages;
      const { actorKind } = vocabulary;
      const { route } = h.props;
      const { before, ...filter } = Struct.omit(route.search, Struct.keys(ofNewTodo));
      const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), () => []);
      const { name: deeds } = texts.hooks;
      const done = AsyncResult.value(h.queries.done);
      const events = Option.match(done, { onNone: () => [], onSome: Struct.get("events") });
      return Page(h, {
        props: { title: texts.titles.Done },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, { title: page.title(h.h1), actions: [NewTodoButton(h, { props: { route } })] }),
            Shelves(h, { props: { route } }),
            Filter(
              h,
              FilterText({ label: own.search, name: "search", value: filter.search }),
              FilterChoice({
                label: actorKind.admin,
                name: "adminId",
                value: filter.adminId,
                options: Array.map(colleagues, ({ id, name }) => ({ value: id, label: name })),
              }),
              FilterDay({ label: texts.logs.daily.day, name: "day", value: filter.day, usual: words.today }),
              FilterChoice({
                label: own.action,
                name: "event",
                value: filter.event,
                // Only what was done on that day, and what is asked for although nobody did it.
                options: Array.map(
                  Array.dedupe([...Array.map(events, Struct.get("event")), ...Array.fromNullishOr(filter.event)]),
                  (event) => ({ value: event, label: deeds[event] }),
                ),
              }),
            ),
            Loaded(h, words, h.queries.done, ({ entries, events: counted, isLast }) => {
              const asked = Array.filter(counted, ({ event }) => filter.event === undefined || event === filter.event);
              return h.div.class("stack").children(
                Table(h, words, {
                  rows: entries,
                  key: ({ id }) => id,
                  empty: { add: null },
                  columns: [
                    {
                      name: own.time,
                      cell: ({ createdAt }) =>
                        h.time.attr("datetime", DateTime.formatIso(createdAt)).children(words.format.time(createdAt)),
                    },
                    { name: own.kind, isShort: true, cell: (entry) => thingOf(texts, words, entry)?.kind },
                    {
                      name: own.subject,
                      cell: (entry) => {
                        const thing = thingOf(texts, words, entry);
                        if (thing === null || thing.name === "") return null;
                        const { name, page: at } = thing;
                        return at !== null && visit.sees(at.tag) ? h.a.attr("href", at.href).children(name) : name;
                      },
                    },
                    {
                      name: texts.titles.Customer,
                      cell: ({ customer }) => customer !== null && CustomerLink(h, words, visit, customer),
                    },
                    {
                      name: own.action,
                      cell: ({ activity, id }) => {
                        const { name, to } = deedOf(texts, words, activity);
                        return h.div(
                          // The entry of the log says all of it.
                          visit.sees("LogEntry")
                            ? h.a.attr("href", StaffRoute.LogEntry.href({ params: { id } })).children(name)
                            : name,
                          to !== null && h.div.class("faint small").children(to),
                        );
                      },
                    },
                    { name: actorKind.admin, cell: ({ name }) => name ?? actorKind.admin },
                    {
                      name: null,
                      isNumber: true,
                      cell: (entry) =>
                        entry.canUndo &&
                        UndoButton(h, {
                          key: entry.id,
                          props: {
                            subject: entry.id,
                            label: common.undo,
                            look: "text",
                            object: thingOf(texts, words, entry)?.name ?? "",
                            success: common.undone,
                          },
                        }),
                    },
                  ],
                }),
                Pager(
                  h,
                  before,
                  { entries, isLast },
                  (more) => StaffRoute.Done.href({ search: { ...filter, ...more } }),
                  {
                    all: words.format.number(Number.sumAll(Array.map(asked, Struct.get("count")))),
                  },
                ),
              );
            }),
            NewTodo(h, { props: { route } }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListDone.layer, ListAssignees.layer, UndoDeed.layer]));
