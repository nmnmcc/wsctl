/** What the plugin keeps. After a change, `pnpm migration` writes the migration that brings a database to it. */
import { type Customers, Tables } from "@nmnmcc/wsctl/plugin";
import { sql } from "drizzle-orm";
import { index, integer, uuid } from "drizzle-orm/pg-core";

export const schema = Tables.schema("acme");

/** The points of the accounts. Each row is what an account got at once. */
export const points = schema.table(
  "points",
  {
    /** The ID of the invoice that they are for, or one of their own if staff gave them. */
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    customer: uuid()
      .$type<Customers.CustomerId>()
      .notNull()
      .references(() => Tables.customers.id),
    sum: integer().notNull(),
  },
  ({ customer }) => [index().on(customer)],
);
