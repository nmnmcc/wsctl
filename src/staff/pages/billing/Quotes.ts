/** The quotes that staff have written. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { Filter, FilterChoice, FilterSpan, FilterText } from "#components/Filter";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { Head } from "#components/Record";
import { Several } from "#components/Several";
import { Day, Moment, Status } from "#components/Show";
import { QuoteBadge } from "#components/Status";
import { Views } from "#components/Views";
import { Words } from "#components/Words";

import { addresses, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Selection } from "../../Selection.ts";
import { stateViews } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { QuoteRecipient } from "./QuoteRecipient.ts";

class ListQuotes extends UiHttpApi.QueryService<ListQuotes>()("staff/ListQuotes", {
  ...queries,
  group: "staffQuotes",
  endpoint: "list",
}) {}

class CountQuotes extends UiHttpApi.QueryService<CountQuotes>()("staff/CountQuotes", {
  ...queries,
  group: "staffQuotes",
  endpoint: "counts",
}) {}

class ListSenders extends UiHttpApi.QueryService<ListSenders>()("staff/ListQuoteSenders", {
  ...queries,
  group: "staffQuotes",
  endpoint: "senders",
}) {}

export const Quotes = Html.component({
  name: "Quotes",
  props: Schema.Struct({ route: StaffRoute.subset(["Quotes"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    quotes: { query: ListQuotes, args: ({ props: { route } }) => ({ query: route.search }) },
    senders: { query: ListSenders, args: () => ({}) },
    counts: {
      query: CountQuotes,
      args: ({ props: { route } }) => ({ query: Struct.omit(route.search, ["before", "stage"]) }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, document, vocabulary } = words.messages;
      const { billing, sales, titles } = texts;
      const own = billing.quotes;
      const { search } = h.props.route;
      const { before, ...filter } = search;
      const { customerId } = filter;
      const counts = AsyncResult.value(h.queries.counts);
      const stages = vocabulary.quoteStage;
      const senders = Option.getOrElse(AsyncResult.value(h.queries.senders), Array.empty);

      return Page(h, {
        props: { title: titles.Quotes },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                Opening(h, {
                  props: {
                    label: titles.NewQuote,
                    look: "main",
                    icon: "add",
                    href: StaffRoute.NewQuote.href({
                      search: customerId === undefined ? {} : { customer: customerId },
                    }),
                  },
                }),
                DownloadButton(h, visit.site, {
                  label: texts.reports.exports.export,
                  path: addresses.staffQuotes.file({ query: filter }),
                }),
              ],
            }),
            Views(
              h,
              sales.state,
              stateViews(words, {
                names: {
                  delivered: stages.delivered,
                  draft: stages.draft,
                  accepted: stages.accepted,
                  lost: stages.lost,
                  on_hold: stages.on_hold,
                  withdrawn: stages.withdrawn,
                },
                counts: Option.getOrElse(counts, () => ({})),
                all: Option.getOrUndefined(Option.map(counts, Struct.get("all"))),
                now: search.stage,
                href: (stage) =>
                  StaffRoute.Quotes.href({
                    search: { ...Struct.omit(filter, ["stage"]), ...(stage === undefined ? {} : { stage }) },
                  }),
              }),
            ),
            Filter(
              h,
              FilterText({ label: own.search, name: "search", value: search.search }),
              // Whoever is the only one who sends quotes has nothing to choose.
              senders.length > 1 &&
                FilterChoice({
                  label: billing.quote.contact,
                  name: "senderId",
                  value: search.senderId,
                  options: Array.map(senders, ({ id, name }) => ({ value: id, label: name })),
                }),
              FilterSpan({
                label: document.validUntil,
                from: { name: "endsFrom", value: search.endsFrom },
                until: { name: "endsUntil", value: search.endsUntil },
              }),
            ),
            Selection(h, { props: { customerId, whole: StaffRoute.Quotes.href() } }),
            Loaded(h, words, h.queries.quotes, (quotes) =>
              h.div.class("stack").children(
                Several(
                  h,
                  words,
                  { rows: quotes.entries, name: ({ subject }) => subject, actions: false },
                  List(h, words, {
                    label: titles.Quotes,
                    rows: quotes.entries,
                    name: ({ subject }) => subject,
                    href: ({ id }) => StaffRoute.Quote.href({ params: { id } }),
                    empty: Array.isReadonlyArrayEmpty(Struct.keys(filter)) ? common.nothing : common.notFound,
                    first: { name: titles.Quote },
                    about: (row, { number }) => [row.div.class("faint small").children(number)],
                    columns: [
                      {
                        name: own.recipient,
                        cell: (row, { recipient }) => QuoteRecipient(row, words, visit, recipient),
                      },
                      {
                        name: sales.state,
                        cell: (row, { isExpired, stage }) =>
                          isExpired && stage === "delivered"
                            ? Status(row, "quiet", own.expired)
                            : QuoteBadge(row, words, stage),
                      },
                      {
                        name: billing.quote.opened,
                        // Of a draft there is nothing to open, and of a file nobody knows it.
                        cell: (_, { openings, recipient, sentOn }) =>
                          sentOn === null || recipient._tag === "Prospect" ? null : words.format.number(openings),
                      },
                      {
                        name: billing.quote.lastOpened,
                        cell: (row, { openedAt }) => (openedAt === null ? null : Moment(row, words, openedAt)),
                      },
                      {
                        name: document.validUntil,
                        cell: (row, { isExpired, stage, validUntil }) =>
                          row.span
                            .class(isExpired && stage === "delivered" && "late")
                            .children(Day(row, words, validUntil)),
                      },
                      {
                        name: billing.quote.reminder,
                        cell: (row, { remindOn }) => (remindOn === null ? null : Day(row, words, remindOn)),
                      },
                      {
                        name: document.total,
                        isNumber: true,
                        cell: (_, { total }) => words.format.money(total),
                      },
                    ],
                  }),
                ),
                Pager(h, before, quotes, (more) => StaffRoute.Quotes.href({ search: { ...filter, ...more } })),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListQuotes.layer, ListSenders.layer, CountQuotes.layer]));
