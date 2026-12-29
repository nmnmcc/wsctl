/** Payments that customers dispute at their bank or at the payment provider, those that have to be answered first before the others. */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { Recent } from "#components/Show";
import { DisputeBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { DisputeState } from "#domain/Disputes";
import { moduleName } from "#localization/Cells";
import { disputeReason } from "#localization/Disputed";

import { queries } from "../../Client.ts";
import { CustomerLink, InvoiceNumber } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Selection } from "../../Selection.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ListDisputes extends UiHttpApi.QueryService<ListDisputes>()("staff/ListDisputes", {
  ...queries,
  group: "staffBilling",
  endpoint: "disputes",
}) {}

export const Disputes = Html.component({
  name: "Disputes",
  props: Schema.Struct({ route: StaffRoute.subset(["Disputes"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { disputes: { query: ListDisputes, args: ({ props: { route } }) => ({ query: route.search }) } },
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
      const { search } = h.props.route;

      return Page(h, {
        props: { title: titles.Disputes },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            Filter(
              h,
              FilterChoice({
                label: own.state,
                name: "state",
                value: search.state,
                options: Array.map(DisputeState.literals, (value) => ({
                  value,
                  label: vocabulary.disputeState[value],
                })),
              }),
            ),
            Selection(h, {
              props: { customerId: search.customerId, by: [search.invoiceId], whole: StaffRoute.Disputes.href() },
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
                    { name: own.opened, cell: ({ createdAt }) => Recent(h, words, createdAt) },
                    {
                      name: own.dueBy,
                      cell: ({ dueBy, state }) => (dueBy === null || state !== "answer" ? null : format.instant(dueBy)),
                    },
                    { name: own.state, cell: ({ state }) => DisputeBadge(h, words, state) },
                    { name: document.amount, isNumber: true, cell: ({ amount }) => format.money(amount) },
                  ],
                }),
                Pager(h, search.before, disputes, (more) =>
                  StaffRoute.Disputes.href({ search: { ...Struct.omit(search, ["before"]), ...more } }),
                ),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide(ListDisputes.layer));
