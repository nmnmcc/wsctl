/** Money that moved: what it paid, until when that lasts, and what went back of it. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Detail, Figures, Part } from "#components/Record";
import { Day, Status } from "#components/Show";
import { InvoiceBadge, OwnDomainBadge, OwnServiceBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { Amount } from "#domain/Amount";
import type { OwnPaymentView } from "#domain/OwnPayments";
import { keyOf } from "#domain/Purchases";
import { addressIn } from "#domain/Site";
import { paymentName } from "#localization/Cells";
import { purchasesName } from "#localization/Purchases";

import { addresses, queries } from "../../Client.ts";
import { History } from "../../History.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { PurchaseLinks } from "./PurchaseLinks.ts";

class GetPayment extends UiHttpApi.QueryService<GetPayment>()("customer/GetPayment", {
  ...queries,
  group: "billing",
  endpoint: "payment",
}) {}

export const PaymentMade = Html.component({
  name: "PaymentMade",
  props: Schema.Struct({ route: CustomerRoute.subset(["PaymentMade"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { payment: { query: GetPayment, args: ({ props: { route } }) => ({ params: route.params }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, naming } = words;
      const { document, vocabulary } = messages;
      const { corrections: ofNotes, invoice: ofInvoice, invoices: list, joint, owed } = texts.billing;

      const stateOf = ({ isStruck, kind }: OwnPaymentView) =>
        isStruck
          ? Status(h, "bad", vocabulary.transactionKind.strike)
          : Status(h, "good", kind === "payment" ? joint.paid : ofNotes.states.Refund);

      return LoadedPage(h, words, h.queries.payment, (payment) => {
        const { amount, credit, id, invoices, isStruck, kind, method, gateway, paidFor, paidOn, reference } = payment;
        const { related, taken } = payment;
        const { currency } = amount;
        const isReceived = kind === "payment" && !isStruck;
        const receiptFor = (query: { readonly invoice?: OwnPaymentView["invoices"][number]["id"] }) =>
          addresses.documents.receipt({ params: { id }, query });

        const parts = Part(
          h,
          { title: texts.titles.Invoices },
          Table(h, words, {
            rows: invoices,
            key: (invoice) => invoice.id,
            empty: { add: null },
            columns: [
              {
                name: list.invoice,
                cell: (invoice) =>
                  h.a.attr("href", CustomerRoute.Invoice.href({ params: { id: invoice.id } })).children(invoice.number),
              },
              { name: owed.contents, cell: ({ about }) => purchasesName(words, about) },
              { name: list.status, cell: (invoice) => InvoiceBadge(h, words, invoice) },
              ...(isReceived && invoices.length > 1
                ? [
                    {
                      name: document.receipt,
                      cell: (invoice: (typeof invoices)[number]) =>
                        h.a
                          .attrs({
                            href: addressIn(visit.site, receiptFor({ invoice: invoice.id })),
                            rel: "external",
                            download: "",
                            "aria-label": messages.common.about(document.receipt, invoice.number ?? ""),
                          })
                          .children("PDF"),
                    },
                  ]
                : []),
              { name: document.amount, cell: (invoice) => format.money(invoice.amount), isNumber: true },
            ],
            sums: [
              ...(credit.amount === 0
                ? []
                : [{ label: document.toCredit, value: format.money(credit), isTotal: false }]),
              { label: document.total, value: format.money(amount), isTotal: true },
            ],
          }),
        );

        const lasting =
          Array.isReadonlyArrayNonEmpty(paidFor) &&
          Part(
            h,
            { title: texts.titles.Products },
            Table(h, words, {
              rows: paidFor,
              key: ({ what }) => keyOf(what),
              empty: { add: null },
              columns: [
                {
                  name: texts.titles.Product,
                  cell: ({ what }) => PurchaseLinks(h, words, visit.session, { first: [what], count: 1 }),
                },
                {
                  name: list.status,
                  cell: ({ state }) =>
                    state._tag === "Service" ? OwnServiceBadge(h, words, state) : OwnDomainBadge(h, words, state),
                },
                { name: texts.renewals.form.until, cell: ({ until }) => until !== null && Day(h, words, until) },
                { name: list.nextDue, cell: ({ next }) => next !== null && Day(h, words, next.day) },
                {
                  name: document.amount,
                  cell: ({ next }) => next !== null && format.money(next.price),
                  isNumber: true,
                },
              ],
            }),
          );

        const others =
          Array.isReadonlyArrayNonEmpty(related) &&
          Part(
            h,
            { title: kind === "payment" ? texts.titles.Corrections : document.payments },
            Table(h, words, {
              rows: related,
              key: (other) => other.id,
              empty: { add: null },
              columns: [
                { name: document.day, cell: (other) => Day(h, words, other.paidOn) },
                { name: list.step, cell: (other) => vocabulary.transactionKind[other.kind] },
                {
                  name: document.reference,
                  cell: (other) =>
                    other.kind === "strike"
                      ? other.reference
                      : h.a
                          .attr("href", CustomerRoute.PaymentMade.href({ params: { id: other.id } }))
                          .children(other.reference),
                },
                {
                  name: document.amount,
                  cell: (other) => format.money({ amount: other.amount, currency }),
                  isNumber: true,
                },
              ],
            }),
          );

        return Page(h, {
          props: { title: document.numbered(vocabulary.transactionKind[kind], reference), isPrivate: true },
          view: (page) =>
            Detail(
              h,
              {
                title: page.title(h.h1),
                state: stateOf(payment),
                actions: [
                  isReceived && DownloadButton(h, visit.site, { label: document.receipt, path: receiptFor({}) }),
                ],
                figures: Figures(h, [
                  [document.method, paymentName({ gateway, method }, naming)],
                  [document.paidOn, Day(h, words, paidOn)],
                  [document.reference, reference],
                  [texts.titles.Invoices, format.number(invoices.length)],
                  [document.amount, format.money(amount)],
                  [paymentName({ gateway, method: "" }, naming), taken === null ? null : format.money(taken.amount)],
                  [
                    ofInvoice.rate,
                    taken === null
                      ? null
                      : ofInvoice.rateOf(
                          format.money({ amount: Amount.make(10 ** currency.decimals), currency }),
                          `${format.exchangeRate(taken.rate)} ${taken.amount.currency.code}`,
                        ),
                  ],
                ]),
                aside: [History(h, { props: { about: id } })],
              },
              parts,
              lasting,
              others,
            ),
        });
      });
    },
  })
  .pipe(Component.provide(GetPayment.layer));
