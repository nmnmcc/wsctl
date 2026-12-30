/** What was paid for an invoice and what went back, below what is awaited and what comes by itself. */
import { Array, Order } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Day, Status } from "#components/Show";
import { HoldBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { CalendarDate } from "#domain/CalendarDate";
import type { OwnInvoiceView } from "#domain/Invoices";
import { addressIn, type SiteView } from "#domain/Site";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { moduleName } from "#localization/Cells";

import { addresses } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { methodName } from "./Charged.ts";

const byDay = Order.mapInput(Order.String, ({ day }: { readonly day: CalendarDate }) => day);

export const Moves = <M>(
  h: Html.H<M>,
  words: Wording,
  site: Pick<SiteView, "url">,
  { billing: { invoices: list } }: CustomerTexts,
  {
    awaited,
    balance: { amount: balance, currency },
    charge,
    fromCredit,
    hold,
    payments,
  }: Pick<OwnInvoiceView, "awaited" | "balance" | "charge" | "fromCredit" | "hold" | "payments">,
) => {
  const { format, messages, naming } = words;
  const { document, vocabulary } = messages;
  const moves = [
    ...(awaited === null
      ? []
      : [
          {
            key: "awaited",
            day: awaited.on,
            way: awaited.gateway === null ? "" : moduleName(awaited.gateway, naming),
            state: HoldBadge(h, words, hold === "Transfer" ? "Transfer" : "Payment"),
            reference: awaited.reference ?? "",
            amount: balance,
            receipt: null,
            href: null,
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
            href: null,
          },
        ]),
    ...Array.sort(
      [
        ...Array.map(payments, (moved) => ({
          key: moved.id,
          day: moved.paidOn,
          way: moved.method === "" ? moduleName(moved.gateway, naming) : moved.method,
          state: h.span(vocabulary.transactionKind[moved.kind]),
          reference: moved.reference,
          amount: moved.amount,
          receipt:
            moved.kind === "payment" ? addresses.documents.receipt({ params: { id: moved.id }, query: {} }) : null,
          // What only puts the books right has no page of its own.
          href:
            moved.kind === "strike" || moved.kind === "restore"
              ? null
              : CustomerRoute.PaymentMade.href({ params: { id: moved.id } }),
        })),
        ...Array.map(fromCredit, ({ amount, day, id }) => ({
          key: id,
          day,
          way: document.credit,
          state: h.span(vocabulary.transactionKind[amount > 0 ? "payment" : "refund"]),
          reference: "",
          amount,
          receipt: null,
          href: null,
        })),
      ],
      byDay,
    ),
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
          // Of a payment that is under way this alone is always known.
          { name: list.status, isName: true, cell: ({ state }) => state },
          {
            name: document.reference,
            cell: ({ href, reference }) => (href === null ? reference : h.a.attr("href", href).children(reference)),
          },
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
