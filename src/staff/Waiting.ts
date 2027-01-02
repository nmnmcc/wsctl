/** What waits for whoever looks at the pages, by the page that has it. */
import { Array, Number, Record } from "effect";
import { UiHttpApi } from "effect/ui";

import { type Finding, problemsIn } from "#domain/Health";
import type { Overview } from "#domain/Reports";
import type { QueueKind } from "#domain/Vocabulary";
import type { QueueCounts } from "#domain/Workbench";

import { outside, queries } from "./Client.ts";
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

/**
 * How the installation is, for the menu. Finding that out takes longer than most pages do, so none waits for it: the
 * browser asks once the page is there, and again after a while, as it changes by itself.
 */
export class WatchHealth extends UiHttpApi.QueryService<WatchHealth>()("staff/WatchHealth", {
  ...outside,
  refetchInterval: "5 minutes",
  group: "overview",
  endpoint: "health",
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
  /** What is not well with the installation, as soon as that is known. */
  findings: ReadonlyArray<Finding> | undefined,
): Readonly<Record<string, number>> => ({
  ...Record.fromEntries(
    Array.flatMap(queue, ({ entries, kind }) => {
      const place = placeOf[kind];
      return place === undefined ? [] : [[place, entries] as const];
    }),
  ),
  Queue: Number.sumAll(Array.map(queue, ({ entries }) => entries)),
  Health: findings === undefined ? failures : problemsIn(findings),
});
