/** Which records are new or have changed since a moment, as the log tells it. */
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

import type { OfLate } from "#domain/Since";

import { activities } from "./database/schema/index.ts";

/** Those that are new since then, or that an entry names. All are, if the log does not go back so far. */
export const changedOf = (id: SQLWrapper, { changedSince }: OfLate): SQL | undefined => {
  if (changedSince === undefined) return undefined;
  const since = sql.param(changedSince, activities.createdAt);
  return sql`(
    uuid_extract_timestamp(${id}) >= ${since}
    or ${id}::text in (
      select jsonb_array_elements_text(${activities.names}) from ${activities} where ${activities.createdAt} >= ${since}
    )
    or ${since} < (select coalesce(min(${activities.createdAt}), 'infinity') from ${activities})
  )`;
};

/** The same for customers, with whom everything counts that has happened in their account. */
export const changedAccounts = (id: SQLWrapper, { changedSince }: OfLate): SQL | undefined =>
  changedSince === undefined
    ? undefined
    : sql`(${changedOf(id, { changedSince })} or ${id} in (
        select ${activities.customerId} from ${activities}
        where ${activities.createdAt} >= ${sql.param(changedSince, activities.createdAt)}
      ))`;
