/**
 * Tells the page around a form what the form holds, for what depends on it there. Within a control of the form it is the
 * other way round: it tells the form what the page has found or been sent.
 */
import { Equal, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

/** Says it once the form is there, which may have come back with what the browser has kept, and each time that it is different. */
export const saying = <Said, Written>(said: Schema.Codec<Said, Written>) => {
  const Events = UiSchema.TaggedEnum({ Said: { said } });
  return Html.component({
    name: "Saying",
    props: Schema.Struct({ said }),
    model: Schema.Null,
    message: UiSchema.TaggedEnum({ Changed: {} }),
    events: Events,
  }).make({
    init: ($) => $.set(null).emit(Events.Said({ said: $.props.said })),
    onPropsChange: ({ said: now }, previous) =>
      Equal.equals(now, previous.said) ? undefined : { _tag: "Changed" as const },
    update: { Changed: ($) => $.emit(Events.Said({ said: $.props.said })) },
    parts: () => ({}),
  });
};
