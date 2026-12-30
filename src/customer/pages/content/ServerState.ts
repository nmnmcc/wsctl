/** How a server is, by what is told of it and by whether it answers, in one word. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { Status } from "#components/Show";
import type { Wording } from "#components/Words";
import type { IssuePhase, NetworkIssueView, NetworkServer } from "#domain/NetworkIssues";

/** What is told of a server now, or is planned on it. */
export const issuesOn = (
  issues: ReadonlyArray<NetworkIssueView>,
  { name }: NetworkServer,
  wanted: IssuePhase,
): ReadonlyArray<NetworkIssueView> => Array.filter(issues, ({ phase, server }) => phase === wanted && server === name);

export const ServerState = <M>(
  h: Html.H<M>,
  { messages }: Wording,
  issues: ReadonlyArray<NetworkIssueView>,
  server: NetworkServer,
) => {
  const { issueKind } = messages.vocabulary;
  const now = issuesOn(issues, server, "current");
  return Array.some(now, ({ kind }) => kind === "outage") ||
    Array.some(server.answers, ({ isAnswering }) => !isAnswering)
    ? Status(h, "bad", issueKind.outage)
    : Array.isReadonlyArrayNonEmpty(now)
      ? Status(h, "warn", issueKind.maintenance)
      : Status(h, "good", messages.network.fine);
};
