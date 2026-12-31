/** What a service for sales taxes was told of an invoice and of what corrects it, beside the tax that these say. */
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Day } from "#components/Show";
import { SubmissionBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { Amount } from "#domain/Amount";
import type { StaffInvoiceView } from "#domain/Invoices";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

export const TaxRecords = <M>(
  h: Html.H<M>,
  words: Wording,
  { billing: { taxRecords: own }, connections: { carried } }: StaffTexts,
  { taxRecords, total: { currency } }: StaffInvoiceView,
) => {
  const { document, vocabulary } = words.messages;
  const money = (amount: Amount) => words.format.money({ amount, currency });
  return Part(
    h,
    { title: own.title },
    Table(h, words, {
      rows: taxRecords,
      key: ({ id }) => id,
      empty: { add: null },
      columns: [
        {
          name: carried.document,
          cell: ({ kind, number, service }) =>
            h.div(
              document.numbered(vocabulary.documentKind[kind], number),
              h.div.class("faint small").children(moduleName(service, words.naming)),
            ),
        },
        { name: own.countsOn, cell: ({ countsOn }) => Day(h, words, countsOn) },
        { name: own.charged, isNumber: true, cell: ({ charged }) => money(charged) },
        { name: own.told, isNumber: true, cell: ({ tax }) => (tax === null ? "–" : money(tax)) },
        { name: carried.state, cell: ({ state }) => SubmissionBadge(h, words, state) },
      ],
    }),
  );
};
