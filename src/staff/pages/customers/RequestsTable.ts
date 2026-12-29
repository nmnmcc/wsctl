/** Requests about the data of customers, in the list of all of them and beside what is kept about one. */
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Day, Recent } from "#components/Show";
import { DataRequestBadge } from "#components/Status";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { DataRequestEntry } from "#domain/DataRequests";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { CustomerLink, type Reader } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";

export class ListDataRequests extends UiHttpApi.QueryService<ListDataRequests>()("staff/ListDataRequests", {
  ...queries,
  group: "dataRequests",
  endpoint: "list",
}) {}

export const RequestsTable = <M>(
  h: Html.H<M>,
  { texts, visit, words }: { readonly texts: StaffTexts; readonly visit: Reader; readonly words: Wording },
  requests: ReadonlyArray<DataRequestEntry>,
  /** Whether all of them are of one customer, who is named elsewhere. */
  isOfOne = false,
) => {
  const { requests: own } = texts.customers;
  const { dataRequestKind } = words.messages.vocabulary;
  return Table(h, words, {
    rows: requests,
    key: ({ id }) => id,
    empty: { text: own.none, add: null },
    columns: [
      {
        name: own.kind,
        cell: ({ id, kind }) =>
          h.a.attr("href", StaffRoute.DataRequest.href({ params: { id } })).children(dataRequestKind[kind]),
      },
      ...(isOfOne
        ? []
        : [
            {
              name: texts.titles.Customer,
              cell: ({ customer }: DataRequestEntry) => CustomerLink(h, words, visit, customer),
            },
          ]),
      { name: own.askedAt, cell: ({ askedAt }) => Recent(h, words, askedAt) },
      { name: own.dueOn, cell: ({ dueOn, state }) => (state === "waiting" ? Day(h, words, dueOn) : null) },
      { name: own.state, cell: ({ state }) => DataRequestBadge(h, words, state) },
    ],
  });
};
