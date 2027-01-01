/** A credit note or debit note: what is on it, what it changed about its invoice, and where that went what it took back. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { DownloadButton } from "#components/Button";
import { ElectronicButtons } from "#components/Electronic";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { PartyLines } from "#components/PartyLines";
import { Detail, Figures, Part } from "#components/Record";
import { Day, Facts, Notice, Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { isReceived } from "#domain/Electronic";
import { creditContents, destinationName } from "#localization/Cells";

import { addresses, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { CorrectionState } from "./CorrectionState.ts";
import { DestinationForm, RefundCorrection } from "./Destination.ts";

class GetCorrection extends UiHttpApi.QueryService<GetCorrection>()("customer/GetCorrection", {
  ...queries,
  group: "billing",
  endpoint: "correction",
}) {}

export const Correction = Html.component({
  name: "Correction",
  props: Schema.Struct({ route: CustomerRoute.subset(["Correction"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { correction: { query: GetCorrection, args: ({ props: { route } }) => ({ params: route.params }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, naming } = words;
      const { document, vocabulary } = messages;
      const { corrections: own, invoice: ofInvoice, invoices } = texts.billing;
      return LoadedPage(h, words, h.queries.correction, (note) => {
        const { amount, back, destination, einvoice, id, invoice, issuedOn, kind, lines, number, reason, syntaxes } =
          note;
        const { isHeld, underWay, uses } = note;
        const { currency } = amount;
        const money = (value: Amount.Amount) => format.money({ amount: value, currency });
        const rows = Array.map(lines, (line, index) => ({ ...line, index }));
        const sums = [
          ...(Array.isReadonlyArrayEmpty(note.taxes) ? [] : [{ name: document.net, ...note.subtotal }]),
          ...Array.map(note.taxes, ({ name, rate, ...change }) => ({
            name: rate === null ? name : `${name} ${format.rate(rate)}`,
            ...change,
          })),
          { name: document.total, ...note.total },
        ];
        return Page(h, {
          props: { title: document.numbered(vocabulary.documentKind[kind], number), isPrivate: true },
          view: (page) =>
            Detail(
              h,
              {
                title: page.title(h.h1),
                state:
                  underWay === null
                    ? CorrectionState(h, words, texts, note)
                    : Status(h, "warn", own.underWay(format.money(underWay))),
                actions: [
                  !isHeld &&
                    DownloadButton(h, visit.site, {
                      label: "PDF",
                      path: addresses.documents.correction({ params: { id } }),
                    }),
                  ...(isReceived(einvoice) && !isHeld
                    ? ElectronicButtons(h, words, visit.site, syntaxes, (syntax) =>
                        addresses.documents.correctionXml({ params: { id, syntax } }),
                      )
                    : []),
                ],
                notices: [isHeld && Notice(h, "info", ofInvoice.held)],
                figures: Figures(h, [
                  [document.issuedOn, Day(h, words, issuedOn)],
                  [
                    invoices.invoice,
                    invoice === null
                      ? null
                      : h.a
                          .attr("href", CustomerRoute.Invoice.href({ params: { id: invoice.id } }))
                          .children(invoice.number),
                  ],
                  [own.reason, reason],
                  [own.destination, destination === null ? null : destinationName(words, naming, destination)],
                  [document.amount, format.money(amount)],
                ]),
                aside: [
                  back !== null && DestinationForm(h, words, texts, { id, back }),
                  Part(
                    h,
                    { title: own.details },
                    Facts(h, [
                      [document.billTo, PartyLines(h, words, note.buyer)],
                      [ofInvoice.issuer, PartyLines(h, words, note.seller)],
                    ]),
                  ),
                ],
              },
              Part(
                h,
                { title: texts.billing.owed.contents },
                Table(h, words, {
                  rows,
                  key: ({ index }) => `${index}`,
                  empty: { add: null },
                  columns: [
                    { name: document.description, cell: ({ description }) => description },
                    { name: document.amount, cell: (line) => money(line.amount), isNumber: true },
                  ],
                }),
              ),
              Part(
                h,
                { title: ofInvoice.title(invoice?.number ?? "") },
                Table(h, words, {
                  rows: sums,
                  key: ({ name }) => name,
                  empty: { add: null },
                  columns: [
                    { name: own.part, cell: ({ name }) => name },
                    { name: own.was, cell: ({ was }) => money(was), isNumber: true },
                    { name: own.change, cell: ({ now, was }) => money(Amount.subtract(now, was)), isNumber: true },
                    { name: own.now, cell: ({ now }) => money(now), isNumber: true },
                  ],
                }),
              ),
              Array.isReadonlyArrayNonEmpty(uses) &&
                Part(
                  h,
                  { title: own.uses },
                  Table(h, words, {
                    rows: uses,
                    key: (use) => use.id,
                    empty: { add: null },
                    columns: [
                      { name: document.day, cell: ({ createdAt }) => Recent(h, words, createdAt) },
                      {
                        name: texts.billing.owed.contents,
                        cell: (use) => creditContents(words, naming, { ...use, paidBy: null }),
                      },
                      {
                        name: document.amount,
                        cell: (use) => format.moneyChange({ amount: use.amount, currency }),
                        isNumber: true,
                        isBeside: true,
                      },
                      { name: own.left, cell: ({ left }) => money(left), isNumber: true },
                    ],
                  }),
                ),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetCorrection.layer, RefundCorrection.layer]));
