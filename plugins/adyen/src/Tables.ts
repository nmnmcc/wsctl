/** The tables of the plugin, in the schema named after it. */
import { Tables } from "@nmnmcc/wsctl/plugin";
import { sql } from "drizzle-orm";
import { boolean, index, text, uniqueIndex } from "drizzle-orm/pg-core";

/** Exported, as drizzle-kit creates only the schemas that it finds exported. */
export const schema = Tables.schema("adyen");

/**
 * The payments that are wsctl's, by the names of Adyen. What is done with one
 * in the Customer Area is told with this name, and not always with ours.
 */
export const payments = schema.table("payments", { reference: text().primaryKey() });

/**
 * The charges and refunds that Adyen was asked for. The ID goes with the
 * request as its idempotency key and as our reference. What is to be done once
 * has one request at a time, which is sent again until Adyen says that it
 * failed. Adyen has a name of its own for a refund.
 */
export const requests = schema.table(
  "requests",
  {
    id: text().primaryKey(),
    task: text().notNull(),
    reference: text(),
    hasFailed: boolean("has_failed").notNull(),
  },
  (t) => [
    uniqueIndex()
      .on(t.task)
      .where(sql`not ${t.hasFailed}`),
    index().on(t.reference),
  ],
);

/**
 * The payment of each dispute, which Adyen leaves out of some notifications,
 * and when the latest of them was written, as they may arrive in another order.
 */
export const disputes = schema.table("disputes", {
  reference: text().primaryKey(),
  payment: text().notNull(),
  toldAt: Tables.instant("told_at").notNull(),
});
