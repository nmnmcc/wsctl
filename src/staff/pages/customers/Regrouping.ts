/** What another group would change for customers, said before anybody is put into it. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Regrouping } from "#domain/Accounts";
import { CustomerId } from "#domain/Ids";

import { queries } from "../../Client.ts";

export class ForeseeGrouping extends UiHttpApi.QueryService<ForeseeGrouping>()("staff/ForeseeGrouping", {
  ...queries,
  group: "customers",
  endpoint: "foreseeGrouping",
}) {}

/** What the group that is chosen changes for each of them, as soon as the server has said it. */
export const Foreseen = Html.component({
  name: "ForeseenGrouping",
  props: Schema.Struct({ customers: Schema.Array(CustomerId), groupId: Regrouping.fields.groupId }),
  model: Schema.Null,
  message: Schema.Never,
  queries: { found: { query: ForeseeGrouping, args: ({ props }) => ({ payload: props }) } },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ found: Option.getOrElse(AsyncResult.value(p.queries.found), Array.empty) }),
});
