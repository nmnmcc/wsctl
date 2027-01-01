/** What suppliers have sent to the operator as e-invoices, and where wsctl looks for that. */
import { sql } from "drizzle-orm";
import { bigint, check, index, pgEnum, snakeCase, text, unique, uuid } from "drizzle-orm/pg-core";

import type { ArrivalId, SupplierFileId, SupplierInvoiceId } from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import { Money } from "#domain/Money";
import { Scan } from "#domain/StoredFile";
import type { Email } from "#domain/Text";
import { BillKind } from "#domain/Vocabulary";

import { day, id, instant, json } from "../columns.ts";
import { isClosed, storeOf } from "./system.ts";

export const billKind = pgEnum("bill_kind", BillKind.literals);

/** The access points and national systems that are asked again and again for what suppliers have sent. */
export const inboxes = snakeCase.table("inboxes", {
  source: text().$type<ModuleName>().primaryKey(),
  /** When it was asked last without a failure. Nothing for one that hands out nothing of suppliers. */
  lookedAt: instant(),
  dueAt: instant().notNull(),
});

/** A document that one of them has said to have, which is taken in once, in a job of its own. */
export const arrivals = snakeCase.table(
  "arrivals",
  {
    /** In the order in which they were seen. */
    id: id<ArrivalId>(),
    source: text().$type<ModuleName>().notNull(),
    /** Its name there. */
    reference: text().notNull(),
    seenAt: instant().notNull(),
  },
  (t) => [unique("arrivals_once").on(t.source, t.reference)],
);

/** An invoice of a supplier, as it was taken in. */
export const supplierInvoices = snakeCase.table(
  "supplier_invoices",
  {
    id: id<SupplierInvoiceId>(),
    arrivalId: uuid()
      .$type<ArrivalId>()
      .notNull()
      .references(() => arrivals.id),
    kind: billKind().notNull(),
    number: text().notNull(),
    supplier: text().notNull(),
    supplierTaxId: text(),
    issuedOn: day().notNull(),
    dueOn: day(),
    total: json(Money).notNull(),
    /** When it was there. */
    arrivedAt: instant().notNull(),
    /** To whom it is sent on last. That waits until its files were looked at, and is done from then on. */
    forwardedTo: text().$type<Email>(),
    forwardedAt: instant(),
  },
  (t) => [
    unique("supplier_invoices_once").on(t.arrivalId),
    index()
      .on(t.id)
      .where(sql`${t.forwardedTo} is not null and ${t.forwardedAt} is null`),
    check("supplier_invoices_forwarded", sql`${t.forwardedAt} is null or ${t.forwardedTo} is not null`),
  ],
);

/** A file of such an invoice. The first one is the original. */
export const supplierFiles = snakeCase.table(
  "supplier_files",
  {
    /** In the order in which they came. */
    id: id<SupplierFileId>(),
    invoiceId: uuid()
      .$type<SupplierInvoiceId>()
      .notNull()
      .references(() => supplierInvoices.id, { onDelete: "cascade" }),
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    /** A random name, by which its store knows it. */
    storedAs: text().notNull(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan).notNull(),
  },
  (t) => [
    index().on(t.invoiceId, t.id),
    unique().on(t.storedAs),
    index().on(t.storeId),
    index().on(t.storedAs).where(isClosed(t.scan)),
  ],
);
