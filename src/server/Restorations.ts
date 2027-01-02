/**
 * What has happened since a backup was made is known to people, and not to wsctl. So from the same moment on in which the
 * tables of a restored one are there, it does nothing by itself: no mail goes out, nobody is charged, and nothing is set up
 * or switched off until somebody lets it go on.
 */
import { isNull } from "drizzle-orm";
import { Effect, Exit, Schedule } from "effect";

import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { restorations } from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { asked, audit, inquiry, Office, operation } from "./Operation.ts";

/** The backup since which everything stands still, if that is so. */
export const standing = Database.use(({ read }) =>
  read.query.restorations.findFirst({
    where: { endedAt: { isNull: true } },
    columns: { id: true, madeAt: true, at: true, filesAt: true },
    orderBy: { id: "desc" },
  }),
).pipe(Effect.orDie);

/** Fails while everything stands still. */
export const expectNone = Effect.flatMap(standing, (one) => (one === undefined ? Effect.void : refuse("work_paused")));

/** Waits until nothing stands still any more. */
export const awaited = inquiry(Effect.andThen(beyond, standing)).pipe(
  Effect.tapCause((cause) => Effect.logError("It is not known whether the work is paused", cause)),
  Effect.exit,
  Effect.repeat({
    schedule: Schedule.spaced("5 seconds"),
    until: (exit) => Exit.isSuccess(exit) && exit.value === undefined,
  }),
  Effect.asVoid,
  Effect.withSpan("Restorations.awaited"),
);

/** Lets everything go on, as people have seen to what the backup does not know. */
export const resume = operation(
  Effect.gen(function* () {
    const { madeAt } = yield* asked(standing);
    const writer = yield* Writer;
    const { now } = yield* Office;
    yield* writer.update(restorations).set({ endedAt: now }).where(isNull(restorations.endedAt));
    yield* audit({ _tag: "WorkResumed", madeAt });
  }),
).pipe(Effect.withSpan("Restorations.resume"));
