/** What disturbs the operation or will: outages and planned work, what is told of them, and what was learned. */
import { DateTime, Predicate, Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { AdminId, IssueUpdateId, NetworkIssueId, ServerId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { ServiceName } from "./Reference.ts";
import { ServerHealth } from "./Servers.ts";
import { Line } from "./Text.ts";
import { FoundText, TranslatedBody, TranslatedLine } from "./Translated.ts";
import { IssueKind, type IssueStanding, IssueStatus, Priority, ServerPart } from "./Vocabulary.ts";

const issue = {
  title: TranslatedLine,
  kind: IssueKind,
  serverId: Schema.NullOr(ServerId),
  /** What of the server is affected. */
  parts: Schema.UniqueArray(ServerPart),
  priority: Priority,
  startsAt: Schema.DateTimeUtc,
  /** Who of the staff looks after it. They are told when more should have been told by now. Whoever tells of it first is it, if nobody is named. */
  assigneeId: Schema.NullOr(AdminId),
};

/** What is told of an issue at a time. It stays as it was written, and the next one says what has changed. */
export const IssueUpdateInput = Schema.Struct({
  status: IssueStatus,
  body: TranslatedBody,
  /** When it will be over, as far as that is known. What is resolved ended then, or now if this is missing. */
  endsAt: Schema.NullOr(Schema.DateTimeUtc),
  /** By when more is told. */
  nextAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Whether those who follow the server get it as a mail. */
  isMailed: Schema.Boolean,
});
export type IssueUpdateInput = typeof IssueUpdateInput.Type;

/** An issue with the first that is told of it. Without that it is a draft, which only staff see. */
export const NetworkIssueInput = Schema.Struct({ ...issue, update: Schema.NullOr(IssueUpdateInput) });
export type NetworkIssueInput = typeof NetworkIssueInput.Type;

/** What an issue is about. How it goes on is told by its updates. */
export const NetworkIssueEdit = Schema.Struct(issue);
export type NetworkIssueEdit = typeof NetworkIssueEdit.Type;

/** What is done so that something does not happen again. */
const measure = { day: CalendarDate, isDone: Schema.Boolean };
export const Measure = Schema.Struct({ name: TranslatedLine, ...measure });
export type Measure = typeof Measure.Type;

/** What had happened, why, and what is better since. */
export const IssueSummaryInput = Schema.Struct({
  body: TranslatedBody,
  measures: Schema.Array(Measure).check(Schema.isMaxLength(20)),
  /** Whether customers see it. */
  isPublished: Schema.Boolean,
});
export type IssueSummaryInput = typeof IssueSummaryInput.Type;

/** Who wrote something, unless they are not there any more. */
const author = Schema.NullOr(Schema.String);

/** Whether trouble is still ahead, is there now, or is over. */
export const IssuePhase = Schema.Literals(["planned", "current", "over"]);
export type IssuePhase = typeof IssuePhase.Type;

/** Work that was planned is over at its end, whether or not somebody says so. All else lasts until it is resolved. */
export const phaseOf = (
  { endsAt, startsAt, status }: Pick<NetworkIssueView, "endsAt" | "startsAt" | "status">,
  now: DateTime.Utc,
): IssuePhase =>
  status === "resolved" ||
  (status === "scheduled" && Predicate.isNotNull(endsAt) && DateTime.isLessThanOrEqualTo(endsAt, now))
    ? "over"
    : DateTime.isGreaterThan(startsAt, now)
      ? "planned"
      : "current";

const services = {
  /** The services of the reader on the server that it is about. */
  services: Schema.Array(ServiceName),
};

/**
 * How an issue stands for whoever reads of it. Work that was planned begins and ends by the clock, whether or not somebody
 * says so.
 */
export const standingOf = ({
  kind,
  phase,
  status,
}: Pick<NetworkIssueView, "kind" | "phase" | "status">): IssueStanding =>
  phase === "over"
    ? status === "resolved" && kind !== "maintenance"
      ? "resolved"
      : "ended"
    : status === "scheduled" && phase === "current"
      ? "in_progress"
      : status;

/** An issue in a list, as its readers see it. */
export const NetworkIssueView = Schema.Struct({
  id: NetworkIssueId,
  title: FoundText,
  kind: IssueKind,
  phase: IssuePhase,
  status: IssueStatus,
  /** The public name of the server that it is about, if it has one. */
  server: Schema.NullOr(Line),
  startsAt: Schema.DateTimeUtc,
  /** When it will be over as far as that is known, or when it was. */
  endsAt: Schema.NullOr(Schema.DateTimeUtc),
  ...services,
});
export type NetworkIssueView = typeof NetworkIssueView.Type;

export const IssueUpdate = Schema.Struct({
  id: IssueUpdateId,
  status: IssueStatus,
  body: FoundText,
  postedAt: Schema.DateTimeUtc,
});
export type IssueUpdate = typeof IssueUpdate.Type;

/** What was learned from an issue, once staff have published it. */
export const IssueSummary = Schema.Struct({
  body: FoundText,
  measures: Schema.Array(Schema.Struct({ name: FoundText, ...measure })),
  publishedAt: Schema.DateTimeUtc,
  author,
});
export type IssueSummary = typeof IssueSummary.Type;

/** An issue with all that is told of it. */
export const NetworkIssuePage = Schema.Struct({
  ...NetworkIssueView.fields,
  /** What of the server is affected. */
  parts: Schema.Array(ServerPart),
  /** What of the server answers at the moment, as far as that is known. */
  answers: ServerHealth.fields.answers,
  /** By when more is told. */
  nextAt: Schema.NullOr(Schema.DateTimeUtc),
  /** The latest first. */
  updates: Schema.Array(IssueUpdate),
  summary: Schema.NullOr(IssueSummary),
  /** The credit that the account of the reader gets for it, if it has hit them and they may see that. */
  compensation: Schema.NullOr(Schema.Struct({ amount: Money, givenAt: Schema.NullOr(Schema.DateTimeUtc) })),
});
export type NetworkIssuePage = typeof NetworkIssuePage.Type;

/** An issue in short, as every page tells of it. */
export const IssueNotice = Schema.Struct(
  Struct.pick(NetworkIssueView.fields, ["id", "title", "kind", "phase", "startsAt", "services"]),
);
export type IssueNotice = typeof IssueNotice.Type;

/** What a server was not there for, or not reliably. */
export const Disturbance = Schema.Struct(Struct.pick(NetworkIssueView.fields, ["kind", "startsAt", "endsAt"]));
export type Disturbance = typeof Disturbance.Type;

/** A server as the page with the state of the network shows it. */
export const NetworkServer = Schema.Struct({
  id: ServerId,
  name: Line,
  ...ServerHealth.fields,
  ...services,
  /** What was told of it in the last 90 days. What has no end lasts. */
  disturbances: Schema.Array(Disturbance),
});
export type NetworkServer = typeof NetworkServer.Type;
