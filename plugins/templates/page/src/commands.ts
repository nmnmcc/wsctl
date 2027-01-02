/** What whoever runs wsctl can do on the command line. */
import { Command, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { isNotNull, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { points } from "./tables.ts";

const { invoices } = Tables.records;

/** Gives points for the invoices that were paid before the plugin was there. */
export const catchUp = Command.make({
  asks: Schema.Struct({ points: Setting.Number }),
  does: (values) =>
    Effect.gen(function* () {
      const { transaction } = yield* Tables.Database;
      const given = yield* transaction(
        Tables.Writer.use((writer) =>
          writer
            .insert(points)
            .select(
              writer
                .select({
                  id: invoices.id,
                  customer: invoices.customerId,
                  sum: sql<number>`${values.points}::integer`.as("sum"),
                })
                .from(invoices)
                .where(isNotNull(invoices.paidOn)),
            )
            .onConflictDoNothing()
            .returning({ id: points.id }),
        ),
      );
      return [`Invoices that gave points: ${given.length}`];
    }),
});
