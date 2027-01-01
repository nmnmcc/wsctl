/** Documents as they would be issued, drawn as the paper that the customer gets, while staff still write them. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { PartyLines } from "#components/PartyLines";
import type { Content } from "#components/Record";
import { Facts } from "#components/Show";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { OwnCorrectionView } from "#domain/Corrections";
import type { StaffInvoiceView } from "#domain/Invoices";
import type { Party } from "#domain/Party";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { type Sum, sumsOf } from "#localization/Sums";

interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
}

const Sheet = <M, Told extends Content<M>>(
  h: Html.H<M>,
  { texts, words }: Reads,
  {
    facts,
    lines,
    seller,
    sums,
    title,
  }: {
    readonly title: string;
    readonly seller: Party;
    readonly facts: Told;
    readonly lines: ReadonlyArray<{ readonly what: string; readonly amount: string }>;
    readonly sums: ReadonlyArray<Sum>;
  },
) => {
  const { document } = words.messages;
  const rows = Array.map(lines, (line, index) => ({ ...line, index }));
  return h.div.class("paper").children(
    h.div.children(
      h.div.class("row-apart").children(h.strong(seller.name), h.span.class("tag").children(texts.setup.mails.preview)),
      h.h2(title),
      facts,
      Table(h, words, {
        rows,
        key: ({ index }) => `${index}`,
        empty: { add: null },
        columns: [
          { name: document.description, cell: ({ what }) => what },
          { name: document.amount, isNumber: true, cell: ({ amount }) => amount },
        ],
        sums,
      }),
    ),
  );
};

/** A credit note or debit note, with what it takes from the invoice or adds to it. */
export const NoteSheet = <M>(
  h: Html.H<M>,
  reads: Reads,
  {
    amount: { currency },
    buyer,
    invoice,
    issuedOn,
    kind,
    lines,
    number,
    reason,
    seller,
    subtotal,
    taxes,
    total,
  }: OwnCorrectionView,
) => {
  const { format, messages } = reads.words;
  const { document, vocabulary } = messages;
  const money = (amount: Amount.Amount) => format.money({ amount, currency });
  const changed = (label: string, { now, was }: typeof total, isTotal = false) => ({
    label,
    value: money(Amount.subtract(now, was)),
    isTotal,
  });
  return Sheet(h, reads, {
    title: document.numbered(vocabulary.documentKind[kind], number),
    seller,
    facts: Facts(h, [
      [document.issuedOn, format.day(issuedOn)],
      [document.corrects, invoice?.number ?? null],
      [document.billTo, PartyLines(h, reads.words, buyer)],
      [document.reason, reason],
    ]),
    lines: Array.map(lines, ({ amount, description }) => ({ what: description, amount: money(amount) })),
    sums: [
      ...(Array.isReadonlyArrayEmpty(taxes) ? [] : [changed(document.net, subtotal)]),
      ...Array.map(taxes, ({ name, rate, ...tax }) =>
        changed(rate === null ? name : `${name} ${format.rate(rate)}`, tax),
      ),
      changed(document.total, total, true),
    ],
  });
};

/** An invoice, with what it takes the place of. */
export const InvoiceSheet = <M>(h: Html.H<M>, reads: Reads, invoice: StaffInvoiceView) => {
  const { format, messages } = reads.words;
  const { document, vocabulary } = messages;
  const { buyer, dueOn, isProforma, issuedOn, lines, number, replaces, seller, total } = invoice;
  const { currency } = total;
  return Sheet(h, reads, {
    title: document.numbered(vocabulary.documentKind[isProforma ? "proforma" : "invoice"], number ?? ""),
    seller,
    facts: Facts(h, [
      [document.invoicedOn, format.day(issuedOn)],
      [document.dueOn, format.day(dueOn)],
      [document.replaces, format.list(Array.map(replaces, (old) => old.number ?? ""))],
      [document.billTo, PartyLines(h, reads.words, buyer, invoice.fields)],
    ]),
    lines: Array.map(lines, ({ amount, what }) => ({ what, amount: format.money({ amount, currency }) })),
    sums: sumsOf({ ...invoice, currency, total: total.amount }, reads.words),
  });
};
