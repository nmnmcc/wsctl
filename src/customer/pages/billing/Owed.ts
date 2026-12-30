/** What is to be paid: until when, by what it is charged, and what is suspended if nobody pays. */
import { Array } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Day } from "#components/Show";
import { InvoiceBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import { isPaying } from "#domain/Hold";
import type { OwnInvoiceEntry } from "#domain/Invoices";
import { isLate } from "#domain/Reference";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { purchasesName } from "#localization/Purchases";

import { queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Charged } from "./Charged.ts";
import { waysToPay } from "./PayLink.ts";

export class GetOwed extends UiHttpApi.QueryService<GetOwed>()("customer/GetOwed", {
  ...queries,
  group: "billing",
  endpoint: "owed",
}) {}

/** Nobody pays again while a payment is under way. */
export const isPayable = ({ hold, status }: OwnInvoiceEntry): boolean => status === "unpaid" && !isPaying(hold);

/** Where it goes on: to the ways to pay, or to where the money goes whose transfer is waited for. */
export const nextOf = (
  { billing: { invoice: own, invoices } }: CustomerTexts,
  invoice: OwnInvoiceEntry,
): { readonly label: string; readonly href: string } | null => {
  const { awaited, hold, id } = invoice;
  if (isPayable(invoice)) return { label: invoices.pay, href: waysToPay(id) };
  return hold === "Transfer" && awaited !== null && awaited.gateway !== null
    ? {
        label: own.transfer.details,
        href: CustomerRoute.BankTransfer.href({ params: { id, gateway: awaited.gateway } }),
      }
    : null;
};

const NextLink = <M>(
  h: Html.H<M>,
  { messages: { common } }: Wording,
  texts: CustomerTexts,
  invoice: OwnInvoiceEntry,
) => {
  const next = nextOf(texts, invoice);
  if (next === null) return null;
  const link = h.a
    .attrs({ href: next.href, "aria-label": common.about(next.label, invoice.number ?? "") })
    .children(next.label);
  return isPayable(invoice) ? h.strong(link) : link;
};

const numberLink = <M>(h: Html.H<M>, { id, number }: OwnInvoiceEntry) =>
  h.a
    .class("number")
    .attr("href", CustomerRoute.Invoice.href({ params: { id } }))
    .children(number);

/** The unpaid invoices with all that there is to know of them. */
export const OwedTable = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: CustomerTexts,
  invoices: ReadonlyArray<OwnInvoiceEntry>,
) => {
  const { format, messages } = words;
  const { owed: own, invoices: listed } = texts.billing;
  return Table(h, words, {
    rows: invoices,
    key: ({ id }) => id,
    empty: { text: own.empty, add: null },
    columns: [
      { name: own.number, cell: (invoice) => numberLink(h, invoice) },
      { name: own.contents, cell: ({ about }) => purchasesName(words, about) },
      { name: own.due, cell: ({ dueOn }) => Day(h, words, dueOn) },
      { name: listed.status, cell: (invoice) => InvoiceBadge(h, words, invoice) },
      { name: own.charge, cell: ({ charge }) => charge !== null && Charged(h, words, charge.method, charge.day) },
      {
        name: own.suspension,
        cell: ({ suspendsOn }) => suspendsOn !== null && Day(h, words, suspendsOn),
      },
      { name: messages.document.amount, cell: ({ balance }) => format.money(balance), isNumber: true },
      { name: null, cell: (invoice) => NextLink(h, words, texts, invoice) },
    ],
  });
};

/** The same in half of the page, for invoices of which none is late. */
export const OwedBrief = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: CustomerTexts,
  invoices: ReadonlyArray<OwnInvoiceEntry>,
) => {
  const { format, messages } = words;
  const { owed: own, invoices: listed } = texts.billing;
  return Table(h, words, {
    rows: invoices,
    key: ({ id }) => id,
    empty: { text: own.empty, add: null },
    columns: [
      { name: own.number, cell: (invoice) => numberLink(h, invoice), room: 5.5 },
      { name: own.due, cell: ({ dueOn }) => Day(h, words, dueOn), room: 6 },
      ...(Array.some(invoices, ({ charge }) => charge !== null)
        ? [
            {
              name: own.charge,
              cell: ({ charge }: OwnInvoiceEntry) => charge !== null && Charged(h, words, charge.method, charge.day),
              room: 5.5,
            },
          ]
        : []),
      { name: messages.document.amount, cell: ({ balance }) => format.money(balance), isNumber: true },
      ...(Array.some(invoices, ({ hold }) => hold !== null)
        ? [
            {
              name: listed.status,
              cell: (invoice: OwnInvoiceEntry) => InvoiceBadge(h, words, invoice),
              room: 6,
            },
          ]
        : []),
      { name: null, cell: (invoice) => NextLink(h, words, texts, invoice), room: 4.5 },
    ],
  });
};

/** Whether any of what is owed is late. */
export const areLate = (words: Pick<Wording, "today">, invoices: ReadonlyArray<OwnInvoiceEntry>): boolean =>
  Array.some(invoices, (invoice) => isLate(invoice, words.today));
