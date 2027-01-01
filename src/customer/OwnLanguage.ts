/** The pages in the other languages, for whoever is signed in. What they choose is theirs from then on, wherever they sign in. */
import { Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { InEachLanguage } from "#components/Languages";
import { Choose } from "#components/Rereading";
import { Words } from "#components/Words";
import { UserSession } from "#domain/Access";
import { endonymOf, Language } from "#domain/Language";
import { UserProfile } from "#domain/Users";

import { commands } from "./Client.ts";
import { Visit } from "./Visit.ts";

export class EditSelf extends UiHttpApi.CommandService<EditSelf>()("customer/EditSelf", {
  ...commands,
  group: "self",
  endpoint: "edit",
}) {}

const LanguageButton = Action.make("LanguageButton", UserProfile, {
  command: EditSelf,
  args: (payload) => ({ payload }),
});

const Message = UiSchema.TaggedEnum({ Chosen: { language: Language } });

export const OwnLanguage = Html.component({
  name: "OwnLanguage",
  props: Schema.Struct({ person: UserSession }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, visit: Visit },
})
  .make({
    init: () => null,
    // The page came in one language. After they have signed out, this browser goes on in the one that they chose last.
    update: {
      Chosen: ($, { language }) => $.run(Choose.make({ choice: "language", value: language }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { person } = h.props;
      const { visit, words } = h.reads;
      return InEachLanguage(h, words, visit.site.languages, (language) =>
        LanguageButton(h, {
          key: language,
          props: { subject: { ...Struct.pick(person, ["name"]), language }, label: endonymOf(language), look: "text" },
          onEmit: { Done: () => Message.Chosen({ language }) },
        }),
      );
    },
  })
  .pipe(Component.provide([EditSelf.layer, Choose.layer]));
