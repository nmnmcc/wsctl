/** What an access point was given for customers, and what became of it. */
import { Array, DateTime } from "effect";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Moment, Status } from "#components/Show";
import { DeliveryBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { CarriedDocuments } from "#domain/Peppol";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";

/** How it did this month, and for how many customers it is there. */
export const carriedFigures = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { connections: { carried: own }, titles }: StaffTexts,
  { customers, month }: CarriedDocuments,
) =>
  [
    [own.delivered, format.number(month.delivered)],
    [own.failed, month.failed === 0 ? "0" : Status(h, "bad", format.number(month.failed))],
    [titles.Customers, format.number(customers)],
  ] as const;

export const CarriedPart = <M>(
  h: Html.H<M>,
  words: Wording,
  { connections: { carried: own }, settings, titles }: StaffTexts,
  reader: Parameters<typeof CustomerLink>[2],
  { latest }: CarriedDocuments,
) => {
  const { document, vocabulary } = words.messages;
  return (
    Array.isReadonlyArrayNonEmpty(latest) &&
    Part(
      h,
      { title: own.documents },
      Table(h, words, {
        rows: latest,
        key: ({ id }) => id,
        empty: { add: null },
        columns: [
          {
            name: own.document,
            cell: ({ invoiceId, kind, number }) =>
              h.a
                .attr("href", StaffRoute.Invoice.href({ params: { id: invoiceId } }))
                .children(document.numbered(vocabulary.documentKind[kind], number)),
          },
          { name: titles.Customer, cell: ({ customer }) => CustomerLink(h, words, reader, customer) },
          { name: settings.setting.peppolId.label, cell: ({ receiver }) => receiver },
          { name: own.givenAt, cell: ({ givenAt }) => Moment(h, words, givenAt) },
          {
            name: own.took,
            isNumber: true,
            cell: ({ endedAt, givenAt }) =>
              endedAt === null ? "–" : words.format.duration(DateTime.distance(givenAt, endedAt)),
          },
          { name: own.state, cell: ({ state }) => DeliveryBadge(h, words, state) },
        ],
      }),
    )
  );
};
