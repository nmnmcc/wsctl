/** The money of a customer: what they owe and have, their statement, how they pay, and what is agreed with them. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Beside, Figures } from "#components/Record";
import { Words } from "#components/Words";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { CreditOf } from "./CreditOf.ts";
import { CustomerPage, GetCustomer } from "./Frame.ts";
import { PayMethodsOf } from "./PayMethodsOf.ts";
import { StatementOf } from "./StatementOf.ts";
import { CustomerTerms } from "./Terms.ts";
import { GetTotals, Totals } from "./Totals.ts";

export const CustomerBilling = Html.component({
  name: "CustomerBilling",
  props: Schema.Struct({ route: StaffRoute.subset(["CustomerBilling"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    customer: { query: GetCustomer, args: ({ props }) => ({ params: props.route.params }) },
    totals: { query: GetTotals, args: ({ props }) => ({ params: props.route.params }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { credit, fields, totals: own } = texts.customers;
      const { route } = h.props;
      const totals = Option.getOrNull(AsyncResult.value(h.queries.totals));
      const sums = totals?.money ?? null;
      const late = Array.findFirst(sums?.invoices ?? [], ({ standing }) => standing === "overdue");
      const overdue = Option.match(late, { onNone: () => 0, onSome: Struct.get("count") });
      return CustomerPage(h, h.reads, h.queries.customer, "CustomerBilling", (customer) => {
        const { address, group, id, money, name, status, terms } = customer;
        const marked = (text: string) => (overdue > 0 ? h.span.class("late").children(text) : text);
        return h.div.class("stack").children(
          money !== undefined &&
            Figures(h, [
              [fields.unpaid, marked(format.money(money.unpaid))],
              [own.standing.overdue, overdue === 0 ? null : marked(own.invoices(format.count(overdue)))],
              [credit.title, format.money(money.credit)],
              [own.received, sums === null ? null : format.money(sums.received)],
              [own.refunded, sums === null || sums.refunded.amount === 0 ? null : format.money(sums.refunded)],
              [own.fees, sums === null ? null : format.money(sums.fees)],
              [own.net, sums === null ? null : format.money(sums.net)],
            ]),
          Beside(
            h,
            [
              PayMethodsOf(h, { props: { route, country: address?.country ?? null } }),
              money !== undefined &&
                CreditOf(h, {
                  props: { route, customer: { id, name }, credit: money.credit, unpaid: money.unpaid },
                }),
              status !== "closed" && CustomerTerms(h, { props: { id, terms, group } }),
            ],
            StatementOf(h, { props: { customerId: id, asked: Struct.pick(route.search, ["from", "until"]) } }),
            totals !== null && Totals(h, { texts, visit, words }, id, totals),
          ),
        );
      });
    },
  })
  .pipe(Component.provide([GetCustomer.layer, GetTotals.layer]));
