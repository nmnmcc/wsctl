/** What the staff have to do, with all that there is to say of each. */
import { Array, Option, Predicate, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { todoTitle } from "#localization/TodoTitle";

import { queries } from "../../Client.ts";
import { HitLink } from "../../Hits.ts";
import { Pager } from "../../Pager.ts";
import { ofNewTodo, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { todosAsked } from "../../Viewed.ts";
import { DueText } from "../overview/Entries.ts";
import { ChoiceOfDue, ChoiceOfWhose, WhoseCondition } from "../overview/Narrowing.ts";
import { Shelves } from "../overview/Shelves.ts";
import { ListAssignees } from "./Assignees.ts";
import { Finishing, progressOf, TodoTick } from "./Finishing.ts";
import { NewTodo, NewTodoButton } from "./NewTodo.ts";

const group = "planning";

class ListTodos extends UiHttpApi.QueryService<ListTodos>()("staff/ListTodos", {
  ...queries,
  group,
  endpoint: "todos",
}) {}

export const Todos = Html.component({
  name: "Todos",
  props: Schema.Struct({ route: StaffRoute.subset(["Todos"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    todos: {
      query: ListTodos,
      args: ({ props: { route } }) => ({ query: todosAsked(route.search) }),
    },
    colleagues: { query: ListAssignees, args: () => ({ query: {} }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { route } = h.props;
      const { planning, titles } = texts;
      const { todos: own } = planning;
      const { before, ...filter } = Struct.omit(route.search, ["saving", ...Struct.keys(ofNewTodo)]);
      const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), () => []);

      const first = [
        FilterText({ label: own.what, name: "search", value: filter.search }),
        FilterChoice({
          label: own.state,
          name: "state",
          value: filter.state,
          none: own.open,
          options: [{ value: "done", label: own.done }],
        }),
      ];
      const rest = [
        ChoiceOfDue(texts, filter.due),
        FilterChoice({
          label: own.source,
          name: "source",
          value: filter.source,
          options: [
            { value: "staff", label: own.staff },
            { value: "system", label: own.system },
          ],
        }),
      ];

      return Page(h, {
        props: { title: titles.Todos },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [NewTodoButton(h, { props: { route } })],
            }),
            Shelves(h, { props: { route, parts: [...first, WhoseCondition(texts, colleagues), ...rest] } }),
            Filter(h, ...first, ChoiceOfWhose(texts, colleagues, filter.assignee), ...rest),
            Finishing(
              h,
              Loaded(h, words, h.queries.todos, (todos) =>
                h.div.class("stack").children(
                  Table(h, words, {
                    rows: todos.entries,
                    key: ({ id }) => id,
                    empty: {
                      text: Array.isReadonlyArrayEmpty(Struct.keys(filter)) ? own.none : words.messages.common.notFound,
                      add: null,
                    },
                    columns: [
                      {
                        name: own.what,
                        cell: ({ doneAt, id, title, work }) =>
                          h.div.class("with-box").children(
                            // What wsctl left to the staff ends with its domain.
                            (work === null || doneAt !== null) &&
                              TodoTick(h, {
                                key: id,
                                props: { id, title: todoTitle(words, title), isDone: doneAt !== null },
                              }),
                            h.a
                              .attr("href", StaffRoute.Todo.href({ params: { id } }))
                              .children(todoTitle(words, title)),
                          ),
                      },
                      { name: own.about, cell: (todo) => todo.about !== null && HitLink(h, words, todo.about) },
                      { name: own.assignee, cell: ({ assignee }) => assignee?.name ?? null },
                      {
                        name: own.steps,
                        isShort: true,
                        cell: ({ steps }) => Array.isReadonlyArrayNonEmpty(steps) && progressOf(words, steps),
                      },
                      {
                        name: own.source,
                        cell: ({ author, title }) => (Predicate.isString(title) ? author?.name : own.system),
                      },
                      {
                        name: own.dueOn,
                        isNumber: true,
                        cell: ({ doneAt, dueOn }) =>
                          dueOn !== null &&
                          (doneAt === null ? DueText(h, words, { _tag: "Day", day: dueOn }) : words.format.day(dueOn)),
                      },
                    ],
                  }),
                  Pager(h, before, todos, (more) => StaffRoute.Todos.href({ search: { ...filter, ...more } })),
                ),
              ),
            ),
            NewTodo(h, { props: { route } }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListTodos.layer, ListAssignees.layer]));
