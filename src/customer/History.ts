/** What happened to something that the customer has, or to their account itself, the latest first. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Log } from "#components/Log";
import { Part } from "#components/Record";
import { Unfold } from "#components/Unfold";
import { Words } from "#components/Words";
import { RecordId } from "#domain/Matter";
import { activityText } from "#localization/ActivityText";

import { queries } from "./Client.ts";
import { Texts } from "./Texts.ts";

export class ReadHistory extends UiHttpApi.QueryService<ReadHistory>()("customer/ReadHistory", {
  ...queries,
  group: "account",
  endpoint: "history",
}) {}

/** So many of them are seen at once, so that what stands below stays within reach. */
const recent = 5;

export const History = Html.component({
  name: "History",
  props: Schema.Struct({ about: Schema.optionalKey(RecordId) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { history: { query: ReadHistory, args: ({ props }) => ({ query: Struct.pick(props, ["about"]) }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const told = AsyncResult.map(h.queries.history, ({ entries }) =>
        Array.map(entries, ({ activity, by, createdAt, id, program }) => {
          const who = by.name ?? messages.vocabulary.actorKind[by.kind];
          return {
            key: id,
            when: format.instant(createdAt),
            who: program === null ? who : messages.byProgram(who, program),
            what: activityText(words, activity),
          };
        }),
      );
      const earlier = Array.drop(Option.getOrElse(AsyncResult.value(told), Array.empty), recent);
      return Part(
        h,
        { title: texts.frame.history },
        Loaded(h, words, told, (all) =>
          Array.isReadonlyArrayNonEmpty(all)
            ? Log(h, Array.take(all, recent))
            : h.p.class("faint").children(messages.common.nothing),
        ),
        Array.isReadonlyArrayNonEmpty(earlier) &&
          Unfold(h, messages.common.moreEffects(format.number(earlier.length)), Log(h, earlier)),
      );
    },
  })
  .pipe(Component.provide(ReadHistory.layer));
