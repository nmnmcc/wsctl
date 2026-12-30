/** Conversations with customers, and what is published for them. */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  primaryKey,
  snakeCase,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { Schema } from "effect";

import { ActorKind } from "#domain/Actor";
import type { Amount } from "#domain/Amount";
import { ArticleSource, ArticleText } from "#domain/ArticleTexts";
import { FieldSetting } from "#domain/Automation";
import type { NewsReaders } from "#domain/Content";
import { type DownloadAccess, DownloadProblem } from "#domain/Downloads";
import { Unsent } from "#domain/Drafts";
import { FeeState, FeeTerms } from "#domain/Fees";
import type {
  ActivityId,
  AdminId,
  AnnouncementId,
  ArticleId,
  AttachmentId,
  BillableId,
  CannedFileId,
  CannedReplyId,
  CategoryId,
  ContactId,
  CustomerId,
  DepartmentId,
  DownloadId,
  DownloadVersionId,
  DraftId,
  FieldId,
  InvoiceId,
  IssueUpdateId,
  NetworkIssueId,
  OrderId,
  PictureId,
  PriceChangeId,
  ProductId,
  PushBrowserId,
  ReplyReminderId,
  ServerId,
  ServiceId,
  TaxClassId,
  TicketFeeId,
  TicketId,
  TicketPlanId,
  TicketReplyId,
  TicketRuleId,
  UserId,
} from "#domain/Ids";
import type { Language } from "#domain/Language";
import { Measure } from "#domain/NetworkIssues";
import type { PictureType } from "#domain/Pictures";
import type { Rate } from "#domain/Rate";
import { noTargets, ReplyTargets } from "#domain/ReplyTimes";
import { noSearchTexts, SearchTexts } from "#domain/SearchTexts";
import { Scan } from "#domain/StoredFile";
import { CopyRecord, type Rating, StaffReplyInput, type TicketNumber } from "#domain/Support";
import { type Email, type Slug, Tag, Tags } from "#domain/Text";
import { PlanConditions, TicketConditions } from "#domain/TicketConditions";
import type { TicketStatusId } from "#domain/TicketStatus";
import { TranslatedBody, TranslatedLine, TranslatedNotes } from "#domain/Translated";
import { Trouble } from "#domain/Trouble";
import {
  Closers,
  type Hue,
  IssueKind,
  IssueStatus,
  NewsPlace,
  type Notation,
  PlanState,
  Priority,
  Readers,
  ReplyAuthor,
  ServerPart,
  TicketSource,
  TicketMeaning,
} from "#domain/Vocabulary";
import { RestDays, WorkWeek } from "#domain/WorkTime";

import { address, bytes, day, id, instant, json, sealed } from "../columns.ts";
import { searchable } from "../Search.ts";
import { products, servers, taxClasses } from "./catalog.ts";
import { contacts, customers, users } from "./customers.ts";
import { priceChanges } from "./repricing.ts";
import { billables, invoices, orders, services } from "./sales.ts";
import { admins, isClosed, storeOf } from "./system.ts";

export const readers = pgEnum("readers", Readers.literals);
export const issueKind = pgEnum("issue_kind", IssueKind.literals);
export const issueStatus = pgEnum("issue_status", IssueStatus.literals);
export const priority = pgEnum("priority", Priority.literals);
export const replyAuthor = pgEnum("reply_author", ReplyAuthor.literals);
export const ticketSource = pgEnum("ticket_source", TicketSource.literals);
/** By what somebody is chosen to whom a ticket is given. */
export const ticketSharing = pgEnum("ticket_sharing", ["InTurn", "FewestOpen"]);
export const ticketMeaning = pgEnum("ticket_meaning", TicketMeaning.literals);
export const feeState = pgEnum("fee_state", FeeState.literals);
export const closers = pgEnum("closers", Closers.literals);
export const planState = pgEnum("plan_state", PlanState.literals);

/** Receives tickets, also those that arrive as mail to its address. */
export const departments = snakeCase.table(
  "departments",
  {
    id: id<DepartmentId>(),
    name: json(TranslatedLine).notNull(),
    email: text().$type<Email>(),
    description: json(TranslatedNotes).notNull().default({}),
    customersOnly: boolean().notNull().default(true),
    opensByMail: boolean().notNull().default(true),
    hidden: boolean().notNull().default(false),
    confirms: boolean().notNull().default(true),
    closedBy: closers().notNull().default("requester"),
    asksOpinion: boolean().notNull().default(false),
    /** Within which time its tickets are answered, where that is not as for all. */
    targets: json(ReplyTargets).notNull().default(noTargets),
    /** After how many hours of silence its tickets are closed, where that is not as for all. */
    closesAfter: integer(),
    position: integer().notNull().default(0),
  },
  (t) => [
    // It answers from one of the addresses at which its mail arrives.
    foreignKey({
      name: "departments_answers_from",
      columns: [t.id, t.email],
      foreignColumns: [departmentAddresses.departmentId, departmentAddresses.address],
    }),
    check("departments_closes_after", sql`${t.closesAfter} > 0`),
  ],
);

/** Mail to these addresses is for a department. */
export const departmentAddresses = snakeCase.table(
  "department_addresses",
  {
    address: text().$type<Email>().notNull(),
    departmentId: uuid()
      .$type<DepartmentId>()
      .notNull()
      .references((): AnyPgColumn => departments.id),
  },
  (t) => [
    primaryKey({ name: "departments_email_taken", columns: [t.address] }),
    unique().on(t.departmentId, t.address),
    check("departments_email_lower", sql`${t.address} = lower(${t.address})`),
  ],
);

export const adminDepartments = snakeCase.table(
  "admin_departments",
  {
    adminId: uuid()
      .$type<AdminId>()
      .notNull()
      .references(() => admins.id, { onDelete: "cascade" }),
    departmentId: uuid()
      .$type<DepartmentId>()
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.adminId, t.departmentId] })],
);

/** What can be the matter with a ticket. Those that wsctl gives by itself have words for names, and always exist. */
export const ticketStatuses = snakeCase.table(
  "ticket_statuses",
  {
    id: text()
      .$type<TicketStatusId>()
      .primaryKey()
      .default(sql`uuidv7()`),
    name: json(TranslatedNotes).notNull(),
    hue: text().$type<Hue>(),
    meaning: ticketMeaning().notNull(),
    position: integer().notNull().default(0),
  },
  (t) => [
    check("ticket_statuses_name", sql`${t.id} in ('open', 'answered', 'closed') or ${t.name} <> '{}'`),
    check(
      "ticket_statuses_meaning",
      sql`case ${t.id}
        when 'open' then ${t.meaning} = 'waiting'
        when 'answered' then ${t.meaning} in ('resting', 'held')
        when 'closed' then ${t.meaning} = 'done'
        else true end`,
    ),
  ],
);

/** A conversation opened by a customer, a contact, or a guest of whom only name and address are known. */
export const tickets = snakeCase.table(
  "tickets",
  {
    id: id<TicketId>(),
    /** The number people see. */
    number: text().$type<TicketNumber>().notNull(),
    /** Lets a guest read the ticket, and reaches them by mail alone. Customers sign in instead. */
    accessKey: sealed("ticket"),
    /**
     * The key that the form gave whoever opened it without an account, sealed like the other. It proves no more than
     * that, as the address that they typed may be somebody else's: it ends once anything else becomes part of the ticket.
     */
    openerKey: sealed("ticket"),
    /** Until when it does. It ends only if whoever has the ticket has asked for a new one. */
    accessEndsAt: instant(),
    departmentId: uuid()
      .$type<DepartmentId>()
      .notNull()
      .references(() => departments.id),
    customerId: uuid()
      .$type<CustomerId>()
      .references(() => customers.id, { onDelete: "cascade" }),
    contactId: uuid()
      .$type<ContactId>()
      .references(() => contacts.id, { onDelete: "set null" }),
    serviceId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .references(() => invoices.id, { onDelete: "set null" }),
    assigneeId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    guestName: text(),
    guestEmail: text().$type<Email>(),
    copies: json(Schema.Array(CopyRecord)).notNull(),
    /** The language the requester writes in. */
    language: text().$type<Language>().notNull(),
    subject: text().notNull(),
    source: ticketSource().notNull(),
    status: text()
      .$type<TicketStatusId>()
      .notNull()
      .default("open")
      .references(() => ticketStatuses.id),
    priority: priority().notNull().default("medium"),
    /** Whether it stands at the top of the list. */
    pinned: boolean().notNull().default(false),
    /** Words by which staff find it again. */
    tags: json(Schema.Array(Tag)).notNull().default([]),
    /** Who may close it, if that is not as the department says. */
    closedBy: closers(),
    /** Since when it is over, if it is. */
    closedAt: instant(),
    /** Whether the requester was asked for an opinion, which happens once. */
    askedOpinion: boolean().notNull().default(false),
    /** When they are to be asked, if it is still over then. Until that moment whoever has closed it can take that back. */
    asksOpinionAt: instant(),
    /** When somebody has written last, be it who asked or staff. */
    lastReplyAt: instant().notNull(),
    /** When who asked has written first since staff have answered, or else the same as the last message. */
    queuedAt: instant()
      .notNull()
      .default(sql`now()`),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index("tickets_searchable").using("gin", sql`${searchable.ticket(t)} gin_trgm_ops`),
    unique().on(t.number),
    index().on(t.customerId, t.lastReplyAt),
    index().on(t.invoiceId),
    index().on(t.guestEmail),
    index().on(t.status, t.lastReplyAt),
    index().using("gin", t.tags),
    index()
      .on(t.asksOpinionAt)
      .where(sql`${t.asksOpinionAt} is not null`),
    check(
      "tickets_requester",
      sql`case when ${t.customerId} is null
        then num_nulls(${t.guestName}, ${t.guestEmail}, ${t.accessKey}) = 0 and num_nonnulls(${t.contactId}, ${t.serviceId}, ${t.invoiceId}) = 0
        else num_nonnulls(${t.guestName}, ${t.guestEmail}, ${t.accessKey}, ${t.openerKey}, ${t.accessEndsAt}) = 0 end`,
    ),
  ],
);

/** A ticket that has become a part of another one. Its number and its key lead there. */
export const ticketAliases = snakeCase.table(
  "ticket_aliases",
  {
    /** The ID that the ticket had. */
    id: uuid().$type<TicketId>().primaryKey(),
    number: text().$type<TicketNumber>().notNull(),
    /** Only of the guest who has the other ticket now. */
    accessKey: sealed("ticket"),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique().on(t.number),
    index().on(t.ticketId),
    index("ticket_aliases_searchable").using("gin", sql`${searchable.formerTicket(t)} gin_trgm_ops`),
  ],
);

/** What a ticket was that has become a part of another one, for as long as it can be made one of its own again. */
export const ticketMergers = snakeCase.table(
  "ticket_mergers",
  {
    /** The ID that the ticket had. */
    id: uuid()
      .$type<TicketId>()
      .primaryKey()
      .references(() => ticketAliases.id, { onDelete: "cascade" }),
    /** Who asked there, if it was a customer. What is kept of it goes with them. */
    customerId: uuid()
      .$type<CustomerId>()
      .references(() => customers.id, { onDelete: "cascade" }),
    /** The ticket that took it in, which may have become a part of a third one since. */
    remainingId: uuid().$type<TicketId>().notNull(),
    /** Its row, as the database writes it. */
    former: json(Schema.Struct({ subject: Schema.String })).notNull(),
    /** The last day on which that can be undone. */
    until: day().notNull(),
    /** Which of several mergers came first. */
    turn: bigint({ mode: "number" }).generatedAlwaysAsIdentity().notNull(),
  },
  (t) => [index().on(t.customerId)],
);

/** What the merger of two tickets has changed in what belongs to either of them. */
export const ticketMergerRecords = snakeCase.table(
  "ticket_merger_records",
  {
    mergerId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => ticketMergers.id, { onDelete: "cascade" }),
    /** The table that it is in. */
    holder: text().notNull(),
    /** What its primary key says, without the ticket. */
    key: jsonb().notNull(),
    /** Whether it belonged to the ticket that stayed. */
    isOwn: boolean().notNull(),
    /** What it said before, as far as that has changed. All of it, if it is not there any more. */
    was: jsonb().notNull(),
    /** What the same columns say since, if it is still there. */
    became: jsonb(),
  },
  (t) => [index().on(t.mergerId, t.holder)],
);

/** What whoever asked says about the help that they got. */
export const ticketOpinions = snakeCase.table("ticket_opinions", {
  ticketId: uuid()
    .$type<TicketId>()
    .primaryKey()
    .references(() => tickets.id, { onDelete: "cascade" }),
  comment: text().notNull(),
  createdAt: instant().notNull(),
});

/** How good the help of somebody was who has answered, in the same opinion. */
export const ticketScores = snakeCase.table(
  "ticket_scores",
  {
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => ticketOpinions.ticketId, { onDelete: "cascade" }),
    adminId: uuid()
      .$type<AdminId>()
      .notNull()
      .references(() => admins.id, { onDelete: "cascade" }),
    score: integer().$type<Rating>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.adminId] }),
    check("ticket_scores_score", sql`${t.score} between 1 and 5`),
  ],
);

/** Somebody of the staff in a ticket. */
const atTicket = () => ({
  ticketId: uuid()
    .$type<TicketId>()
    .notNull()
    .references(() => tickets.id, { onDelete: "cascade" }),
  adminId: uuid()
    .$type<AdminId>()
    .notNull()
    .references(() => admins.id, { onDelete: "cascade" }),
});

/** Who gets a mail about everything that happens to a ticket. */
export const ticketWatchers = snakeCase.table(
  "ticket_watchers",
  {
    ...atTicket(),
    /** What was done before that is no news. */
    since: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.adminId] }), index().on(t.adminId)],
);

/** The ticket in which a customer asked for what staff ordered for them. */
export const ticketOrders = snakeCase.table(
  "ticket_orders",
  {
    orderId: uuid()
      .$type<OrderId>()
      .primaryKey()
      .references(() => orders.id, { onDelete: "cascade" }),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
  },
  (t) => [index().on(t.ticketId)],
);

/** The tickets in which customers say that an invoice is wrong. There is one for each invoice at most. */
export const objections = snakeCase.table(
  "objections",
  {
    invoiceId: uuid()
      .$type<InvoiceId>()
      .primaryKey()
      .references(() => invoices.id, { onDelete: "cascade" }),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
  },
  (t) => [index().on(t.ticketId)],
);

/** The tickets in which it was agreed that an invoice is left alone. There is one for each invoice at most: the last. */
export const heldTickets = snakeCase.table(
  "held_tickets",
  {
    invoiceId: uuid()
      .$type<InvoiceId>()
      .primaryKey()
      .references(() => invoices.id, { onDelete: "cascade" }),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
  },
  (t) => [index().on(t.ticketId)],
);

/**
 * What someone has begun to write in a ticket and not sent yet, for each window in which they write. One without a text
 * stays for as long as the others, so that an older state of it that arrives later does not bring the text back.
 */
export const ticketDrafts = snakeCase.table(
  "ticket_drafts",
  {
    ...atTicket(),
    id: uuid().$type<DraftId>().notNull(),
    number: integer().notNull(),
    message: text().notNull(),
    internal: boolean().notNull(),
    note: text().notNull(),
    begunAt: instant().notNull(),
    changedAt: instant().notNull(),
    unsent: json(Unsent),
  },
  // It goes along when its ticket becomes a part of another one, so the ticket is no part of its name.
  (t) => [primaryKey({ columns: [t.adminId, t.id] }), index().on(t.ticketId)],
);

/** An answer that is sent in a moment. Until then whoever has written it can take it back. */
export const ticketSendings = snakeCase.table(
  "ticket_sendings",
  {
    ...atTicket(),
    /** Who is to be named as the one who has answered, with the program that they used. */
    actor: json(ActorKind).notNull(),
    answer: json(StaffReplyInput).notNull(),
    orderedAt: instant().notNull(),
    sendsAt: instant().notNull(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.adminId] }), index().on(t.sendsAt)],
);

/** The files of an answer that is sent in a moment. */
export const sendingFiles = snakeCase.table(
  "sending_files",
  {
    id: id<AttachmentId>(),
    ticketId: uuid().$type<TicketId>().notNull(),
    adminId: uuid().$type<AdminId>().notNull(),
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    storedAs: text().notNull(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan).notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.ticketId, t.adminId],
      foreignColumns: [ticketSendings.ticketId, ticketSendings.adminId],
    }).onDelete("cascade"),
    index().on(t.ticketId, t.adminId),
    index().on(t.storedAs),
    index().on(t.storeId),
    index("sending_files_closed").on(t.storedAs).where(isClosed(t.scan)),
  ],
);

/** Who has a ticket open. Whoever has not been seen for some minutes has left it. */
export const ticketVisits = snakeCase.table(
  "ticket_visits",
  { ...atTicket(), begunAt: instant().notNull(), seenAt: instant().notNull() },
  (t) => [primaryKey({ columns: [t.ticketId, t.adminId] })],
);

/** When someone has looked at a ticket after something was written there. Visits change far more often than this. */
export const ticketLooks = snakeCase.table("ticket_looks", { ...atTicket(), at: instant().notNull() }, (t) => [
  primaryKey({ columns: [t.ticketId, t.adminId] }),
]);

/** One message of a ticket. Who wrote it is the administrator or contact it names, or else the requester. */
export const ticketReplies = snakeCase.table(
  "ticket_replies",
  {
    id: id<TicketReplyId>(),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    author: replyAuthor().notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    contactId: uuid()
      .$type<ContactId>()
      .references(() => contacts.id, { onDelete: "set null" }),
    /** The address of someone who wrote by mail because they get copies, if it was not the requester. */
    sender: text().$type<Email>(),
    message: text().notNull(),
    notation: text().$type<Notation>().notNull().default("markdown"),
    /** A note among staff. */
    internal: boolean().notNull().default(false),
    /** It came by mail from someone who has no part in the ticket, and waits for staff to let it in. */
    held: boolean().notNull().default(false),
    /** What whoever asked says of an answer. */
    isUseful: boolean(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
    /** When staff changed what it says. */
    editedAt: instant(),
  },
  (t) => [
    index().on(t.ticketId, t.id),
    check(
      "ticket_replies_author",
      sql`case ${t.author}
        when 'staff' then num_nonnulls(${t.contactId}, ${t.sender}) = 0
        when 'customer' then num_nonnulls(${t.adminId}, ${t.sender}) = 0
        else num_nonnulls(${t.adminId}, ${t.contactId}) = 0 end`,
    ),
    check("ticket_replies_internal", sql`not ${t.internal} or ${t.author} = 'staff'`),
    check("ticket_replies_held", sql`not ${t.held} or (${t.author} = 'guest' and ${t.sender} is not null)`),
    check("ticket_replies_useful", sql`${t.isUseful} is null or ${t.author} = 'staff'`),
    // Few of very many show one, and all of those are asked for whenever somebody looks at the pictures.
    index("ticket_replies_with_pictures")
      .on(t.id)
      .where(sql`${t.message} like '%](pictures/%'`),
  ],
);

/** A file sent with a message. */
export const attachments = snakeCase.table(
  "attachments",
  {
    id: id<AttachmentId>(),
    replyId: uuid()
      .$type<TicketReplyId>()
      .notNull()
      .references(() => ticketReplies.id, { onDelete: "cascade" }),
    /** What the sender called it. */
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    /** A random name, by which its store knows it. All answers with a file of a canned reply have the same one. */
    storedAs: text().notNull(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan).notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.replyId),
    index().on(t.storedAs),
    index().on(t.storeId),
    index("attachments_closed").on(t.storedAs).where(isClosed(t.scan)),
  ],
);

/** What a rule or a plan does with a ticket. Those who are gone cannot be given any, which the two see in their own ways. */
const action = () => ({
  departmentId: uuid()
    .$type<DepartmentId>()
    .references(() => departments.id),
  status: text()
    .$type<TicketStatusId>()
    .references(() => ticketStatuses.id),
  priority: priority(),
  pinned: boolean(),
  note: text().notNull(),
  answer: text().notNull(),
  /**
   * A custom field that is set, and to what. The key to its field is in the
   * migration `ticket_action_fields_rules`, as the table of fields refers to
   * tickets: a field that goes is set no more.
   */
  fieldId: uuid().$type<FieldId>(),
  fieldValue: json(FieldSetting.fields.value),
  /** By what somebody of the department is chosen to take care of it, if not one person is named. */
  sharing: ticketSharing(),
  tags: json(Tags).notNull().default([]),
  tellsAssignee: boolean().notNull(),
  tellsDepartment: boolean().notNull(),
});

/** A field that is set has a value to be set to. */
const settingHasValue = (table: string, { fieldId, fieldValue }: { fieldId: AnyPgColumn; fieldValue: AnyPgColumn }) =>
  check(`${table}_field_value`, sql`${fieldId} is null or ${fieldValue} is not null`);

/** A ticket is given to one person, or to somebody who is chosen. */
const givenOnce = (table: string, { assigneeId, sharing }: { assigneeId: AnyPgColumn; sharing: AnyPgColumn }) =>
  check(`${table}_given_once`, sql`num_nonnulls(${assigneeId}, ${sharing}) < 2`);

/** What is done with every ticket that is as a rule says. */
export const ticketRules = snakeCase.table(
  "ticket_rules",
  {
    id: id<TicketRuleId>(),
    name: text().notNull(),
    enabled: boolean().notNull(),
    /** They are followed in this order, each with what the one before has left. */
    position: integer().notNull(),
    conditions: json(TicketConditions).notNull(),
    ...action(),
    /** What a rule sends cannot be deleted. */
    cannedId: uuid()
      .$type<CannedReplyId>()
      .references(() => cannedReplies.id),
    /** Somebody to whom a rule gives tickets cannot be deleted before that is settled. */
    assigneeId: uuid()
      .$type<AdminId>()
      .references(() => admins.id),
    /** Tickets that are older are not its matter. */
    since: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    settingHasValue("ticket_rules", t),
    givenOnce("ticket_rules", t),
    index().on(t.fieldId),
    index().on(t.cannedId),
  ],
);

/** Who gets a mail when a rule or a plan has done something. */
const reader = () =>
  uuid()
    .$type<AdminId>()
    .notNull()
    .references(() => admins.id, { onDelete: "cascade" });

const ofRule = () =>
  uuid()
    .$type<TicketRuleId>()
    .notNull()
    .references(() => ticketRules.id, { onDelete: "cascade" });

export const ticketRuleReaders = snakeCase.table(
  "ticket_rule_readers",
  { ruleId: ofRule(), adminId: reader() },
  (t) => [primaryKey({ columns: [t.ruleId, t.adminId] })],
);

/** With which tickets a rule has done something, and when. It is done with one until somebody writes there again. */
export const ticketRuleRuns = snakeCase.table(
  "ticket_rule_runs",
  {
    id: id<string>(),
    ruleId: ofRule(),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    ranAt: instant().notNull(),
    /** Whether the rule looks at the ticket anew. */
    isOver: boolean().notNull().default(false),
  },
  (t) => [
    uniqueIndex("ticket_rule_runs_done")
      .on(t.ruleId, t.ticketId)
      .where(sql`not ${t.isOver}`),
    index().on(t.ruleId, t.ranAt),
    index().on(t.ticketId),
  ],
);

/** Paid work that staff have proposed to the customer of a ticket. */
export const ticketFees = snakeCase.table(
  "ticket_fees",
  {
    id: id<TicketFeeId>(),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    /** Who has proposed it. */
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    description: text().notNull(),
    details: text().notNull(),
    terms: json(FeeTerms).notNull(),
    taxable: boolean().notNull(),
    /** What it is taxed as, if not as everything else. */
    taxClassId: uuid()
      .$type<TaxClassId>()
      .references(() => taxClasses.id),
    dueOn: day(),
    /** The last day on which it can be accepted. */
    validUntil: day().notNull(),
    state: feeState().notNull().default("offered"),
  },
  (t) => [index().on(t.ticketId, t.id), index().on(t.adminId)],
);

/** What was billed in a ticket, by staff or as the customer has accepted it there. */
export const ticketBillables = snakeCase.table(
  "ticket_billables",
  {
    billableId: uuid()
      .$type<BillableId>()
      .primaryKey()
      .references(() => billables.id, { onDelete: "cascade" }),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
  },
  (t) => [index().on(t.ticketId)],
);

/** What is done once with one ticket. */
export const ticketPlans = snakeCase.table(
  "ticket_plans",
  {
    id: id<TicketPlanId>(),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    /** Who has planned it, and writes what is written then. */
    plannerId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    dueAt: instant().notNull(),
    /** How the ticket has to be then. */
    conditions: json(PlanConditions).notNull(),
    /** The last thing that had happened to the ticket when it was planned. */
    since: uuid().$type<ActivityId>().notNull(),
    ...action(),
    /** One that is still to be sent cannot be deleted. */
    cannedId: uuid()
      .$type<CannedReplyId>()
      .references(() => cannedReplies.id, { onDelete: "set null" }),
    assigneeId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    state: planState().notNull().default("planned"),
    /** When it was tried first, if it did not work at once. */
    triedAt: instant(),
    trouble: json(Trouble),
  },
  (t) => [
    index().on(t.ticketId, t.dueAt),
    index("ticket_plans_open")
      .on(t.dueAt)
      .where(sql`${t.state} = 'planned'`),
    check("ticket_plans_failed", sql`${t.state} <> 'failed' or ${t.trouble} is not null`),
    settingHasValue("ticket_plans", t),
    givenOnce("ticket_plans", t),
    index().on(t.fieldId),
    index().on(t.cannedId),
  ],
);

export const ticketPlanReaders = snakeCase.table(
  "ticket_plan_readers",
  {
    planId: uuid()
      .$type<TicketPlanId>()
      .notNull()
      .references(() => ticketPlans.id, { onDelete: "cascade" }),
    adminId: reader(),
  },
  (t) => [primaryKey({ columns: [t.planId, t.adminId] })],
);

/** Within which time staff answer, and when they are there, in one row once the operator has said so. */
export const replyTimes = snakeCase.table(
  "reply_times",
  {
    /** There is only one. */
    id: boolean().primaryKey().default(true),
    /** On whose clocks the hours are, unless they are those of the company. */
    timeZone: text(),
    week: json(WorkWeek).notNull(),
    restDays: json(RestDays).notNull(),
    targets: json(ReplyTargets).notNull(),
    showsTargets: boolean().notNull(),
    showsHours: boolean().notNull(),
  },
  (t) => [check("reply_times_one", sql`${t.id}`)],
);

/** Who is reminded of an answer, and how many minutes of working time after it was due. */
export const replyReminders = snakeCase.table(
  "reply_reminders",
  {
    id: id<ReplyReminderId>(),
    minutes: integer().notNull(),
    /** Whether everybody in the department is reminded, and not who takes care of the ticket or one person. */
    isForAll: boolean().notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "cascade" }),
  },
  (t) => [
    unique("reply_reminders_once").on(t.minutes, t.isForAll, t.adminId).nullsNotDistinct(),
    check("reply_reminders_reader", sql`not ${t.isForAll} or ${t.adminId} is null`),
    index().on(t.adminId),
  ],
);

/**
 * That somebody waited for an answer, known by the first message that was not answered then. It moves along with that
 * message when tickets are merged or split.
 */
export const ticketWaits = snakeCase.table(
  "ticket_waits",
  {
    replyId: uuid()
      .$type<TicketReplyId>()
      .primaryKey()
      .references(() => ticketReplies.id, { onDelete: "cascade" }),
    /** Whether nobody had answered in the ticket before. */
    isFirst: boolean().notNull(),
    /** How urgent it was when it was settled until when an answer is due. */
    priority: priority().notNull(),
    dueAt: instant(),
    answeredAt: instant(),
  },
  (t) => [
    index("ticket_waits_open")
      .on(t.dueAt)
      .where(sql`${t.answeredAt} is null`),
  ],
);

/** Of which answers somebody was reminded. */
export const ticketReminders = snakeCase.table(
  "ticket_reminders",
  {
    replyId: uuid()
      .$type<TicketReplyId>()
      .notNull()
      .references(() => ticketWaits.replyId, { onDelete: "cascade" }),
    reminderId: uuid()
      .$type<ReplyReminderId>()
      .notNull()
      .references(() => replyReminders.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.replyId, t.reminderId] }), index().on(t.reminderId)],
);

/** An answer staff can insert. */
export const cannedReplies = snakeCase.table("canned_replies", {
  id: id<CannedReplyId>(),
  category: text().notNull().default(""),
  name: text().notNull(),
  message: json(TranslatedBody).notNull(),
  /** When it was changed last, and by whom. */
  changedAt: instant(),
  changedById: uuid()
    .$type<AdminId>()
    .references(() => admins.id, { onDelete: "set null" }),
});

/** A file that goes along with every answer into which a canned reply is put. The answers refer to the same one in its store. */
export const cannedFiles = snakeCase.table(
  "canned_files",
  {
    id: id<CannedFileId>(),
    cannedReplyId: uuid()
      .$type<CannedReplyId>()
      .notNull()
      .references(() => cannedReplies.id, { onDelete: "cascade" }),
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    /** A random name, by which its store knows it. */
    storedAs: text().notNull(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan).notNull(),
  },
  (t) => [
    index().on(t.cannedReplyId),
    unique().on(t.storedAs),
    index().on(t.storeId),
    index().on(t.storedAs).where(isClosed(t.scan)),
  ],
);

/** Into which messages a canned reply was put, by which staff see which ones are of use. */
export const cannedReplyUses = snakeCase.table(
  "canned_reply_uses",
  {
    cannedReplyId: uuid()
      .$type<CannedReplyId>()
      .notNull()
      .references(() => cannedReplies.id, { onDelete: "cascade" }),
    replyId: uuid()
      .$type<TicketReplyId>()
      .notNull()
      .references(() => ticketReplies.id, { onDelete: "cascade" }),
    /** Whether the message went out without the text as it was put in. */
    isRewritten: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.cannedReplyId, t.replyId] }), index().on(t.replyId)],
);

export const announcements = snakeCase.table(
  "announcements",
  {
    id: id<AnnouncementId>(),
    title: json(TranslatedLine).notNull(),
    body: json(TranslatedBody).notNull(),
    /** Who has written it. */
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    /** The title and the body in every language, in the form in which texts are compared when someone searches. */
    searchable: text().notNull(),
    /** Readers see it from then on. Without a time it is a draft. */
    publishedAt: instant(),
    readers: readers().$type<NewsReaders>().notNull().default("everyone"),
    places: json(Schema.Array(NewsPlace)).notNull().default(NewsPlace.literals),
    /** What it tells of, which is one of these at most. */
    productId: uuid()
      .$type<ProductId>()
      .references(() => products.id, { onDelete: "set null" }),
    priceChangeId: uuid()
      .$type<PriceChangeId>()
      .references(() => priceChanges.id, { onDelete: "set null" }),
    networkIssueId: uuid()
      .$type<NetworkIssueId>()
      .references((): AnyPgColumn => networkIssues.id, { onDelete: "set null" }),
    /** Whether it is published together with that. */
    isAwaiting: boolean().notNull().default(false),
    views: bigint({ mode: "number" }).notNull().default(0),
    /** Feed readers learn by it what has become another text. */
    updatedAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.productId),
    index().on(t.priceChangeId),
    index().on(t.networkIssueId),
    check("announcements_subject", sql`num_nonnulls(${t.productId}, ${t.priceChangeId}, ${t.networkIssueId}) <= 1`),
  ],
);

/** A section of the knowledge base. */
export const categories = snakeCase.table(
  "categories",
  {
    id: id<CategoryId>(),
    parentId: uuid()
      .$type<CategoryId>()
      .references((): AnyPgColumn => categories.id),
    name: json(TranslatedLine).notNull(),
    readers: readers().notNull().default("everyone"),
    position: integer().notNull().default(0),
  },
  (t) => [index().on(t.parentId)],
);

export const articles = snakeCase.table(
  "articles",
  {
    id: id<ArticleId>(),
    categoryId: uuid()
      .$type<CategoryId>()
      .notNull()
      .references(() => categories.id),
    /** The end of the address of its page. */
    slug: text().$type<Slug>().notNull(),
    title: json(TranslatedLine).notNull(),
    /** One empty line stands between two paragraphs, so that a translation can be compared with the original. */
    body: json(TranslatedBody).notNull(),
    /** The title and the body in every language, in the form in which texts are compared when someone searches. */
    searchable: text().notNull(),
    /** What search engines show. */
    searchTexts: json(SearchTexts).notNull().default(noSearchTexts),
    views: bigint({ mode: "number" }).notNull().default(0),
    useful: bigint({ mode: "number" }).notNull().default(0),
    useless: bigint({ mode: "number" }).notNull().default(0),
    readers: readers().notNull().default("everyone"),
    position: integer().notNull().default(0),
    tags: json(Schema.Array(Tag)).notNull().default([]),
    /** Readers see it from then on. Without a time it is a draft. */
    publishedAt: instant(),
    updatedAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.categoryId),
    unique("articles_slug_taken").on(t.slug),
    index("articles_searchable").using("gin", sql`${searchable.article(t)} gin_trgm_ops`),
  ],
);

/** Which tickets an article answers, or which have led to it. */
export const articleTickets = snakeCase.table(
  "article_tickets",
  {
    articleId: uuid()
      .$type<ArticleId>()
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    ticketId: uuid()
      .$type<TicketId>()
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.ticketId] }), index().on(t.ticketId)],
);

/** Who has written an article in a language, and what of the original it was translated from. */
export const articleTexts = snakeCase.table(
  "article_texts",
  {
    articleId: uuid()
      .$type<ArticleId>()
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    language: text().$type<Language>().notNull(),
    /** The original has none. */
    source: json(ArticleSource),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    changedAt: instant().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.language] }),
    uniqueIndex()
      .on(t.articleId)
      .where(sql`${t.source} is null`),
    index().on(t.adminId),
  ],
);

/** What was written of an article since readers see it, and is not published. */
export const articleDrafts = snakeCase.table(
  "article_drafts",
  {
    articleId: uuid()
      .$type<ArticleId>()
      .notNull()
      .references(() => articles.id, { onDelete: "cascade" }),
    language: text().$type<Language>().notNull(),
    text: json(ArticleText).notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    changedAt: instant().notNull(),
  },
  (t) => [primaryKey({ columns: [t.articleId, t.language] }), index().on(t.adminId)],
);

/** What readers looked for in the help each day and did not find. */
export const missedSearches = snakeCase.table(
  "missed_searches",
  {
    day: day().notNull(),
    language: text().$type<Language>().notNull(),
    search: text().notNull(),
    times: integer().notNull().default(1),
    lastAt: instant().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.language, t.search] })],
);

/** Files for customers. What there is to load are their versions. */
export const downloads = snakeCase.table(
  "downloads",
  {
    id: id<DownloadId>(),
    categoryId: uuid()
      .$type<CategoryId>()
      .notNull()
      .references(() => categories.id),
    title: json(TranslatedLine).notNull(),
    body: json(TranslatedNotes).notNull(),
    /** The same as for an article, with what the versions are called that are offered. */
    searchable: text().notNull(),
    /** For `Owners` the table below says of what. */
    access: text().$type<DownloadAccess["_tag"]>().notNull(),
    position: integer().notNull().default(0),
    /** Of all versions, those included that are deleted by now. */
    downloads: bigint({ mode: "number" }).notNull().default(0),
  },
  (t) => [
    index().on(t.categoryId),
    check("downloads_access", sql`${t.access} in ('Everyone', 'Customers', 'Owners', 'Nobody')`),
  ],
);

/** The versions of a file, each of which is either in a store or elsewhere. The one that came out last is the latest. */
export const downloadVersions = snakeCase.table(
  "download_versions",
  {
    id: id<DownloadVersionId>(),
    downloadId: uuid()
      .$type<DownloadId>()
      .notNull()
      .references(() => downloads.id, { onDelete: "cascade" }),
    number: text(),
    publishedOn: day().notNull(),
    notes: json(TranslatedNotes).notNull(),
    url: address(),
    name: text(),
    size: bigint({ mode: "number" }),
    storedAs: text(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan),
    /** When wsctl last looked whether it can be downloaded, and why it could not. */
    checkedAt: instant(),
    problem: json(DownloadProblem),
    downloads: bigint({ mode: "number" }).notNull().default(0),
    /** Whether customers get a mail about it, and how many got one once it has gone out. */
    isAnnounced: boolean().notNull(),
    mailed: integer(),
    /** For so long one is kept that is not offered any more, as another may turn out not to be what it should be. */
    keptUntil: instant(),
  },
  (t) => [
    index().on(t.downloadId, t.publishedOn, t.id),
    uniqueIndex("download_versions_number_taken")
      .on(t.downloadId, t.number)
      .where(sql`${t.keptUntil} is null`),
    unique().on(t.storedAs),
    index().on(t.storeId),
    index().on(t.storedAs).where(isClosed(t.scan)),
    index("download_versions_to_tell")
      .on(t.id)
      .where(sql`${t.isAnnounced} and ${t.mailed} is null and ${t.keptUntil} is null`),
    check("download_versions_place", sql`num_nonnulls(${t.url}, ${t.storedAs}) = 1`),
    check("download_versions_file", sql`num_nonnulls(${t.name}, ${t.size}, ${t.storedAs}, ${t.scan}) in (0, 4)`),
    check("download_versions_store", sql`${t.storeId} is null or ${t.storedAs} is not null`),
    check("download_versions_problem", sql`${t.problem} is null or ${t.checkedAt} is not null`),
    check("download_versions_mailed", sql`${t.mailed} is null or ${t.isAnnounced}`),
  ],
);

/** The products whose customers can have a file. A product is not deleted as long as there is one for it. */
export const downloadProducts = snakeCase.table(
  "download_products",
  {
    downloadId: uuid()
      .$type<DownloadId>()
      .notNull()
      .references(() => downloads.id, { onDelete: "cascade" }),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
  },
  (t) => [primaryKey({ columns: [t.downloadId, t.productId] }), index().on(t.productId)],
);

/** Pictures that texts of the operator show. */
export const pictures = snakeCase.table(
  "pictures",
  {
    id: id<PictureId>(),
    name: text().notNull(),
    type: text().$type<PictureType>().notNull(),
    /** In pixels, as it is looked at. */
    width: integer().notNull(),
    height: integer().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    storedAs: text().notNull(),
    storeId: storeOf(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
    /** Since when it is this file. Another one can take its place at the same address. */
    since: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [unique().on(t.storedAs), index().on(t.storeId)],
);

/** What disturbs the operation or will. As long as nothing is told of it, it is a draft and has no status. */
export const networkIssues = snakeCase.table(
  "network_issues",
  {
    id: id<NetworkIssueId>(),
    title: json(TranslatedLine).notNull(),
    kind: issueKind().notNull(),
    serverId: uuid()
      .$type<ServerId>()
      .references(() => servers.id, { onDelete: "set null" }),
    /** What of the server is affected. */
    parts: json(Schema.Array(ServerPart)).notNull(),
    priority: priority().notNull(),
    startsAt: instant().notNull(),
    /** Who looks after it. */
    assigneeId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    /** How it stands, as the last of its updates has it. */
    status: issueStatus(),
    endsAt: instant(),
    nextAt: instant(),
    /** When mails about it were sent the last time. */
    mailedAt: instant(),
    updatedAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.serverId),
    index().on(t.assigneeId),
    check("network_issues_end", sql`${t.endsAt} >= ${t.startsAt}`),
    check("network_issues_resolved", sql`${t.status} is distinct from 'resolved' or ${t.endsAt} is not null`),
    check("network_issues_draft", sql`${t.status} is not null or (${t.endsAt} is null and ${t.nextAt} is null)`),
  ],
);

/** What was told of an issue. Nobody rewrites it. */
export const issueUpdates = snakeCase.table(
  "issue_updates",
  {
    id: id<IssueUpdateId>(),
    issueId: uuid()
      .$type<NetworkIssueId>()
      .notNull()
      .references(() => networkIssues.id, { onDelete: "cascade" }),
    status: issueStatus().notNull(),
    body: json(TranslatedBody).notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    postedAt: instant().notNull(),
    /** To how many it went as a mail. The log of the mails has less if some were erased since. */
    mailed: integer().notNull().default(0),
  },
  (t) => [index().on(t.issueId), index().on(t.adminId)],
);

/** Credit for those whom an issue has hit: a share of what their services on its server cost in a month. */
export const issueCompensations = snakeCase.table(
  "issue_compensations",
  {
    issueId: uuid()
      .$type<NetworkIssueId>()
      .primaryKey()
      .references(() => networkIssues.id, { onDelete: "cascade" }),
    share: bigint({ mode: "number" }).$type<Rate>().notNull(),
    note: text().notNull(),
    isMailed: boolean().notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    createdAt: instant().notNull(),
  },
  (t) => [index().on(t.adminId), check("issue_compensations_share", sql`${t.share} between 1 and 100000`)],
);

/** What each of them gets of it, and when they got it. */
export const issueCredits = snakeCase.table(
  "issue_credits",
  {
    issueId: uuid()
      .$type<NetworkIssueId>()
      .notNull()
      .references(() => issueCompensations.issueId, { onDelete: "cascade" }),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    amount: bigint({ mode: "number" }).$type<Amount>().notNull(),
    givenAt: instant(),
  },
  (t) => [
    primaryKey({ columns: [t.issueId, t.customerId] }),
    index().on(t.customerId),
    check("issue_credits_amount", sql`${t.amount} > 0`),
  ],
);

/** Where a customer follows a server without a service on it, or does not follow one with a service. */
export const serverFollowings = snakeCase.table(
  "server_followings",
  {
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    serverId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    isFollowed: boolean().notNull(),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.serverId] }), index().on(t.serverId)],
);

/** What a customer has said about one issue, whatever they follow otherwise. */
export const issueFollowings = snakeCase.table(
  "issue_followings",
  {
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    issueId: uuid()
      .$type<NetworkIssueId>()
      .notNull()
      .references(() => networkIssues.id, { onDelete: "cascade" }),
    isFollowed: boolean().notNull(),
  },
  (t) => [primaryKey({ columns: [t.customerId, t.issueId] }), index().on(t.issueId)],
);

/** The addresses of those who follow the network without an account. They have shown that these are theirs. */
export const followers = snakeCase.table(
  "followers",
  {
    email: text().$type<Email>().primaryKey(),
    language: text().$type<Language>().notNull(),
    since: instant().notNull(),
  },
  (t) => [check("followers_email_lower", sql`${t.email} = lower(${t.email})`)],
);

/**
 * The key by which the makers of browsers know wsctl (VAPID), in one row once somebody has needed it. A browser takes
 * notices from the one alone with which it has agreed to them.
 */
export const pushKeys = snakeCase.table(
  "push_keys",
  {
    /** There is only one. */
    id: boolean().primaryKey().default(true),
    /** A point on the curve P-256. */
    publicKey: bytes().notNull(),
    /** The private half. */
    sealed: sealed("push").notNull(),
  },
  (t) => [check("push_keys_one", sql`${t.id}`)],
);

/** The browsers that show notices about the network to the owner of an account. */
export const pushBrowsers = snakeCase.table(
  "push_browsers",
  {
    id: id<PushBrowserId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    /** Who has agreed. It counts only for as long as the account is theirs. */
    userId: uuid()
      .$type<UserId>()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Where the maker of the browser takes notices for it. */
    endpoint: text().notNull(),
    publicKey: bytes().notNull(),
    /** What only the browser and wsctl know. */
    secret: sealed("push").notNull(),
    agreedAt: instant().notNull(),
  },
  (t) => [unique().on(t.customerId, t.endpoint), index().on(t.userId)],
);

/** What was learned from an issue. */
export const issueSummaries = snakeCase.table(
  "issue_summaries",
  {
    issueId: uuid()
      .$type<NetworkIssueId>()
      .primaryKey()
      .references(() => networkIssues.id, { onDelete: "cascade" }),
    body: json(TranslatedBody).notNull(),
    measures: json(Schema.Array(Measure)).notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    /** Customers see it since then. */
    publishedAt: instant(),
  },
  (t) => [index().on(t.adminId)],
);
