/** What is said beside something that somebody is busy with. */
import { layer } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Notice } from "#components/Show";
import { Wrong } from "#components/Submission";

/** A field that alone knows what was typed in it. */
const Draft = Html.component({
  name: "Draft",
  props: Schema.Struct({ label: Schema.String }),
  model: Schema.String,
  message: UiSchema.TaggedEnum({ Typed: { text: Schema.String } }),
}).make({
  init: () => "",
  update: { Typed: (_, { text }) => text },
  view: (h, text) =>
    h.input
      .attrs({ "aria-label": h.props.label, value: text })
      .on("input", ({ value: next }) => ({ _tag: "Typed", text: next })),
});

const kinds = ["div", "section", "form", "p", "aside"] as const;
const places = ["before", "between", "after"] as const;

/** Two elements of one kind with a field in each, and a place where something is said once it is asked for. */
const Desk = Html.component({
  name: "Desk",
  props: Schema.Struct({ kind: Schema.Literals(kinds), place: Schema.Literals(places) }),
  model: Schema.Struct({ isRefused: Schema.Boolean }),
  message: UiSchema.TaggedEnum({ Pressed: {} }),
}).make({
  init: () => ({ isRefused: false }),
  update: { Pressed: ($) => ({ isRefused: !$.model.isRefused }) },
  view: (h, { isRefused }) => {
    const { kind, place } = h.props;
    const said = (here: typeof place) =>
      isRefused && here === place && [Wrong(h, "This does not work."), Notice(h, "info", h.p("Try it later."))];
    return h.main(
      said("before"),
      h.el(kind).children(Draft(h, { key: "first", props: { label: "First" } })),
      said("between"),
      h.el(kind).children(Draft(h, { key: "second", props: { label: "Second" } })),
      said("after"),
      h.button.on("click", { _tag: "Pressed" }).children("Send"),
    );
  },
});

const fields = ["First", "Second"] as const;

layer(TestHost.layer(), { buildPerTest: true })("A notice", (it) => {
  for (const kind of kinds) {
    for (const place of places) {
      it.effect(`that comes or goes ${place} two of ${kind} leaves what was typed there`, () =>
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(Desk, { kind, place });
          for (const name of fields) yield* play.type(HtmlLocator.label(name), `Into the ${name}`);
          for (const count of [2, 0]) {
            yield* play.click(HtmlLocator.role("button", { name: "Send" }));
            yield* play.expect(Locator.className("notice")).toHaveCount(count);
            for (const name of fields) yield* play.expect(HtmlLocator.label(name)).toHaveValue(`Into the ${name}`);
          }
        }),
      );
    }
  }
});
