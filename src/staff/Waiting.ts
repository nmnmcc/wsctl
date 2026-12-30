/** What waits for whoever looks at the pages, by the page that has it. */
import { Array, Number, Record } from "effect";
import { UiHttpApi } from "effect/ui";

import type { Overview } from "#domain/Reports";
import type { QueueKind } from "#domain/Vocabulary";
import type { QueueCounts } from "#domain/Workbench";

import { queries } from "./Client.ts";
import type { StaffRoute } from "./routes.ts";

export class GetCounts extends UiHttpApi.QueryService<GetCounts>()("staff/GetCounts", {
  ...queries,
  group: "overview",
  endpoint: "counts",
}) {}
/** How much there is of each kind in the queue of whoever looks. */
export class CountQueue extends UiHttpApi.QueryService<CountQueue>()("staff/CountQueue", {
  ...queries,
  group: "planning",
  endpoint: "queueCounts",
}) {}

/** The page of the menu below which each kind of what waits is found. What has no page there is in the queue alone. */
const placeOf: Readonly<Partial<globalThis.Record<QueueKind, StaffRoute["_tag"]>>> = {
  Ticket: "Tickets",
  Order: "Orders",
  Service: "Services",
  Cancellation: "Changes",
  Domain: "DomainFindings",
  Dispute: "Disputes",
  DataRequest: "DataRequests",
  Quote: "Quotes",
  DebitFile: "Debits",
  TaxReturn: "TaxReturns",
};

/**
 * How much waits on each page. It is what the queue of whoever looks has of it, so that the numbers of the menu come to
 * that of the queue, and go as the work is done. An overdue invoice waits for its customer, so it is not among them.
 */
export const waitingOf = (
  { failures = 0 }: Pick<Overview, "failures">,
  queue: QueueCounts["waiting"],
): Readonly<Record<string, number>> => ({
  ...Record.fromEntries(
    Array.flatMap(queue, ({ entries, kind }) => {
      const place = placeOf[kind];
      return place === undefined ? [] : [[place, entries] as const];
    }),
  ),
  Queue: Number.sumAll(Array.map(queue, ({ entries }) => entries)),
  Health: failures,
});
