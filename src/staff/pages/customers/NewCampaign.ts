import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Words } from "#components/Words";
import { anyCustomer } from "#domain/Conditions";
import { CampaignId } from "#domain/Ids";
import { Language } from "#domain/Language";
import { usualSender } from "#domain/Message";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { blankDraft } from "../setup/Drafts.ts";
import { AddCampaign, AddForm, CampaignInputs } from "./CampaignForm.ts";
import { CopyCampaign } from "./CampaignMenu.ts";
import { conditionLayers, GetChoices, ListCampaigns } from "./Conditions.ts";
import { writingLayers } from "./FromTemplate.ts";
import { ListSenders } from "./Senders.ts";
import { Opened } from "./Writing.ts";

const { Campaign: address } = Router.navigable(StaffRoute);

/** Another campaign like a template, which is there at once. */
const BeginButton = Action.make("BeginButton", CampaignId, {
  command: CopyCampaign,
  args: (id) => ({ params: { id }, payload: { as: "draft" } as const }),
});

const Message = UiSchema.TaggedEnum({ Added: { id: CampaignId }, Chosen: { language: Language } });

export const NewCampaign = Html.component({
  name: "NewCampaign",
  props: Schema.Struct({ route: StaffRoute.subset(["NewCampaign"]) }),
  model: Opened,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: {
    choices: { query: GetChoices, args: () => ({}) },
    templates: { query: ListCampaigns, args: () => ({ query: { stage: "template" } as const }) },
  },
})
  .make({
    init: () => null,
    update: {
      Chosen: (_, { language }) => language,
      // That is where it begins.
      Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)),
    },
    view: (h, opened) => {
      const writes = { opened, onSelect: (language: Language) => Message.Chosen({ language }) };
      const { texts, words } = h.reads;
      const templates = Option.match(AsyncResult.value(h.queries.templates), {
        onNone: () => [],
        onSome: Struct.get("entries"),
      });
      return Page(h, {
        props: { title: texts.titles.NewCampaign },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            Array.isReadonlyArrayNonEmpty(templates) &&
              Part(
                h,
                { title: texts.campaigns.views.template },
                h.div.class("row").children(
                  ...Array.map(templates, ({ id, name }) =>
                    BeginButton(h, {
                      key: id,
                      props: { subject: id, label: name, object: texts.campaigns.add },
                      onEmit: { Done: ({ result }) => Message.Added({ id: result }) },
                    }),
                  ),
                ),
              ),
            Loaded(h, words, h.queries.choices, (choices) =>
              AddForm(h, {
                props: {
                  subject: null,
                  initial: {
                    name: "",
                    conditions: anyCustomer,
                    draft: { [words.house]: blankDraft },
                    sender: usualSender,
                    kind: "notice",
                    portion: 50,
                    minutes: 5,
                    failureLimit: 10,
                  },
                },
                onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                view: (form) => CampaignInputs(h, words, texts, form, choices, writes, true),
              }),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([AddCampaign.layer, CopyCampaign.layer, ListSenders.layer, ...conditionLayers, ...writingLayers]),
  );
