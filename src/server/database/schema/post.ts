/** Mail that people send to the departments, and the accounts through which it comes and goes. */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  primaryKey,
  snakeCase,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { Schema } from "effect";

import type {
  AdminId,
  DepartmentId,
  IncomingMailId,
  MailAccountId,
  MailFilterId,
  MailId,
  TicketId,
  TicketReplyId,
} from "#domain/Ids";
import { Findings, type UnfiledMail } from "#domain/Incoming";
import { MailService } from "#domain/MailAccounts";
import type { Email } from "#domain/Text";
import { MailFilterField, MailFilterOperator, MailOutcome } from "#domain/Vocabulary";

import { id, instant, json, occasion, sealed } from "../columns.ts";
import { searchable } from "../Search.ts";
import { departments, ticketReplies, tickets } from "./support.ts";
import { admins } from "./system.ts";

export const mailFilterField = pgEnum("mail_filter_field", MailFilterField.literals);
export const mailFilterOperator = pgEnum("mail_filter_operator", MailFilterOperator.literals);
export const mailOutcome = pgEnum("mail_outcome", MailOutcome.literals);

/** Every mail that came in, also those that nobody gets to read. What is missing the mail did not say. */
export const incomingMails = snakeCase.table(
  "incoming_mails",
  {
    id: id<IncomingMailId>(),
    sender: text().$type<Email>(),
    senderName: text().notNull(),
    recipient: text().$type<Email>(),
    /** The mailbox that it was read from, unless a program has brought it or the account is gone. */
    accountId: uuid()
      .$type<MailAccountId>()
      .references((): AnyPgColumn => mailAccounts.id, { onDelete: "set null" }),
    /** The department that it was written to. */
    departmentId: uuid()
      .$type<DepartmentId>()
      .references(() => departments.id, { onDelete: "set null" }),
    subject: text().notNull(),
    /** The whole text, with what people quote below their answer. */
    message: text().notNull(),
    outcome: mailOutcome().notNull(),
    reason: text().$type<UnfiledMail>(),
    /** The address or the words for which it was not wanted. */
    filter: text(),
    filterId: uuid()
      .$type<MailFilterId>()
      .references((): AnyPgColumn => mailFilters.id, { onDelete: "set null" }),
    /** What the mail server of the operator has found out about the sender, if it notes anything. */
    findings: json(Findings),
    /** The mail of wsctl that it answers, as far as its headers name one. */
    answers: uuid().$type<MailId>(),
    /** The names of the files that came with it and were not kept. */
    leftOut: json(Schema.Array(Schema.String)).notNull().default([]),
    ticketId: uuid()
      .$type<TicketId>()
      .references(() => tickets.id, { onDelete: "cascade" }),
    replyId: uuid()
      .$type<TicketReplyId>()
      .references(() => ticketReplies.id, { onDelete: "set null" }),
    occasion: occasion(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.occasion),
    index("incoming_mails_searchable").using("gin", sql`${searchable.incoming(t)} gin_trgm_ops`),
    index().on(t.sender, t.createdAt),
    index().on(t.accountId, t.createdAt),
    index().on(t.departmentId),
    index().on(t.filterId, t.createdAt),
    index().on(t.answers),
    index().on(t.ticketId),
    unique().on(t.replyId),
    check("incoming_mails_reason", sql`(${t.reason} is null) = (${t.outcome} not in ('ignored', 'refused'))`),
    check("incoming_mails_ticket", sql`${t.ticketId} is not null or ${t.outcome} in ('ignored', 'refused')`),
    check("incoming_mails_filter", sql`${t.filter} is null or ${t.reason} = 'filtered'`),
  ],
);

/** What tells that a mail is not wanted. */
export const mailFilters = snakeCase.table(
  "mail_filters",
  {
    id: id<MailFilterId>(),
    field: mailFilterField().notNull(),
    operator: mailFilterOperator().notNull(),
    value: text().notNull(),
    sparesCustomers: boolean().notNull(),
    /** Who has added it. */
    adminId: uuid()
      .$type<AdminId>()
      .references((): AnyPgColumn => admins.id, { onDelete: "set null" }),
  },
  (t) => [uniqueIndex("mail_filters_taken").on(t.field, t.operator, sql`lower(${t.value})`)],
);

/** Accounts at mail servers. What lets wsctl in is sealed. */
export const mailAccounts = snakeCase.table(
  "mail_accounts",
  {
    id: id<MailAccountId>(),
    address: text().$type<Email>().notNull(),
    service: json(MailService).notNull(),
    /** The password, or what shows a service that asks for consent that it is wsctl. */
    secret: sealed("mail").notNull(),
    /** The consent, if there has to be one and somebody has given it. */
    grant: sealed("mail"),
    departmentId: uuid()
      .$type<DepartmentId>()
      .references(() => departments.id, { onDelete: "set null" }),
    sends: boolean().notNull().default(false),
    /** The name of the key with which the service signs, if it is not the usual one. */
    dkimSelector: text(),
    /** So many minutes pass between two looks into the mailbox. */
    readEvery: integer().notNull().default(2),
    /** When the mailbox is to be read again. */
    dueAt: instant()
      .notNull()
      .default(sql`now()`),
    readAt: instant(),
    trouble: text(),
    /** How often in a row it could not be read. */
    failures: integer().notNull().default(0),
  },
  (t) => [
    // Two that read the same mailbox would take in the same mail.
    uniqueIndex("mail_accounts_read_once")
      .on(t.address)
      .where(sql`${t.departmentId} is not null`),
    uniqueIndex("mail_accounts_one_sends")
      .on(t.sends)
      .where(sql`${t.sends}`),
    check("mail_accounts_read_every", sql`${t.readEvery} BETWEEN 1 AND 60`),
    check("mail_accounts_address_lower", sql`${t.address} = lower(${t.address})`),
  ],
);

/**
 * How far wsctl is with a mail: a round has begun to read it, a job of its own is to go on with it, or the database has it,
 * so that it is to be deleted in its mailbox.
 */
export const intake = pgEnum("intake", ["begun", "left", "filed"]);

/**
 * Mails that wsctl has begun to take in and that are still in their mailbox. Each is written down before it is read, as
 * nothing else would be known of one that ends wsctl. That it is filed is noted together with what became of it, and it
 * is forgotten once it is deleted there, so that each is taken in once, whatever happens in between.
 */
export const takenMails = snakeCase.table(
  "taken_mails",
  {
    accountId: uuid()
      .$type<MailAccountId>()
      .notNull()
      .references(() => mailAccounts.id, { onDelete: "cascade" }),
    /** The numbers of a mailbox mean something else once this has changed. */
    validity: bigint({ mode: "bigint" }).notNull(),
    uid: bigint({ mode: "number" }).notNull(),
    /** How many bytes it has. */
    size: integer().notNull(),
    intake: intake().notNull().default("begun"),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.validity, t.uid] })],
);
