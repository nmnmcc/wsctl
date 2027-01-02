/** What the operator has paid and what belongs to no customer, the latest first. */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterOrder, FilterText } from "#components/Filter";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Several } from "#components/Several";
import { Words } from "#components/Words";
import { type ExpenseEntry, ExpenseOrder } from "#domain/Expenses";

import { queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

class ListExpenses extends UiHttpApi.QueryService<ListExpenses>()("staff/ListExpenses", {
  ...queries,
  group: "expenses",
  endpoint: "list",
}) {}

const nameOf = ({ description }: ExpenseEntry) => description;

export const Expenses = Html.component({
  name: "Expenses",
  props: Schema.Struct({ route: StaffRoute.subset(["Expenses"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { expenses: { query: ListExpenses, args: ({ props: { route } }) => ({ query: route.search }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { common, document } = messages;
      const { billing, reports, setup, titles } = texts;
      const own = billing.expenses;
      const { before, ...filter } = h.props.route.search;
      const sorting = ExpenseOrder.sorting(h.props.route.search);
      return Page(h, {
        props: { title: titles.Expenses },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                Opening(h, {
                  props: {
                    label: titles.NewExpense,
                    look: "main",
                    needs: "billing.change",
                    href: StaffRoute.NewExpense.href(),
                  },
                }),
              ],
            }),
            Filter(
              h,
              FilterText({ label: own.search, name: "search", value: filter.search }),
              FilterOrder(sorting, {
                paid: billing.money.days.out,
                supplier: billing.suppliers.supplier,
                entered: own.entered,
              }),
            ),
            Loaded(h, words, h.queries.expenses, (expenses) =>
              h.div.class("stack").children(
                Several(
                  h,
                  words,
                  { rows: expenses.entries, name: nameOf, actions: false },
                  List(h, words, {
                    label: titles.Expenses,
                    rows: expenses.entries,
                    name: nameOf,
                    href: ({ id }) => StaffRoute.Expense.href({ params: { id } }),
                    sorting,
                    empty: Array.isReadonlyArrayEmpty(Struct.keys(Struct.omit(filter, ["order"])))
                      ? common.nothing
                      : common.notFound,
                    first: { name: own.purpose },
                    columns: [
                      {
                        name: billing.suppliers.supplier,
                        by: "supplier",
                        cell: (_row, { supplier }) => supplier,
                      },
                      { name: own.reference, cell: (_row, { reference }) => reference },
                      { name: billing.money.days.out, by: "paid", cell: (_row, { paidOn }) => format.day(paidOn) },
                      { name: setup.settings.books.account, cell: (_row, { account }) => account ?? "" },
                      {
                        name: reports.books.files,
                        isNumber: true,
                        cell: (_row, { files }) => (files === 0 ? "–" : format.number(files)),
                      },
                      {
                        name: document.amount,
                        isNumber: true,
                        cell: (_row, { amount }) => format.money(amount),
                      },
                    ],
                  }),
                ),
                Pager(h, before, expenses, (more) => StaffRoute.Expenses.href({ search: { ...filter, ...more } })),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide(ListExpenses.layer));
