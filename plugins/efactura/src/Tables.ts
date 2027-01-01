/** The tables of the plugin, in the schema named after it. */
import { type InvoiceSystem, Tables } from "@nmnmcc/wsctl/plugin";
import { primaryKey, text, uuid } from "drizzle-orm/pg-core";

/** Exported, as drizzle-kit creates only the schemas that it finds exported. */
export const schema = Tables.schema("efactura");

/**
 * What ANAF was sent. A row is there before the file goes out, and the number that ANAF gave it is added after that. So a
 * row without a number means that nobody knows whether ANAF has the document.
 */
export const uploads = schema.table(
  "uploads",
  {
    environment: text().notNull(),
    document: uuid().$type<InvoiceSystem.Record["id"]>().notNull(),
    sentAt: Tables.instant().notNull(),
    /** What ANAF calls "index_incarcare". */
    number: text(),
  },
  (t) => [primaryKey({ columns: [t.environment, t.document] })],
);

/**
 * The invoices that somebody else has sent for the company, by the messages of ANAF about them. They are looked through
 * for a document whose answer was lost, and ANAF gives out each only ten times a day.
 */
export const strangers = schema.table(
  "strangers",
  {
    environment: text().notNull(),
    message: text().notNull(),
    /** The number that stands on the invoice. */
    invoice: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.environment, t.message] })],
);

/** The tokens by which ANAF lets wsctl in, sealed, by a mark of the refresh token that staff have entered. */
export const grants = schema.table("grants", {
  mark: text().primaryKey(),
  tokens: Tables.bytes().notNull(),
  renewsAt: Tables.instant().notNull(),
  endsAt: Tables.instant().notNull(),
});
