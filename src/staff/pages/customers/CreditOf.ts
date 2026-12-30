/** What a customer has left with the operator: how it came about, what they want to have paid out, and the way to change it. */
import { Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CreditReason } from "#domain/Credit";
import { CustomerId } from "#domain/Ids";
import { Money } from "#domain/Money";

import { queries } from "../../Client.ts";
import { changerOf } from "../../Crediting.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { PayoutsOf } from "../billing/PayoutsOf.ts";
import { CreditForm } from "./CreditForm.ts";
import { withoutForm } from "./PayMethodsOf.ts";

class ListCredit extends UiHttpApi.QueryService<ListCredit>()("staff/ListCustomerCredit", {
  ...queries,
  group: "staffBilling",
  endpoint: "credit",
}) {}

export const CreditOf = Html.component({
  name: "CreditOf",
  props: Schema.Struct({
    route: StaffRoute.subset(["CustomerBilling"]),
    customer: Schema.Struct({ id: CustomerId, name: Schema.String }),
    credit: Money,
    unpaid: Money,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    changes: {
      query: ListCredit,
      args: ({
        props: {
          route: { params, search },
        },
      }) => ({ params, query: search.before === undefined ? {} : { before: search.before } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { credit: own } = texts.customers;
      const { credit, customer, route, unpaid } = h.props;
      const { params } = route;
      const search = withoutForm(route.search);
      const mayChange = visit.may("billing.change");
      const isOpen = mayChange && route.search.form === "credit";
      return h.div.class("stack stack-l").children(
        Part(
          h,
          {
            title: own.title,
            more:
              mayChange &&
              h.a
                .attr("href", StaffRoute.CustomerBilling.href({ params, search: { ...search, form: "credit" } }))
                .children(own.change),
          },
          Front(h, {
            props: { title: isOpen ? own.change : null, name: "form" },
            slots: {
              form: isOpen
                ? CreditForm(h, {
                    props: {
                      id: customer.id,
                      credit,
                      unpaid,
                      back: StaffRoute.CustomerBilling.href({ params, search }),
                    },
                  })
                : null,
            },
          }),
          Loaded(h, words, h.queries.changes, (changes) =>
            h.div.class("stack").children(
              Table(h, words, {
                rows: changes.entries,
                key: ({ id }) => id,
                empty: { text: own.unchanged, add: null },
                columns: [
                  {
                    name: own.reason,
                    cell: (change) => {
                      const { createdAt, invoiceId, reason } = change;
                      const text = CreditReason.match(reason, messages.credit(format));
                      return h.div(
                        invoiceId === null
                          ? text
                          : h.a.attr("href", StaffRoute.Invoice.href({ params: { id: invoiceId } })).children(text),
                        h.div
                          .class("faint small")
                          .children(Recent(h, words, createdAt), ` · ${changerOf(words, change, customer.name)}`),
                      );
                    },
                  },
                  { name: own.amount, isNumber: true, cell: ({ amount }) => format.money(amount) },
                ],
              }),
              Pager(h, search.before, changes, (more) =>
                StaffRoute.CustomerBilling.href({ params, search: { ...search, ...more } }),
              ),
            ),
          ),
        ),
        PayoutsOf(h, { props: { customerId: customer.id, source: "credit" } }),
      );
    },
  })
  .pipe(Component.provide(ListCredit.layer));
