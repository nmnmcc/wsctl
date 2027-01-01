/** What is asked before a campaign goes out: when, to how many, in which language each of them reads it, and how long it takes. */
import { Array, Duration, Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close } from "#components/Front";
import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { CampaignStart, CampaignView, Readership } from "#domain/Campaigns";
import { CampaignId } from "#domain/Ids";
import { find } from "#domain/Translated";

import { commands } from "../../Client.ts";
import { ReadIn } from "../../ReadIn.ts";
import { Texts } from "../../Texts.ts";

class StartCampaign extends UiHttpApi.CommandService<StartCampaign>()("staff/StartCampaign", {
  ...commands,
  group: "campaigns",
  endpoint: "start",
}) {}

const StartForm = Form.about("StartForm", CampaignId, {
  input: CampaignStart,
  command: StartCampaign,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Message = UiSchema.TaggedEnum({ Started: {} });

export const CampaignSending = Html.component({
  name: "CampaignSending",
  props: Schema.Struct({ campaign: CampaignView, readership: Readership }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: { Started: ($) => $.run(Close.make({ name: "form" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { campaigns: own } = texts;
      const { format, house } = words;
      const { campaign, readership } = h.props;
      const { draft, files, id, minutes, portion } = campaign;
      const portions = Math.ceil(readership.customers / portion);
      return h.div.class("stack stack-l").children(
        Facts(h, [
          [own.mail, find(draft, [house])?.text.subject ?? ""],
          [
            texts.setup.delivery.files,
            Array.isReadonlyArrayEmpty(files) ? null : format.list(Array.map(files, Struct.get("name"))),
          ],
          [own.portions, format.number(portions)],
          [own.duration, portions > 1 ? format.duration(Duration.minutes((portions - 1) * minutes)) : null],
        ]),
        ReadIn(
          h,
          words,
          texts,
          [draft],
          Array.map(readership.languages, ({ customers: count, language }) => ({ language, count })),
        ),
        StartForm(h, {
          props: { subject: id, initial: { at: null } },
          onEmit: { Sent: () => Message.Started() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.optionalMoment(fields.cell("at"), { label: own.at, hint: own.atHint }),
              fields.submit(own.send(format.count(readership.customers))),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([Close.layer, StartCampaign.layer]));
