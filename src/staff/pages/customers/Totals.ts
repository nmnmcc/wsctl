/** What an account comes to: its invoices by standing, and how many of its records are still going. */
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { Facts } from "#components/Show";
import { Table } from "#components/Table";
import type { CustomerTotals, InvoiceStanding } from "#domain/Accounts";
import type { CustomerId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import type { Reads } from "./Frame.ts";

export class GetTotals extends UiHttpApi.QueryService<GetTotals>()("staff/GetCustomerTotals", {
  ...queries,
  group: "customers",
  endpoint: "totals",
}) {}

/** The standings that are a status of their own, and so a filter of the list of invoices. */
const statusOf = (standing: InvoiceStanding) => (standing === "open" || standing === "overdue" ? undefined : standing);

/** What stands on the page of the money itself is not in it. */
export const Totals = <M>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  id: CustomerId,
  { domains, money, months, services, tickets }: CustomerTotals,
) => {
  const { format } = words;
  const { titles } = texts;
  const { totals: own } = texts.customers;
  const said = (of: typeof services, inWords: typeof own.open) =>
    of === undefined ? null : inWords(format.count(of.going), format.count(of.all));
  return Part(
    h,
    { title: own.title },
    money !== undefined &&
      Table(h, words, {
        rows: money.invoices,
        key: ({ standing }) => standing,
        empty: { add: null },
        isFixed: true,
        columns: [
          {
            name: titles.Invoices,
            cell: ({ count, standing }) => {
              const status = statusOf(standing);
              return status === undefined || count === 0 || !visit.sees("Invoices")
                ? own.standing[standing]
                : h.a
                    .attr("href", StaffRoute.Invoices.href({ search: { customerId: id, status } }))
                    .children(own.standing[standing]);
            },
          },
          { name: own.count, cell: ({ count }) => format.number(count), isNumber: true },
          { name: own.sum, cell: ({ sum }) => format.money(sum), isNumber: true },
        ],
      }),
    Facts(h, [
      [titles.Services, said(services, own.live)],
      [titles.Domains, said(domains, own.live)],
      [titles.Quotes, said(money?.quotes, own.open)],
      [titles.Tickets, said(tickets, own.open)],
      [own.months, format.number(months)],
    ]),
  );
};
