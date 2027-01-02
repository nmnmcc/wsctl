/**
 * Makes a pair of keys for sealed backups. That happens in the browser, as wsctl shall never learn the private one, and so
 * only whoever makes it can keep it.
 */
import { Effect, Redacted, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Copyable } from "#components/Copyable";

const Pair = { identity: Schema.Redacted(Schema.String), recipient: Schema.String };
const Message = UiSchema.TaggedEnum({ Pressed: {}, Made: Pair });
const Events = UiSchema.TaggedEnum({ Made: { recipient: Schema.String } });

/** What makes keys is large, and only loaded for that. */
const MakePair = Command.make("MakePair", { args: {} }, () =>
  Effect.gen(function* () {
    const age = yield* Effect.promise(() => import("age-encryption"));
    const identity = yield* Effect.promise(age.generateX25519Identity);
    const recipient = yield* Effect.promise(() => age.identityToRecipient(identity));
    return { identity: Redacted.make(identity), recipient };
  }),
);

export const SealKey = Html.component({
  name: "SealKey",
  // Fields get their words from whoever draws the form.
  props: Schema.Struct({ makeSeal: Schema.String, privateKey: Schema.String, privateOnce: Schema.String }),
  model: Schema.Struct({ identity: Schema.NullOr(Schema.Redacted(Schema.String)) }),
  message: Message,
  events: Events,
}).make({
  init: () => ({ identity: null }),
  update: {
    Pressed: ($) => $.run(MakePair.make({}).pipe(Command.map((pair) => Message.Made(pair)))),
    Made: ($, { identity, recipient }) => $.set({ identity }).emit(Events.Made({ recipient })),
  },
  view: (h, { identity }) => {
    const own = h.props;
    return h.div
      .class("stack")
      .children(
        identity === null
          ? Button(h, { label: own.makeSeal, look: "text", onPress: Message.Pressed() })
          : h.div
              .class("notice notice-warn stack")
              .children(
                h.h4(own.privateKey),
                Copyable(h, { props: { text: Redacted.value(identity), about: own.privateKey } }),
                h.p.class("small").children(own.privateOnce),
              ),
      );
  },
});
