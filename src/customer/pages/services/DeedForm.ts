/** What only the panel of a service does with it: what comes of that, what is chosen for it, and what the panel tells once. */
import { Array, Redacted, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DeedFields, DeedSecret, isReady } from "#components/Deeds";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Finish, Outcome, Submit } from "#components/Submission";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { Deed, DeedDone, DeedOrder, ModuleName } from "#domain/Modules";
import { OwnServiceView } from "#domain/Services";

import { commands, outside } from "../../Client.ts";
import { hrefOf, visit } from "./Address.ts";

class GetDeedChoices extends UiHttpApi.QueryService<GetDeedChoices>()("customer/GetDeedChoices", {
  ...outside,
  group: "services",
  endpoint: "deedChoices",
}) {}
class DoDeed extends UiHttpApi.CommandService<DoDeed>()("customer/DoDeed", {
  ...commands,
  group: "services",
  endpoint: "doDeed",
}) {}

const Sheet = Form.about("DeedSheet", Schema.Struct({ id: ServiceId, deed: ModuleName }), {
  input: DeedOrder,
  command: DoDeed,
  args: (payload, params) => ({ params, payload }),
});

const Message = UiSchema.TaggedEnum({ Sent: { done: Schema.toType(DeedDone) } });

export const DeedForm = Html.component({
  name: "DeedForm",
  props: Schema.Struct({ service: OwnServiceView, deed: Deed }),
  /** What its panel has told. It is gone once the form is closed. */
  model: Schema.Struct({ secret: Schema.NullOr(Schema.Redacted(Schema.String)) }),
  message: Message,
  reads: { words: Words },
  queries: {
    choices: {
      query: GetDeedChoices,
      args: ({ props: { deed, service } }) =>
        deed.choice === null ? undefined : { params: { id: service.id, deed: deed.name } },
    },
  },
})
  .make({
    init: () => ({ secret: null }),
    update: {
      Sent: ($, { done: { secret } }) =>
        secret === null ? $.run(visit($.props.service).pipe(Command.asNoop)) : { secret },
    },
    view: (h, { secret }) => {
      const { words } = h.reads;
      const { deed, service } = h.props;
      const label = words.translate(deed.label);
      const back = hrefOf(service);
      if (secret !== null) {
        return h.div
          .class("stack")
          .children(DeedSecret(h, words, deed, Redacted.value(secret)), Finish(h, words, back, null));
      }
      const sheet = (offered: typeof GetDeedChoices.success.Type) =>
        Sheet(h, {
          props: {
            subject: { id: service.id, deed: deed.name },
            initial: { choice: offered.length === 1 ? (offered[0]?.id ?? null) : null },
            success: words.messages.common.carriedOut(label),
          },
          onEmit: { Sent: ({ result }) => Message.Sent({ done: result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              ...DeedFields(h, words, fields, fields.cell("choice"), deed, offered),
              Outcome(h, words, form.submission),
              Finish(h, words, back, Submit(h, label, form.submission, "main", !isReady(deed, form.whole.value))),
            );
          },
        });
      return deed.choice === null ? sheet(Array.empty()) : Loaded(h, words, h.queries.choices, sheet);
    },
  })
  .pipe(Component.provide([GetDeedChoices.layer, DoDeed.layer]));
