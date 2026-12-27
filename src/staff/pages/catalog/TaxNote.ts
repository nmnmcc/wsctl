/** Whether what is written as a price has the taxes in it, beside the fields for prices. */
import { Schema } from "effect";
import { Html } from "effect/ui/html";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

export const TaxNote = Html.component({
  name: "TaxNote",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts, visit: Visit },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, visit } = h.reads;
    const { added, included } = texts.setup.hub.now;
    // Where no taxes are charged there is nothing to tell apart.
    return h.p.class("faint").children(visit.taxes && (visit.taxInclusive ? included : added));
  },
});
