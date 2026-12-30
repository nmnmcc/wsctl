/** What the staff have to do, with all that there is to say of each. */
import { Array, Option, Predicate, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice, FilterText } from "#components/Filter";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { Head } from "#components/Record";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { Related } from "#domain/Matter";
import { TodoInput } from "#domain/Todos";
import { todoTitle } from "#localization/TodoTitle";

import { queries } from "../../Client.ts";
import { HitLink } from "../../Hits.ts";
import { Give } from "../../Offline.ts";
import { Deed } from "../../Outbox.ts";
import { recordQueries } from "../../RecordField.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DueText } from "../overview/Entries.ts";
import { ChoiceOfDue, ChoiceOfWhose, whoseOf } from "../overview/Narrowing.ts";
import { Shelves } from "../overview/Shelves.ts";
import { ListAssignees } from "./Assignees.ts";
import { Finishing, progressOf, TodoTick } from "./Finishing.ts";
import { TodoForm } from "./TodoForm.ts";

const group = "planning";

class ListTodos extends UiHttpApi.QueryService<ListTodos>()("staff/ListTodos", {
  ...queries,
  group,
  endpoint: "todos",
}) {}

const AddForm = Form.make("AddForm", {
  input: TodoInput,
  command: Give,
  args: (input) => ({ deed: Deed.cases.AddTodo.make({ input }) }),
});

const isRelated = Schema.is(Related);

const Message = UiSchema.TaggedEnum({ Added: {} });
const { Todos: address } = Router.navigable(StaffRoute);

export const Todos = Html.component({
  name: "Todos",
  props: Schema.Struct({ route: StaffRoute.subset(["Todos"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    todos: {
      query: ListTodos,
      args: ({ props: { route } }) => {
        const { assignee, ...filter } = Struct.omit(route.search, ["about", "edit", "of", "title"]);
        return { query: { ...filter, ...whoseOf(assignee) } };
      },
    },
    colleagues: { query: ListAssignees, args: () => ({ query: {} }) },
  },
})
  .make({
    init: () => null,
    update: {
      Added: ($) =>
        $.run(
          address
            .push({ search: Struct.omit($.props.route.search, ["about", "edit", "of", "title"]) })
            .pipe(Command.asNoop),
        ),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { route } = h.props;
      const { planning, titles } = texts;
      const { todos: own } = planning;
      const { about, before, edit, of, title: what = "", ...filter } = route.search;
      const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), () => []);
      const related = { _tag: of, id: about };

      return Page(h, {
        props: { title: titles.Todos },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                Opening(h, {
                  props: { label: titles.NewTodo, href: StaffRoute.Todos.href({ search: { ...filter, edit: "new" } }) },
                }),
              ],
            }),
            Shelves(h, { props: { route } }),
            Filter(
              h,
              FilterText({ label: own.what, name: "search", value: filter.search }),
              FilterChoice({
                label: own.state,
                name: "state",
                value: filter.state,
                none: own.open,
                options: [{ value: "done", label: own.done }],
              }),
              ChoiceOfWhose(texts, colleagues, filter.assignee),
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
            ),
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
            Front(h, {
              props: { name: "edit", title: edit === undefined ? null : titles.NewTodo },
              slots: {
                form:
                  edit === undefined
                    ? null
                    : Loaded(h, words, h.queries.colleagues, (all) =>
                        AddForm(h, {
                          props: {
                            subject: null,
                            initial: {
                              title: what,
                              text: "",
                              dueOn: null,
                              // Whoever writes something down mostly does it themselves.
                              assigneeId: visit.session?.id ?? null,
                              about: isRelated(related) ? related : null,
                              steps: [],
                            },
                          },
                          onEmit: { Sent: () => Message.Added() },
                          view: (form) =>
                            TodoForm(h, h.reads, form, {
                              back: StaffRoute.Todos.href({ search: filter }),
                              colleagues: all,
                            }),
                        }),
                      ),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListTodos.layer, ListAssignees.layer, recordQueries]));
