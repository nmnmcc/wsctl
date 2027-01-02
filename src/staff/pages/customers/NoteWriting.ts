/** Writing a note about a customer, on the page of the notes and wherever one is added in passing. */
import type { AsyncResult } from "effect/reactivity";
import { type Component, UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Rows } from "#components/Control";
import type { Failure } from "#components/Failure";
import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import type { Wording } from "#components/Words";
import { peopleIn } from "#components/Writing";
import { NoteInput } from "#domain/CustomerNotes";
import { CustomerId } from "#domain/Ids";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import type { Visit } from "../../Visit.ts";

export class ListNoteColleagues extends UiHttpApi.QueryService<ListNoteColleagues>()("staff/ListNoteColleagues", {
  ...queries,
  group: "customerNotes",
  endpoint: "colleagues",
}) {}
export class AddNote extends UiHttpApi.CommandService<AddNote>()("staff/AddNote", {
  ...commands,
  group: "customerNotes",
  endpoint: "add",
}) {}

export const AddForm = Form.about("AddNoteForm", CustomerId, {
  input: NoteInput,
  command: AddNote,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
  readonly visit: Component.Shared.Value<typeof Visit>;
}

/** What a note says. */
export const noteField = <M>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  fields: Fields.Fields<M, typeof NoteInput.Encoded>,
  known: AsyncResult.AsyncResult<typeof ListNoteColleagues.success.Type, Failure>,
  rows: Rows,
) => {
  const { notes: own } = texts.customers;
  return Loaded(h, words, known, (colleagues) =>
    fields.writing(fields.cell("text"), {
      label: own.text,
      rows,
      isOwn: true,
      ready: [peopleIn(own.mention, colleagues, visit.session)],
    }),
  );
};
