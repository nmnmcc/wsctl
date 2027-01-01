/** What national systems for invoices are told of documents, and the mails that wait for that. */
import { sql } from "drizzle-orm";
import { boolean, check, index, pgEnum, snakeCase, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { Schema } from "effect";

import { ClearanceState, Document, Mark } from "#domain/Clearances";
import type { ClearanceId, CorrectionId, InvoiceId, MailId } from "#domain/Ids";
import { Names } from "#domain/Job";
import type { ModuleName } from "#domain/Modules";

import { day, id, instant, json, sealed } from "../columns.ts";
import { corrections, invoices } from "./sales.ts";

export const clearanceState = pgEnum("clearance_state", ClearanceState.literals);

/** A document that a system is told of. One that it has refused is told anew in a row of its own. */
export const clearances = snakeCase.table(
  "clearances",
  {
    /** In the order in which they were ordered. */
    id: id<ClearanceId>(),
    system: text().$type<ModuleName>().notNull(),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id),
    /** A credit or debit note of the invoice, or nothing for the invoice itself. */
    correctionId: uuid()
      .$type<CorrectionId>()
      .references(() => corrections.id),
    document: json(Document).notNull(),
    /** Whether the customer may not have the document yet. */
    isHeld: boolean().notNull(),
    state: clearanceState().notNull().default("waiting"),
    orderedAt: instant().notNull(),
    /** What the system gets, once it was written, and what its driver knows of that. None of it changes any more. */
    content: text(),
    memory: json(Schema.Json),
    until: day(),
    writtenAt: instant(),
    mark: json(Mark),
    /** By what the system is asked for it while it works on it. */
    reference: text(),
    /** The number that the system has given it. */
    registered: text(),
    /** Why it was refused. Nothing for a note whose invoice was refused, as there is nothing to correct then. */
    detail: text(),
    /** When it is its turn again. Without that it waits until the system has settled an earlier document of the invoice. */
    dueAt: instant(),
    /** Until when the system wants no more after this one was sent. */
    restsUntil: instant(),
    settledAt: instant(),
  },
  (t) => [
    uniqueIndex("clearances_once")
      .on(sql`coalesce(${t.correctionId}, ${t.invoiceId})`)
      .where(sql`${t.state} <> 'refused'`),
    index().on(t.invoiceId),
    index().on(t.correctionId),
    index().on(t.system, t.id),
    index().on(t.system, t.writtenAt),
    index().on(t.dueAt),
    check("clearances_settled", sql`(${t.state} in ('waiting', 'sent')) = (${t.settledAt} is null)`),
    check("clearances_due", sql`${t.settledAt} is null or ${t.dueAt} is null`),
    check("clearances_written", sql`num_nulls(${t.content}, ${t.memory}, ${t.writtenAt}) in (0, 3)`),
    check("clearances_sent", sql`${t.state} <> 'sent' or num_nulls(${t.content}, ${t.reference}, ${t.dueAt}) = 0`),
    check("clearances_refused", sql`${t.state} = 'refused' or ${t.detail} is null`),
    check("clearances_free", sql`${t.state} <> 'accepted' or not ${t.isHeld}`),
    check("clearances_registered", sql`${t.registered} is null or ${t.state} = 'accepted'`),
  ],
);

/** A mail whose files the customer may not have yet. It goes once the system has taken the document. */
export const heldMails = snakeCase.table(
  "held_mails",
  {
    id: uuid().$type<MailId>().primaryKey(),
    clearanceId: uuid()
      .$type<ClearanceId>()
      .notNull()
      .references(() => clearances.id),
    /** Sealed as every job is, with the records and addresses that it names. */
    job: sealed("job").notNull(),
    names: json(Names).notNull(),
  },
  (t) => [index().on(t.clearanceId)],
);
