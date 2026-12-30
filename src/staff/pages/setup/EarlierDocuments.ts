/** Has a program for accounting get the documents that were issued before it was in use, or that it did not take. */
import { Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import * as CalendarDate from "#domain/CalendarDate";
import { BookkeeperName } from "#domain/Modules";
import { EarlierDocuments } from "#domain/Submissions";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class SubmitEarlier extends UiHttpApi.CommandService<SubmitEarlier>()("staff/SubmitEarlier", {
  ...commands,
  group: "staffBilling",
  endpoint: "submitEarlier",
}) {}

const Since = Form.about("EarlierDocumentsForm", BookkeeperName, {
  input: EarlierDocuments,
  command: SubmitEarlier,
  args: (payload, bookkeeper) => ({ params: { bookkeeper }, payload }),
  isFleeting: true,
});

const Message = UiSchema.TaggedEnum({ Sent: { count: Schema.Int } });

const { Connection: address } = Router.navigable(StaffRoute);

export const EarlierDocumentsForm = Html.component({
  name: "EarlierDocuments",
  props: Schema.Struct({ name: BookkeeperName }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: {
      Sent: ($, { count }) => {
        const { texts, words } = $.reads;
        const { submitted: own } = texts.connections;
        return $.run(address.push({ params: { kind: "bookkeeper", name: $.props.name } }).pipe(Command.asNoop)).send(
          ToastProvider,
          told(count === 0 ? own.nothing : own.ordered(words.format.count(count))),
        );
      },
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { submitted: own } = texts.connections;
      const { name } = h.props;
      return Since(h, {
        props: {
          subject: name,
          // Most start a program with the books of a year.
          initial: { since: CalendarDate.startOfYear(words.today) },
          success: null,
        },
        onEmit: { Sent: ({ result }) => Message.Sent({ count: result }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            fields.day(fields.cell("since"), { label: own.since }),
            fields.finish(own.send, StaffRoute.Connection.href({ params: { kind: "bookkeeper", name } })),
          );
        },
      });
    },
  })
  .pipe(Component.provide([SubmitEarlier.layer]));
