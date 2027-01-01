/** On which website of the operator somebody is who calls from one that sells. */
import { and, eq, isNotNull, isNull, notInArray, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Array, Context, Effect } from "effect";

import type { OwnWebsite } from "#domain/Websites";

import { Writer } from "./database/Database.ts";
import { sessions, signIns } from "./database/schema/index.ts";

/** The origin of the website, and nothing on the pages of wsctl. What begins there is good there alone. */
export const AtWebsite = Context.Reference<string | null>("wsctl/server/AtWebsite", { defaultValue: () => null });

/** Whether something was begun where somebody is now. */
export const isFrom = (column: PgColumn, origin: string | null): SQL =>
  origin === null ? isNull(column) : eq(column, origin);

/** Ends what was begun on websites that do not sell any more. One that sells again later finds nobody signed in. */
export const leaveOthers = Effect.fn("AtWebsite.leaveOthers")(function* (websites: ReadonlyArray<OwnWebsite>) {
  const writer = yield* Writer;
  const selling = Array.flatMap(websites, ({ sells, url }) => (sells ? [url.origin] : []));
  // What was begun on the pages here has no origin, and stays also if no website is left.
  const isOver = (origin: PgColumn) => and(isNotNull(origin), notInArray(origin, selling));
  yield* writer.delete(sessions).where(isOver(sessions.origin));
  yield* writer.delete(signIns).where(isOver(signIns.origin));
});
