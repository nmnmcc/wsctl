/** What a quote offers, line by line, with the sums below. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import type { Amount } from "#domain/Amount";
import type { QuoteView } from "#domain/Quotes";
import { depositOf, detailsOf, sumsOf } from "#localization/Sums";

import { RateColumn } from "./BilledLine.ts";
import { Table } from "./Table.ts";
import type { Wording } from "./Words.ts";

export const QuoteLines = <M>(h: Html.H<M>, words: Wording, quote: Omit<QuoteView, "dueOn" | "withdrawal">) => {
  const { format, messages } = words;
  const { document } = messages;
  const money = (amount: Amount) => format.money({ amount, currency: quote.currency });
  // Two lines may say the same, so that only their place tells them apart.
  const rows = Array.map(quote.lines, (line, index) => ({ ...line, place: `${index}` }));
  return Table(h, words, {
    rows,
    key: ({ place }) => place,
    empty: { add: null },
    columns: [
      {
        name: document.description,
        cell: (line) =>
          h.div(
            line.description,
            ...Array.map(detailsOf(line, quote, words), (text) =>
              h.div.key(text).class("faint small written").children(text),
            ),
          ),
      },
      { name: document.quantity, cell: ({ quantity }) => format.number(quantity), isNumber: true },
      { name: document.unitPrice, cell: ({ unitPrice }) => money(unitPrice), isNumber: true },
      {
        name: document.discount,
        cell: ({ discount }) => (discount === 0 ? null : format.rate(discount)),
        isNumber: true,
      },
      ...RateColumn(words, rows),
      { name: document.amount, cell: ({ amount }) => money(amount), isNumber: true },
    ],
    sums: [...sumsOf(quote, words), ...depositOf(quote, words)],
  });
};
