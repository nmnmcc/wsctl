/** Tells of what somebody has asked for before they went on, once it has ended, and leads back to where they did. */
import { Array, Effect, Schema, Stream } from "effect";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Noted } from "./Everything.ts";
import { explain } from "./Failure.ts";
import { Follow } from "./More.ts";
import { offering } from "./Toasts.ts";
import { End, Unattended } from "./Unattended.ts";
import { undone } from "./Undo.ts";
import { Words } from "./Words.ts";

const Message = UiSchema.TaggedEnum({ Ended: { end: End }, Followed: { href: Schema.String } });

const ending = Subscription.make(
  "ending",
  Stream.unwrap(Effect.map(Unattended, ({ ends }) => Stream.map(ends, (end) => Message.Ended({ end })))),
);

/** What is told of a place takes the place of what was told of it before. */
const toast = (href: string) => `not saved ${href}`;

export const Aftermath = Html.component({
  name: "Aftermath",
  /** Where something was not done. */
  model: Schema.Array(Schema.String),
  message: Message,
  reads: { words: Words },
})
  .make({
    init: () => [],
    update: {
      Ended: ($, { end: { failure, href } }) => {
        const { words } = $.reads;
        const { common } = words.messages;
        // The command is over and tells nobody any more that something may have changed.
        const renewed = $.set(failure === null ? $.model : Array.dedupe([...$.model, href])).run(
          Command.asNoop(Noted.make()),
        );
        return failure === null
          ? renewed
          : renewed.send(
              ToastProvider,
              offering(toast(href), common.about(common.notSaved, explain(failure, words)), common.show),
            );
      },
      Followed: ($, { href }) =>
        $.set(Array.filter($.model, (each) => each !== href)).run(Command.asNoop(Follow.make({ href }))),
    },
    subscriptions: ({ model }) => [
      ending,
      ...Array.map(model, (href) => undone(toast(href), () => Message.Followed({ href }))),
    ],
    view: (h) => h.span.attr("hidden", ""),
  })
  .pipe(Component.provide([Noted.layer, Follow.layer]));
