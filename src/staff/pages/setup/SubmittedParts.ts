/** What a program for accounting has got of the documents of customers. */
import type { Html } from "effect/ui/html";

import { Opening } from "#components/Opening";
import { Part } from "#components/Record";
import { Recent } from "#components/Show";
import { SubmissionBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { ModuleName } from "#domain/Modules";
import type { SubmittedDocuments } from "#domain/Submissions";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";

type Reader = Parameters<typeof CustomerLink>[2];

/** How many came into the books this month, and how many did not come so far. */
export const submittedFigures = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { connections: { submitted: own } }: StaffTexts,
  { sees }: Reader,
  { entered, failed, waiting }: SubmittedDocuments,
) =>
  [
    [own.entered, format.number(entered)],
    [own.waiting, format.number(waiting)],
    // The failed jobs say why, and have it done again.
    [
      own.failed,
      failed > 0 && sees("Health")
        ? h.span(h.a.attr("href", StaffRoute.Health.href()).children(format.number(failed)))
        : format.number(failed),
    ],
  ] as const;

export const SubmittedPart = <M>(
  h: Html.H<M>,
  words: Wording,
  { connections: { carried, submitted: own }, logs, titles }: StaffTexts,
  reader: Reader,
  { latest }: SubmittedDocuments,
  name: ModuleName,
) => {
  const { common, document, vocabulary } = words.messages;
  return Part(
    h,
    {
      title: carried.documents,
      more: Opening(h, {
        key: "earlier",
        props: {
          label: own.earlier,
          href: StaffRoute.Connection.href({ params: { kind: "bookkeeper", name }, search: { earlier: "yes" } }),
          needs: "billing.change",
        },
      }),
    },
    Table(h, words, {
      rows: latest,
      key: ({ id }) => id,
      empty: { add: null },
      columns: [
        {
          name: carried.document,
          cell: ({ invoiceId, kind, number }) =>
            h.a
              .attr("href", StaffRoute.Invoice.href({ params: { id: invoiceId } }))
              .children(document.numbered(vocabulary.documentKind[kind], number)),
        },
        { name: titles.Customer, cell: ({ customer }) => CustomerLink(h, words, reader, customer) },
        { name: logs.when, cell: ({ settledAt }) => Recent(h, words, settledAt) },
        { name: carried.state, cell: ({ state }) => SubmissionBadge(h, words, state) },
        {
          name: null,
          isShort: true,
          cell: ({ address, number }) =>
            address === null
              ? null
              : h.a
                  .attrs({
                    href: address.href,
                    target: "_blank",
                    "aria-label": common.about(own.open, number),
                  })
                  .children(own.open),
        },
      ],
    }),
  );
};
