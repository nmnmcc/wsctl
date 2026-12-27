/** The pages in the other languages, for whoever is signed in. What they choose is theirs from then on, wherever they sign in. */
import { Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { InEachLanguage } from "#components/Languages";
import { Leave } from "#components/Leave";
import { Words } from "#components/Words";
import { UserSession } from "#domain/Access";
import { endonyms } from "#domain/Language";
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

const Message = UiSchema.TaggedEnum({ Chosen: {} });

export const OwnLanguage = Html.component({
  name: "OwnLanguage",
  props: Schema.Struct({
    person: UserSession,
    /** The page that they are at. */
    here: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, visit: Visit },
})
  .make({
    init: () => null,
    // The texts came with the page, in one language.
    update: { Chosen: ($) => $.run(Leave.make({ to: $.props.here }).pipe(Command.asNoop)) },
    view: (h) => {
      const { person } = h.props;
      const { visit, words } = h.reads;
      return InEachLanguage(h, words, visit.site.languages, (language) =>
        LanguageButton(h, {
          key: language,
          props: { subject: { ...Struct.pick(person, ["name"]), language }, label: endonyms[language], look: "text" },
          onEmit: { Done: () => Message.Chosen() },
        }),
      );
    },
  })
  .pipe(Component.provide(EditSelf.layer));
