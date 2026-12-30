/** On which website of the operator somebody is who calls from one that sells. */
import { eq, isNull, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Context } from "effect";

/** The origin of the website, and nothing on the pages of wsctl. What begins there is good there alone. */
export const AtWebsite = Context.Reference<string | null>("wsctl/server/AtWebsite", { defaultValue: () => null });

/** Whether something was begun where somebody is now. */
export const isFrom = (column: PgColumn, origin: string | null): SQL =>
  origin === null ? isNull(column) : eq(column, origin);
