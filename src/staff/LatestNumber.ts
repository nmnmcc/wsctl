/** On the page of a number that nothing has: which number the newest one has, by which one sees what a number looks like. */
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Figures } from "#components/Record";
import { type Numbered, NumberedKind } from "#domain/Numbered";

import { queries } from "./Client.ts";
import { pageOf } from "./Numbered.ts";
import { Texts } from "./Texts.ts";

class GetNumbered extends UiHttpApi.QueryService<GetNumbered>()("staff/GetNumbered", {
  ...queries,
  group: "overview",
  endpoint: "numbered",
}) {}

export const LatestNumber = Html.component({
  name: "LatestNumber",
  props: Schema.Struct({ kind: NumberedKind, number: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
  queries: { numbered: { query: GetNumbered, args: ({ props }) => ({ params: props }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { overview, titles } = h.reads.texts;
      const { kind, number } = h.props;
      const { id, latest } = Option.getOrElse(AsyncResult.value(h.queries.numbered), (): Numbered => ({
        id: null,
        latest: null,
      }));
      return Figures(h, [
        // The server leads on to it by itself. Whoever comes from another page of ours goes on from here.
        [titles[kind], id === null ? null : h.a.attr("href", pageOf(kind, id)).children(number)],
        [overview.notices.latestNumber, latest],
      ]);
    },
  })
  .pipe(Component.provide(GetNumbered.layer));
