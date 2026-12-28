/**
 * What somebody gets to look after from a colleague or by a rule. They find it among what they are told, and have a mail
 * about it if they want such mails. What people take themselves they know.
 */
import { Effect } from "effect";

import type { ActivityId, AdminId, TicketReplyId } from "#domain/Ids";
import type { OpenMessage } from "#domain/Message";

import { actingAdmin } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import { givings } from "./database/schema/index.ts";
import { mailColleague } from "./Jobs.ts";

interface Giving {
  readonly to: AdminId;
  /** The entry of the log by which they got it. */
  readonly by: ActivityId;
  /** The note with what they have to know of it. */
  readonly note?: TicketReplyId | null;
}

/** Whether somebody has a mail about what they are given. */
export const isMailed = Effect.fnUntraced(function* (to: AdminId) {
  const { read } = yield* Database;
  const admin = yield* read.query.admins.findFirst({ where: { id: to }, columns: { notices: true } });
  return admin?.notices.assigned !== undefined;
});

/** Tells somebody what they have to look after from now on. */
export const tell = Effect.fnUntraced(function* (
  { by, note = null, to }: Giving,
  message: Extract<OpenMessage, { readonly _tag: "StaffAssignment" | "StaffTodo" | "StaffWork" }>,
) {
  if ((yield* actingAdmin) === to) return;
  const writer = yield* Writer;
  yield* writer.insert(givings).values({ activityId: by, adminId: to, noteId: note });
  yield* mailColleague(to, "assigned", message);
});
