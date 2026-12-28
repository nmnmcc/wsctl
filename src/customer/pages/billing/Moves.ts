/** What was paid for an invoice and what went back, below what is awaited and what comes by itself. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Day, Status } from "#components/Show";
import { HoldBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { OwnInvoiceView } from "#domain/Invoices";
import { addressIn, type SiteView } from "#domain/Site";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { moduleName } from "#localization/Cells";

import { addresses } from "../../Client.ts";
import { methodName } from "./Charged.ts";

export const Moves = <M>(
  h: Html.H<M>,
  words: Wording,
  site: Pick<SiteView, "url">,
  { billing: { invoices: list } }: CustomerTexts,
  {
    awaited,
    balance: { amount: balance, currency },
    charge,
    hold,
    payments,
  }: Pick<OwnInvoiceView, "awaited" | "balance" | "charge" | "hold" | "payments">,
) => {
  const { format, messages, naming } = words;
  const { document, vocabulary } = messages;
  const moves = [
    ...(awaited === null
      ? []
      : [
          {
            key: "awaited",
            day: null,
            way: awaited.gateway === null ? "" : moduleName(awaited.gateway, naming),
            state: HoldBadge(h, words, hold === "Transfer" ? "Transfer" : "Payment"),
            reference: awaited.reference ?? "",
            amount: balance,
            receipt: null,
          },
        ]),
    ...(charge === null
      ? []
      : [
          {
            key: "charge",
            day: charge.day,
            way: methodName(charge.method),
            state: Status(h, "quiet", list.scheduled),
            reference: "",
            amount: balance,
            receipt: null,
          },
        ]),
    ...Array.map(payments, (moved) => ({
      key: moved.id,
      day: moved.paidOn,
      way: moved.method === "" ? moduleName(moved.gateway, naming) : moved.method,
      state: h.span(vocabulary.transactionKind[moved.kind]),
      reference: moved.reference,
      amount: moved.amount,
      receipt: moved.kind === "payment" ? addresses.documents.receipt({ params: { id: moved.id } }) : null,
    })),
  ];
  return (
    Array.isReadonlyArrayNonEmpty(moves) &&
    Part(
      h,
      { title: document.payments },
      Table(h, words, {
        rows: moves,
        key: (one) => one.key,
        empty: { add: null },
        columns: [
          { name: document.day, cell: ({ day }) => day !== null && Day(h, words, day) },
          { name: document.method, cell: ({ way }) => way },
          { name: list.status, cell: ({ state }) => state },
          { name: document.reference, cell: ({ reference }) => reference },
          {
            name: document.amount,
            cell: ({ amount }) => format.money({ amount, currency }),
            isNumber: true,
          },
          ...(Array.some(moves, ({ receipt }) => receipt !== null)
            ? [
                {
                  name: null,
                  cell: ({ receipt }: (typeof moves)[number]) =>
                    receipt !== null &&
                    h.a
                      .attrs({ href: addressIn(site, receipt), rel: "external", download: "" })
                      .children(document.receipt),
                },
              ]
            : []),
        ],
      }),
    )
  );
};
