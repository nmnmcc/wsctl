/** One of few, of which each costs something else. */
import { layer } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";

import { RadioBoxes } from "#components/RadioBoxes";

const Message = Schema.TaggedStruct("Picked", {});

const Terms = Html.component({
  name: "Terms",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Message,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    h.main(
      RadioBoxes(h, {
        label: "Billed",
        name: "cycle",
        value: "monthly",
        onPick: () => Message.make({}),
        options: [{ value: "monthly", label: "Monthly", end: "€5.00", about: ["plus €9.00 setup fee"] }],
      }),
    ),
});

layer(TestHost.layer(), { buildPerTest: true })("One of few", (it) => {
  it.effect("is heard with what it costs before what comes to that", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Terms, {});
      yield* play.expect(HtmlLocator.role("radio", { name: /^Monthly ?€5\.00 ?plus €9\.00 setup fee$/u })).toExist();
    }),
  );
});
