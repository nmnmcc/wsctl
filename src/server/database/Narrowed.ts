/** What a filter asks for, as a condition of a query. */
import { type SQL, sql } from "drizzle-orm";

import { type AllBut, isAllBut } from "#domain/AllBut";

/**
 * Those of whom something is true, or all others where a filter leaves these out. What is not known of somebody is not true of
 * them, so that whoever is in no group is among all but those of a group.
 */
export const narrowed = <A>(
  asked: A | AllBut<A> | undefined,
  isTrue: (value: A) => SQL | undefined,
): SQL | undefined => {
  if (asked === undefined) return undefined;
  return isAllBut(asked) ? sql`(${isTrue(asked.allBut) ?? sql`true`}) is not true` : isTrue(asked);
};
