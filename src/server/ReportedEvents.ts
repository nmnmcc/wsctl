/** What other programs report: the log has it, and whoever wants to hear of such things is told. */
import { Effect } from "effect";

import type { AdminId } from "#domain/Ids";
import type { ReportedEvent } from "#domain/ReportedEvents";

import { Database } from "./database/Database.ts";
import { mailStaff } from "./Jobs.ts";
import { allow } from "./Limits.ts";
import { asked, audited } from "./Operation.ts";

export const report = Effect.fn("ReportedEvents.report")(function* (
  /** Whose key the program has. */
  by: AdminId,
  { address, customerId, name, text }: ReportedEvent,
) {
  // A monitoring that reports the same again and again must not fill the log and every mailbox.
  yield* allow(["event", by], { limit: 120, window: "1 hour" });
  if (customerId !== null) {
    const { read } = yield* Database;
    yield* asked(read.query.customers.findFirst({ where: { id: customerId }, columns: { id: true } }));
  }
  const id = yield* audited({ _tag: "EventReported", name, text, address: address?.href ?? null }, customerId);
  yield* mailStaff({ _tag: "StaffReported", activityId: id });
  return { id };
});
