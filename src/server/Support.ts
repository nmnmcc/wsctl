/**
 * Tickets: what customers and guests ask, and what staff answer.
 *
 * Two sides write to a ticket. The side that asks is a `Requester`, who is a
 * customer or a guest with the key of the ticket, and finds no other tickets.
 * Administrators find the tickets of their departments, or every ticket if
 * they belong to no department.
 */
import {
  and,
  type AnyColumn,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNull,
  isNotNull,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import {
  Array,
  Context,
  DateTime,
  Duration,
  Effect,
  Function,
  Match,
  Number,
  Option,
  Order,
  pipe,
  Predicate,
  type Record,
  type Redacted,
  String,
  Struct,
} from "effect";

import { contactName } from "#domain/Accounts";
import type { Activity } from "#domain/Activity";
import { isAllBut } from "#domain/AllBut";
import type { FieldSetting, TicketAction, TicketTelling } from "#domain/Automation";
import * as CalendarDate from "#domain/CalendarDate";
import { isOver } from "#domain/ContactRights";
import { sendsAfter } from "#domain/Drafts";
import { NotFound, Refused } from "#domain/Errors";
import type {
  ActivityId,
  AdminId,
  AttachmentId,
  CannedFileId,
  CannedReplyId,
  ContactId,
  CustomerId,
  DepartmentId,
  FieldId,
  NetworkIssueId,
  ProjectId,
  ServerId,
  TicketId,
  TicketReplyId,
} from "#domain/Ids";
import type { Language } from "#domain/Language";
import { type Message, noticeOf, type OpenMessage } from "#domain/Message";
import { phaseOf } from "#domain/NetworkIssues";
import { oneMore, pageOf } from "#domain/Page";
import { grants } from "#domain/Permission";
import { type Facts, filled, gapsIn, partsOf } from "#domain/Placeholders";
import { countedDays, type ReplyTargets, targetOf } from "#domain/ReplyTimes";
import { departmentsIn } from "#domain/Settings";
import {
  type Admission,
  type CannedReplyEdit,
  type CannedReplyInput,
  type CannedReplyView,
  type ColleagueView,
  type CopyRecord,
  type CopySource,
  type DepartmentDetail,
  type DepartmentFigures,
  type DepartmentInput,
  type GuestTicketInput,
  maxAttachments,
  maxCopies,
  meaningsOfTurn,
  mostEvents,
  mostTags,
  numberAlphabet,
  numberLength,
  numberOn,
  type OpenedTicket,
  type OpinionInput,
  type OpinionView,
  type OwnTicketEntry,
  type OwnTicketFilter,
  type OwnTicketSearch,
  type OwnTicketSummary,
  Rating,
  removalOf,
  type ReplyInput,
  type Requester as RequesterView,
  type SeenTicket,
  type StaffFieldsInput,
  type StaffReplyInput,
  type StaffTicketEntry,
  type StaffTicketView,
  type TicketEntry,
  type TicketEvent,
  type TicketFieldsInput,
  type TicketFilter,
  type TicketForCustomerInput,
  type TicketForGuestInput,
  type TicketInput,
  type TicketToBe,
  type TicketMark,
  TicketNumber,
  type TicketsAnswer,
  type TicketStep,
  type TicketTurn,
  type TicketTurns,
  type TicketView,
  turnOf,
  usesDays,
} from "#domain/Support";
import type { Email, HostName, Tag } from "#domain/Text";
import * as TicketConditions from "#domain/TicketConditions";
import type { TicketStatus, TicketStatusId } from "#domain/TicketStatus";
import { find as findText, resolve, type Translated } from "#domain/Translated";
import type { DepartmentUses } from "#domain/Uses";
import {
  type ActorKind,
  type Closers,
  LiveServiceStatus,
  type Notation,
  type Priority,
  type TicketMeaning,
} from "#domain/Vocabulary";
import { after } from "#domain/WorkTime";

import { actingAdmin, Actor, columns, contactId as contactOf } from "./Actor.ts";
import { sending, type StoredFile, type Upload, withFiles } from "./Attachments.ts";
import * as Colleagues from "./Colleagues.ts";
import * as CustomFields from "./CustomFields.ts";
import { nextOf } from "./database/Counting.ts";
import { Database, type Failure, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import { isAfter } from "./database/Paging.ts";
import { last, placeIn } from "./database/Position.ts";
import * as tables from "./database/schema/index.ts";
import { containing, folded, given, matching, naming, searchable } from "./database/Search.ts";
import * as Described from "./Described.ts";
import * as Fees from "./Fees.ts";
import * as Givings from "./Givings.ts";
import * as GuestKeys from "./GuestKeys.ts";
import { mail, mailAdmin, mailCustomer, mailStaff } from "./Jobs.ts";
import { invoiceOf, refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { nameOf, whoActed } from "./Logs.ts";
import * as Mentions from "./Mentions.ts";
import * as Named from "./Named.ts";
import {
  Account,
  among,
  asked,
  audit,
  audited,
  first,
  type KeptSettings,
  known,
  ofAccount,
  Office,
  inquiry,
  officeWording,
  onItsOwn,
  operation,
  withAccount,
} from "./Operation.ts";
import * as Reach from "./Reach.ts";
import { invoiceMention, itemName, ofInvoice, ofService, serviceName } from "./Reference.ts";
import * as ReplyTimes from "./ReplyTimes.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";
import { serviceOf } from "./Services.ts";
import * as Settings from "./Settings.ts";
import { ofOpenTickets } from "./TicketConditions.ts";
import * as TicketFields from "./TicketFields.ts";
import * as TicketStatuses from "./TicketStatuses.ts";
import { wordingFor } from "./Wording.ts";
import { newestYear, yearOf } from "./Years.ts";

const {
  attachments,
  cannedFiles,
  cannedReplies,
  cannedReplyUses,
  departmentAddresses,
  departments,
  incomingMails,
  ticketAliases,
  ticketLooks,
  ticketOpinions,
  ticketPlans,
  ticketReplies,
  ticketRuleRuns,
  ticketScores,
  ticketStatuses,
  tickets,
  ticketWatchers,
} = tables;

export type Ticket = typeof tickets.$inferSelect;
type Files = ReadonlyArray<StoredFile>;

/** Who writes a message. */
export type Author =
  /** Nobody is named if wsctl writes by a rule of the operator. */
  | { readonly author: "staff"; readonly adminId: AdminId | null }
  | { readonly author: "customer"; readonly contactId: ContactId | null }
  /** The sender is known if it is someone else than who asked, such as a colleague who gets copies. */
  | { readonly author: "guest"; readonly sender: Email | null };

/** Whose ticket it is. */
export type Owner =
  | { readonly customerId: CustomerId; readonly contactId: ContactId | null; readonly language: Language }
  | { readonly guestName: string; readonly guestEmail: Email; readonly language: Language };

/** What the log calls a ticket. */
export const referenceOf = ({ id, number }: Pick<Ticket, "id" | "number">) => ({ ticketId: id, ticket: number });

/** What a ticket is about, by the names that placeholders have for it. What nobody knows yet is not there. */
interface Matter extends Pick<Facts, "fields" | "name" | "subject"> {
  readonly number: string | null;
  readonly department: Translated | null;
  readonly service: (Parameters<typeof itemName>[0] & { readonly domain: HostName | null }) | null;
  readonly invoice: string | null;
  readonly language: Language;
}

/** What the placeholders stand for in what one of the staff says of it, or the operator, and how they sign it. */
const speakingOf = Effect.fnUntraced(function* (
  { department, fields, invoice, language, name, number, service, subject }: Matter,
  adminId: AdminId | null,
) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const admin = Predicate.isNull(adminId)
    ? undefined
    : yield* read.query.admins.findFirst({ where: { id: adminId }, columns: { name: true, signature: true } });
  const { format, translate } = yield* wordingFor({ language, region: null, timeZone: null }, settings);
  const domain = service?.domain ?? null;
  const facts: Facts = {
    name,
    ticket: number,
    subject,
    department: department && translate(department),
    product: Predicate.isNull(service) ? "" : translate(itemName(service)),
    domain: Predicate.isNull(domain) ? "" : format.host(domain),
    invoice: invoice ?? "",
    staff: admin?.name ?? settings.companyName,
    company: settings.companyName,
    fields,
  };
  return { facts, signature: admin?.signature ?? "" };
});

/** The same in a ticket. */
export const speaking = Effect.fnUntraced(function* (id: TicketId, adminId: AdminId | null) {
  const { read } = yield* Database;
  const named = { columns: { name: true } } as const;
  const ticket = yield* known(
    read.query.tickets.findFirst({
      where: { id },
      with: {
        contact: { columns: { name: true, email: true } },
        customer: named,
        department: named,
        service: ofService,
        invoice: ofInvoice,
        objected: { ...ofInvoice, orderBy: { id: "asc" } },
      },
    }),
  );
  const { contact, customer, department, guestName, invoice, objected } = ticket;
  return yield* speakingOf(
    {
      ...Struct.pick(ticket, ["language", "number", "service", "subject"]),
      name: contact?.name ?? contact?.email ?? customer?.name ?? guestName ?? "",
      department: department.name,
      invoice: (invoice ?? objected[0])?.number ?? null,
      fields: yield* TicketFields.textsFor(ticket),
    },
    adminId,
  );
});

const withoutGaps = (message: string, facts: Facts, part: string) =>
  Option.match(Array.head(gapsIn(message, facts)), {
    onNone: () => Effect.void,
    onSome: (detail) => Effect.fail(new Refused({ rule: "placeholder_empty", detail, part })),
  });

/** Refuses what would have a hole in it, as there is nothing for one of its placeholders in the ticket. */
export const requireFacts = Effect.fnUntraced(function* (
  id: TicketId,
  adminId: AdminId,
  message: string,
  part = "message",
) {
  const { facts } = yield* speaking(id, adminId);
  yield* withoutGaps(message, facts, part);
});

/** What staff say to the side that asked: the words for the placeholders are put in, and whoever writes signs it. */
const signed = Effect.fnUntraced(function* (id: TicketId, adminId: AdminId | null, message: string) {
  const { facts, signature } = yield* speaking(id, adminId);
  const { _tag: actor } = yield* Actor;
  // What a rule or a plan says is not read by anybody before it goes out.
  if (actor === "Admin") yield* withoutGaps(message, facts, "message");
  return filled(Array.join(Array.filter([message, signature], String.isNonEmpty), "\n\n"), facts);
});

/** The messages that both sides see: neither notes nor mails that staff have not let in. */
export const shared = { internal: false, held: false } as const;
const isShared = and(eq(ticketReplies.internal, false), eq(ticketReplies.held, false));

interface Words {
  readonly message: string;
  readonly internal?: boolean | undefined;
  readonly held?: boolean | undefined;
  /** Without it, what comes by mail is plain, as the marks of Markdown mean nothing there. */
  readonly notation?: Notation | undefined;
}

/** Adds a message to a ticket. */
const add = Effect.fnUntraced(function* (
  ticketId: TicketId,
  author: Author,
  { held = false, internal = false, message, notation }: Words,
  files: Files,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { _tag: actor } = yield* Actor;
  const form = notation ?? (actor === "Mail" ? "plain" : "markdown");
  const isAnswer = author.author === "staff" && !internal && form === "markdown";
  const { id: replyId } = yield* known(
    first(
      writer
        .insert(ticketReplies)
        .values({
          ...author,
          ticketId,
          internal,
          held,
          notation: form,
          createdAt: now,
          message: isAnswer ? yield* signed(ticketId, author.adminId, message) : message,
        })
        .returning({ id: ticketReplies.id }),
    ),
  );
  if (Array.isReadonlyArrayNonEmpty(files)) {
    yield* writer.insert(attachments).values(Array.map(files, (file) => ({ ...file, replyId })));
  }
  return replyId;
});

/** What was said in a ticket and noted there, the first of it first. Mails that wait for staff are not a part of it yet. */
const saidIn = (id: TicketId) =>
  Writer.use((writer) =>
    writer
      .select(Struct.pick(getTableColumns(ticketReplies), ["author", "createdAt", "id", "internal"]))
      .from(ticketReplies)
      .where(and(eq(ticketReplies.ticketId, id), eq(ticketReplies.held, false)))
      .orderBy(ticketReplies.id),
  );

/**
 * Changes a ticket. Until when it is to be answered depends on how urgent it is. Whoever closes it or opens it again,
 * and in which way, the log says so.
 */
export const update = Effect.fnUntraced(function* (id: TicketId, values: Partial<typeof tickets.$inferInsert>) {
  const writer = yield* Writer;
  const ticket = yield* known(first(writer.update(tickets).set(values).where(eq(tickets.id, id)).returning()));
  if (values.priority !== undefined) yield* ReplyTimes.observe(id, yield* saidIn(id));
  const [settled] = yield* TicketStatuses.settle(eq(tickets.id, id));
  if (settled !== undefined) yield* recordClosing(ticket, settled.closedAt);
});

/** Says in the log that a ticket is over, or is not any more. */
export const recordClosing = (
  ticket: Parameters<typeof referenceOf>[0] & Pick<Ticket, "customerId">,
  closedAt: DateTime.Utc | null,
) => audit({ _tag: closedAt === null ? "TicketReopened" : "TicketClosed", ...referenceOf(ticket) }, ticket.customerId);

/** When the last of some messages was written, and since when whoever asked has waited. The newest one comes first. */
export const waiting = (
  said: Array.NonEmptyReadonlyArray<Pick<typeof ticketReplies.$inferSelect, "author" | "createdAt">>,
) => {
  const { createdAt: lastReplyAt } = Array.headNonEmpty(said);
  const unanswered = Array.takeWhile(said, ({ author }) => author !== "staff");
  const queuedAt = Option.match(Array.last(unanswered), {
    onNone: () => lastReplyAt,
    onSome: ({ createdAt }) => createdAt,
  });
  return { lastReplyAt, queuedAt };
};

/**
 * Takes from the messages of a ticket when the last one was written, and since
 * when whoever asked has waited. At least one has to be there that both sides see.
 */
export const settle = Effect.fnUntraced(function* (id: TicketId) {
  const said = yield* saidIn(id);
  const talk = Array.filter(said, ({ internal }) => !internal);
  if (!Array.isArrayNonEmpty(talk)) return yield* refuse("ticket_without_message");
  yield* update(id, waiting(Array.reverse(talk)));
  return yield* ReplyTimes.observe(id, said);
});

type Name = { readonly number: TicketNumber } | { readonly id: TicketId };

/** What finds a ticket by its own name, or by that of one that has become a part of it. */
export const namedBy = (name: Name) => ({ OR: [name, { aliases: name }] });

/** The ticket that has a name, or that took in the one that had it. */
export const findNamed = (name: Name) =>
  Database.use(({ read }) => read.query.tickets.findFirst({ where: namedBy(name), with: { state } }));

/** Lets a guest in for good again whose link would end, as the one in the next mail is to lead somewhere. */
const prolong = Effect.fnUntraced(function* ({ accessEndsAt, id }: Pick<Ticket, "accessEndsAt" | "id">) {
  if (accessEndsAt === null) return;
  const writer = yield* Writer;
  const { now } = yield* Office;
  const hasEnded = DateTime.isLessThanOrEqualTo(accessEndsAt, now);
  yield* writer
    .update(tickets)
    .set({ accessEndsAt: null, ...(hasEnded ? { accessKey: yield* GuestKeys.make } : {}) })
    .where(eq(tickets.id, id));
});

/** Writes to the side that asked: the customer or guest, whoever opened the ticket for them, and those who get copies. */
export const tellRequester = Effect.fnUntraced(function* (ticket: Ticket, message: OpenMessage) {
  const { contactId, customerId, guestEmail } = ticket;
  const copies = Array.map(ticket.copies, Struct.get("email"));
  const { read } = yield* Database;
  if (Predicate.isNull(customerId)) {
    yield* prolong(ticket);
    const to = Array.dedupe([...Array.fromNullishOr(guestEmail), ...copies]);
    return yield* mail({ _tag: "Addresses", customerId, to }, message);
  }
  const { contacts, email } = yield* known(
    read.query.customers.findFirst({
      where: { id: customerId },
      columns: { email: true },
      with: { contacts: { columns: { id: true, email: true, copies: true, rights: true } } },
    }),
  );
  yield* mailCustomer(customerId, message);
  const { today } = yield* Office;
  const current = Array.filter(contacts, (contact) => !isOver(contact.rights, today));
  const asking = Array.filter(current, ({ id }) => id === contactId);
  // Whoever gets to one website only gets copies of what is about that.
  const told = yield* Effect.filter(current, ({ copies: chosen, id, rights }) =>
    Array.contains(chosen, "support")
      ? Reach.holds(customerId, "ticket", { number: ticket.number }).pipe(
          Effect.provideService(Reach.OnlyWebsite, Reach.limitOf(id, rights)),
        )
      : Effect.succeed(false),
  );
  const others = Array.difference(Array.dedupe([...Array.map(asking, ({ email: address }) => address), ...copies]), [
    ...Array.fromNullishOr(email),
    ...Array.map(told, ({ email: address }) => address),
  ]);
  return Array.isReadonlyArrayEmpty(others)
    ? undefined
    : yield* mail({ _tag: "Addresses", customerId, to: others }, message);
});

/** How many tickets someone can open within an hour and be sent a confirmation of each. */
const confirmations = 5;

/**
 * Whether someone opens so many tickets that they get no more confirmations.
 * Otherwise a program that answers every mail would never stop talking with
 * wsctl, and a stranger could have wsctl flood the address of somebody else.
 */
const opensMany = Effect.fnUntraced(function* ({ customerId, guestEmail }: Ticket) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const opened = yield* writer.$count(
    tickets,
    and(
      Predicate.isNull(customerId)
        ? eq(tickets.guestEmail, sql.param(guestEmail, tickets.guestEmail))
        : eq(tickets.customerId, customerId),
      gt(tickets.createdAt, DateTime.subtractDuration(now, Duration.hours(1))),
    ),
  );
  return opened > confirmations;
});

/** Who gets copies, with others as far as there is room. Who was there before stays as they were named. */
export const withCopies = (copies: ReadonlyArray<CopyRecord>, others: ReadonlyArray<CopyRecord>) => {
  const all = [...copies, ...others];
  return Array.take(
    Array.dedupeWith(all, (one, other) => one.email === other.email),
    maxCopies,
  );
};

/** Addresses that somebody names. */
export const copiesFrom = (source: CopySource, emails: ReadonlyArray<Email>): ReadonlyArray<CopyRecord> =>
  Array.map(emails, (email) => ({ email, source }));

/** Exactly these addresses. Those that were there already stay as they were named. */
export const copiesNow = (before: ReadonlyArray<CopyRecord>, source: CopySource, emails: ReadonlyArray<Email>) =>
  Array.map(emails, (email) =>
    Option.getOrElse(
      Array.findFirst(before, (copy) => copy.email === email),
      () => ({ email, source }),
    ),
  );

/** What a ticket begins with. A mail cannot answer the custom fields of its department, and says nothing of a service. */
type Question = Pick<TicketInput, "departmentId" | "message" | "subject"> &
  Partial<Pick<TicketInput, "answers" | "priority" | "serviceId">> &
  Pick<TicketForCustomerInput, "assigneeId" | "copies" | "internal" | "invoiceId" | "source" | "tags">;

/** A number as the operator wants them. One that a ticket has or had is passed over, as the pattern may have been another one. */
export const newNumber = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const counts = String.includes("{{number}}")(settings.ticketNumbers);
  const another = Effect.gen(function* () {
    const number = counts ? `${yield* nextOf("ticket")}` : "";
    const code = yield* Tokens.text(numberLength, numberAlphabet);
    return TicketNumber.make(numberOn(settings.ticketNumbers, today, { number, code }));
  });
  const isFree = (number: TicketNumber) =>
    Effect.map(
      read.query.tickets.findFirst({ where: namedBy({ number }), columns: { id: true } }),
      Predicate.isUndefined,
    );
  return yield* Effect.repeat(another, { until: isFree });
});

/** Makes a ticket that has no messages yet. */
export const create = Effect.fnUntraced(function* (
  values: Omit<
    typeof tickets.$inferInsert,
    "accessKey" | "createdAt" | "id" | "lastReplyAt" | "number" | "queuedAt"
  > & {
    readonly createdAt: DateTime.Utc;
  },
) {
  const writer = yield* Writer;
  const isOfGuest = values.customerId === undefined || Predicate.isNull(values.customerId);
  return yield* known(
    first(
      writer
        .insert(tickets)
        .values({
          ...values,
          lastReplyAt: values.createdAt,
          queuedAt: values.createdAt,
          number: yield* newNumber,
          accessKey: isOfGuest ? yield* GuestKeys.make : null,
        })
        .returning(),
    ),
  );
});

/** Where a new ticket is found. */
export const openedOf = Effect.fnUntraced(function* ({ accessKey, id, number }: Ticket) {
  const key = accessKey === null ? null : yield* GuestKeys.open(accessKey);
  return { id, number, key } satisfies OpenedTicket;
});

/** Tells those whom a note names, as far as they see its ticket. Some know of it already, or in another way. */
const tellNamed = Effect.fnUntraced(function* (
  ticketId: TicketId,
  replyId: TicketReplyId,
  message: string,
  knowing: ReadonlyArray<AdminId | null>,
) {
  const others = Array.filter(yield* workersAt(ticketId), ({ id }) => !Array.contains(knowing, id));
  return yield* Mentions.tell({ _tag: "StaffMention", replyId }, message, others);
});

/** Opens a ticket with its first message. */
export const begin = Effect.fn("Support.begin")(function* (
  owner: Owner,
  author: Author,
  { answers, copies = [], internal = false, message, source, ...values }: Question,
  files: Files,
) {
  const { now } = yield* Office;
  const { _tag: actor } = yield* Actor;
  const isOurs = author.author === "staff";
  const namer = isOurs ? "staff" : actor === "Mail" ? "mail" : "customer";
  const ticket = yield* create({
    ...values,
    ...owner,
    source: source ?? (isOurs ? "staff" : actor === "Mail" ? "mail" : "web"),
    copies: withCopies([], copiesFrom(namer, copies)),
    status: isOurs && !internal ? "answered" : "open",
    createdAt: now,
  });
  // The first message may have placeholders for them.
  if (answers !== undefined) yield* TicketFields.answer(ticket, answers, isOurs ? "staff" : "customer");
  const { read } = yield* Database;
  const { confirms } = yield* known(read.query.departments.findFirst({ where: { id: values.departmentId } }));
  const replyId = yield* add(ticket.id, author, { message, internal }, files);
  yield* ReplyTimes.observe(ticket.id, yield* saidIn(ticket.id));
  if (isOurs && !internal) yield* tellRequester(ticket, { _tag: "TicketReplied", replyId });
  else if (isOurs) {
    // Whoever is to do it hears of that alone.
    if (Predicate.isNull(ticket.assigneeId)) yield* mailStaff({ _tag: "StaffTicket", replyId });
    yield* tellNamed(ticket.id, replyId, message, [author.adminId, ticket.assigneeId]);
  } else {
    if (confirms && !(yield* opensMany(ticket))) {
      // Whom someone has named hears nothing before staff have written. Otherwise wsctl would write to anybody for
      // them.
      yield* tellRequester({ ...ticket, copies: [] }, { _tag: "TicketOpened", replyId });
    }
    yield* mailStaff({ _tag: "StaffTicket", replyId });
  }
  const entry = yield* audited({ _tag: "TicketOpened", ...referenceOf(ticket) }, ticket.customerId);
  return { ...(yield* openedOf(ticket)), replyId, entry };
});

/** The administrators who can work on tickets, with the departments that they belong to. */
const workers = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.admins.findMany({
    where: { disabled: false },
    orderBy: { name: "asc", id: "asc" },
    columns: { id: true, name: true },
    with: { role: { columns: { permissions: true } }, departments: { columns: { id: true } } },
  });
  return pipe(
    found,
    Array.filter(({ role }) => grants(role.permissions, "support")),
    Array.map(({ departments: own, id, name }): ColleagueView => ({
      id,
      name,
      departmentIds: Array.map(own, Struct.get("id")),
    })),
  );
});

/** How many of what is counted are like this. */
const those = (which: SQL) => sql`count(*) filter (where ${which})`.mapWith(globalThis.Number);

/**
 * Who of a department gets the next ticket: of those who belong to it, or of all who see it if nobody does, whoever has
 * waited longest for one, or takes care of the fewest that are not done.
 */
export const nextTaker = Effect.fnUntraced(function* (departmentId: DepartmentId, by: "FewestOpen" | "InTurn") {
  const { read } = yield* Database;
  const all = yield* workers;
  const own = Array.filter(all, (worker) => Array.contains(worker.departmentIds, departmentId));
  const able = Array.isReadonlyArrayNonEmpty(own)
    ? own
    : Array.filter(all, (worker) => Array.isReadonlyArrayEmpty(worker.departmentIds));
  if (!Array.isReadonlyArrayNonEmpty(able)) return null;
  const loads = yield* read
    .select({
      adminId: tickets.assigneeId,
      open: those(ne(ticketStatuses.meaning, "done")),
      latest: sql<TicketId | null>`(array_agg(${tickets.id} order by ${tickets.id} desc) filter (where ${eq(tickets.departmentId, departmentId)}))[1]`,
    })
    .from(tickets)
    .innerJoin(ticketStatuses, eq(ticketStatuses.id, tickets.status))
    .where(inArray(tickets.assigneeId, Array.map(able, Struct.get("id"))))
    .groupBy(tickets.assigneeId);
  const has = ({ id }: ColleagueView) => Array.findFirst(loads, ({ adminId }) => adminId === id);
  // Tickets have IDs in the order in which they were opened.
  const byTurn = Order.mapInput(Order.String, (worker: ColleagueView) =>
    pipe(
      has(worker),
      Option.map(({ latest }) => latest ?? ""),
      Option.getOrElse(() => ""),
    ),
  );
  const byLoad = Order.mapInput(Order.Number, (worker: ColleagueView) =>
    pipe(
      has(worker),
      Option.map(({ open }) => open),
      Option.getOrElse(() => 0),
    ),
  );
  return Array.min(able, by === "InTurn" ? byTurn : Order.combine(byLoad, byTurn)).id;
});

/** Those of them who see what is in a department and with somebody. */
export const workersIn = ({ assigneeId, departmentId }: Pick<Ticket, "assigneeId" | "departmentId">) =>
  Effect.map(
    workers,
    Array.filter(
      (worker) =>
        worker.id === assigneeId ||
        Array.isReadonlyArrayEmpty(worker.departmentIds) ||
        Array.contains(worker.departmentIds, departmentId),
    ),
  );

/** Those of them who see a ticket. */
const workersAt = Effect.fnUntraced(function* (id: TicketId) {
  const { read } = yield* Database;
  return yield* workersIn(
    yield* known(read.query.tickets.findFirst({ where: { id }, columns: { assigneeId: true, departmentId: true } })),
  );
});

/** Those of some administrators who see a ticket, as nobody else is told of it. */
export const amongWorkersAt = Effect.fnUntraced(function* (id: TicketId, adminIds: ReadonlyArray<AdminId>) {
  return Array.isReadonlyArrayEmpty(adminIds)
    ? []
    : Array.intersection(adminIds, Array.map(yield* workersAt(id), Struct.get("id")));
});

/** Tells those of some administrators who see a ticket something about it. */
export const tellAmong = (id: TicketId, adminIds: ReadonlyArray<AdminId>, message: OpenMessage) =>
  Effect.flatMap(amongWorkersAt(id, adminIds), (seeing) =>
    Effect.forEach(seeing, (adminId) => mailAdmin(adminId, message), { discard: true }),
  );

/** Who gets a mail about everything that happens to a ticket, as long as they see it. */
const watchersOf = Effect.fnUntraced(function* (ticketId: TicketId) {
  const writer = yield* Writer;
  const watching = yield* writer
    .select({ adminId: ticketWatchers.adminId })
    .from(ticketWatchers)
    .where(eq(ticketWatchers.ticketId, ticketId));
  return yield* amongWorkersAt(ticketId, Array.map(watching, Struct.get("adminId")));
});

interface News {
  /** The message that was written. */
  readonly replyId?: TicketReplyId | null;
  /** Who hears of it in another way. */
  readonly told?: ReadonlyArray<AdminId>;
}

/** Tells those who watch a ticket the last of what the log says of it, unless it was their own doing. */
export const tellWatchers = Effect.fnUntraced(function* (id: TicketId, { replyId = null, told = [] }: News = {}) {
  const actor = yield* Actor;
  const activityId = yield* known(Effect.map(latestEvent(id), (event) => event ?? undefined));
  const others = Array.difference(yield* watchersOf(id), actor._tag === "Admin" ? [...told, actor.id] : told);
  yield* Effect.forEach(
    others,
    (adminId) => mailAdmin(adminId, { _tag: "StaffTicketNews", activityId, ticketId: id, replyId }),
    { discard: true },
  );
});

/** Writes into the log what has happened to a ticket, and tells those who watch it. The entry says more to whoever goes on from it. */
export const record = Effect.fnUntraced(function* (
  { id }: Pick<Ticket, "id">,
  activity: Activity,
  {
    customerId = null,
    ...news
  }: News & {
    /** In whose account it stands as well. */
    readonly customerId?: CustomerId | null;
  } = {},
) {
  const entry = yield* audited(activity, customerId);
  yield* tellWatchers(id, news);
  return entry;
});

/** Tells those who handle a ticket what has come in, and those who watch it. */
const tellWorkers = Effect.fnUntraced(function* (
  ticketId: TicketId,
  message: Extract<Message, { readonly _tag: "StaffHeldMail" | "StaffTicket" }>,
) {
  yield* mail({ _tag: "Staff", notice: noticeOf[message._tag], also: yield* watchersOf(ticketId) }, message);
});

/** Somebody has written, so that the rules of the operator look at the ticket anew. */
const rulesBeginAnew = (id: TicketId) =>
  Writer.use((writer) => writer.update(ticketRuleRuns).set({ isOver: true }).where(eq(ticketRuleRuns.ticketId, id)));

/** Adds what the side that asked writes. A closed ticket is open again. */
export const receive = Effect.fn("Support.receive")(function* (
  ticket: Ticket,
  author: Author,
  { message }: ReplyInput,
  files: Files,
  /** Whom a mail went to as well. They get copies from now on. */
  copies: ReadonlyArray<Email> = [],
) {
  const replyId = yield* add(ticket.id, author, { message }, files);
  yield* update(ticket.id, { status: "open", copies: withCopies(ticket.copies, copiesFrom("mail", copies)) });
  yield* settle(ticket.id);
  yield* rulesBeginAnew(ticket.id);
  yield* tellWorkers(ticket.id, { _tag: "StaffTicket", replyId });
  yield* audit({ _tag: "TicketReplied", ...referenceOf(ticket) }, ticket.customerId);
  return replyId;
});

/** Keeps what someone has written who has no part in the ticket. Staff are told, who decide what becomes of it. */
export const hold = Effect.fn("Support.hold")(function* (
  ticketId: TicketId,
  sender: Email,
  { message }: ReplyInput,
  files: Files,
) {
  const replyId = yield* add(ticketId, { author: "guest", sender }, { message, held: true }, files);
  yield* tellWorkers(ticketId, { _tag: "StaffHeldMail", replyId });
  return replyId;
});

/** The departments that take the tickets of visitors. Guests cannot write to those that are for customers only. */
const openTo = (visitor: "customer" | "guest") => ({
  hidden: false,
  ...(visitor === "guest" ? { customersOnly: false } : {}),
});

const checkDepartment = Effect.fnUntraced(function* (id: DepartmentId, visitor: "customer" | "guest") {
  const { read } = yield* Database;
  const found = yield* read.query.departments.findFirst({ where: { id, ...openTo(visitor) }, columns: { id: true } });
  return found === undefined ? yield* refuse("department_closed") : undefined;
});

/** What a ticket is about has to belong to the account. */
export const checkMatter = Effect.fnUntraced(function* ({
  invoiceId,
  serviceId,
}: Partial<Pick<Ticket, "invoiceId" | "serviceId">>) {
  if (Predicate.isNotNullish(serviceId)) yield* serviceOf(serviceId);
  if (Predicate.isNotNullish(invoiceId)) yield* invoiceOf(invoiceId);
});

/** The account as the one whose ticket it is, with the language of the contact who asks. */
export const ownerOf = Effect.fnUntraced(function* (contactId: ContactId | null) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const contact = Predicate.isNull(contactId)
    ? undefined
    : yield* asked(
        read.query.contacts.findFirst({
          where: { id: contactId, customerId: customer.id },
          columns: { language: true },
        }),
      );
  return { customerId: customer.id, contactId, language: contact?.language ?? customer.language } satisfies Owner;
});

/** Whom a ticket is for that staff are about to open. As long as nobody is chosen, it is somebody of whom nothing is known. */
const readerOf = Effect.fnUntraced(function* ({
  contactId,
  customerId,
  invoiceId,
  language,
  name = "",
  serviceId,
}: TicketToBe) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  if (customerId === undefined) {
    return {
      name: name === "" ? null : name,
      language: language ?? settings.language,
      service: null,
      invoice: null,
    };
  }
  return yield* ofAccount(customerId)(
    Effect.gen(function* () {
      const { customer } = yield* Account;
      const contact =
        contactId === undefined
          ? undefined
          : yield* asked(
              read.query.contacts.findFirst({
                where: { id: contactId, customerId },
                columns: { name: true, email: true, language: true },
              }),
            );
      const service =
        serviceId === undefined
          ? null
          : yield* asked(read.query.services.findFirst({ where: { id: serviceId, customerId }, ...ofService }));
      const invoice =
        invoiceId === undefined
          ? null
          : yield* asked(
              read.query.invoices.findFirst({ where: { id: invoiceId, customerId }, columns: { number: true } }),
            );
      return {
        name: contact?.name ?? contact?.email ?? customer.name,
        language: contact?.language ?? customer.language,
        service,
        invoice: invoice?.number ?? null,
      };
    }),
  );
});

/** What the placeholders stand for in a ticket that somebody is about to open, and the language of whoever it is for. */
export const speakingToBe = Effect.fnUntraced(function* (ticket: TicketToBe, adminId: AdminId) {
  const { read } = yield* Database;
  const { customerId, departmentId } = ticket;
  const reader = yield* readerOf(ticket);
  const department =
    departmentId === undefined
      ? null
      : yield* asked(read.query.departments.findFirst({ where: { id: departmentId }, columns: { name: true } }));
  const { facts } = yield* speakingOf(
    {
      ...reader,
      number: null,
      subject: null,
      department: department?.name ?? null,
      fields: yield* TicketFields.textsToBe(customerId, departmentId),
    },
    adminId,
  );
  return { facts, language: reader.language };
});

/** Opens a ticket for the customer, or for the contact who acts for them. */
export const open = Effect.fn("Support.open")(function* (input: TicketInput, files: Files) {
  const contactId = contactOf(yield* Actor);
  yield* checkDepartment(input.departmentId, "customer");
  yield* checkMatter(input);
  return yield* begin(yield* ownerOf(contactId), { author: "customer", contactId }, input, files);
});

/** How many tickets a visitor can open without an account. */
const ticketsOfGuests: Limits.Limit = { limit: 10, window: "1 hour" };

/** Opens a ticket for someone without an account, with the files that they send. */
export const openAsGuest = Effect.fn("Support.openAsGuest")(function* <E = never, R = never>(
  { email, language, name, ...question }: GuestTicketInput,
  uploads: ReadonlyArray<Upload<E, R>>,
) {
  const { ip } = columns(yield* Actor);
  yield* Limits.allow(["ticket", Limits.visitorOf(ip)], ticketsOfGuests);
  const owner = { guestName: name, guestEmail: email, language };
  return yield* withFiles(
    uploads,
    Effect.fnUntraced(function* (files) {
      yield* checkDepartment(question.departmentId, "guest");
      const opened = yield* begin(owner, { author: "guest", sender: null }, question, files);
      // Not the key of the mails, which only who reads them at this address is to have.
      const writer = yield* Writer;
      const openerKey = yield* GuestKeys.make;
      yield* writer.update(tickets).set({ openerKey }).where(eq(tickets.id, opened.id));
      return { ...opened, key: yield* GuestKeys.open(openerKey) };
    }),
    "attachments",
    "messages",
  );
});

/** The side that asks, and how it finds its tickets. */
export class Requester extends Context.Service<
  Requester,
  {
    readonly author: Author;
    readonly find: (number: TicketNumber) => Effect.Effect<Ticket, NotFound | Failure>;
  }
>()("wsctl/server/Support/Requester") {}

/** Runs an effect for the customer of the account, or the contact who acts for them. */
export const asCustomer = Effect.provideServiceEffect(
  Requester,
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { customer } = yield* Account;
    const contactId = contactOf(yield* Actor);
    return Requester.of({
      author: { author: "customer", contactId },
      find: (number) =>
        asked(read.query.tickets.findFirst({ where: { ...namedBy({ number }), customerId: customer.id } })),
    });
  }),
);

/** Runs an effect for someone who has the key of a ticket. */
export const asGuest = (key: Redacted.Redacted) =>
  Effect.provideServiceEffect(
    Requester,
    Effect.gen(function* () {
      const { read } = yield* Database;
      const vault = yield* Vault;
      const { now } = yield* Office;
      return Requester.of({
        author: { author: "guest", sender: null },
        find: (number) =>
          asked(
            read.query.tickets.findFirst({
              where: { ...namedBy({ number }), customerId: { isNull: true } },
              with: { aliases: { columns: { accessKey: true } } },
            }),
          ).pipe(
            Effect.tap(({ accessEndsAt, accessKey, aliases, openerKey }) => {
              const hasEnded = accessEndsAt !== null && DateTime.isLessThanOrEqualTo(accessEndsAt, now);
              // A link to a ticket that has become a part of this one has the key of that one.
              const own = hasEnded ? [] : [accessKey, openerKey];
              const keys = [...own, ...Array.map(aliases, Struct.get("accessKey"))];
              return Effect.filterOrFail(GuestKeys.isAmong(keys, key), Function.identity, () => new NotFound());
            }),
            Effect.provideService(Vault, vault),
          ),
      });
    }),
  );

/** Adds a message to one's own ticket. */
export const reply = Effect.fn("Support.reply")(function* (number: TicketNumber, input: ReplyInput, files: Files) {
  const { author, find } = yield* Requester;
  yield* receive(yield* find(number), author, input, files);
});

const closersOf = (ticket: Pick<Ticket, "closedBy">, department: { readonly closedBy: Closers }): Closers =>
  ticket.closedBy ?? department.closedBy;

/** Closes one's own ticket. Another message opens it again. */
export const close = Effect.fn("Support.close")(function* (number: TicketNumber) {
  const { read } = yield* Database;
  const { find } = yield* Requester;
  const ticket = yield* find(number);
  if (Predicate.isNotNull(ticket.closedAt)) return undefined;
  const { department } = yield* known(
    read.query.tickets.findFirst({ where: { id: ticket.id }, with: { department: true } }),
  );
  if (closersOf(ticket, department) === "staff") return yield* refuse("ticket_closed_by_staff");
  yield* update(ticket.id, { status: "closed" });
  return yield* tellWatchers(ticket.id);
});

/** Whoever asked has said something without writing a message, so that the next word is with the staff. */
export const heard = Effect.fnUntraced(function* ({ id }: Ticket) {
  yield* update(id, { status: "open" });
  yield* rulesBeginAnew(id);
});

/** Opens one's own ticket again without a message. */
export const reopen = Effect.fn("Support.reopen")(function* (number: TicketNumber) {
  const { find } = yield* Requester;
  const { closedAt, id } = yield* find(number);
  if (Predicate.isNull(closedAt)) return;
  yield* update(id, { status: "open" });
  yield* rulesBeginAnew(id);
  yield* tellWatchers(id);
});

/** Closes a ticket that nobody has written in since it was answered. */
export const closeAnswered = Effect.fn("Support.closeAnswered")(function* (id: TicketId) {
  const writer = yield* Writer;
  const isAnswered = and(eq(tickets.id, id), eq(tickets.status, "answered"));
  yield* asked(first(writer.select({ id: tickets.id }).from(tickets).where(isAnswered).for("update")));
  yield* update(id, { status: "closed" });
});

/** Says whether an answer in one's own ticket was useful. */
export const rate = Effect.fn("Support.rate")(function* (
  number: TicketNumber,
  replyId: TicketReplyId,
  isUseful: boolean | null,
) {
  const writer = yield* Writer;
  const { find } = yield* Requester;
  const { id } = yield* find(number);
  const isAnswer = and(
    eq(ticketReplies.id, replyId),
    eq(ticketReplies.ticketId, id),
    eq(ticketReplies.author, "staff"),
    isShared,
  );
  yield* asked(
    first(writer.update(ticketReplies).set({ isUseful }).where(isAnswer).returning({ id: ticketReplies.id })),
  );
});

/** Writes into the log which custom fields of a ticket are different now, by their names. */
export const fieldsChanged = Effect.fnUntraced(function* (ticket: Ticket, names: ReadonlyArray<Translated>) {
  if (!Array.isReadonlyArrayNonEmpty(names)) return;
  const { translate } = yield* officeWording;
  yield* record(ticket, { _tag: "TicketFieldsChanged", ...referenceOf(ticket), fields: Array.map(names, translate) });
});

/** Changes what is filled in for the custom fields of one's own ticket. Those only for staff are not one's own. */
export const fill = Effect.fn("Support.fill")(function* (number: TicketNumber, { answers }: TicketFieldsInput) {
  const { find } = yield* Requester;
  const ticket = yield* find(number);
  yield* fieldsChanged(ticket, yield* TicketFields.answer(ticket, answers, "customer"));
});

interface Listed extends Pick<Ticket, "id" | "lastReplyAt" | "number" | "priority" | "subject"> {
  readonly department: { readonly name: Translated; readonly closesAfter: number | null };
  readonly state: TicketStatus;
  readonly assignee: { readonly name: string } | null;
  readonly waits: ReadonlyArray<{ readonly dueAt: DateTime.Utc | null }>;
}

/** When a ticket closes by itself as whoever asked does not answer, unless tickets there never do. */
export const closesAt = (
  lastReplyAt: DateTime.Utc,
  { closesAfter }: { readonly closesAfter: number | null },
  { closeTicketsAfter }: Pick<KeptSettings, "closeTicketsAfter">,
): DateTime.Utc | null => {
  const silence = closesAfter ?? closeTicketsAfter;
  return silence === null ? null : DateTime.addDuration(lastReplyAt, Duration.hours(silence));
};

/**
 * Whether that should have happened more than a day ago. Then it only catches up, as after an import or once the operator
 * has set a shorter time, and nobody wants to hear of something that they have long forgotten.
 */
export const isLongDue = (closing: DateTime.Utc | null, now: DateTime.Utc): boolean =>
  closing !== null && DateTime.isLessThan(DateTime.addDuration(closing, Duration.days(1)), now);

/** What is shown of a ticket in lists. */
const entryOf =
  (settings: KeptSettings) =>
  ({ assignee, department, id, lastReplyAt, number, priority, state, subject, waits }: Listed): TicketEntry => {
    return {
      id,
      lastReplyAt,
      number,
      priority,
      status: state,
      subject,
      department: department.name,
      assignee: assignee?.name ?? null,
      dueAt:
        state.meaning === "waiting"
          ? pipe(
              Array.head(waits),
              Option.map(({ dueAt }) => dueAt),
              Option.getOrNull,
            )
          : null,
      closesAt: state.meaning === "resting" ? closesAt(lastReplyAt, department, settings) : null,
    };
  };

/** The same for whoever asked, who sees until when they get an answer if the operator lets them. */
const ownEntryOf = Effect.gen(function* () {
  const { settings } = yield* Office;
  const { showsTargets } = yield* ReplyTimes.rules;
  return (ticket: Listed): TicketEntry => {
    const { dueAt, ...entry } = entryOf(settings)(ticket);
    return { ...entry, dueAt: showsTargets ? dueAt : null };
  };
});

/** What is shown of the status of a ticket. */
export const state = { columns: { id: true, name: true, hue: true, meaning: true } } as const;

/** What a ticket in a list needs besides itself. */
const listed = {
  state,
  department: { columns: { name: true, closesAfter: true } },
  assignee: { columns: { id: true, name: true } },
  waits: { where: { answeredAt: { isNull: true } }, columns: { dueAt: true } },
} as const;

/** Goes on after a ticket in the order of the latest messages. */
const following = (before: TicketId | undefined) =>
  before === undefined
    ? {}
    : {
        RAW: ({ id, lastReplyAt }: Pick<typeof tickets, "id" | "lastReplyAt">) =>
          isAfter({ id, at: lastReplyAt }, { table: tickets, id: tickets.id, at: tickets.lastReplyAt }, before),
      };

/** What tickets are put in order by, the first of it first. */
type Places<Columns> = (ticket: Columns) => ReadonlyArray<SQL>;

const row = (values: ReadonlyArray<SQL>) => sql`(${sql.join([...values], sql`, `)})`;

/** Goes on after a ticket in the order of such places. */
const behind = <Columns>(places: Places<Columns | typeof tickets>, before: TicketId) => ({
  RAW: (ticket: Columns) =>
    sql`${row(places(ticket))} > (select ${sql.join([...places(tickets)], sql`, `)} from ${tickets} where ${eq(tickets.id, before)})`,
});

/** Those that wait for the customer stand first, and then the one in which somebody has written last. */
const ownPlaces = ({ id, lastReplyAt, status }: Pick<typeof tickets, "id" | "lastReplyAt" | "status">) => [
  sql`${status} not in (select ${ticketStatuses.id} from ${ticketStatuses} where ${inArray(ticketStatuses.meaning, [...meaningsOfTurn("yours")])})`,
  sql`- extract(epoch from ${lastReplyAt})`,
  sql`${id}`,
];

/**
 * Whether each of the words is in the subject of a ticket, in one of its
 * numbers or in what was said. Notes of staff and mails that wait for them must
 * not even be guessed at, so they are not searched.
 */
const says = (
  search: string | undefined,
  { id, number, subject }: Pick<typeof tickets, "id" | "number" | "subject">,
) => {
  const found = matching(search, sql`spoken.words`);
  if (found === undefined) return undefined;
  const former = sql`(select string_agg(${ticketAliases.number}, ' ') from ${ticketAliases} where ${eq(ticketAliases.ticketId, id)})`;
  const messages = sql`(select string_agg(${ticketReplies.message}, ' ') from ${ticketReplies} where ${and(eq(ticketReplies.ticketId, id), isShared)})`;
  const words = folded(sql`concat_ws(' ', ${number}, ${subject}, ${former}, ${messages})`);
  return sql`exists (select from (select ${words} as words) as spoken where ${found})`;
};

const meaningsOf = (turn: TicketTurns): ReadonlyArray<TicketMeaning> =>
  turn === "pending" ? [...meaningsOfTurn("yours"), ...meaningsOfTurn("open")] : meaningsOfTurn(turn);

type Sought = Pick<
  typeof tickets,
  "contactId" | "customerId" | "departmentId" | "id" | "lastReplyAt" | "number" | "serviceId" | "subject"
>;

/** Which tickets of the account are looked for. */
const soughtBy = Effect.fnUntraced(function* ({ department, search, service, year }: OwnTicketSearch) {
  const { customer } = yield* Account;
  const yearIn = yield* yearOf;
  const isReached = yield* Reach.ofTickets;
  return (ticket: Sought) =>
    and(
      eq(ticket.customerId, customer.id),
      isReached(ticket),
      department === undefined ? undefined : eq(ticket.departmentId, department),
      service === undefined ? undefined : eq(ticket.serviceId, service),
      year === undefined ? undefined : eq(yearIn(ticket.lastReplyAt), year),
      says(search, ticket),
    );
});

/** The tickets of the account, those that wait for the customer first. */
export const list = Effect.fn("Support.list")(function* ({ before, turn, ...sought }: OwnTicketFilter = {}) {
  const { read } = yield* Database;
  const isSought = yield* soughtBy(sought);
  const found = yield* read.query.tickets.findMany({
    orderBy: ownPlaces,
    limit: oneMore(sought),
    where: {
      AND: [
        { RAW: (ticket) => given(isSought(ticket)) },
        turn === undefined ? {} : { state: { meaning: { in: [...meaningsOf(turn)] } } },
        before === undefined ? {} : behind(ownPlaces, before),
      ],
    },
    with: { ...listed, service: ofService, opinion: { with: { scores: { columns: { score: true } } } } },
  });
  const entry = yield* ownEntryOf;
  return pageOf(
    Array.map(found, (ticket): OwnTicketEntry => ({
      ...entry(ticket),
      service: serviceIn(ticket),
      rating: ratingOf(ticket.opinion?.scores ?? []),
    })),
    sought,
  );
});

/** How many tickets of the account there are of each kind that is looked for, and by what one can look for them. */
export const summary = Effect.fn("Support.summary")(function* (sought: OwnTicketSearch) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const isSought = yield* soughtBy(sought);
  const counted = yield* read
    .select({ meaning: ticketStatuses.meaning, tickets: count() })
    .from(tickets)
    .innerJoin(ticketStatuses, eq(ticketStatuses.id, tickets.status))
    .where(isSought(tickets))
    .groupBy(ticketStatuses.meaning);
  const countOf = (turn: TicketTurn) =>
    pipe(
      counted,
      Array.filter(({ meaning }) => turnOf({ meaning }) === turn),
      Array.map(Struct.get("tickets")),
      Number.sumAll,
    );
  const isReached = yield* Reach.ofTickets;
  const has = { tickets: { customerId: customer.id, RAW: (ticket: typeof tickets) => given(isReached(ticket)) } };
  const years = yield* read
    .selectDistinct({ year: (yield* yearOf)(tickets.lastReplyAt) })
    .from(tickets)
    .where(and(eq(tickets.customerId, customer.id), isReached(tickets)));
  return {
    counts: { yours: countOf("yours"), open: countOf("open"), closed: countOf("closed") },
    departments: yield* read.query.departments.findMany({
      where: has,
      columns: { id: true, name: true },
      orderBy: { position: "asc", id: "asc" },
    }),
    services: Array.map(
      yield* read.query.services.findMany({ where: has, ...ofService, orderBy: { id: "asc" } }),
      serviceName,
    ),
    years: Array.sort(Array.map(years, Struct.get("year")), newestYear),
  } satisfies OwnTicketSummary;
});

/** What is read of a message besides itself: who has written it, and what came with it. */
const ofReply = {
  admin: { columns: { name: true } },
  contact: { columns: { name: true, email: true } },
  attachments: { columns: { id: true, name: true, size: true, scan: true }, orderBy: { id: "asc" } },
} as const;

/** A ticket with its messages, with those that only staff see if they are asked for. */
const load = Effect.fnUntraced(function* (id: TicketId, side: "for staff" | "for the requester") {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  return yield* known(
    read.query.tickets.findFirst({
      where: { id },
      with: {
        ...listed,
        department: { columns: { name: true, closedBy: true, asksOpinion: true, closesAfter: true } },
        opinion: { with: { scores: true } },
        customer: { columns: { id: true, name: true, email: true, ownerId: true } },
        contact: { columns: { id: true, name: true, email: true, userId: true } },
        aliases: {
          columns: { id: true, number: true },
          with: { merger: { columns: { former: true, until: true } } },
          orderBy: { id: "asc" },
        },

        watchers: { columns: { id: true, name: true }, orderBy: { name: "asc", id: "asc" } },
        service: ofService,
        invoice: ofInvoice,
        objected: { ...ofInvoice, orderBy: { id: "asc" } },
        held: { ...ofInvoice, orderBy: { id: "asc" } },
        replies: {
          where: side === "for staff" ? {} : shared,
          orderBy: { id: settings.latestMessageFirst ? "desc" : "asc" },
          with: { ...ofReply, mail: { columns: { id: true } } },
        },
      },
    }),
  );
});
type Loaded = Effect.Success<ReturnType<typeof load>>;
type Reply = Loaded["replies"][number];

/** The invoices that a ticket is about, those first that the customer says are wrong. */
const invoicesOf = ({ invoice, objected }: Pick<Loaded, "invoice" | "objected">) => [
  ...objected,
  ...Array.fromNullishOr(invoice),
];
const isSameRecord = (one: { readonly id: string }, other: { readonly id: string }) => one.id === other.id;

const serviceIn = ({ service }: Pick<Loaded, "service">) => (Predicate.isNull(service) ? null : serviceName(service));

/** How good the help was on average, as far as anything was said of it. */
const ratingOf = (scores: ReadonlyArray<{ readonly score: Rating }>): Rating | null => {
  const average = Math.round(Number.sumAll(Array.map(scores, Struct.get("score"))) / scores.length);
  return Option.getOrNull(Array.findFirst(Rating.literals, (rating) => rating === average));
};

/** A message with the name of its author. */
const replyOf =
  ({ customer, guestName }: Pick<Loaded, "guestName"> & { readonly customer: { readonly name: string } | null }) =>
  ({
    admin,
    attachments: files,
    author,
    contact,
    createdAt,
    editedAt,
    id,
    isUseful,
    message,
    notation,
    sender,
  }: Omit<Reply, "mail">) => {
    const names = {
      staff: admin?.name,
      customer: contact?.name ?? contact?.email ?? customer?.name,
      guest: sender ?? guestName,
    };
    return {
      id,
      author,
      name: names[author] ?? null,
      message,
      notation,
      isUseful,
      createdAt,
      editedAt,
      attachments: files,
    };
  };

/**
 * What both sides had written in the tickets of a project until its work was accepted there, as far as whoever looks sees
 * the tickets. It stays in the ticket, so that what is changed or removed there is so here as well.
 */
export const talksOf = Effect.fn("Support.talksOf")(function* (
  projectId: ProjectId,
  isTheirs: (ticket: typeof tickets) => SQL | undefined,
) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const found = yield* read.query.projectTickets.findMany({
    where: { projectId, talkUntil: { isNotNull: true }, ticket: { RAW: (ticket) => given(isTheirs(ticket)) } },
    orderBy: { ticketId: "asc" },
    with: {
      ticket: {
        columns: { number: true, subject: true, guestName: true },
        with: {
          customer: { columns: { name: true } },
          replies: { where: shared, orderBy: { id: settings.latestMessageFirst ? "desc" : "asc" }, with: ofReply },
        },
      },
    },
  });
  return Array.map(found, ({ talkUntil, ticket }) => ({
    ...Struct.pick(ticket, ["number", "subject"]),
    replies: pipe(
      ticket.replies,
      Array.filter(({ createdAt }) => talkUntil !== null && DateTime.isLessThanOrEqualTo(createdAt, talkUntil)),
      Array.map(replyOf(ticket)),
    ),
  }));
});

/** What was said about everybody who has answered, or was not yet. */
const opinionIn = ({ opinion, replies }: Loaded): OpinionView => {
  const answers = Array.flatMap(replies, ({ admin, adminId, internal }) =>
    internal || Predicate.isNull(admin) || Predicate.isNull(adminId) ? [] : [{ adminId, name: admin.name }],
  );
  const helpers = Array.dedupeWith(answers, (one, other) => one.adminId === other.adminId);
  const scores = opinion?.scores ?? [];
  return {
    comment: opinion?.comment ?? "",
    scores: Array.map(helpers, (helper) => ({
      ...helper,
      score: Array.findFirst(scores, ({ adminId }) => adminId === helper.adminId).pipe(
        Option.map(Struct.get("score")),
        Option.getOrNull,
      ),
    })),
  };
};

/** The same for whoever asked, if an opinion is wanted from them now. */
const wantedOpinion = (ticket: Loaded): OpinionView | null => {
  const opinion = opinionIn(ticket);
  return ticket.state.meaning === "done" &&
    ticket.department.asksOpinion &&
    Array.isReadonlyArrayNonEmpty(opinion.scores)
    ? opinion
    : null;
};

/** Says how good the help was in one's own ticket. */
export const judge = Effect.fn("Support.judge")(function* (
  number: TicketNumber,
  { comment, scores = [] }: OpinionInput,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { find } = yield* Requester;
  const ticket = yield* find(number);
  const wanted = wantedOpinion(yield* load(ticket.id, "for the requester"));
  const helpers = Array.map(wanted?.scores ?? [], Struct.get("adminId"));
  if (Predicate.isNull(wanted) || !Array.every(scores, ({ adminId }) => Array.contains(helpers, adminId))) {
    return yield* new NotFound();
  }
  const opinion = { comment: String.trim(comment ?? wanted.comment), createdAt: now };
  yield* writer
    .insert(ticketOpinions)
    .values({ ticketId: ticket.id, ...opinion })
    .onConflictDoUpdate({ target: ticketOpinions.ticketId, set: opinion });
  yield* Effect.forEach(scores, ({ adminId, score }) =>
    writer
      .insert(ticketScores)
      .values({ ticketId: ticket.id, adminId, score })
      .onConflictDoUpdate({ target: [ticketScores.ticketId, ticketScores.adminId], set: { score } }),
  );
  return yield* Effect.asVoid(record(ticket, { _tag: "TicketJudged", ...referenceOf(ticket) }, ticket));
});

/**
 * Changes a ticket if whoever asked is to be asked for an opinion about it: staff have answered them, it is over, and the
 * department wants to know. They are asked once for each ticket, however often it is closed.
 */
const ifOpinionIsDue = Effect.fnUntraced(function* (
  id: TicketId,
  values: Partial<Pick<typeof tickets.$inferInsert, "askedOpinion" | "asksOpinionAt">>,
) {
  const writer = yield* Writer;
  const asking = writer.select({ id: departments.id }).from(departments).where(eq(departments.asksOpinion, true));
  const done = writer.select({ id: ticketStatuses.id }).from(ticketStatuses).where(eq(ticketStatuses.meaning, "done"));
  const answered = writer
    .select({ id: ticketReplies.ticketId })
    .from(ticketReplies)
    .where(and(isNotNull(ticketReplies.adminId), isShared));
  const due = yield* first(
    writer
      .update(tickets)
      .set(values)
      .where(
        and(
          eq(tickets.id, id),
          eq(tickets.askedOpinion, false),
          inArray(tickets.departmentId, asking),
          inArray(tickets.status, done),
          inArray(tickets.id, answered),
        ),
      )
      .returning({ id: tickets.id }),
  );
  return due !== undefined;
});

/** Whether they are to be asked now. It is yes once. */
export const isOpinionDue = (id: TicketId) => ifOpinionIsDue(id, { askedOpinion: true, asksOpinionAt: null });

/** Has them asked in a moment, unless whoever has closed the ticket takes that back until then. */
export const planOpinion = Effect.fnUntraced(function* (id: TicketId) {
  const { now } = yield* Office;
  yield* ifOpinionIsDue(id, { asksOpinionAt: DateTime.addDuration(now, sendsAfter) });
});

/** Asks those whose moment has come. */
export const askOpinions = Effect.gen(function* () {
  const due = yield* inquiry(
    Effect.gen(function* () {
      const { now } = yield* Office;
      const { read } = yield* Database;
      return yield* read.query.tickets.findMany({ columns: { id: true }, where: { asksOpinionAt: { lte: now } } });
    }),
  );
  const ask = Effect.fnUntraced(function* (ticket: Ticket) {
    const writer = yield* Writer;
    // One that is open again is asked about when it is closed the next time.
    yield* writer.update(tickets).set({ asksOpinionAt: null }).where(eq(tickets.id, ticket.id));
    if (!(yield* isOpinionDue(ticket.id))) return;
    // Those who only get copies have no access to the page.
    yield* tellRequester({ ...ticket, copies: [] }, { _tag: "TicketOpinion", ticketId: ticket.id });
  });
  yield* Effect.forEach(due, ({ id }) => onItsOwn(operation(locking(id, ask)), "Nobody was asked for an opinion"), {
    discard: true,
  });
}).pipe(Effect.withSpan("Support.askOpinions"));

/** What whoever asked reads of an entry of the log, which names a department by its ID. */
const stepsIn = (places: ReadonlyArray<{ readonly id: DepartmentId; readonly name: Translated }>) => ({
  TicketOpened: (): ReadonlyArray<TicketStep> => [{ _tag: "Opened" }],
  TicketClosed: (): ReadonlyArray<TicketStep> => [{ _tag: "Closed" }],
  TicketReopened: (): ReadonlyArray<TicketStep> => [{ _tag: "Reopened" }],
  TicketsMerged: ({ merged }: { readonly merged: ReadonlyArray<string> }): ReadonlyArray<TicketStep> => [
    { _tag: "Merged", numbers: merged },
  ],
  TicketsSeparated: ({ other }: { readonly other: string }): ReadonlyArray<TicketStep> => [
    { _tag: "Separated", number: other },
  ],
  TicketSplit: ({ into }: { readonly into: string }): ReadonlyArray<TicketStep> => [{ _tag: "Split", number: into }],

  TicketEdited: ({
    changes,
    departmentId,
  }: Pick<Extract<Activity, { readonly _tag: "TicketEdited" }>, "changes" | "departmentId">) => [
    ...Array.flatMap(changes, ({ field, to }): ReadonlyArray<TicketStep> =>
      field === "assignee" && to?._tag === "Colleague" ? [{ _tag: "Assigned", name: to.name }] : [],
    ),
    ...Array.flatMap(places, ({ id, name }): ReadonlyArray<TicketStep> =>
      id === departmentId ? [{ _tag: "Moved", department: name }] : [],
    ),
  ],
});

/** By which name somebody who did something with a ticket is told. The log does not know whoever asked if they had no account. */
const doerIn =
  ({ customer, guestName }: Pick<Loaded, "customer" | "guestName">) =>
  ({ actor, ...who }: Parameters<typeof nameOf>[0] & { readonly actor: ActorKind }): string | null =>
    actor === "visitor" ? (guestName ?? customer?.name ?? null) : nameOf(who);

/** What the log says of a ticket, as far as it is for whoever asked. */
const marksOf = Effect.fnUntraced(function* (id: TicketId, nameIn: ReturnType<typeof doerIn>) {
  const { read } = yield* Database;
  const steps = stepsIn(yield* read.query.departments.findMany({ columns: { id: true, name: true } }));
  const found = yield* read.query.activities.findMany({
    where: {
      RAW: ({ activity, names }) =>
        sql`${naming(names, [id])} and ${activity} ->> '_tag' = any(${sql.param(Struct.keys(steps))}::text[])`,
    },
    columns: { actor: true, activity: true, createdAt: true },
    with: whoActed,
    orderBy: { id: "desc" },
    limit: mostEvents,
  });
  const stepsOf = Match.type<Activity>().pipe(
    Match.withReturnType<ReadonlyArray<TicketStep>>(),
    Match.tags(steps),
    Match.orElse(() => []),
  );
  return Array.flatMap(found, ({ activity, createdAt, ...doing }) =>
    Array.map(stepsOf(activity), (step): TicketMark => ({
      by: { kind: doing.actor, name: nameIn(doing) },
      step,
      createdAt,
    })),
  );
});

/** One's own ticket with its messages. */
export const view = Effect.fn("Support.view")(function* (number: TicketNumber) {
  const { read } = yield* Database;
  const { find } = yield* Requester;
  const { id } = yield* find(number);
  const ticket = yield* load(id, "for the requester");
  const entry = (yield* ownEntryOf)(ticket);
  const late =
    entry.dueAt === null ? 0 : Math.floor(Duration.toMinutes(DateTime.distance(entry.dueAt, yield* DateTime.now)));
  const contacts =
    ticket.customer === null
      ? []
      : yield* read.query.contacts.findMany({
          where: { customerId: ticket.customer.id, email: { in: Array.map(ticket.copies, Struct.get("email")) } },
          columns: { email: true, name: true },
        });
  return {
    ...entry,
    overdue: late > 0 ? late : null,
    ...(yield* TicketFields.shown(ticket, "customer")),
    service: serviceIn(ticket),
    guestEmail: ticket.guestEmail,
    invoices: Array.map(Array.dedupeWith(invoicesOf(ticket), isSameRecord), invoiceMention),
    formerNumbers: Array.map(ticket.aliases, Struct.get("number")),

    copies: Array.map(ticket.copies, ({ email, source }) =>
      Option.match(
        Array.findFirst(contacts, (contact) => contact.email === email),
        {
          onNone: () => ({ email, name: null, source }),
          onSome: ({ name }) => ({ email, name, source: "contact" as const }),
        },
      ),
    ),
    replies: Array.map(ticket.replies, replyOf(ticket)),
    marks: yield* marksOf(id, doerIn(ticket)),
    isClosable: ticket.state.meaning !== "done" && closersOf(ticket, ticket.department) === "requester",
    fees: yield* Fees.entries(id),
    opinion: wantedOpinion(ticket),
  } satisfies TicketView;
});

/** A file in one's own ticket. Those of messages that only staff see are not found. */
export const attachment = Effect.fn("Support.attachment")(function* (number: TicketNumber, id: AttachmentId) {
  const { read } = yield* Database;
  const { find } = yield* Requester;
  const { id: ticketId } = yield* find(number);
  return yield* sending(
    yield* asked(read.query.attachments.findFirst({ where: { id, reply: { ticketId, ...shared } } })),
  );
});

/** The administrator who acts, by themselves or through a program, and the departments they belong to. */
export const colleague = Effect.gen(function* () {
  const { read } = yield* Database;
  const actor = yield* Actor;
  if (actor._tag !== "Admin") return yield* new NotFound();
  const { id, program } = actor;
  const found = yield* asked(
    read.query.admins.findFirst({
      where: { id },
      columns: { id: true },
      with: { departments: { columns: { id: true } } },
    }),
  );
  return {
    adminId: id,
    program: program?.name ?? null,
    departmentIds: Array.map(found.departments, Struct.get("id")),
  };
});
type Colleague = Effect.Success<typeof colleague>;

/**
 * Whoever works for some departments only sees their tickets, and those that
 * someone has given to them. Nothing is said if all of them are seen.
 */
const isAmongTheirs = (
  { assigneeId, departmentId }: Readonly<Record<"assigneeId" | "departmentId", AnyColumn>>,
  { adminId, departmentIds }: Pick<Colleague, "adminId" | "departmentIds">,
) =>
  Array.isReadonlyArrayEmpty(departmentIds)
    ? undefined
    : or(inArray(departmentId, departmentIds), eq(assigneeId, adminId));

/** Whether somebody of the staff sees a ticket that is read as a part of something else. */
export const isSeenBy =
  (who: Pick<Colleague, "adminId" | "departmentIds">) =>
  (ticket: typeof tickets): SQL | undefined =>
    isAmongTheirs(ticket, who);

export const seenBy = (who: Pick<Colleague, "adminId" | "departmentIds">) => ({
  RAW: (ticket: typeof tickets) => given(isAmongTheirs(ticket, who)),
});

/** The same as a condition on the table of tickets. */
export const isSeen = Effect.map(colleague, (who) => isAmongTheirs(tickets, who));

/** The last thing that happened to a ticket, by which one can tell whether something has happened since. */
export const latestEvent = Effect.fnUntraced(function* (id: TicketId) {
  const { read } = yield* Database;
  const found = yield* read.query.activities.findFirst({
    where: { RAW: ({ names }) => naming(names, [id]) },
    orderBy: { id: "desc" },
    columns: { id: true },
  });
  return found?.id ?? null;
});

/** Whether something was done by whoever looks, themselves or by the same program. */
export const isOwnDoing = (
  { adminId, program }: Pick<Colleague, "adminId" | "program">,
  doing: { readonly actorId: SQLWrapper; readonly program: SQLWrapper },
) => sql`(${doing.actorId}, ${doing.program}) is not distinct from (${adminId}::uuid, ${program}::text)`;

/** Whether anybody else has done something with a ticket since the one who acts saw it. Their own doing they know. */
const isNews = Effect.fnUntraced(function* (id: TicketId, seen: ActivityId | null, who: Colleague) {
  const { read } = yield* Database;
  const found = yield* read.query.activities.findFirst({
    where: {
      ...(Predicate.isNull(seen) ? {} : { id: { gt: seen } }),
      RAW: ({ names, ...doing }) => sql`${naming(names, [id])} and not ${isOwnDoing(who, doing)}`,
    },
    columns: { id: true },
  });
  return found !== undefined;
});

/** Changes a ticket under the lock of its customer and its own. */
export const locking = Effect.fnUntraced(function* <A, E, R>(
  id: TicketId,
  change: (ticket: Ticket) => Effect.Effect<A, E, R>,
) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { customerId } = yield* asked(read.query.tickets.findFirst({ where: { id }, columns: { customerId: true } }));
  const changed = Effect.flatMap(
    asked(first(writer.select().from(tickets).where(eq(tickets.id, id)).for("update"))),
    change,
  );
  return yield* Predicate.isNull(customerId) ? changed : withAccount(customerId)(changed);
});

/**
 * Changes a ticket that the administrator sees. If they say what had happened
 * to it last, nobody else may have done anything since.
 */
export const asStaff = Effect.fnUntraced(function* <A, E, R>(
  id: TicketId,
  change: (ticket: Ticket, adminId: AdminId) => Effect.Effect<A, E, R>,
  seen?: ActivityId | null,
) {
  const { read } = yield* Database;
  const who = yield* colleague;
  yield* asked(read.query.tickets.findFirst({ where: { id, ...seenBy(who) }, columns: { id: true } }));
  return yield* locking(
    id,
    Effect.fnUntraced(function* (ticket) {
      if (seen !== undefined && (yield* isNews(id, seen, who))) return yield* refuse("ticket_changed");
      return yield* change(ticket, who.adminId);
    }),
  );
});

/**
 * Opens a ticket of the account in which wsctl tells staff what to do. Its
 * message is a note, so the customer hears of the ticket once staff answer.
 */
export const openWork = Effect.fn("Support.openWork")(function* ({
  message,
  ...values
}: Pick<Question, "departmentId" | "message" | "priority" | "serviceId" | "subject">) {
  const { now } = yield* Office;
  const ticket = yield* create({
    ...values,
    ...(yield* ownerOf(null)),
    source: "system",
    copies: [],
    status: "open",
    createdAt: now,
  });
  const replyId = yield* add(ticket.id, { author: "staff", adminId: null }, { message, internal: true }, []);
  yield* mailStaff({ _tag: "StaffTicket", replyId });
  yield* audit({ _tag: "TicketOpened", ...referenceOf(ticket) }, ticket.customerId);
});

/** One message of staff. */
type Saying = Omit<StaffReplyInput, "note" | "seen" | "takesIn"> & Pick<Words, "notation">;

/** A text without what nobody sees in it. */
const plainly = (text: string) => String.trim(String.replaceAll(/\s+/gu, " ")(text));

/** What of a canned reply stands in every message that is made with it: all but what somebody has to fill in themselves. */
const fixedIn = (text: string, facts: Facts): ReadonlyArray<string> =>
  pipe(
    Array.reduce(partsOf(text, facts), Array.of(""), (fixed, { kind, text: part }) =>
      kind === "gap" ? Array.append(fixed, "") : Array.modifyLastNonEmpty(fixed, (before) => `${before}${part}`),
    ),
    Array.map(plainly),
  );

/**
 * Writes down which canned replies a message was made with, and in which of them somebody had to change the text before
 * it went out. One that is gone by now is not missed.
 */
const countUses = Effect.fnUntraced(function* (
  { id, language }: Pick<Ticket, "id" | "language">,
  adminId: AdminId | null,
  replyId: TicketReplyId,
  { canned = [], message }: Pick<Saying, "canned" | "message">,
) {
  if (Array.isReadonlyArrayEmpty(canned)) return;
  const writer = yield* Writer;
  const { settings } = yield* Office;
  const { facts } = yield* speaking(id, adminId);
  const said = plainly(filled(message, facts));
  const isIn = (text: string) => Array.every(fixedIn(text, facts), (part) => String.includes(part)(said));
  // Nobody takes one away before its use is written down.
  const used = yield* writer
    .select({ cannedReplyId: cannedReplies.id, texts: cannedReplies.message })
    .from(cannedReplies)
    .where(inArray(cannedReplies.id, canned))
    .for("key share");
  if (Array.isReadonlyArrayEmpty(used)) return;
  yield* writer.insert(cannedReplyUses).values(
    Array.map(used, ({ cannedReplyId, texts }) => ({
      cannedReplyId,
      replyId,
      isRewritten: !Option.exists(Option.fromNullishOr(findText(texts, [language, settings.language])), ({ text }) =>
        isIn(text),
      ),
    })),
  );
});

/**
 * Adds an answer, which is sent to the side that asked, or a note, which only
 * staff see. Nobody is named as the author if a rule of the operator writes.
 * Whoever reads a note in the mail that tells them of the ticket gets no other mail about it.
 */
export const say = Effect.fnUntraced(function* (
  ticket: Ticket,
  adminId: AdminId | null,
  { canned = [], internal = false, message, notation, status }: Saying,
  files: Files,
  reader: AdminId | null = null,
) {
  const { customerId, id } = ticket;
  const replyId = yield* add(id, { author: "staff", adminId }, { message, internal, notation }, files);
  yield* countUses(ticket, adminId, replyId, { canned, message });
  if (internal) {
    if (status !== undefined) yield* update(id, { status });
    const told = yield* tellNamed(id, replyId, message, [adminId, reader]);
    yield* record(
      ticket,
      { _tag: "TicketNoted", ...referenceOf(ticket) },
      { replyId, told: [...told, ...Array.fromNullishOr(reader)] },
    );
  } else {
    yield* update(id, { status: status ?? "answered" });
    yield* settle(id);
    yield* tellRequester(ticket, { _tag: "TicketReplied", replyId });
    yield* record(ticket, { _tag: "TicketReplied", ...referenceOf(ticket) }, { customerId, replyId });
  }
  yield* planOpinion(ticket.id);
  return replyId;
});

/** Who got a ticket, and the entry of the log by which they did. */
export interface Taken {
  readonly to: AdminId;
  readonly by: ActivityId;
}

/** Leaves a note in a ticket, for whoever got it if somebody has, and tells them that they have it. */
export const handing = Effect.fnUntraced(function* (
  ticket: Ticket,
  adminId: AdminId | null,
  taken: Taken | null,
  /** It may be empty. */
  note: string,
) {
  const reader = Predicate.isNotNull(taken) && (yield* Givings.isMailed(taken.to)) ? taken.to : null;
  const noteId = String.isEmpty(note)
    ? null
    : yield* say(ticket, adminId, { message: note, internal: true }, [], reader);
  if (Predicate.isNull(taken)) return;
  yield* Givings.tell(
    { ...taken, note: noteId },
    { _tag: "StaffAssignment", ticketId: ticket.id, activityId: taken.by },
  );
});

/** Opens a ticket for somebody, with what staff say of it besides. */
const openForThem = Effect.fnUntraced(function* (
  owner: Owner,
  {
    canned = [],
    cannedFiles: cannedIds = [],
    note = "",
    ...question
  }: Question & Pick<TicketForCustomerInput, "canned" | "cannedFiles" | "note">,
  added: Files,
) {
  const { adminId } = yield* colleague;
  const { assigneeId = null } = question;
  if (Predicate.isNotNull(assigneeId)) yield* Colleagues.requireAble(assigneeId, "Ticket");
  const files = yield* withCannedFiles(cannedIds, added);
  const opened = yield* begin(owner, { author: "staff", adminId }, question, files);
  const ticket = yield* known(findNamed({ id: opened.id }));
  yield* countUses(ticket, adminId, opened.replyId, { canned, message: question.message });
  yield* handing(ticket, adminId, Predicate.isNull(assigneeId) ? null : { to: assigneeId, by: opened.entry }, note);
  yield* looked(opened.id, adminId);
  return opened;
});

/** Opens a ticket to ask something of the customer, or to keep what they have said. */
export const openFor = Effect.fn("Support.openFor")(function* (
  { contactId = null, ...input }: TicketForCustomerInput,
  files: Files,
) {
  yield* checkMatter(input);
  return yield* openForThem(yield* ownerOf(contactId), input, files);
});

/** Opens a ticket to ask something of someone without an account. */
export const openForGuest = Effect.fn("Support.openForGuest")(function* (
  { email, language, name, ...question }: TicketForGuestInput,
  files: Files,
) {
  return yield* openForThem({ guestName: name, guestEmail: email, language }, question, files);
});

/** Has somebody hear of everything that happens to a ticket. */
export const attend = (ticketId: TicketId, adminId: AdminId) =>
  Writer.use((writer) => writer.insert(ticketWatchers).values({ ticketId, adminId }).onConflictDoNothing());

export const leave = (ticketId: TicketId, adminId: AdminId) =>
  Writer.use((writer) =>
    writer
      .delete(ticketWatchers)
      .where(and(eq(ticketWatchers.ticketId, ticketId), eq(ticketWatchers.adminId, adminId))),
  );

/** Says whether the administrator gets a mail about everything that happens to a ticket. */
export const watch = Effect.fn("Support.watch")(function* (id: TicketId, watches: boolean) {
  yield* asStaff(id, (_, adminId) => (watches ? attend(id, adminId) : leave(id, adminId)));
});

/** Changes what is filled in for the custom fields of a ticket. */
export const staffFill = Effect.fn("Support.staffFill")(function* (id: TicketId, { answers, seen }: StaffFieldsInput) {
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      yield* fieldsChanged(ticket, yield* TicketFields.answer(ticket, answers, "staff"));
    }),
    seen,
  );
});

/** A password that was filled in for a custom field of a ticket. The log keeps that it was shown. */
export const showPassword = Effect.fn("Support.showPassword")(function* (id: TicketId, fieldId: FieldId) {
  return yield* asStaff(id, (ticket) => TicketFields.password(ticket, fieldId));
});

/** Writes down that someone knows what was said in a ticket so far. */
export const looked = Effect.fnUntraced(function* (ticketId: TicketId, adminId: AdminId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { lastReplyAt } = yield* asked(
    read.query.tickets.findFirst({ where: { id: ticketId }, columns: { lastReplyAt: true } }),
  );
  const before = yield* read.query.ticketLooks.findFirst({ where: { ticketId, adminId } });
  if (before !== undefined && !DateTime.isLessThan(before.at, lastReplyAt)) return;
  yield* writer
    .insert(ticketLooks)
    .values({ ticketId, adminId, at: now })
    .onConflictDoUpdate({ target: [ticketLooks.ticketId, ticketLooks.adminId], set: { at: now } });
});

type Taking = Pick<StaffReplyInput, "assigneeId">;

/** Files of canned replies, to go along with an answer. Nobody moves or deletes them until the answer is there. */
export const cannedFilesWhere = (which: SQL) =>
  Writer.use((writer) =>
    writer
      .select(Struct.pick(cannedFiles, ["name", "scan", "size", "storedAs", "storeId"]))
      .from(cannedFiles)
      .where(which)
      .orderBy(cannedFiles.id)
      .for("share"),
  );

/** All that goes along with an answer. One that says that there are files does not go out without any of them. */
export const withCannedFiles = Effect.fnUntraced(function* (ids: ReadonlyArray<CannedFileId>, files: Files) {
  if (Array.isReadonlyArrayEmpty(ids)) return files;
  const canned = yield* cannedFilesWhere(inArray(cannedFiles.id, [...ids]));
  return canned.length === ids.length ? [...files, ...canned] : yield* new NotFound();
});

/** Whoever gets a ticket along with an answer has to see it. Whoever has it keeps it. */
export const requireTaker = Effect.fnUntraced(function* (ticket: Ticket, { assigneeId }: Taking) {
  if (Predicate.isNotNullish(assigneeId) && assigneeId !== ticket.assigneeId) {
    yield* Colleagues.requireAble(assigneeId, "Ticket");
  }
});

/** Who takes care of a ticket after an answer. One that is nobody's belongs to whoever answers it. */
export const takerOf = (
  { assigneeId: owner }: Pick<Ticket, "assigneeId">,
  adminId: AdminId,
  { assigneeId, internal }: Pick<StaffReplyInput, "assigneeId" | "internal">,
) => (assigneeId !== undefined ? assigneeId : internal === true ? owner : (owner ?? adminId));

/** Adds what an administrator answers, with a note for colleagues if there is one. Whoever gets the ticket with it is told. */
const answered = Effect.fnUntraced(function* (
  ticket: Ticket,
  adminId: AdminId,
  { note = "", ...input }: Pick<StaffReplyInput, "note"> & Saying & Taking,
  files: Files,
) {
  const message = Struct.omit(input, ["assigneeId"]);
  const { id } = ticket;
  yield* requireTaker(ticket, input);
  const replyId = yield* say(ticket, adminId, message, files);
  yield* looked(id, adminId);
  if (message.internal !== true) yield* rulesBeginAnew(id);
  const taker = takerOf(ticket, adminId, input);
  if (taker === ticket.assigneeId) {
    yield* handing(ticket, adminId, null, note);
    return replyId;
  }
  const { read } = yield* Database;
  const both = yield* read.query.admins.findMany({
    where: { id: { in: Array.filter([ticket.assigneeId, taker], Predicate.isNotNull) } },
    columns: { id: true, name: true },
  });
  const called = (who: AdminId | null) =>
    Described.colleague(Option.getOrNull(Array.findFirst(both, (one) => one.id === who)));
  yield* update(id, { assigneeId: taker });
  const changes = [{ field: "assignee", from: called(ticket.assigneeId), to: called(taker) } as const];
  // Those who watch the ticket hear of the answer already.
  const entry = yield* audited({ _tag: "TicketEdited", ...referenceOf(ticket), changes, departmentId: null });
  yield* handing(ticket, adminId, Predicate.isNull(taker) ? null : { to: taker, by: entry }, note);
  return replyId;
});

/** Answers a ticket, or adds a note to it. */
export const answer = Effect.fn("Support.answer")(function* (
  id: TicketId,
  { seen, ...input }: Omit<StaffReplyInput, "cannedFiles" | "takesIn">,
  files: Files,
) {
  return yield* asStaff(id, (ticket, adminId) => Effect.asVoid(answered(ticket, adminId, input, files)), seen);
});

/**
 * Gives an answer that is the same in many tickets, unless somebody has written in this one since it was seen. Whoever
 * takes care of it goes on doing so.
 */
export const answerAlike = Effect.fn("Support.answerAlike")(function* (
  { id, lastReplyAt }: SeenTicket,
  { message, status }: Omit<TicketsAnswer, "tickets">,
) {
  const { settings } = yield* Office;
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket, adminId) {
      if (!DateTime.Equivalence(ticket.lastReplyAt, lastReplyAt)) return yield* refuse("ticket_changed");
      const text = resolve(message, [ticket.language, settings.language]);
      return yield* answered(ticket, adminId, { message: text, status, assigneeId: ticket.assigneeId }, []);
    }),
  );
});

/**
 * Gives an answer that somebody has ordered a moment ago. They may have moved the ticket out of their sight since. If
 * somebody else has written in it, the answer may be wrong by now.
 */
export const answerAsOrdered = Effect.fn("Support.answerAsOrdered")(function* (
  id: TicketId,
  input: Omit<StaffReplyInput, "cannedFiles" | "seen" | "takesIn">,
  files: Files,
  orderedAt: DateTime.Utc,
) {
  const { read } = yield* Database;
  const { adminId } = yield* colleague;
  yield* locking(
    id,
    Effect.fnUntraced(function* (ticket) {
      const later = yield* read.query.ticketReplies.findFirst({
        where: {
          ticketId: id,
          held: false,
          createdAt: { gte: orderedAt },
          OR: [{ adminId: { isNull: true } }, { adminId: { ne: adminId } }],
        },
        columns: { id: true },
      });
      if (later !== undefined) return yield* refuse("ticket_changed");
      return yield* Effect.asVoid(answered(ticket, adminId, input, files));
    }),
  );
});

/** Adds what an administrator has answered by mail. Their program has put their signature below it, if they want one. */
export const answerByMail = Effect.fn("Support.answerByMail")(function* (id: TicketId, message: string, files: Files) {
  return yield* asStaff(id, (ticket, adminId) => answered(ticket, adminId, { message, notation: "plain" }, files));
});

/** Finds a mail that waits in a ticket, for staff to decide about. */
const heldIn = Effect.fnUntraced(function* (ticketId: TicketId, id: TicketReplyId) {
  const { read } = yield* Database;
  const { sender } = yield* asked(
    read.query.ticketReplies.findFirst({ where: { id, ticketId, held: true }, columns: { sender: true } }),
  );
  return yield* known(Effect.succeed(sender ?? undefined));
});

/**
 * Lets a mail into the ticket, so that the side that asked sees it, and its
 * sender as well if they get copies.
 */
export const admit = Effect.fn("Support.admit")(function* (
  id: TicketId,
  replyId: TicketReplyId,
  { copies }: Admission,
) {
  const writer = yield* Writer;
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      const sender = yield* heldIn(id, replyId);
      yield* writer.update(ticketReplies).set({ held: false }).where(eq(ticketReplies.id, replyId));
      yield* writer.update(incomingMails).set({ outcome: "answered" }).where(eq(incomingMails.replyId, replyId));
      yield* update(id, {
        status: "open",
        copies: withCopies(ticket.copies, copiesFrom("staff", copies ? [sender] : [])),
      });
      yield* settle(id);
      yield* rulesBeginAnew(id);
      yield* record(ticket, { _tag: "TicketMailAdmitted", ...referenceOf(ticket), sender }, ticket);
    }),
  );
});

/** Does without a mail that waits in a ticket. The log of the mails keeps what it said. */
export const dismissMail = Effect.fn("Support.dismissMail")(function* (id: TicketId, replyId: TicketReplyId) {
  const writer = yield* Writer;
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      const sender = yield* heldIn(id, replyId);
      // Its files go with the message.
      const gone = sql`(
        select jsonb_agg(${attachments.name} order by ${attachments.id}) from ${attachments}
        where ${attachments.replyId} = ${replyId}
      )`;
      yield* writer
        .update(incomingMails)
        .set({
          outcome: "ignored",
          reason: "dismissed",
          leftOut: sql`${incomingMails.leftOut} || coalesce(${gone}, '[]')`,
        })
        .where(eq(incomingMails.replyId, replyId));
      yield* writer.delete(ticketReplies).where(eq(ticketReplies.id, replyId));
      yield* record(ticket, { _tag: "TicketMailDismissed", ...referenceOf(ticket), sender });
    }),
  );
});

/** Who asks. The database makes sure that a ticket is either a customer's or a guest's, and tickets go with an erased account. */
const requesterOf = ({
  contact,
  customer,
  guestEmail,
  guestName,
}: Pick<Loaded, "guestEmail" | "guestName"> & {
  readonly customer: Omit<NonNullable<Loaded["customer"]>, "ownerId"> | null;
  readonly contact: Omit<NonNullable<Loaded["contact"]>, "userId"> | null;
}): Effect.Effect<RequesterView> =>
  Predicate.isNotNull(customer)
    ? Effect.map(known(Effect.succeed(customer.email ?? undefined)), (email) => ({
        _tag: "Customer",
        ...Struct.pick(customer, ["id", "name"]),
        email,
        contact: Predicate.isNull(contact)
          ? null
          : { ...Struct.pick(contact, ["id", "email"]), name: contactName(contact) },
      }))
    : Option.all({ name: Option.fromNullOr(guestName), email: Option.fromNullOr(guestEmail) }).pipe(
        Effect.fromOption,
        Effect.orDie,
        Effect.map((guest) => ({ _tag: "Guest", ...guest })),
      );

const searched = (text: string) => ({
  OR: [
    { RAW: (ticket: Parameters<typeof searchable.ticket>[0]) => given(matching(text, searchable.ticket(ticket))) },
    { aliases: { number: { ilike: containing(text) } } },
    {
      customer: {
        RAW: (customer: Parameters<typeof searchable.customer>[0]) =>
          given(matching(text, searchable.customer(customer))),
      },
    },
  ],
});

const having = (status: "pending" | "resting" | "waiting" | TicketStatusId) =>
  status === "pending"
    ? ({ state: { meaning: { ne: "done" } } } as const)
    : status === "waiting"
      ? ({ state: { meaning: "waiting" } } as const)
      : status === "resting"
        ? ({ state: { meaning: "resting" } } as const)
        : { status };

/**
 * In which order open tickets stand. Those that are pinned come first, and then the ones that are to be answered first.
 * Where nothing is due, those that wait for staff come before all others, and of either the one that has waited
 * longest.
 */
const placesOf = Effect.fnUntraced(function* (isByPriority = false) {
  const { settings } = yield* Office;
  return ({
    id,
    lastReplyAt,
    pinned,
    priority,
    queuedAt,
    status,
  }: Pick<typeof tickets, "id" | "lastReplyAt" | "pinned" | "priority" | "queuedAt" | "status">) => {
    const waits = sql`${status} in (select ${ticketStatuses.id} from ${ticketStatuses}
      where ${eq(ticketStatuses.meaning, "waiting")})`;
    return [
      sql`not ${pinned}`,
      ...(isByPriority ? [sql`array_position(array['high', 'medium', 'low']::priority[], ${priority})`] : []),
      sql`coalesce(${ReplyTimes.dueOf({ id, status })}, 'infinity')`,
      sql`not (${waits})`,
      settings.keepPlaceInQueue
        ? sql`case when ${waits} then ${queuedAt} else ${lastReplyAt} end`
        : sql`${lastReplyAt}`,
      sql`${id}`,
    ];
  };
});

/** When something was wrong with a server, or with all of them. It may last still. */
interface Trouble {
  readonly serverId: ServerId | null;
  readonly startsAt: DateTime.Utc;
  readonly endsAt: DateTime.Utc | null;
}

const ofNoService = { serviceId: { isNull: true } } as const;

/** The tickets that some trouble can be the reason for. Not everybody says which of their services they mean. */
export const askedDuring = ({ endsAt, serverId, startsAt }: Trouble) => ({
  createdAt: { gte: startsAt, ...(Predicate.isNull(endsAt) ? {} : { lte: endsAt }) },
  ...(Predicate.isNull(serverId)
    ? {}
    : {
        OR: [
          { service: { serverId } },
          { ...ofNoService, customer: { services: { serverId, status: { in: [...LiveServiceStatus.literals] } } } },
        ],
      }),
});

/** The same for an issue that customers are told of. Until it is over, its end is only what is expected. */
const askedBecauseOf = Effect.fnUntraced(function* (id: NetworkIssueId) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const { endsAt, status, ...issue } = yield* asked(read.query.networkIssues.findFirst({ where: { id } }));
  const isPast = Predicate.isNotNull(status) && phaseOf({ ...issue, endsAt, status }, now) === "over";
  return askedDuring({ ...issue, endsAt: isPast ? endsAt : null });
});

type TicketSelection = Omit<TicketFilter, "before" | "order">;

/** What a filter asks of the tickets that somebody sees. */
const meant = Effect.fnUntraced(function* (who: Colleague, filter: TicketSelection) {
  const { assigneeId, conditions, departmentId, issueId, search, status, tag } = filter;
  const isListed =
    conditions === undefined ? undefined : yield* ofOpenTickets(TicketConditions.asReadBy(who.adminId)(conditions));
  return [
    seenBy(who),
    Struct.pick(filter, ["customerId"]),
    {
      RAW: (ticket: typeof tickets) =>
        given(
          and(
            narrowed(departmentId, (one) => eq(ticket.departmentId, one)),
            narrowed(assigneeId, (one) => (one === "nobody" ? isNull(ticket.assigneeId) : eq(ticket.assigneeId, one))),
            narrowed(tag, (one) => sql`${ticket.tags} ? ${one}`),
          ),
        ),
    },
    status === undefined ? {} : isAllBut(status) ? { NOT: having(status.allBut) } : having(status),
    issueId === undefined ? {} : yield* askedBecauseOf(issueId),
    search === undefined || search === "" ? {} : searched(search),
    isListed === undefined ? {} : { RAW: isListed },
  ];
});

/** The IDs of the tickets that match, those of the latest first. */
export const idsOf = Effect.fn("Support.idsOf")(function* (filter: TicketSelection, most: number) {
  const { read } = yield* Database;
  return yield* read.query.tickets.findMany({
    where: { AND: yield* meant(yield* colleague, filter) },
    columns: { id: true },
    orderBy: { id: "desc" },
    limit: most,
  });
});

/** The tickets that an administrator sees. Those that are not done yet stand in the order of the work. */
export const staffList = Effect.fn("Support.staffList")(function* ({ before, order, ...filter }: TicketFilter) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { conditions, status } = filter;
  const who = yield* colleague;
  const places = yield* placesOf(order === "priority");
  const isWork = status === "waiting" || status === "resting" || status === "pending" || conditions !== undefined;
  const isPlaced = order === "priority" || (isWork && order === undefined);
  const person = { columns: { id: true, name: true, email: true } } as const;
  const found = yield* read.query.tickets.findMany({
    orderBy: isPlaced ? places : { lastReplyAt: "desc", id: "desc" },
    limit: oneMore(filter),
    where: {
      AND: [
        ...(yield* meant(who, filter)),
        before !== undefined && isPlaced ? behind(places, before) : following(before),
      ],
    },
    with: { ...listed, customer: person, contact: person },
    extras: {
      isNew: ({ id, lastReplyAt }) => sql<boolean>`not exists (select from ${ticketLooks}
        where ${ticketLooks.ticketId} = ${id} and ${ticketLooks.adminId} = ${who.adminId} and ${ticketLooks.at} >= ${lastReplyAt})`,
    },
  });
  const entries = yield* Effect.forEach(found, (ticket) =>
    Effect.map(requesterOf(ticket), (requester): StaffTicketEntry => ({
      ...entryOf(settings)(ticket),
      requester,
      assignee: ticket.assignee,
      ...Struct.pick(ticket, ["departmentId", "language", "pinned", "tags"]),
      isNew: ticket.isNew && ticket.state.meaning !== "done",
      waitsSince:
        ticket.state.meaning === "waiting" ? ticket[settings.keepPlaceInQueue ? "queuedAt" : "lastReplyAt"] : null,
    })),
  );
  return pageOf(entries, filter);
});

/** The first ticket that waits for an administrator, unless a colleague takes care of it. */
export const nextWaiting = Effect.gen(function* () {
  const { read } = yield* Database;
  const who = yield* colleague;
  const found = yield* read.query.tickets.findFirst({
    where: {
      AND: [seenBy(who), having("waiting"), { OR: [{ assigneeId: { isNull: true } }, { assigneeId: who.adminId }] }],
    },
    orderBy: yield* placesOf(),
    columns: { id: true },
  });
  return found?.id ?? null;
}).pipe(Effect.withSpan("Support.nextWaiting"));

/** The words by which an administrator can find tickets, those that most of them have first. */
export const tagList = Effect.gen(function* () {
  const { read } = yield* Database;
  const tag = sql<Tag>`tag`;
  const found = yield* read
    .select({ tag })
    .from(tickets)
    .crossJoin(sql`lateral jsonb_array_elements_text(${tickets.tags}) as tag`)
    .where(yield* isSeen)
    .groupBy(tag)
    .orderBy(desc(count()), tag)
    .limit(mostTags);
  return Array.map(found, Struct.get("tag"));
}).pipe(Effect.withSpan("Support.tagList"));

/** How many tickets that are not done an administrator sees, and how many of them wait for whom. */
export const counts = Effect.gen(function* () {
  const { read } = yield* Database;
  const { adminId } = yield* colleague;
  const { assigneeId } = tickets;
  const { meaning } = ticketStatuses;
  const [found] = yield* read
    .select({
      waiting: those(eq(meaning, "waiting")),
      mine: those(eq(assigneeId, adminId)),
      unassigned: those(isNull(assigneeId)),
      resting: those(eq(meaning, "resting")),
      all: count(),
    })
    .from(tickets)
    .innerJoin(ticketStatuses, eq(ticketStatuses.id, tickets.status))
    .where(and(ne(meaning, "done"), yield* isSeen));
  return yield* known(Effect.succeed(found));
}).pipe(Effect.withSpan("Support.counts"));

type ActionColumns = Omit<TicketAction, "assignment" | "field"> & {
  readonly tellsAssignee: boolean;
  readonly tellsDepartment: boolean;
  readonly assigneeId: AdminId | null;
  readonly sharing: "FewestOpen" | "InTurn" | null;
  readonly fieldId: FieldId | null;
  readonly fieldValue: FieldSetting["value"] | null;
};

/** What a rule or a plan does, as its record has it. */
export const actionOf = ({ assigneeId, fieldId, fieldValue, sharing, ...action }: ActionColumns): TicketAction => ({
  ...Struct.pick(action, ["departmentId", "status", "priority", "tags", "pinned", "note", "cannedId", "answer"]),
  assignment:
    assigneeId === null ? (sharing === null ? null : { _tag: sharing }) : { _tag: "Person", adminId: assigneeId },
  field: Predicate.isNull(fieldId) || Predicate.isNull(fieldValue) ? null : { fieldId, value: fieldValue },
});

/** Who is told of it. */
export const tellingOf = ({
  readers,
  tellsAssignee,
  tellsDepartment,
}: Pick<ActionColumns, "tellsAssignee" | "tellsDepartment"> & {
  readonly readers: ReadonlyArray<{ readonly adminId: AdminId }>;
}): TicketTelling => ({
  adminIds: Array.map(readers, Struct.get("adminId")),
  assignee: tellsAssignee,
  department: tellsDepartment,
});

/** The same as its record keeps it. Those who are told by name have records of their own. */
export const actionColumns = (
  { assignment, field, ...action }: TicketAction,
  { assignee, department }: TicketTelling,
): ActionColumns => ({
  ...action,
  tellsAssignee: assignee,
  tellsDepartment: department,
  assigneeId: assignment?._tag === "Person" ? assignment.adminId : null,
  sharing: assignment === null || assignment._tag === "Person" ? null : assignment._tag,
  fieldId: field?.fieldId ?? null,
  fieldValue: field?.value ?? null,
});

/** Which ticket staff see under this ID. That of one which became a part of another leads there. */
export const sighted = Effect.fnUntraced(function* (who: Colleague, id: TicketId) {
  const { read } = yield* Database;
  const found = yield* asked(
    read.query.tickets.findFirst({ where: { AND: [namedBy({ id }), seenBy(who)] }, columns: { id: true } }),
  );
  return found.id;
});

/** A ticket with its messages and notes. */
export const staffView = Effect.fn("Support.staffView")(function* (name: TicketId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const who = yield* colleague;
  const id = yield* sighted(who, name);
  const ticket = yield* load(id, "for staff");
  const { assignee, replies } = ticket;
  const entry = entryOf(settings)(ticket);
  const removal = removalOf(entry, settings.deleteTicketsAfter);
  const events = yield* read.query.activities.findMany({
    where: { RAW: ({ names }) => naming(names, [id, ...Array.map(ticket.aliases, (former) => former.id)]) },
    columns: { id: true, actor: true, activity: true, createdAt: true },
    with: whoActed,
    extras: { isOwn: (doing) => sql<boolean>`${isOwnDoing(who, doing)}` },
    orderBy: { id: "desc" },
    limit: mostEvents,
  });
  const plans = yield* read.query.ticketPlans.findMany({
    where: { ticketId: id },
    with: { planner: { columns: { name: true } }, readers: true },
    orderBy: { dueAt: "asc", id: "asc" },
  });
  return {
    ...entry,
    ...(yield* TicketFields.shown(ticket, "staff")),
    requester: yield* requesterOf(ticket),
    userId: (Predicate.isNull(ticket.contact) ? ticket.customer?.ownerId : ticket.contact.userId) ?? null,
    service: serviceIn(ticket),
    // What staff have left alone because of it is nothing that its customer is told.
    invoices: Array.dedupeWith([...invoicesOf(ticket), ...ticket.held], isSameRecord),
    assignee,
    ...Struct.pick(ticket, [
      "closedAt",
      "closedBy",
      "createdAt",
      "departmentId",
      "invoiceId",
      "pinned",
      "source",
      "tags",
      "watchers",
    ]),
    ratedAt: ticket.opinion?.createdAt ?? null,
    removedOn: removal === null ? null : CalendarDate.ofInstant(DateTime.setZone(removal, settings.timeZone)),
    copies: Array.map(ticket.copies, Struct.get("email")),
    opinion: Predicate.isNull(ticket.opinion) ? null : opinionIn(ticket),
    fees: yield* Fees.entries(id),
    former: Array.map(ticket.aliases, ({ merger, ...alias }) => ({
      ...alias,
      separable: merger === null ? null : { subject: merger.former.subject, until: merger.until },
    })),
    language: ticket.language,
    replies: Array.map(replies, (message) => ({
      ...replyOf(ticket)(message),
      ...Struct.pick(message, ["held", "internal", "sender"]),
      mail: message.mail?.id ?? null,
    })),
    events: Array.map(events, (event): TicketEvent => ({
      ...Struct.omit(event, ["admin", "user"]),
      name: doerIn(ticket)(event),
    })),
    plans: Array.map(plans, ({ planner, ...plan }) => ({
      ...Struct.pick(plan, ["id", "dueAt", "conditions", "state", "trouble"]),
      does: actionOf(plan),
      tells: tellingOf(plan),
      planner: planner?.name ?? null,
    })),
  } satisfies StaffTicketView;
});

/** A file in a ticket that the administrator sees. */
export const staffAttachment = Effect.fn("Support.staffAttachment")(function* (id: AttachmentId) {
  const { read } = yield* Database;
  const who = yield* colleague;
  return yield* sending(
    yield* asked(read.query.attachments.findFirst({ where: { id, reply: { ticket: seenBy(who) } } })),
  );
});

/** The departments that someone can write to, with what they ask. */
export const departmentChoices = Effect.fn("Support.departmentChoices")(function* (visitor: "customer" | "guest") {
  const { read } = yield* Database;
  const found = yield* read.query.departments.findMany({
    where: openTo(visitor),
    orderBy: { position: "asc", id: "asc" },
    columns: { id: true, name: true, description: true, targets: true },
  });
  const usual = yield* ReplyTimes.rules;
  const { now } = yield* Office;
  const dueAt = (targets: ReplyTargets, priority: Priority) => {
    const minutes = targetOf(targets, usual.targets, { isFirst: true, priority });
    return minutes === null ? null : Option.getOrNull(after(usual, now, Duration.minutes(minutes)));
  };
  return yield* Effect.forEach(found, ({ targets, ...department }) =>
    Effect.map(CustomFields.askedFields({ _tag: "Department", departmentId: department.id }, "customer"), (fields) => ({
      ...department,
      fields,
      answersBy: usual.showsTargets
        ? { high: dueAt(targets, "high"), medium: dueAt(targets, "medium"), low: dueAt(targets, "low") }
        : null,
    })),
  );
});

/** Everybody to whom a ticket can be given. */
export const colleagueList = workers.pipe(Effect.withSpan("Support.colleagueList"));

/** All departments, with the staff in them. */
export const departmentList = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.departments.findMany({
    orderBy: { position: "asc", id: "asc" },
    columns: { position: false },
    with: {
      addresses: { columns: { address: true }, orderBy: { address: "asc" } },
      admins: { columns: { id: true, name: true }, orderBy: { name: "asc" } },
    },
  });
  return yield* Effect.forEach(found, ({ addresses, admins, ...department }) =>
    Effect.map(CustomFields.askedFields({ _tag: "Department", departmentId: department.id }, "staff"), (fields) => ({
      ...department,
      aliases: Array.filter(
        Array.map(addresses, ({ address }) => address),
        (address) => address !== department.email,
      ),
      staff: admins,
      fields,
    })),
  );
}).pipe(Effect.withSpan("Support.departmentList"));

/** How many tickets of each department are not closed. One without any is left out. */
export const departmentCounts = Database.use(({ read }) =>
  read
    .select({ id: tickets.departmentId, open: count() })
    .from(tickets)
    .where(isNull(tickets.closedAt))
    .groupBy(tickets.departmentId),
).pipe(Effect.withSpan("Support.departmentCounts"));

/** How a department did of late. */
const figuresOf = Effect.fnUntraced(function* (id: DepartmentId) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const since = DateTime.subtractDuration(now, Duration.days(countedDays));
  const [found] = yield* read
    .select({ opened: count() })
    .from(tickets)
    .where(and(eq(tickets.departmentId, id), gte(tickets.createdAt, since)));
  const [rated] = yield* read
    .select({ score: sql`round(avg(${ticketScores.score}), 1)`.mapWith(globalThis.Number) })
    .from(ticketScores)
    .innerJoin(ticketOpinions, eq(ticketOpinions.ticketId, ticketScores.ticketId))
    .innerJoin(tickets, eq(tickets.id, ticketScores.ticketId))
    .where(and(eq(tickets.departmentId, id), gte(ticketOpinions.createdAt, since)));
  return {
    opened: found?.opened ?? 0,
    score: rated?.score ?? null,
    ...(yield* ReplyTimes.keptBy(id)),
  } satisfies DepartmentFigures;
});

export const departmentDetail = Effect.fn("Support.departmentDetail")(function* (id: DepartmentId) {
  const department = yield* among(yield* departmentList, id);
  return { ...department, lately: yield* figuresOf(id) } satisfies DepartmentDetail;
});

const departmentSaved = Effect.fnUntraced(function* ({ name }: DepartmentInput) {
  const { translate } = yield* officeWording;
  yield* audit({ _tag: "RecordSaved", record: "department", name: translate(name) });
});

/** Keeps at which addresses the mail of a department arrives, and from which of them it answers. */
const keepAddresses = Effect.fnUntraced(function* (
  id: DepartmentId,
  { aliases, email }: Pick<DepartmentInput, "aliases" | "email">,
) {
  const writer = yield* Writer;
  const all = Array.dedupe([...Array.fromNullishOr(email), ...aliases]);
  yield* writer.update(departments).set({ email: null }).where(eq(departments.id, id));
  yield* writer.delete(departmentAddresses).where(eq(departmentAddresses.departmentId, id));
  if (Array.isReadonlyArrayNonEmpty(all)) {
    yield* writer.insert(departmentAddresses).values(Array.map(all, (address) => ({ address, departmentId: id })));
  }
  yield* writer.update(departments).set({ email }).where(eq(departments.id, id));
});

export const addDepartment = Effect.fn("Support.addDepartment")(function* (input: DepartmentInput) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(departments)
        .values({ ...Struct.omit(input, ["aliases", "email"]), position: last(departments.position) })
        .returning({ id: departments.id }),
    ),
  );
  yield* keepAddresses(id, input);
  yield* departmentSaved(input);
  return id;
});

export const editDepartment = Effect.fn("Support.editDepartment")(function* (id: DepartmentId, input: DepartmentInput) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer
        .update(departments)
        .set(Struct.omit(input, ["aliases", "email"]))
        .where(eq(departments.id, id))
        .returning({ id: departments.id }),
    ),
  );
  yield* keepAddresses(id, input);
  yield* departmentSaved(input);
});

/** Puts the departments in another order, in which people choose among them. */
export const arrangeDepartments = Effect.fn("Support.arrangeDepartments")(function* (ids: ReadonlyArray<DepartmentId>) {
  const writer = yield* Writer;
  yield* writer
    .update(departments)
    .set({ position: placeIn(ids, departments.id) })
    .where(inArray(departments.id, ids));
  yield* audit({ _tag: "RecordsArranged", record: "department" });
});

/** The rules of the operator with another department wherever they name this one. */
const instead =
  (id: DepartmentId, successor: DepartmentId) =>
  ({ handWork, objections, ...rules }: KeptSettings): KeptSettings => ({
    ...rules,
    handWork: handWork === id ? successor : handWork,
    objections: objections?.departmentId === id ? { ...objections, departmentId: successor } : objections,
  });

/** What names a department. */
export const departmentUses = Effect.fn("Support.departmentUses")(function* (id: DepartmentId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { adminDepartments, mailAccounts, ticketRules } = tables;
  const mailboxes = read
    .select({ address: mailAccounts.address })
    .from(mailAccounts)
    .where(eq(mailAccounts.departmentId, id));
  const addresses = yield* read
    .select({ address: departmentAddresses.address })
    .from(departmentAddresses)
    .where(eq(departmentAddresses.departmentId, id))
    .union(mailboxes)
    .orderBy(asc(departmentAddresses.address));
  return {
    ...(yield* Named.uses(id, {
      held: tickets.departmentId,
      planned: ticketPlans.departmentId,
      ruled: ticketRules.departmentId,
    })),
    settings: Array.countBy(departmentsIn(settings), (named) => named === id),
    fields: yield* read.$count(tables.fields, eq(tables.fields.departmentId, id)),
    addresses: Array.map(addresses, ({ address }) => address),
    staff: yield* read.$count(adminDepartments, eq(adminDepartments.departmentId, id)),
  } satisfies DepartmentUses;
});

/**
 * Removes a department. Another one takes its place wherever it is named: at its tickets, in the rules, in what is
 * planned, and in the conditions of hooks, views and rules. The staff, the fields, the addresses and the mailboxes of the
 * one belong to the other then: whoever belonged to no department any more would see all tickets, and what was filled in
 * for a field goes with it.
 */
export const removeDepartment = Effect.fn("Support.removeDepartment")(function* (
  id: DepartmentId,
  { successor }: { readonly successor: DepartmentId },
) {
  if (successor === id) return yield* refuse("in_use");
  const writer = yield* Writer;
  const { translate } = yield* officeWording;
  const { email, name } = yield* asked(
    writer.query.departments.findFirst({ where: { id }, columns: { email: true, name: true } }),
  );
  const there = { departmentId: successor };
  const { adminDepartments, mailAccounts, ticketRules } = tables;
  yield* writer.update(tickets).set(there).where(eq(tickets.departmentId, id));
  yield* writer.update(ticketPlans).set(there).where(eq(ticketPlans.departmentId, id));
  yield* writer.update(ticketRules).set(there).where(eq(ticketRules.departmentId, id));
  yield* writer.update(mailAccounts).set(there).where(eq(mailAccounts.departmentId, id));
  yield* writer.update(departments).set({ email: null }).where(eq(departments.id, id));
  yield* writer.update(departmentAddresses).set(there).where(eq(departmentAddresses.departmentId, id));
  yield* writer
    .update(departments)
    .set({ email })
    .where(and(eq(departments.id, successor), isNull(departments.email)));
  const staff = yield* writer.query.adminDepartments.findMany({
    where: { departmentId: id },
    columns: { adminId: true },
  });
  if (Array.isReadonlyArrayNonEmpty(staff)) {
    yield* writer
      .insert(adminDepartments)
      .values(Array.map(staff, ({ adminId }) => ({ adminId, ...there })))
      .onConflictDoNothing();
  }
  yield* TicketFields.handOver(id, successor);
  yield* Named.replace(id, successor);
  yield* Settings.change(instead(id, successor));
  yield* writer.delete(departments).where(eq(departments.id, id));
  return yield* audit({ _tag: "RecordDeleted", record: "department", name: translate(name) });
});

/** The canned replies, and how often each was used of late. */
export const cannedReplyList = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const since = DateTime.subtractDuration(now, Duration.days(usesDays));
  const counted = (id: SQLWrapper, which?: SQL) => sql<number>`(select count(*)::int from ${cannedReplyUses}
    join ${ticketReplies} on ${ticketReplies.id} = ${cannedReplyUses.replyId}
    where ${and(eq(cannedReplyUses.cannedReplyId, id), gte(ticketReplies.createdAt, since), which)})`;
  const found = yield* read.query.cannedReplies.findMany({
    orderBy: { category: "asc", name: "asc", id: "asc" },
    columns: { changedById: false },
    with: {
      changedBy: { columns: { name: true } },
      files: { columns: { id: true, name: true, size: true }, orderBy: { id: "asc" } },
    },
    extras: {
      uses: ({ id }) => counted(id),
      rewrites: ({ id }) => counted(id, eq(cannedReplyUses.isRewritten, true)),
    },
  });
  return Array.map(found, ({ changedAt, changedBy, ...canned }): CannedReplyView => ({
    ...canned,
    changed: Predicate.isNull(changedAt) ? null : { at: changedAt, by: changedBy?.name ?? null },
  }));
}).pipe(Effect.withSpan("Support.cannedReplyList"));

/** Checks the placeholders of a canned reply in each of its languages. */
const checkCanned = ({ message }: CannedReplyInput) =>
  Effect.forEach(
    Struct.keys(message),
    (language) => TicketFields.checkPlaceholders(message[language] ?? "", `message.${language}`),
    { discard: true },
  );

const cannedReplySaved = (name: string) => audit({ _tag: "RecordSaved", record: "cannedReply", name });

/** What is written down of whoever changes one now. */
const changedNow = Effect.gen(function* () {
  const { now } = yield* Office;
  return { changedAt: now, changedById: yield* actingAdmin };
});

/** Keeps the files that stay with a canned reply, and those that come. */
const holdFiles = Effect.fnUntraced(function* (id: CannedReplyId, kept: ReadonlyArray<CannedFileId>, added: Files) {
  const writer = yield* Writer;
  yield* writer
    .delete(cannedFiles)
    .where(and(eq(cannedFiles.cannedReplyId, id), notInArray(cannedFiles.id, [...kept])));
  if (Array.isReadonlyArrayNonEmpty(added)) {
    yield* writer.insert(cannedFiles).values(Array.map(added, (file) => ({ ...file, cannedReplyId: id })));
  }
  const all = yield* writer.$count(cannedFiles, eq(cannedFiles.cannedReplyId, id));
  return yield* all > maxAttachments ? refuse("attachments_too_many") : Effect.void;
});

/** A file of a canned reply, for whoever wants to see what goes out with it. */
export const cannedFile = Effect.fn("Support.cannedFile")(function* (cannedReplyId: CannedReplyId, id: CannedFileId) {
  const { read } = yield* Database;
  return yield* sending(yield* asked(read.query.cannedFiles.findFirst({ where: { id, cannedReplyId } })));
});

export const addCannedReply = Effect.fn("Support.addCannedReply")(function* (
  input: CannedReplyInput,
  files: Files = [],
) {
  const writer = yield* Writer;
  yield* checkCanned(input);
  const { id } = yield* known(
    first(
      writer
        .insert(cannedReplies)
        .values({ ...input, ...(yield* changedNow) })
        .returning({ id: cannedReplies.id }),
    ),
  );
  yield* holdFiles(id, [], files);
  yield* cannedReplySaved(input.name);
  return id;
});

export const editCannedReply = Effect.fn("Support.editCannedReply")(function* (
  id: CannedReplyId,
  { files: kept, ...input }: CannedReplyEdit,
  added: Files = [],
) {
  const writer = yield* Writer;
  yield* checkCanned(input);
  yield* asked(
    first(
      writer
        .update(cannedReplies)
        .set({ ...input, ...(yield* changedNow) })
        .where(eq(cannedReplies.id, id))
        .returning({ id: cannedReplies.id }),
    ),
  );
  yield* holdFiles(id, kept, added);
  yield* cannedReplySaved(input.name);
});

export const removeCannedReply = Effect.fn("Support.removeCannedReply")(function* (id: CannedReplyId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const sends = { cannedId: id };
  const rule = yield* read.query.ticketRules.findFirst({ where: sends, columns: { id: true } });
  const plan = yield* read.query.ticketPlans.findFirst({
    where: { ...sends, state: "planned" },
    columns: { id: true },
  });
  if (rule !== undefined || plan !== undefined) return yield* refuse("canned_reply_in_use");
  const { name } = yield* asked(
    first(writer.delete(cannedReplies).where(eq(cannedReplies.id, id)).returning({ name: cannedReplies.name })),
  );
  return yield* audit({ _tag: "RecordDeleted", record: "cannedReply", name });
});
