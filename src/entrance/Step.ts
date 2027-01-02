/**
 * A step that takes the place of another on the same page. The focus goes
 * along to its first field, or to the step itself if there is nothing to fill
 * in, such as a secret that is shown once. Whoever types or listens would be
 * left behind otherwise, at a place that is not there any more.
 */
import { Effect, Option, Schema } from "effect";
import { Command, Component, Renderer } from "effect/ui";
import { Html } from "effect/ui/html";

const Place = Html.ref("Place", "div");

class FocusFirst extends Command.Service<FocusFirst>()("FocusFirst", { args: {} }) {
  static readonly layer = this.toLayer(() =>
    Renderer.Refs.use((refs) => refs.lookup(Place)).pipe(
      Effect.map(Option.map((place) => (place.querySelector<HTMLElement>("input, select, textarea") ?? place).focus())),
      Effect.asVoid,
    ),
  );
}

export const Step = Html.component({
  name: "Step",
  model: Schema.Null,
  message: Schema.Never,
  slots: ["step"],
})
  .make({
    init: ($) => $.set(null).run(FocusFirst.make({}).pipe(Command.asNoop)),
    update: ($) => $.model,
    view: (h) => h.div.class("next-step").ref(Place).attr("tabindex", "-1").children(h.slots.step),
  })
  .pipe(Component.provide(FocusFirst.layer));
