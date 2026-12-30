/** Whom the mails about work at a server reach, and on which days they go out. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Effects } from "#components/Effects";
import { Words } from "#components/Words";
import { CalendarDate } from "#domain/CalendarDate";
import { mailDaysOf } from "#domain/Following";
import { ServerId } from "#domain/Ids";

import { Texts } from "../../Texts.ts";
import { CountAudience } from "../content/IssueForms.ts";

export const EventMails = Html.component({
  name: "EventMails",
  props: Schema.Struct({
    serverId: ServerId,
    startsOn: CalendarDate,
    /** Whether customers read of it at once, and not only shortly before it. */
    isMailed: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    audience: {
      query: CountAudience,
      args: ({ props: { serverId } }) => ({ query: { kind: "maintenance" as const, serverId } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const recipients = Option.map(AsyncResult.value(h.queries.audience), (found) => found.recipients);
      return h.div.attr("role", "status").children(
        Option.isSome(recipients) &&
          Effects(
            h,
            words,
            Array.map(mailDaysOf({ ...h.props, today: words.today }), (day) => ({
              icon: "mail",
              name: messages.common.about(texts.content.networkIssues.mails, format.number(recipients.value)),
              end: format.day(day),
            })),
          ),
      );
    },
  })
  .pipe(Component.provide(CountAudience.layer));
