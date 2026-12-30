/** Something new to do, which is written down in front of any of the lists of what waits and what was done. */
import { Option, Schema, Struct } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Words } from "#components/Words";
import { Related } from "#domain/Matter";
import { TodoInput } from "#domain/Todos";

import { going } from "../../Going.ts";
import { Give } from "../../Offline.ts";
import { Deed } from "../../Outbox.ts";
import { recordQueries } from "../../RecordField.ts";
import { ofNewTodo, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListAssignees } from "./Assignees.ts";
import { TodoForm } from "./TodoForm.ts";

const Listing = StaffRoute.subset(["Queue", "Done", "Todos"]);

const AddForm = Form.make("AddForm", {
  input: TodoInput,
  command: Give,
  args: (input) => ({ deed: Deed.cases.AddTodo.make({ input }) }),
});

const isRelated = Schema.is(Related);

/** The same list with nothing in front of it, or with this form. */
const listWith = (route: typeof Listing.Type, form: { readonly edit?: "new" }) => {
  const others = Struct.keys(ofNewTodo);
  // A form that keeps the list as a view was in front of it as well.
  if (route._tag === "Queue") {
    return StaffRoute.Queue.href({ search: { ...Struct.omit(route.search, [...others, "saving"]), ...form } });
  }
  return route._tag === "Done"
    ? StaffRoute.Done.href({ search: { ...Struct.omit(route.search, others), ...form } })
    : StaffRoute.Todos.href({ search: { ...Struct.omit(route.search, [...others, "saving"]), ...form } });
};

/** What opens the form. */
export const NewTodoButton = Html.component({
  name: "NewTodoButton",
  props: Schema.Struct({ route: Listing }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    Opening(h, { props: { label: h.reads.texts.titles.NewTodo, href: listWith(h.props.route, { edit: "new" }) } }),
});

const Message = UiSchema.TaggedEnum({ Added: {} });

export const NewTodo = Html.component({
  name: "NewTodo",
  props: Schema.Struct({ route: Listing }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    colleagues: {
      query: ListAssignees,
      args: ({ props: { route } }) => (route.search.edit === undefined ? undefined : { query: {} }),
    },
  },
})
  .make({
    init: () => null,
    update: {
      Added: ($) =>
        Option.match(going(listWith($.props.route, {})), {
          onNone: () => $.model,
          onSome: (back) => $.run(back),
        }),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { route } = h.props;
      const { about, edit, of, title = "" } = route.search;
      const related = { _tag: of, id: about };
      return Front(h, {
        props: { name: "edit", title: edit === undefined ? null : texts.titles.NewTodo },
        slots: {
          form:
            edit === undefined
              ? null
              : Loaded(h, words, h.queries.colleagues, (colleagues) =>
                  AddForm(h, {
                    props: {
                      subject: null,
                      initial: {
                        title,
                        text: "",
                        dueOn: null,
                        // Whoever writes something down mostly does it themselves.
                        assigneeId: visit.session?.id ?? null,
                        about: isRelated(related) ? related : null,
                        steps: [],
                      },
                    },
                    onEmit: { Sent: () => Message.Added() },
                    view: (form) => TodoForm(h, h.reads, form, { back: listWith(route, {}), colleagues }),
                  }),
                ),
        },
      });
    },
  })
  .pipe(Component.provide([ListAssignees.layer, recordQueries]));
