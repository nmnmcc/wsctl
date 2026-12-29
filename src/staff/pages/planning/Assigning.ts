/** The form by which something that waits is given to somebody who may do it, or to nobody. */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Words } from "#components/Words";
import { Refusals } from "#domain/Several";
import { Assigning as Input, type QueueRefusals, Reference } from "#domain/Workbench";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { ListAssignees } from "./Assignees.ts";

export class AssignWork extends UiHttpApi.CommandService<AssignWork>()("staff/AssignWork", {
  ...commands,
  group: "planning",
  endpoint: "assignWork",
}) {}

const References = Schema.NonEmptyArray(Reference);
const AssignForm = Form.about("AssignForm", References, {
  input: Schema.Struct(Struct.pick(Input.fields, ["assigneeId"])),
  command: AssignWork,
  args: (assigning, entries) => ({ payload: { entries, ...assigning } }),
});

/** The list knows its rows by their IDs alone. */
export const inList = (refused: typeof QueueRefusals.Type) =>
  Array.map(refused, ({ id: { id }, ...refusal }) => ({ id, ...refusal }));

const Assigned = UiSchema.TaggedEnum({ Sent: { refused: Refusals(Schema.String) } });

export const Assigning = Html.component({
  name: "Assigning",
  props: Schema.Struct({
    entries: References,
    /** Where the page is without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Assigned,
  events: Assigned,
  reads: { words: Words, texts: Texts },
  queries: {
    colleagues: {
      query: ListAssignees,
      args: ({
        props: {
          entries: [{ kind }, ...others],
        },
      }) => ({
        // Whoever may not have some of several kinds is refused for these alone.
        query: Array.every(others, (one) => one.kind === kind) ? { kind } : {},
      }),
    },
  },
})
  .make({
    init: () => null,
    update: { Sent: ($, { refused }) => $.emit(Assigned.Sent({ refused })) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { back, entries } = h.props;
      const { todos } = texts.planning;
      return Loaded(h, words, h.queries.colleagues, (colleagues) =>
        AssignForm(h, {
          props: { subject: entries, initial: { assigneeId: null }, success: null },
          onEmit: { Sent: ({ result }) => Assigned.Sent({ refused: inList(result) }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.optionalSelect(fields.cell("assigneeId"), {
                label: todos.assignee,
                none: todos.nobody,
                options: Array.map(colleagues, ({ id, name }) => ({ value: id, label: name })),
              }),
              fields.finish(words.messages.common.save, back),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListAssignees.layer, AssignWork.layer]));
