/**
 * A QR code as a picture for another app on the same telephone, which cannot scan its own screen. Apps that read codes take
 * one as a picture, too.
 */
import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { scanCode } from "#domain/ScanCode";

import { Button } from "./Button.ts";
import { saveFile } from "./Saving.ts";

/** Pixels of each square, so that no app sees a blurred edge. */
const side = 12;
const type = "image/png";

const Message = UiSchema.TaggedEnum({ Pressed: {} });

const drawn = Effect.fnUntraced(function* (text: string) {
  const { outlines, size } = scanCode(text, 4);
  const canvas = new OffscreenCanvas(size * side, size * side);
  const pen = yield* Effect.fromNullishOr(canvas.getContext("2d"));
  pen.fillStyle = "white";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = "black";
  // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- It is a pen that fills a shape.
  pen.fill(new Path2D(outlines(0, 0, side)));
  const picture = yield* Effect.promise(() => canvas.convertToBlob({ type }));
  return new File([picture], "qr-code.png", { type });
});

/** Whoever closes the list of apps has changed their mind. A browser without one saves the picture. */
const Hand = Command.make("HandPicture", { args: { text: Schema.String } }, ({ text }) =>
  Effect.flatMap(drawn(text), (file) =>
    "canShare" in navigator && navigator.canShare({ files: [file] })
      ? Effect.ignore(Effect.tryPromise({ try: () => navigator.share({ files: [file] }), catch: () => "closed" }))
      : Effect.sync(() => saveFile(file)),
  ).pipe(Effect.orDie),
);

export const CodePicture = Html.component({
  name: "CodePicture",
  props: Schema.Struct({ text: Schema.String, label: Schema.String }),
  model: Schema.Null,
  message: Message,
}).make({
  init: () => null,
  update: { Pressed: ($) => $.run(Hand.make({ text: $.props.text }).pipe(Command.asNoop)) },
  view: (h) => Button(h, { label: h.props.label, icon: "send", onPress: Message.Pressed() }),
});
