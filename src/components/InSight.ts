/** A name that is scrolled to as soon as it is there. */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

const Here = Html.ref("Here", "span");
const Message = UiSchema.TaggedEnum({ Seen: {} });

export const InSight = Html.component({
  name: "InSight",
  props: Schema.Struct({
    /** Whether it begins what is in sight then, or nothing moves further than it takes to see it. */
    block: Schema.Literals(["nearest", "start"]),
  }),
  model: Schema.Null,
  message: Message,
}).make({
  init: ($) => $.set(null).run(HtmlCommand.scrollIntoView(Here, () => Message.Seen(), $.props)),
  update: { Seen: () => null },
  parts: (p) => ({ name: p.part("span", (b) => b.ref(Here)) }),
});
