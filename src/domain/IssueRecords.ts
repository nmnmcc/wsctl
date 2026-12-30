/** Outages and planned work as staff see them: with drafts, with whom a mail has reached, and with what else happened meanwhile. */
import { Schema, Struct } from "effect";

import { orAllBut } from "./AllBut.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { MailState } from "./Campaigns.ts";
import { CompensationView } from "./Compensations.ts";
import { FailureEntry, RetriedEntry } from "./Failures.ts";
import { IssueUpdateId, NetworkIssueId, ServerId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Disturbance, IssuePhase, Measure, NetworkIssueEdit } from "./NetworkIssues.ts";
import { inParts } from "./Page.ts";
import { ServerHealth } from "./Servers.ts";
import { TicketEntry } from "./Support.ts";
import { TranslatedBody } from "./Translated.ts";
import { IssueKind, IssueStatus } from "./Vocabulary.ts";

/** Where an issue stands. Nothing is told of a draft yet. */
export const IssueStage = Schema.Literals(["current", "planned", "over", "draft"]);
export type IssueStage = typeof IssueStage.Type;

/** Which issues are asked for. */
export const NetworkIssueFilter = Schema.Struct({
  ...inParts(NetworkIssueId),
  stage: Schema.optionalKey(IssueStage),
  kind: Schema.optionalKey(orAllBut(IssueKind)),
  serverId: Schema.optionalKey(orAllBut(ServerId)),
  /** Words of the title, in any language. */
  search: Schema.optionalKey(Schema.String),
  /** The first and the last day on which it can have begun. */
  from: Schema.optionalKey(CalendarDate),
  until: Schema.optionalKey(CalendarDate),
});
export type NetworkIssueFilter = typeof NetworkIssueFilter.Type;

/** How many issues there are in each stage. */
export const IssueCounts = Schema.Record(IssueStage, Schema.Int);
export type IssueCounts = typeof IssueCounts.Type;

const known = {
  id: NetworkIssueId,
  ...NetworkIssueEdit.fields,
  /** Is missing as long as it is a draft. The last update has set it. */
  status: Schema.NullOr(IssueStatus),
  stage: IssueStage,
  /** Until it is over, that is only what is expected. */
  endsAt: Schema.NullOr(Schema.DateTimeUtc),
  /** By when more is told. */
  nextAt: Schema.NullOr(Schema.DateTimeUtc),
};

export const NetworkIssueRecord = Schema.Struct({
  ...known,
  /** The name that the server has for staff. */
  server: Schema.NullOr(Schema.String),
  /** How many were told by mail, by that of its updates which went to most of them. */
  mailed: Schema.Int,
});
export type NetworkIssueRecord = typeof NetworkIssueRecord.Type;

/** An issue that customers are told of, in short. */
export const ToldIssue = Schema.Struct({
  ...Struct.pick(NetworkIssueRecord.fields, ["id", "title", "kind", "startsAt", "endsAt"]),
  phase: IssuePhase,
});
export type ToldIssue = typeof ToldIssue.Type;

/** The same with what was told of it last, for whoever answers those who ask because of it. */
export const IssueAsAnswer = Schema.Struct({ ...ToldIssue.fields, body: TranslatedBody });
export type IssueAsAnswer = typeof IssueAsAnswer.Type;

/** Who wrote something, unless they are not there any more. */
const author = Schema.NullOr(Schema.String);

/** What can become of a mail about an issue. All of them are ordered at once. */
export const IssueMailState = MailState.pick(["ordered", "sent", "returned", "failed"]);

/** A ticket that was opened while something was wrong, and may be about that. */
export const IssueTicket = Schema.Struct(Struct.pick(TicketEntry.fields, ["id", "number", "subject", "status"]));
export type IssueTicket = typeof IssueTicket.Type;

/** An issue with all that was told of it, and what became of that. */
export const NetworkIssueDetail = Schema.Struct({
  ...known,
  /** The name of whoever looks after it. */
  assignee: Schema.NullOr(Schema.String),
  server: Schema.NullOr(Schema.Struct({ id: ServerId, name: Schema.String, answers: ServerHealth.fields.answers })),
  /** The latest first. */
  updates: Schema.Array(
    Schema.Struct({
      id: IssueUpdateId,
      status: IssueStatus,
      body: TranslatedBody,
      postedAt: Schema.DateTimeUtc,
      author,
      /** To how many it went as a mail. */
      mailed: Schema.Int,
    }),
  ),
  summary: Schema.NullOr(
    Schema.Struct({
      body: TranslatedBody,
      measures: Schema.Array(Measure),
      publishedAt: Schema.NullOr(Schema.DateTimeUtc),
      author,
    }),
  ),
  /** What became of its mails, as far as sent mails are kept, with those that tell of planned work again or of a summary. */
  mails: Schema.Record(IssueMailState, Schema.Int),
  /** What failed on the server from its begin to its end, the latest first, for whoever may see the logs. */
  failures: Schema.Array(FailureEntry),
  /** What does not work on the server yet and is tried again, as long as the issue lasts, for whoever may see the logs. */
  retried: Schema.Array(RetriedEntry),
  /** What was asked in that time and may be about it, the latest first, for whoever may see these tickets. */
  tickets: Schema.Array(IssueTicket),
  /** The credit that was given for it, for whoever may see what customers pay. */
  compensation: Schema.NullOr(CompensationView),
});
export type NetworkIssueDetail = typeof NetworkIssueDetail.Type;

/** Whom a mail about an issue would reach: one that is there, or one that is still to be written. */
export const AudienceQuery = Schema.Struct({
  kind: IssueKind,
  serverId: Schema.optionalKey(ServerId),
  /** Customers can follow a single issue, or not follow it. */
  issueId: Schema.optionalKey(NetworkIssueId),
});
export type AudienceQuery = typeof AudienceQuery.Type;

/** How many get a mail about an issue, and in which languages. */
export const IssueAudience = Schema.Struct({
  recipients: Schema.Int,
  /** The most frequent first. */
  languages: Schema.Array(Schema.Struct({ language: Language, recipients: Schema.Int })),
});
export type IssueAudience = typeof IssueAudience.Type;

/** A server with what was told of it in the last 90 days. What has no end lasts. */
export const DisturbedServer = Schema.Struct({
  id: ServerId,
  name: Schema.String,
  disturbances: Schema.Array(Disturbance),
});
export type DisturbedServer = typeof DisturbedServer.Type;
