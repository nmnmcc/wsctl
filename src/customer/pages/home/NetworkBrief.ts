/** How the servers are, how they were in the last days, and what is planned on them. */
import { Array, DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Part, PartLink } from "#components/Record";
import { Status as State } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { availabilityOf, daysShown } from "#domain/Availability";
import type { NetworkServer } from "#domain/NetworkIssues";

import { queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class ListServers extends UiHttpApi.QueryService<ListServers>()("customer/home/ListServers", {
  ...queries,
  group: "content",
  endpoint: "networkServers",
}) {}
class ListIssues extends UiHttpApi.QueryService<ListIssues>()("customer/home/ListIssues", {
  ...queries,
  group: "content",
  endpoint: "networkIssues",
}) {}

export const NetworkBrief = Html.component({
  name: "NetworkBrief",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    servers: { query: ListServers, args: () => ({}) },
    issues: { query: ListIssues, args: ({ reads: { words } }) => ({ query: { language: words.language } }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { issueKind } = messages.vocabulary;
      const { status: own } = texts.content;
      const issues = Option.getOrElse(AsyncResult.value(h.queries.issues), Array.empty);
      const isOn = ({ name }: NetworkServer, wanted: "current" | "planned") =>
        Array.filter(issues, ({ phase, server }) => phase === wanted && server === name);
      const StateOf = (server: NetworkServer) => {
        const now = isOn(server, "current");
        return Array.some(now, ({ kind }) => kind === "outage") ||
          Array.some(server.answers, ({ isAnswering }) => !isAnswering)
          ? State(h, "bad", issueKind.outage)
          : Array.isReadonlyArrayNonEmpty(now)
            ? State(h, "warn", issueKind.maintenance)
            : State(h, "good", messages.network.fine);
      };
      return Loaded(h, words, h.queries.servers, (servers) =>
        Part(
          h,
          {
            title: texts.titles.Status,
            more: PartLink(h, words, {
              href: CustomerRoute.Status.href(),
              label: words.messages.common.seeAll,
              of: texts.titles.Status,
            }),
          },
          Table(h, words, {
            rows: servers,
            key: ({ id }) => id,
            // Without servers there is still something to say of the network.
            empty: {
              text: Option.match(
                Array.findFirst(issues, ({ phase }) => phase === "current"),
                { onNone: () => messages.network.fine, onSome: ({ kind }) => issueKind[kind] },
              ),
              add: null,
            },
            columns: [
              { name: own.server, cell: ({ name }) => name },
              { name: own.state, isShort: true, isBeside: true, cell: StateOf },
              {
                name: format.days(daysShown),
                isNumber: true,
                cell: ({ disturbances }) => format.rate(availabilityOf(disturbances, format.here(words.openedAt)).rate),
              },
              {
                name: issueKind.maintenance,
                isNumber: true,
                cell: (server) =>
                  Option.match(
                    Array.head(Array.sortWith(isOn(server, "planned"), ({ startsAt }) => startsAt, DateTime.Order)),
                    {
                      onNone: () => null,
                      onSome: ({ endsAt, startsAt }) =>
                        endsAt === null ? format.instant(startsAt) : format.instants({ from: startsAt, until: endsAt }),
                    },
                  ),
              },
            ],
          }),
        ),
      );
    },
  })
  .pipe(Component.provide([ListServers.layer, ListIssues.layer]));
