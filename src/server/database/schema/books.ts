/** What of the books was handed to an accountant or to their program, and what was filed with tax authorities. */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  primaryKey,
  snakeCase,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { Schema } from "effect";

import type { Amount } from "#domain/Amount";
import type { Month } from "#domain/CalendarDate";
import type {
  AdminId,
  BookedId,
  BooksHandoverId,
  CorrectionId,
  InvoiceId,
  SubmissionId,
  TaxRecordId,
  TaxReturnId,
  TransactionId,
} from "#domain/Ids";
import type { BookkeeperName, ModuleName } from "#domain/Modules";
import { BookAccounts } from "#domain/Settings";
import { SubmissionState } from "#domain/Submissions";
import { type ReturnPeriod, TaxFigure, TaxScope } from "#domain/TaxReturns";

import { address, day, id, instant, json } from "../columns.ts";
import { allocations, corrections, invoices } from "./sales.ts";
import { admins } from "./system.ts";

/** Entries of a month that were handed over together. */
export const booksHandovers = snakeCase.table(
  "books_handovers",
  {
    id: id<BooksHandoverId>(),
    month: text().$type<Month>().notNull(),
    /** The accounts of that time, so that its files stay as they were. */
    accounts: json(BookAccounts).notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    handedAt: instant().notNull(),
  },
  (t) => [index().on(t.month), index().on(t.adminId)],
);

/** What went with each. It is in one of several tables, all of which only grow. */
export const booksHanded = snakeCase.table(
  "books_handed",
  {
    entryId: uuid().$type<BookedId>().primaryKey(),
    handoverId: uuid()
      .$type<BooksHandoverId>()
      .notNull()
      .references(() => booksHandovers.id, { onDelete: "cascade" }),
  },
  (t) => [index().on(t.handoverId)],
);

export const submissionState = pgEnum("submission_state", SubmissionState.literals);

/** A document that a program for accounting is to get, or what it got of a payment, once each. */
export const submissions = snakeCase.table(
  "submissions",
  {
    /** In the order in which they were issued, or asked for later. */
    id: id<SubmissionId>(),
    bookkeeper: text().$type<BookkeeperName>().notNull(),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id),
    /** A credit or debit note of the invoice, or nothing for the invoice itself. */
    correctionId: uuid()
      .$type<CorrectionId>()
      .references(() => corrections.id),
    /** Money that the document got or gave back, or nothing for the document itself. */
    transactionId: uuid().$type<TransactionId>(),
    /** How much of the money is for the document. It is negative if it went back. */
    amount: bigint({ mode: "number" }).$type<Amount>(),
    state: submissionState().notNull().default("waiting"),
    /** By what the program knows whoever pays, once it was told of them. The next document of the account names them so. */
    customer: text(),
    /** By what the program knows the document, which its payments name. */
    document: text(),
    /** Where people find the document in the program, if that is known. */
    address: address(),
    /** When the document came into the books, or was given up. */
    settledAt: instant(),
  },
  (t) => [
    unique("submissions_once").on(t.bookkeeper, t.invoiceId, t.correctionId, t.transactionId).nullsNotDistinct(),
    foreignKey({
      name: "submissions_allocation",
      columns: [t.transactionId, t.invoiceId],
      foreignColumns: [allocations.transactionId, allocations.invoiceId],
    }),
    index().on(t.invoiceId),
    index().on(t.correctionId),
    index().on(t.transactionId, t.invoiceId),
    index().on(t.bookkeeper, t.settledAt),
    index("submissions_waiting")
      .on(t.bookkeeper, t.id)
      .where(sql`${t.state} = 'waiting'`),
    check("submissions_settled", sql`(${t.state} = 'waiting') = (${t.settledAt} is null)`),
    check(
      "submissions_customer",
      sql`case when ${t.transactionId} is null then ${t.state} <> 'entered' or ${t.customer} is not null
        else num_nonnulls(${t.customer}, ${t.document}, ${t.address}) = 0 end`,
    ),
    check(
      "submissions_amount",
      sql`(${t.transactionId} is null) = (${t.amount} is null) and ${t.amount} is distinct from 0`,
    ),
    check("submissions_address", sql`${t.address} is null or ${t.state} = 'entered'`),
  ],
);

/** A document of which a service for sales taxes is told, for the returns that are filed from there. */
export const taxRecords = snakeCase.table(
  "tax_records",
  {
    /** In the order in which they were noted: an invoice before its corrections. */
    id: id<TaxRecordId>(),
    service: text().$type<ModuleName>().notNull(),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id),
    /** A credit or debit note of the invoice, or nothing for the invoice itself. */
    correctionId: uuid()
      .$type<CorrectionId>()
      .references(() => corrections.id),
    /** Of which document a credit note gives something back. It has a record for each, as the service knows them apart. */
    ofId: uuid()
      .$type<TaxRecordId>()
      .references((): AnyPgColumn => taxRecords.id),
    /** The day to whose return it belongs. */
    countsOn: day().notNull(),
    state: submissionState().notNull().default("waiting"),
    /** By what the service knows the document. */
    reference: text(),
    /** What the tax is by the account of the service, which can differ by a rounding from what was charged. */
    tax: bigint({ mode: "number" }).$type<Amount>(),
    /** When the service was told, or that was given up. */
    settledAt: instant(),
  },
  (t) => [
    unique("tax_records_once").on(t.invoiceId, t.correctionId, t.ofId).nullsNotDistinct(),
    index().on(t.correctionId),
    index().on(t.ofId),
    check("tax_records_settled", sql`(${t.state} = 'waiting') = (${t.settledAt} is null)`),
    check(
      "tax_records_entered",
      sql`(${t.state} = 'entered') = (${t.reference} is not null) and (${t.reference} is null) = (${t.tax} is null)`,
    ),
  ],
);

/** The tax returns that the operator files again and again. */
export const taxReturns = snakeCase.table(
  "tax_returns",
  {
    id: id<TaxReturnId>(),
    name: text().notNull(),
    every: text().$type<ReturnPeriod>().notNull(),
    scope: json(TaxScope).notNull(),
    startsOn: day().notNull(),
    endsOn: day(),
    dueMonths: integer().notNull(),
    dueDay: integer().notNull(),
  },
  (t) => [check("tax_returns_end", sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`)],
);

/** Which periods of a return were filed, with the figures as they were then. */
export const taxFilings = snakeCase.table(
  "tax_filings",
  {
    returnId: uuid()
      .$type<TaxReturnId>()
      .notNull()
      .references(() => taxReturns.id),
    /** The first and the last day of the period. */
    beginsOn: day().notNull(),
    endsOn: day().notNull(),
    note: text().notNull(),
    figures: json(Schema.Array(TaxFigure)).notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    filedAt: instant().notNull(),
  },
  (t) => [primaryKey({ columns: [t.returnId, t.beginsOn] }), index().on(t.adminId)],
);
