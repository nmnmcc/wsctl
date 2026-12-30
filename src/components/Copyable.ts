/** Something that people need elsewhere, such as a link or the number for a bank transfer, with a button that copies it. */
import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Button, IconButton, Look } from "./Button.ts";
import { Breaking, Stated } from "./Show.ts";
import { told } from "./Toasts.ts";
import { Words } from "./Words.ts";

const Message = UiSchema.TaggedEnum({ Pressed: {}, Tried: { isCopied: Schema.Boolean } });

/**
 * Copies a text, and answers whether it did. Browsers let only pages with a secure connection do so, and only soon after a
 * press.
 */
export const Copy = Command.make("Copy", { args: { text: Schema.String } }, ({ text }) =>
  Effect.tryPromise({ try: () => navigator.clipboard.writeText(text), catch: () => null }).pipe(Effect.isSuccess),
);

export const Copyable = Html.component({
  name: "Copyable",
  props: Schema.Struct({
    text: Schema.String,
    /** What is copied, if it is written in another way. */
    copied: Schema.optionalKey(Schema.String),
    /** What the button says, in the place of the text that is too long to be read. */
    label: Schema.optionalKey(Schema.String),
    look: Schema.optionalKey(Look),
    /** Whether it is a name or an address, which is cut where it finds no room. All others are read to their end. */
    isName: Schema.optionalKey(Schema.Boolean),
    /** Whether there is only the button, beside what says by itself what is copied. */
    isAlone: Schema.optionalKey(Schema.Boolean),
    /** What it is called, where the text itself is too long to be heard with the button, or a secret. */
    about: Schema.optionalKey(Schema.String),
    /** Where the text leads, if it is an address. */
    href: Schema.optionalKey(Schema.String),
  }),
  model: Schema.Struct({ outcome: Schema.Literals(["none", "copied", "notCopied"]) }),
  message: Message,
  reads: { words: Words },
}).make({
  init: () => ({ outcome: "none" }),
  update: {
    Pressed: ($) =>
      $.run(
        Copy.make({ text: $.props.copied ?? $.props.text }).pipe(
          Command.map((isCopied) => Message.Tried({ isCopied })),
        ),
      ),
    Tried: ($, { isCopied }) =>
      isCopied
        ? $.set({ outcome: "copied" }).send(ToastProvider, told($.reads.words.messages.common.copied))
        : { outcome: "notCopied" },
  },
  view: (h, { outcome }) => {
    const { common } = h.reads.words.messages;
    const { copy, notCopied } = common;
    const { about, href, isAlone = false, isName = false, label, look = "side", text } = h.props;
    const shown = isName ? Breaking(h, text) : h.span(Stated(h, text));
    const icon = outcome === "copied" ? "check" : "copy";
    const onPress = Message.Pressed();
    return h.span
      .class("copyable")
      .children(
        label === undefined && !isAlone && (href === undefined ? shown : h.a.attr("href", href).children(shown)),
        label === undefined
          ? IconButton(h, { icon, label: common.about(copy, about ?? text), onPress })
          : Button(h, { label, look, ...(look === "text" ? {} : { icon }), onPress }).attr(
              "aria-label",
              about === undefined ? undefined : common.about(label, about),
            ),
        outcome === "notCopied" && h.span.class("faint small").attr("role", "status").children(notCopied),
      );
  },
});
