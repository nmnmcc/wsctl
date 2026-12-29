/** What is wrong with the network, or soon will be, that can be why somebody asks. Mostly there is nothing. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import { TicketId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ListIssuesAt extends UiHttpApi.QueryService<ListIssuesAt>()("staff/ListIssuesAt", {
  ...queries,
  group: "staffTickets",
  endpoint: "issues",
  refetchInterval: "1 minute",
}) {}

export const IssuesAt = Html.component({
  name: "IssuesAt",
  props: Schema.Struct({ ticketId: TicketId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    issues: { query: ListIssuesAt, args: ({ props: { ticketId } }) => ({ params: { id: ticketId } }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { issue: own } = words.messages.common;
      return h.div.class("issues-at stack stack-s").children(
        ...Array.map(
          Option.getOrElse(AsyncResult.value(h.queries.issues), Array.empty),
          ({ id, phase, startsAt, title }) => {
            const at = words.format.instant(startsAt);
            const name = words.translate(title);
            return Notice(
              h,
              phase === "current" ? "warn" : "info",
              h.div(
                visit.sees("NetworkIssue")
                  ? h.a.attr("href", StaffRoute.NetworkIssue.href({ params: { id } })).children(name)
                  : h.strong(name),
                h.div.class("small").children(phase === "current" ? own.since(at) : own.planned(at)),
              ),
              // Those who ask because of the same get the same answer.
              phase === "current" &&
                h.a
                  .attr("href", StaffRoute.Tickets.href({ search: { as: "table", issueId: id } }))
                  .children(texts.support.tickets.ofIssue),
            ).key(id);
          },
        ),
      );
    },
  })
  .pipe(Component.provide(ListIssuesAt.layer));
