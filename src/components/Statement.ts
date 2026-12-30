/** A statement of account as both sides show it: what was owed, each change with what is owed after it, and the end. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import * as Amount from "#domain/Amount";
import type { CorrectionId, InvoiceId } from "#domain/Ids";
import { invoiceOf, type Statement, type StatementLine } from "#domain/Statements";
import { lineText } from "#localization/Contents";

import { Figures } from "./Record.ts";
import { Day } from "./Show.ts";
import { Table } from "./Table.ts";
import type { Wording } from "./Words.ts";

/** What there was at the beginning, or a change of it. */
interface Row extends Pick<StatementLine, "balance" | "day"> {
  readonly key: string;
  readonly line: StatementLine | null;
}

interface Places {
  readonly invoice: (id: InvoiceId) => string;
  readonly correction?: (id: CorrectionId) => string;
}

/** What was owed before and is after, and what came between. */
export const StatementFigures = <M>(
  h: Html.H<M>,
  { format, messages }: Wording,
  { closing, lines, opening }: Statement,
) => {
  const { statement: own } = messages;
  const sum = (part: (amount: Amount.Amount) => Amount.Amount) =>
    format.money({ ...closing, amount: Amount.sumAll(Array.map(lines, ({ amount: { amount } }) => part(amount))) });
  return Figures(h, [
    [own.opening, format.money(opening)],
    [own.debit, sum((amount) => Amount.max(Amount.zero, amount))],
    [own.credit, sum((amount) => Amount.max(Amount.zero, Amount.negate(amount)))],
    [own.closing, format.money(closing)],
  ]);
};

/** Every change with what is owed after it, between what was owed before and what is owed at the end. */
export const StatementTable = <M>(
  h: Html.H<M>,
  words: Wording,
  { closing, lines, opening, span }: Statement,
  /** Where the reader is shown an invoice, and a note if that has a page of its own. */
  { correction, invoice: invoiceHref }: Places,
) => {
  const { format, messages } = words;
  const { statement: own } = messages;
  const money = (amount: Amount.Amount) => (amount <= 0 ? "" : format.money({ ...closing, amount }));
  const rows: Array.NonEmptyArray<Row> = [
    { key: "opening", line: null, day: span.from, balance: opening },
    ...Array.map(lines, (line, index) => ({ key: `${index}`, line, day: line.day, balance: line.balance })),
  ];
  return h.div.class("stack").children(
    Table(h, words, {
      rows,
      key: ({ key }) => key,
      columns: [
        { name: messages.document.day, isShort: true, cell: ({ day }) => Day(h, words, day) },
        {
          name: messages.document.description,
          isName: true,
          cell: ({ line }) => {
            if (line === null) return own.opening;
            const invoice = invoiceOf(line.change);
            const { about, text } = lineText(words, words.naming, line);
            const href =
              line.correctionId !== null && correction !== undefined
                ? correction(line.correctionId)
                : invoice === null
                  ? null
                  : invoiceHref(invoice);
            return h.div.children(
              href === null ? text : h.a.attr("href", href).children(text),
              about !== "" && h.div.class("faint small").children(about),
            );
          },
        },
        { name: own.debit, isNumber: true, cell: ({ line }) => (line === null ? null : money(line.amount.amount)) },
        {
          name: own.credit,
          isNumber: true,
          cell: ({ line }) => (line === null ? null : money(Amount.negate(line.amount.amount))),
        },
        { name: own.balance, isNumber: true, cell: ({ balance }) => format.money(balance) },
      ],
      total: [format.money(closing)],
      totalName: own.closing,
    }),
    closing.amount < 0 && h.p.class("faint small").children(own.inFavour),
  );
};
