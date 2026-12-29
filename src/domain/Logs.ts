/** What happened, for the staff: who did what, what other systems were asked, and which work was given up. */
import { Array, Schema, String, Struct } from "effect";

import { Activity } from "./Activity.ts";
import { type Doings, doingsIn, EventArea, EventName } from "./Hooks.ts";
import { ActivityId, AdminId, FailureId, MailAccountId, MistakeId, ModuleLogId, OccasionId, ServerId } from "./Ids.ts";
import { IncomingEntry, IncomingView } from "./Incoming.ts";
import { Task } from "./Job.ts";
import { StaffMailEntry, StaffMailView } from "./Mail.ts";
import { LogFilter, Matter, RecordId } from "./Matter.ts";
import { Money } from "./Money.ts";
import { Network } from "./Network.ts";
import { CustomerName, OrderName, UserName } from "./Reference.ts";
import { Device } from "./Sessions.ts";
import { some } from "./Several.ts";
import { HostName, Line } from "./Text.ts";
import { Trouble } from "./Trouble.ts";
import { ActorKind } from "./Vocabulary.ts";

export const ActivityEntry = Schema.Struct({
  id: ActivityId,
  actor: ActorKind,
  /** The administrator or the person who acted. */
  name: Schema.NullOr(Schema.String),
  /** What the API key is called with which a program acted for them. */
  program: Schema.NullOr(Schema.String),
  /** Whose account it was about. */
  customer: Schema.NullOr(CustomerName),
  /** Whom it was about, if it was how someone signs in. */
  person: Schema.NullOr(UserName),
  activity: Activity,
  ip: Schema.String,
  createdAt: Schema.DateTimeUtc,
});
export type ActivityEntry = typeof ActivityEntry.Type;

/** A time that a panel, a registrar or a processor was asked something. */
export const ModuleLogEntry = Schema.Struct({
  id: ModuleLogId,
  /** The records that it was about. */
  matters: Schema.Array(Matter),
  /** Whose account it was about. */
  customer: Schema.NullOr(CustomerName),
  module: Schema.String,
  /** The server that was asked, as several can have the same panel. */
  server: Schema.NullOr(Schema.Struct({ id: ServerId, name: Schema.String })),
  action: Schema.String,
  failed: Schema.Boolean,
  /** How long the answer took, in milliseconds. What another system tells by itself took none. */
  took: Schema.NullOr(Schema.Int),
  createdAt: Schema.DateTimeUtc,
});
export type ModuleLogEntry = typeof ModuleLogEntry.Type;

/** One of the times that a system was asked the same about the same records. */
export const CallAttempt = Schema.Struct({
  ...Struct.pick(ModuleLogEntry.fields, ["id", "failed", "took", "createdAt"]),
  /** What was said against it, in one line. */
  problem: Schema.NullOr(Schema.String),
  /** Who has begun what it came of. Without anybody wsctl has asked by itself. */
  by: Schema.NullOr(Schema.Struct(Struct.pick(ActivityEntry.fields, ["actor", "name", "program"]))),
});
export type CallAttempt = typeof CallAttempt.Type;

/** The same with what was asked and what was answered, without secrets. */
export const ModuleLogView = Schema.Struct({
  ...ModuleLogEntry.fields,
  request: Schema.String,
  response: Schema.String,
});
export type ModuleLogView = typeof ModuleLogView.Type;

/** A job that was given up. */
export const FailureEntry = Schema.Struct({
  id: FailureId,
  task: Task,
  /** The name of a service or domain, or the number of an invoice. */
  subject: Schema.String,
  matter: Schema.NullOr(Matter),
  trouble: Trouble,
  /** How often it was tried. */
  tries: Schema.Int,
  createdAt: Schema.DateTimeUtc,
});
export type FailureEntry = typeof FailureEntry.Type;

/** One time that wsctl has tried to do a job, and why it did not work. */
export const JobAttempt = Schema.Struct({
  /** When it had failed. */
  at: Schema.DateTimeUtc,
  /** How many milliseconds that took, if it was measured. */
  took: Schema.NullOr(Schema.Int),
  trouble: Trouble,
});
export type JobAttempt = typeof JobAttempt.Type;

/** A job that did not succeed so far, and is tried again by itself. */
export const RetriedEntry = Schema.Struct({
  ...Struct.pick(FailureEntry.fields, ["task", "subject", "matter", "trouble", "tries"]),
  /** By which the queue knows it. */
  id: Schema.String,
  /** When it had failed the last time. */
  lastAt: Schema.DateTimeUtc,
});
export type RetriedEntry = typeof RetriedEntry.Type;

/** The same with when that is. Nothing if it is tried at this moment. */
export const AwaitedRetry = Schema.Struct({ ...RetriedEntry.fields, nextAt: Schema.NullOr(Schema.DateTimeUtc) });
export type AwaitedRetry = typeof AwaitedRetry.Type;

/** A job that was given up, how often it was tried, and what it was to do, without any secret. */
export const FailureView = Schema.Struct({
  ...FailureEntry.fields,
  /** Each time that it was tried, the latest first. */
  attempts: Schema.NonEmptyArray(JobAttempt),
  customer: Schema.NullOr(CustomerName),
  order: Schema.NullOr(OrderName),
  /** Where it was to be done. */
  server: Schema.NullOr(Schema.Struct({ id: ServerId, name: Schema.String, hostname: HostName })),
  /** The name of the account at the panel. */
  username: Schema.NullOr(Schema.String),
  domain: Schema.NullOr(HostName),
  /** What was to be charged. */
  amount: Schema.NullOr(Money),
  /** What another system was asked the last time that it did not do it, and what it has answered. */
  call: Schema.NullOr(ModuleLogView),
});
export type FailureView = typeof FailureView.Type;

export const FailureFilter = Schema.Struct({
  ...LogFilter.fields,
  /** Only what this server was to do, or was to be asked. */
  serverId: Schema.optionalKey(ServerId),
  before: Schema.optionalKey(FailureId),
});
export type FailureFilter = typeof FailureFilter.Type;

/** What is done again of all that was given up. */
export const RetryInput = Schema.Struct({
  /** Without them, all of it. What somebody has settled in the meantime is left out. */
  ids: Schema.optionalKey(some(FailureId)),
});
export type RetryInput = typeof RetryInput.Type;

/** Something at which wsctl itself has failed. Why, stands in the log of the program alone. */
export const MistakeEntry = Schema.Struct({
  id: MistakeId,
  /** The trace of the request. It begins with the code that whoever asked was told. */
  trace: Schema.String,
  method: Schema.String,
  /** The address that was asked for, without what names a record or is secret. */
  path: Schema.String,
  /** Whose account whoever asked had open, if they were signed in as a customer. */
  customer: Schema.NullOr(CustomerName),
  /** With what they came. */
  device: Device,
  createdAt: Schema.DateTimeUtc,
});
export type MistakeEntry = typeof MistakeEntry.Type;

/** What people are told of a trace, as it is short enough to be read out. */
export const codeOf = (trace: string): string => String.slice(0, 8)(trace);

/** The same with each time that wsctl has failed there. */
export const MistakeView = Schema.Struct({
  ...MistakeEntry.fields,
  /** The version of wsctl that has failed. */
  version: Schema.String,
  /** How often it did at this address, this time included. */
  times: Schema.Int,
  /** How many accounts met it. */
  customers: Schema.Int,
  firstAt: Schema.DateTimeUtc,
  lastAt: Schema.DateTimeUtc,
  /** The latest of these times. */
  latest: Schema.Array(MistakeEntry),
});
export type MistakeView = typeof MistakeView.Type;

/** An entry of any log, so that one can read in one list what happened. */
export const TimelineEntry = Schema.TaggedUnion({
  /** Somebody did something, or wsctl did. */
  Activity: ActivityEntry.fields,
  /** Another system was asked. */
  Call: ModuleLogEntry.fields,
  /** A mail went out, or could not. */
  Mail: StaffMailEntry.fields,
  /** Somebody has sent a mail to a department. */
  Incoming: IncomingEntry.fields,
  /** A job was given up, and nobody has decided about it yet. */
  Failure: { ...FailureEntry.fields, customer: Schema.NullOr(CustomerName) },
  /** wsctl itself has failed at a request. */
  Mistake: MistakeEntry.fields,
});
export type TimelineEntry = typeof TimelineEntry.Type;

export const TimelineKind = Schema.Literals(Struct.keys(TimelineEntry.cases));
export type TimelineKind = typeof TimelineKind.Type;

/** An entry of any log with all that it says. */
export const TimelineView = Schema.TaggedUnion({
  Activity: ActivityEntry.fields,
  Call: {
    ...ModuleLogView.fields,
    /** The times around this one that the same was asked, the latest first. This one is among them. */
    attempts: Schema.Array(CallAttempt),
  },
  Mail: StaffMailView.fields,
  Incoming: IncomingView.fields,
  Failure: TimelineEntry.cases.Failure.fields,
  Mistake: MistakeView.fields,
});
export type TimelineView = typeof TimelineView.Type;

/** What is asked of the logs. A log that knows nothing of something that is asked has no part in the answer. */
export const TimelineFilter = Schema.Struct({
  ...LogFilter.fields,
  kind: Schema.optionalKey(TimelineKind),
  /** Only what went wrong. */
  only: Schema.optionalKey(Schema.Literal("failed")),
  /** Only what this module was asked. */
  module: Schema.optionalKey(Line),
  /** Only the mails that came or left through this account at a mail server. */
  mailAccountId: Schema.optionalKey(MailAccountId),
  /** Only what was done by somebody of this kind. */
  actor: Schema.optionalKey(ActorKind),
  /** Only what this administrator did. */
  adminId: Schema.optionalKey(AdminId),
  /** Only what programs did with the key of this name. */
  program: Schema.optionalKey(Line),
  /** Only what was done in a part of wsctl, or only what is of one kind. */
  area: Schema.optionalKey(EventArea),
  event: Schema.optionalKey(EventName),
  /** Only what was done from this address, or from one in this network. */
  network: Schema.optionalKey(Network),
  /** The ID of the last entry that one has, whichever log it is from. */
  before: Schema.optionalKey(RecordId),
});
export type TimelineFilter = typeof TimelineFilter.Type;

/** The same for all that is asked for at once. */
export const TimelineSelection = Schema.Struct(Struct.omit(TimelineFilter.fields, ["before"]));
export type TimelineSelection = typeof TimelineSelection.Type;

/** An entry of a log, and what else belongs to the same occasion. */
export const TimelineRecord = Schema.Struct({
  entry: TimelineView,
  /** What began it, by which the rest of it is found, or `null` if nothing else belongs to it. */
  occasion: Schema.NullOr(OccasionId),
  /** The latest of what else belongs to it, from all logs, in the order in which it happened. */
  related: Schema.Array(TimelineEntry),
});
export type TimelineRecord = typeof TimelineRecord.Type;

/**
 * Where something is on record about a customer: with their tickets, with what is billed and paid, with signing in and the
 * details of the account, or with the mails, the notes and the files.
 */
export const RecordPart = Schema.Literals(["tickets", "billing", "access", "mails", "notes", "files"]);
export type RecordPart = typeof RecordPart.Type;

/** Of these there is only the history. The others are lists of their own. */
export const HistoryPart = RecordPart.pick(["tickets", "billing", "access"]);
export type HistoryPart = typeof HistoryPart.Type;

const partOfArea: Readonly<Partial<Record<EventArea, RecordPart>>> = {
  support: "tickets",
  billing: "billing",
  customers: "access",
  logs: "access",
};
/** The events of an area that are on record elsewhere than its others. */
const partOfEvent: Readonly<Partial<Record<EventName, RecordPart>>> = {
  MessageSent: "mails",
  NoteAdded: "notes",
  NoteEdited: "notes",
  NoteRemoved: "notes",
  AccountFileAdded: "files",
  AccountFileChanged: "files",
  AccountFileRemoved: "files",
};

/** What is done in a part of the records. */
export const doingsOf = (part: RecordPart): Doings => {
  const inAreas = Array.map(
    Array.filter(EventArea.literals, (area) => partOfArea[area] === part),
    doingsIn,
  );
  const elsewhere = Struct.keys(partOfEvent);
  return {
    events: [
      ...Array.filter(elsewhere, (event) => partOfEvent[event] === part),
      ...Array.difference(Array.flatMap(inAreas, Struct.get("events")), elsewhere),
    ],
    records: Array.flatMap(inAreas, Struct.get("records")),
  };
};

/** How much staff have on record about a customer, as far as whoever asks may see it. */
export const RecordCounts = Schema.Record(RecordPart, Schema.Int);
export type RecordCounts = typeof RecordCounts.Type;

/** What happened to one record. */
export const HistoryFilter = Schema.Struct({
  /** Only what was done in one part. */
  part: Schema.optionalKey(HistoryPart),
  /** With `deeds` it leaves out what other systems were asked, as what was done says that in fewer words. */
  only: Schema.optionalKey(Schema.Literal("deeds")),
  before: Schema.optionalKey(RecordId),
});
export type HistoryFilter = typeof HistoryFilter.Type;
