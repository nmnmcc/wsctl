/** Whether customers hear of it when their services are suspended on another day than they were told, and how many do. */
import { Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Check } from "#components/Control";
import { Words } from "#components/Words";

import { queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { Texts } from "../../Texts.ts";

class ForeseePublication extends UiHttpApi.QueryService<ForeseePublication>()("staff/ForeseePublication", {
  ...queries,
  group: "setup",
  endpoint: "foreseePublication",
}) {}

const Message = UiSchema.TaggedEnum({ Told: { tellsCustomers: Schema.Boolean } });

export const TellingCustomers = Html.component({
  name: "TellingCustomers",
  props: Schema.Struct({ suspendAfter: Schema.NullOr(Schema.Int), tellsCustomers: Schema.Boolean }),
  model: Schema.Null,
  message: Message,
  events: Message,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: ForeseePublication, args: ({ props }) => ({ payload: props }) } },
})
  .make({
    init: () => null,
    update: ($, told) => $.emit(told),
    view: (h) => {
      const { texts, words } = h.reads;
      return h.div.class("stack").children(
        Check(h, {
          name: "tellsCustomers",
          label: texts.setup.versions.tellCustomers,
          isChecked: h.props.tellsCustomers,
          onToggle: (tellsCustomers) => Message.Told({ tellsCustomers }),
        }),
        h.div.attr("role", "status").children(Consequences(h, words, texts, h.queries.found)),
      );
    },
  })
  .pipe(Component.provide([ForeseePublication.layer]));
