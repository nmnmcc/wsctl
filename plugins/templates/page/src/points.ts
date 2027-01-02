/** What is done with points, wherever somebody wants it done. */
import { type Customers, Tables } from "@nmnmcc/wsctl/plugin";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import { points } from "./tables.ts";

/** Gives an account points. Those for an invoice have its ID, so an account gets them once, however often this is done. */
export const give = (given: typeof points.$inferInsert) =>
  Tables.Database.use(({ transaction }) =>
    transaction(Tables.Writer.use((writer) => writer.insert(points).values(given).onConflictDoNothing())),
  ).pipe(Effect.asVoid);

/** All points of a group of rows. */
export const total = sql<number>`coalesce(sum(${points.sum}), 0)::integer`;

/** How many points an account has. */
export const heldBy = (customer: Customers.CustomerId) =>
  Tables.Database.use(({ read }) => read.select({ total }).from(points).where(eq(points.customer, customer))).pipe(
    Effect.map(([held]) => held?.total ?? 0),
  );
