/** The server that gets the files of what goes out regularly, and the key with which wsctl signs in there. */
import { Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Words } from "#components/Words";
import { DeliveryServerInput } from "#domain/Dispatches";

import { commands, queries } from "../../Client.ts";
import { blankServer, SftpInputs } from "../../SftpInputs.ts";
import { Texts } from "../../Texts.ts";

const of = { ...commands, group: "reports" } as const;

export class GetDeliveryServer extends UiHttpApi.QueryService<GetDeliveryServer>()("staff/GetDeliveryServer", {
  ...queries,
  group: "reports",
  endpoint: "deliveryServer",
}) {}
class SaveDeliveryServer extends UiHttpApi.CommandService<SaveDeliveryServer>()("staff/SaveDeliveryServer", {
  ...of,
  endpoint: "saveDeliveryServer",
}) {}
class MakeDeliveryKey extends UiHttpApi.CommandService<MakeDeliveryKey>()("staff/MakeDeliveryKey", {
  ...of,
  endpoint: "makeDeliveryKey",
}) {}

const ServerForm = Form.make("DeliveryServerForm", {
  input: DeliveryServerInput,
  command: SaveDeliveryServer,
  args: (payload) => ({ payload }),
});
const KeyButton = Action.make("DeliveryKey", Schema.Null, { command: MakeDeliveryKey, args: () => ({}) });
const RemoveButton = Action.make("RemoveDeliveryServer", Schema.Null, {
  command: SaveDeliveryServer,
  args: () => ({ payload: { server: null } }),
});

const Finished = UiSchema.TaggedEnum({ Finished: {} });

export const DeliveryServerForm = Html.component({
  name: "DeliveryServerForm",
  props: Schema.Struct({
    /** The page without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Finished,
  events: Finished,
  reads: { words: Words, texts: Texts },
  queries: { known: { query: GetDeliveryServer, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.emit(Finished.Finished()) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { server: own } = texts.reports.sending;
      const { backups } = texts.setup;
      return Loaded(h, words, h.queries.known, ({ publicKey, server }) =>
        h.div.class("stack stack-l").children(
          // The server has to know the key before it lets wsctl in.
          h.section.class("stack").children(
            h.div.class("row-apart").children(
              h.h3(backups.publicKey),
              KeyButton(h, {
                props: {
                  subject: null,
                  label: publicKey === null ? backups.makeKey : backups.newKey,
                  look: "text",
                  ...(publicKey === null
                    ? {}
                    : { doubt: { question: backups.newKey, consequence: backups.newKeyConsequence } }),
                },
              }),
            ),
            h.p.class("faint small").children(publicKey === null ? backups.noKey : backups.keyHint),
            publicKey !== null && Copyable(h, { props: { text: publicKey, about: backups.publicKey } }),
          ),
          publicKey !== null &&
            ServerForm(h, {
              props: { subject: null, initial: { server: server ?? blankServer } },
              onEmit: { Sent: () => Finished.Finished() },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                const cell = fields.cell("server");
                return fields.form(
                  ...SftpInputs(h, texts, fields, { ...cell, value: cell.value ?? blankServer }),
                  h.p.class("faint small").children(backups.trial, " · ", backups.trialOf),
                  fields.finish(words.messages.common.save, h.props.back),
                );
              },
            }),
          server !== null &&
            RemoveButton(h, {
              props: {
                subject: null,
                label: own.remove,
                look: "text",
                doubt: { question: own.question, consequence: own.consequence },
              },
              onEmit: { Done: () => Finished.Finished() },
            }),
        ),
      );
    },
  })
  .pipe(Component.provide([GetDeliveryServer.layer, SaveDeliveryServer.layer, MakeDeliveryKey.layer]));
