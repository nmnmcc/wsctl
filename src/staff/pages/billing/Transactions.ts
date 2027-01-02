/** All money that came in, and all that went back, with what it comes to. */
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
import { currencyChoices } from "#components/Profile";
import { Head, Part } from "#components/Record";
import { Several } from "#components/Several";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { Money } from "#domain/Money";
import type { ViewConditions } from "#domain/SavedViews";
import { gatewayChoices, wayOf } from "#localization/Cells";

import { addresses, queries } from "../../Client.ts";
import { ForWhom } from "../../ForWhom.ts";
import { CustomerLink, InvoiceNumber } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { Selection } from "../../Selection.ts";
import { stateCondition, stateViews } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { PaymentState } from "./PaymentState.ts";

class ListTransactions extends UiHttpApi.QueryService<ListTransactions>()("staff/ListTransactions", {
  ...queries,
  group: "staffBilling",
  endpoint: "transactions",
}) {}
class SumTransactions extends UiHttpApi.QueryService<SumTransactions>()("staff/SumTransactions", {
  ...queries,
  group: "staffBilling",
  endpoint: "transactionSums",
}) {}

class CountTransactions extends UiHttpApi.QueryService<CountTransactions>()("staff/CountTransactions", {
  ...queries,
  group: "staffBilling",
  endpoint: "transactionCounts",
}) {}

/** A sum of a column in which most are nothing. */
const summed = ({ format }: Wording, sum: Money) => (sum.amount === 0 ? null : format.money(sum));
const negated = ({ amount, currency }: Money): Money => ({ amount: Amount.negate(amount), currency });

export const Transactions = Html.component({
  name: "Transactions",
  props: Schema.Struct({ route: StaffRoute.subset(["Transactions"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    transactions: {
      query: ListTransactions,
      args: ({ props: { route } }) => ({ query: Struct.omit(route.search, ["edit", "saving"]) }),
    },
    sums: {
      query: SumTransactions,
      args: ({ props: { route } }) => ({ query: Struct.omit(route.search, ["before", "edit", "saving"]) }),
    },
    counts: {
      query: CountTransactions,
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
      const { common, document, vocabulary } = messages;
      const { billing, titles } = texts;
      const { disputes, money, transactions: own } = billing;
      const { before, edit, saving, ...filter } = h.props.route.search;
      const counts = AsyncResult.value(h.queries.counts);
      const states = {
        in: own.directions.in,
        out: own.directions.out,
        credited: money.asCreditNow,
        disputed: disputes.disputed,
      };
      const parts = [
        FilterText({ label: own.search, name: "search", value: filter.search }),
        FilterSpan({
          label: common.spans.label,
          from: { name: "from", value: filter.from },
          until: { name: "until", value: filter.until },
        }),
        FilterChoice({
          label: document.method,
          name: "gateway",
          value: filter.gateway,
          options: gatewayChoices(words.naming),
        }),
        ...(visit.site.currencies.length > 1
          ? [
              FilterChoice({
                label: billing.balances.currency,
                name: "currency",
                value: filter.currency,
                options: currencyChoices(words, visit.site.currencies),
              }),
            ]
          : []),
      ];

      /** What all of them come to, on every page of the list. Money of two currencies is never added. */
      const sums = () =>
        Loaded(h, words, h.queries.sums, (all) => {
          if (!Array.isReadonlyArrayNonEmpty(all)) return h.section.attr("hidden", "");
          return Part(
            h,
            { title: own.sums },
            Table(h, words, {
              rows: all,
              key: ({ received }) => received.currency.code,
              columns: [
                { name: billing.balances.currency, cell: ({ received }) => received.currency.code },
                { name: own.directions.in, isNumber: true, cell: ({ received }) => summed(words, received) },
                { name: own.directions.out, isNumber: true, cell: ({ paidOut }) => summed(words, negated(paidOut)) },
                { name: own.fees, isNumber: true, cell: ({ fees }) => summed(words, negated(fees)) },
                {
                  name: own.net,
                  isNumber: true,
                  cell: ({ fees, paidOut, received: { amount, currency } }) =>
                    format.money({
                      amount: Amount.sumAll([amount, Amount.negate(paidOut.amount), Amount.negate(fees.amount)]),
                      currency,
                    }),
                },
              ],
            }),
          );
        });

      const listed: ViewConditions = { _tag: "Transactions", filter };
      return Page(h, {
        props: { title: titles.Transactions },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                Opening(h, {
                  props: {
                    label: titles.NewTransaction,
                    look: "main",
                    needs: "billing.change",
                    href:
                      filter.customerId === undefined
                        ? StaffRoute.Transactions.href({ search: { ...filter, edit: "new" } })
                        : StaffRoute.NewTransaction.href({ params: { id: filter.customerId } }),
                  },
                }),
                DownloadButton(h, visit.site, {
                  label: texts.reports.exports.export,
                  path: addresses.staffBilling.transactionFile({ query: filter }),
                }),
              ],
            }),
            ForWhom(h, { props: { of: "NewTransaction", isOpen: edit === "new" } }),
            SavedViews(h, {
              props: {
                label: disputes.state,
                tabs: stateViews(words, {
                  names: states,
                  counts: Option.getOrElse(counts, () => ({})),
                  all: Option.getOrUndefined(Option.map(counts, Struct.get("all"))),
                  now: filter.state,
                  href: (state) =>
                    StaffRoute.Transactions.href({
                      search: {
                        ...Struct.pick(filter, ["customerId", "invoiceId"]),
                        ...(state === undefined ? {} : { state }),
                      },
                    }),
                }),
                list: "Transactions",
                asked: listed,
                parts: [stateCondition("state", disputes.state, states), ...parts],
                saving,
              },
            }),
            Filter(h, ...parts),
            Selection(h, {
              props: { customerId: filter.customerId, by: [filter.invoiceId], whole: StaffRoute.Transactions.href() },
            }),
            Loaded(h, words, h.queries.transactions, (transactions) =>
              h.div.class("stack").children(
                Several(
                  h,
                  words,
                  { rows: transactions.entries, name: ({ reference }) => reference, actions: false },
                  List(h, words, {
                    label: titles.Transactions,
                    rows: transactions.entries,
                    name: ({ paidOn }) => format.day(paidOn),
                    href: ({ id }) => StaffRoute.Transaction.href({ params: { id } }),
                    empty: Array.isReadonlyArrayEmpty(Struct.keys(filter)) ? common.nothing : common.notFound,
                    first: { name: document.day },
                    columns: [
                      { name: titles.Customer, cell: (row, { customer }) => CustomerLink(row, words, visit, customer) },
                      {
                        name: own.for,
                        cell: (row, { credited, invoices, kind }) =>
                          row.div(
                            ...Array.map(invoices, (invoice) =>
                              row.div.key(invoice.id).children(InvoiceNumber(row, words, visit, invoice)),
                            ),
                            credited.amount !== 0 && row.div(money.creditNow(format.money(credited))),
                            kind !== "payment" &&
                              kind !== "payout" &&
                              row.div.class("faint small").children(vocabulary.transactionKind[kind]),
                          ),
                      },
                      { name: document.method, cell: (_, transaction) => wayOf(transaction, messages, words.naming) },
                      {
                        name: disputes.state,
                        cell: (row, transaction) => PaymentState(row, words, texts, transaction),
                      },
                      {
                        name: billing.fee,
                        isNumber: true,
                        cell: (_, { fee }) => (fee.amount === 0 ? null : format.money(fee)),
                      },
                      {
                        name: document.amount,
                        isNumber: true,
                        cell: (_, { amount }) => format.money(amount),
                      },
                    ],
                  }),
                ),
                Pager(
                  h,
                  before,
                  transactions,
                  (more) => StaffRoute.Transactions.href({ search: { ...filter, ...more } }),
                  { asked: listed },
                ),
                sums(),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListTransactions.layer, SumTransactions.layer, CountTransactions.layer]));
