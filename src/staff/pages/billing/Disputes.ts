/** Payments that customers dispute at their bank or at the payment provider, those that have to be answered first before the others. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { Filter, FilterChoice, FilterSpan, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Day } from "#components/Show";
import { DisputeBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { DisputeCause } from "#domain/Disputes";
import type { ViewConditions } from "#domain/SavedViews";
import { gatewayChoices, moduleName } from "#localization/Cells";
import { disputeReason } from "#localization/Disputed";

import { addresses, queries } from "../../Client.ts";
import { CustomerLink, InvoiceNumber } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { Selection } from "../../Selection.ts";
import { stateCondition, stateViews } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ListDisputes extends UiHttpApi.QueryService<ListDisputes>()("staff/ListDisputes", {
  ...queries,
  group: "staffBilling",
  endpoint: "disputes",
}) {}

class CountDisputes extends UiHttpApi.QueryService<CountDisputes>()("staff/CountDisputes", {
  ...queries,
  group: "staffBilling",
  endpoint: "disputeCounts",
}) {}

export const Disputes = Html.component({
  name: "Disputes",
  props: Schema.Struct({ route: StaffRoute.subset(["Disputes"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    disputes: {
      query: ListDisputes,
      args: ({ props: { route } }) => ({ query: Struct.omit(route.search, ["saving"]) }),
    },
    counts: {
      query: CountDisputes,
      args: ({ props: { route } }) => ({ query: Struct.pick(route.search, ["customerId", "invoiceId"]) }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { document, vocabulary } = messages;
      const { billing, titles } = texts;
      const own = billing.disputes;
      const { before, saving, ...filter } = h.props.route.search;
      const states = vocabulary.disputeState;
      const counts = AsyncResult.value(h.queries.counts);
      const parts = [
        FilterText({ label: billing.transactions.search, name: "search", value: filter.search }),
        FilterChoice({
          label: own.reason,
          name: "cause",
          value: filter.cause,
          options: Array.map(DisputeCause.literals, (value) => ({ value, label: vocabulary.disputeCause[value] })),
        }),
        FilterChoice({
          label: billing.money.processor,
          name: "gateway",
          value: filter.gateway,
          options: gatewayChoices(words.naming),
        }),
        FilterSpan({
          label: own.opened,
          from: { name: "from", value: filter.from },
          until: { name: "until", value: filter.until },
        }),
      ];

      const listed: ViewConditions = { _tag: "Disputes", filter };
      return Page(h, {
        props: { title: titles.Disputes },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                DownloadButton(h, visit.site, {
                  label: texts.reports.exports.export,
                  look: "side",
                  path: addresses.staffBilling.disputeFile({ query: Struct.omit(filter, ["order"]) }),
                }),
              ],
            }),
            SavedViews(h, {
              props: {
                label: own.state,
                tabs: stateViews(words, {
                  names: states,
                  counts: Option.getOrElse(counts, () => ({})),
                  all: Option.getOrUndefined(Option.map(counts, Struct.get("all"))),
                  now: filter.state,
                  href: (state) =>
                    StaffRoute.Disputes.href({
                      search: {
                        ...Struct.pick(filter, ["customerId", "invoiceId"]),
                        ...(state === undefined ? {} : { state }),
                      },
                    }),
                }),
                list: "Disputes",
                asked: listed,
                parts: [stateCondition("state", own.state, states), ...parts],
                saving,
              },
            }),
            Filter(h, ...parts),
            Selection(h, {
              props: { customerId: filter.customerId, by: [filter.invoiceId], whole: StaffRoute.Disputes.href() },
            }),
            Loaded(h, words, h.queries.disputes, (disputes) =>
              h.div.class("stack").children(
                Table(h, words, {
                  rows: disputes.entries,
                  key: ({ id }) => id,
                  empty: { text: own.none, add: null },
                  columns: [
                    {
                      name: billing.quote.number,
                      cell: ({ gateway, id, reference }) =>
                        h.div.children(
                          h.a.attr("href", StaffRoute.Dispute.href({ params: { id } })).children(reference),
                          h.div.class("faint small").children(moduleName(gateway, words.naming)),
                        ),
                    },
                    { name: titles.Customer, cell: ({ customer }) => CustomerLink(h, words, visit, customer) },
                    {
                      name: titles.Invoice,
                      cell: ({ invoices }) =>
                        h.div.children(
                          Array.map(invoices, (invoice) =>
                            h.div.key(invoice.id).children(InvoiceNumber(h, words, visit, invoice)),
                          ),
                        ),
                    },
                    { name: own.reason, cell: (dispute) => disputeReason(words.messages, dispute) },
                    { name: own.opened, cell: ({ createdAt }) => Day(h, words, format.dayOf(createdAt)) },
                    {
                      name: own.dueBy,
                      cell: ({ dueBy, state }) =>
                        dueBy === null || state !== "answer"
                          ? null
                          : h.span.class("late").children(Day(h, words, format.dayOf(dueBy))),
                    },
                    { name: own.state, cell: ({ state }) => DisputeBadge(h, words, state) },
                    {
                      name: billing.fee,
                      isNumber: true,
                      cell: ({ fee }) => (fee === null || fee.amount === 0 ? null : format.money(fee)),
                    },
                    { name: document.amount, isNumber: true, cell: ({ amount }) => format.money(amount) },
                  ],
                }),
                Pager(h, before, disputes, (more) => StaffRoute.Disputes.href({ search: { ...filter, ...more } }), {
                  asked: listed,
                }),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListDisputes.layer, CountDisputes.layer]));
