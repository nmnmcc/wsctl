/** Tells staff what somebody has looked for in the help and not found. The page says the same to whoever has looked. */
import { Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Language } from "#domain/Language";

import { aside } from "../../Client.ts";

class NoteMissed extends UiHttpApi.CommandService<NoteMissed>()("customer/NoteMissed", {
  ...aside,
  group: "content",
  endpoint: "missed",
}) {}

const Message = UiSchema.TaggedEnum({ Noted: {} });

export const Missed = Html.component({
  name: "Missed",
  props: Schema.Struct({ search: Schema.String, language: Language }),
  model: Schema.Null,
  message: Message,
})
  .make({
    // Only a browser in which somebody sees the page tells it, and not one that asks for the address alone.
    init: ($) =>
      $.set(null).run(
        NoteMissed.make({ payload: $.props }).pipe(
          Command.match({ onSuccess: () => Message.Noted(), onFailure: () => Message.Noted() }),
          Command.skipOnRestore,
        ),
      ),
    update: { Noted: ($) => $.model },
    view: (h) => h.span.attr("hidden", ""),
  })
  .pipe(Component.provide(NoteMissed.layer));
