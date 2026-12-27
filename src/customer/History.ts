/** What happened to something that the customer has, or to their account itself, the latest first. */
import { Array, Schema, Struct } from "effect";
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
      return Part(
        h,
        { title: texts.frame.history },
        Loaded(h, words, h.queries.history, ({ entries }) => {
          const told = Array.map(entries, ({ activity, by, createdAt, id }) => ({
            key: id,
            when: format.instant(createdAt),
            who: by.name ?? messages.vocabulary.actorKind[by.kind],
            what: activityText(words, activity),
          }));
          const earlier = Array.drop(told, recent);
          return Array.isReadonlyArrayNonEmpty(told)
            ? h.div
                .class("stack")
                .children(
                  Log(h, Array.take(told, recent)),
                  Array.isReadonlyArrayNonEmpty(earlier) &&
                    Unfold(h, messages.common.moreEffects(format.number(earlier.length)), Log(h, earlier)),
                )
            : h.p.class("faint").children(messages.common.nothing);
        }),
      );
    },
  })
  .pipe(Component.provide(ReadHistory.layer));
