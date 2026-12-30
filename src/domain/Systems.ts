/** The systems that wsctl depends on, and how each has answered in the last day. */
import { DateTime, Schema } from "effect";

import { ConnectionState, ConnectionView } from "./Connections.ts";
import { ServerId } from "./Ids.ts";
import { ToldIssue } from "./IssueRecords.ts";
import { PanelName } from "./Modules.ts";
import { ServerCheck } from "./Vocabulary.ts";

/** The day in halves of an hour, of which the last one is not over. */
export const slotsShown = 48;

export const slotMillis = 30 * 60_000;

/** Which half hour a moment is in, counted from 1970 on. */
export const slotAt = (moment: DateTime.Utc): number => Math.floor(DateTime.toEpochMillis(moment) / slotMillis);

/** How half an hour went: whether anything did not answer in it, or whether nothing was asked at all. */
export const Slot = Schema.Literals(["answered", "silent", "unasked"]);
export type Slot = typeof Slot.Type;

const { cases } = ConnectionView.fields.what;

export const SystemView = Schema.Struct({
  what: Schema.TaggedUnion({
    /** Something at a server that takes connections, such as its websites. It is looked at every minute. */
    Server: { id: ServerId, name: Schema.String, check: ServerCheck },
    /**
     * The panel of a server. What wsctl does there shows how it is, and whether it takes connections, if the server is asked
     * for that every minute.
     */
    Panel: { id: ServerId, name: Schema.String, module: PanelName },
    Module: cases.Module.fields,
    Mail: cases.Mail.fields,
    Hook: cases.Hook.fields,
    SignIn: cases.SignIn.fields,
  }),
  /** Nothing as long as it was never asked. */
  state: Schema.NullOr(ConnectionState),
  /** Why it does not work, in the words of the other system, if that is known. */
  trouble: ConnectionView.fields.trouble,
  /** Until when it takes the secret of wsctl, as far as staff have said so. */
  secretEndsOn: ConnectionView.fields.secretEndsOn,
  /** The last 24 hours in halves of an hour, the oldest first. */
  slots: Schema.Array(Slot),
  /** How often it was asked in that time, and how often it did not answer. */
  asked: Schema.Int,
  missed: Schema.Int,
  answered: ConnectionView.fields.answered,
});
export type SystemView = typeof SystemView.Type;

/** How a server does. */
export const ServerState = Schema.Struct({
  /** Its panel and what else takes connections there, over the last day. */
  systems: Schema.Array(SystemView),
  /** When its panel did not answer the last time, if it is asked for that every minute, and since when it does again. */
  outage: Schema.NullOr(Schema.Struct({ from: Schema.DateTimeUtc, until: Schema.NullOr(Schema.DateTimeUtc) })),
  /** Whether its panel has let wsctl in and has refused nothing since. */
  isLettingIn: Schema.Boolean,
  /** How many jobs about it and its services were given up and wait for somebody. */
  failures: Schema.Int,
  /** What was wrong there and what is planned, the latest first. */
  issues: Schema.Array(ToldIssue),
});
export type ServerState = typeof ServerState.Type;
