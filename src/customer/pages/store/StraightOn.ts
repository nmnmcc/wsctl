/**
 * A link can lead straight on to the order. What it has chosen comes into the cart then without a form, unless the server
 * finds something wrong with it, which is said above the form.
 */
import { Schema } from "effect";
import { Command, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Failure } from "#components/Failure";
import { Look } from "#domain/Store";

import { Basket, Change, changing } from "../../Basket.ts";
import { CustomerRoute } from "../../routes.ts";
import { Trial, Wanted } from "./Trial.ts";

const Message = UiSchema.TaggedEnum({ Passed: { wanted: Wanted }, Failed: { failure: Failure } });

const { Checkout } = Router.navigable(CustomerRoute);

export const StraightOn = Html.component({
  name: "StraightOn",
  props: Schema.Struct({ wanted: Wanted, look: Look }),
  model: Schema.Struct({ failure: Schema.NullOr(Failure) }),
  message: Message,
  reads: { basket: Basket },
}).make({
  init: ($) =>
    $.set({ failure: null }).run(
      Trial.make($.props).pipe(
        Command.match({
          onSuccess: (wanted) => Message.Passed({ wanted }),
          onFailure: (failure) => Message.Failed({ failure }),
        }),
      ),
    ),
  update: {
    // Whoever goes back comes to the page from which the link has led, and not into the order once more.
    Passed: ($, { wanted }) =>
      $.send(Basket, changing(Change.Added({ ...wanted, isOnce: true }))).run(Checkout.replace().pipe(Command.asNoop)),
    Failed: (_, { failure }) => ({ failure }),
  },
  parts: (_, { failure }) => failure,
});
