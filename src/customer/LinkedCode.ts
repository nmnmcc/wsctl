/** Says that a link has brought the code of a promotion along, on the pages where nothing has its price with it yet. */
import { Schema } from "effect";
import { Html } from "effect/ui/html";

import { Notice } from "#components/Show";
import { PromotionCode } from "#domain/Promotions";

import { Basket } from "./Basket.ts";
import { Texts } from "./Texts.ts";

export const LinkedCode = Html.component({
  name: "LinkedCode",
  props: Schema.Struct({ linked: PromotionCode }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts, basket: Basket },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { basket, texts } = h.reads;
    const { linked } = h.props;
    // Whoever has taken it out again knows that.
    return h.div
      .attr("role", "status")
      .children(basket.contents.promotion === linked && Notice(h, "info", texts.store.cart.codeKept(linked)));
  },
});
