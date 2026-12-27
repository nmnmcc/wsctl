/** What of the books was handed to an accountant, and what was filed with tax authorities. */
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, snakeCase, text, uuid } from "drizzle-orm/pg-core";
import { Schema } from "effect";

import type { Month } from "#domain/CalendarDate";
import type { AdminId, BookedId, BooksHandoverId, TaxReturnId } from "#domain/Ids";
import { BookAccounts } from "#domain/Settings";
import { type ReturnPeriod, TaxFigure, TaxScope } from "#domain/TaxReturns";

import { day, id, instant, json } from "../columns.ts";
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
