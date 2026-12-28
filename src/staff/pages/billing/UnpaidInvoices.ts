/** What is still to be paid for something else that staff look at, such as a service. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import type { Failure } from "#components/Failure";
import { Loaded } from "#components/Loaded";
import { Part, PartLink } from "#components/Record";
import { Breaking, Day } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { Refused } from "#domain/Errors";
import { CustomerId, ServiceId } from "#domain/Ids";
import { purchasesName } from "#localization/Purchases";

import { queries } from "../../Client.ts";
import { InvoiceNumber, type Reader } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { InvoiceState } from "./InvoiceState.ts";

class ListUnpaid extends UiHttpApi.QueryService<ListUnpaid>()("staff/ListUnpaidInvoices", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoices",
}) {}

/** The unpaid invoices of a customer or of one of their services. What has been due for longest comes first. */
export const UnpaidInvoices = Html.component({
  name: "UnpaidInvoices",
  props: Schema.Struct({
    of: Schema.Union([Schema.Struct({ customerId: CustomerId }), Schema.Struct({ serviceId: ServiceId })]),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    invoices: {
      query: ListUnpaid,
      args: ({ props: { of } }) => ({
        query: { ...of, status: "unpaid" as const, order: { by: "dueOn" as const, isDescending: false } },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document } = messages;
      return Loaded(h, words, h.queries.invoices, ({ entries, next }) => {
        if (!Array.isReadonlyArrayNonEmpty(entries)) return h.span.attr("hidden", "");
        const amount = Amount.sumAll(Array.map(entries, ({ balance }) => balance.amount));
        const { currency } = entries[0].balance;
        return Part(
          h,
          {
            title: texts.sales.service.unpaid,
            more: PartLink(h, words, {
              href: StaffRoute.Invoices.href({ search: { ...h.props.of, status: "unpaid" } }),
              label: common.all,
              of: texts.sales.service.unpaid,
            }),
          },
          Table(h, words, {
            rows: entries,
            key: ({ id }) => id,
            empty: { add: null },
            columns: [
              { name: texts.titles.Invoice, cell: (invoice) => InvoiceNumber(h, words, visit, invoice) },
              {
                name: texts.sales.orders.contents,
                cell: ({ about }) => Breaking(h, purchasesName(words, about)),
              },
              { name: document.dueOn, isShort: true, cell: ({ dueOn }) => Day(h, words, dueOn) },
              {
                name: texts.sales.state,
                isShort: true,
                cell: (invoice) => InvoiceState(h, words, texts, invoice),
              },
              { name: document.balance, isNumber: true, cell: ({ balance }) => format.money(balance) },
            ],
            // Of so many that they are not all here, the list of invoices says what they come to.
            sums:
              next === null
                ? [{ label: document.total, value: format.money({ amount, currency }), isTotal: true }]
                : [],
          }),
        );
      });
    },
  })
  .pipe(Component.provide(ListUnpaid.layer));

const isRefused = Schema.is(Refused);

/** The invoices that something on offer for a service waits for, if the rules forbid it only because they are unpaid. */
export const WaitsFor = <M>(
  h: Html.H<M>,
  { sees }: Reader,
  serviceId: ServiceId,
  result: AsyncResult.AsyncResult<unknown, Failure>,
) =>
  sees("Invoices") &&
  Option.exists(Option.filter(AsyncResult.error(result), isRefused), ({ rule }) => rule === "invoice_renewal_exists") &&
  UnpaidInvoices(h, { props: { of: { serviceId } } });
