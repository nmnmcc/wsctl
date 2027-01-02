/** What staff say of a to-do: what is to be done, until when, by whom, and in which steps. Only the first is needed. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { Colleague } from "#domain/Support";
import type { TodoInput } from "#domain/Todos";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { RecordField } from "../../RecordField.ts";

export const TodoForm = <M>(
  h: Html.H<M>,
  reads: { readonly texts: StaffTexts; readonly words: Wording },
  form: Fields.Parts<typeof TodoInput.Encoded>,
  {
    back,
    colleagues,
    isLeft = false,
  }: {
    readonly back: string;
    readonly colleagues: ReadonlyArray<Colleague>;
    /** What wsctl left to the staff keeps its title, and stays about its domain. */
    readonly isLeft?: boolean;
  },
) => {
  const { texts, words } = reads;
  const { todos: own } = texts.planning;
  const fields = Fields.of(h, words, form);
  const people = Array.map(colleagues, ({ id, name }) => ({ value: id, label: name }));
  return fields.form(
    !isLeft && fields.text(fields.cell("title"), { label: own.what }),
    fields.area(fields.cell("text"), { label: own.details, rows: 4 }),
    h.div.class("columns").children(
      fields.optionalDay(fields.cell("dueOn"), { label: own.dueOn }),
      fields.optionalSelect(fields.cell("assigneeId"), {
        label: own.assignee,
        none: own.nobody,
        options: people,
      }),
    ),
    !isLeft && RecordField(h, reads, form, fields.cell("about"), { label: own.about }),
    fields.entries(fields.cell("steps"), {
      label: own.steps,
      add: own.addStep,
      blank: { title: "", assigneeId: null },
      isOrdered: true,
      named: ({ title }) => title,
      entry: (step) =>
        h.div.class("columns").children(
          fields.text(Form.at(step, "title"), { label: own.step }),
          fields.optionalSelect(Form.at(step, "assigneeId"), {
            label: own.assignee,
            none: own.sameAsTodo,
            options: people,
          }),
        ),
    }),
    fields.finish(words.messages.common.save, back),
  );
};
