/**
 * What staff do with a ticket besides answering it: who takes care of it, whom
 * it belongs to, what its messages say, and which tickets are one.
 */
import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { Array, DateTime, Effect, Equal, Option, Order, pipe, Predicate, Schema, Struct } from "effect";

import type { TicketChange } from "#domain/Activity";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import type { ActivityId, AdminId, CustomerId, ServiceId, TicketId, TicketReplyId } from "#domain/Ids";
import { LoggedValue } from "#domain/Logged";
import { type Redaction, redacted } from "#domain/Redaction";
import type {
  CopiesInput,
  SomeTickets,
  TicketEdit,
  TicketEditInput,
  TicketHandover,
  TicketMerger,
  TicketNumber,
  TicketOwner,
  TicketPeople,
  TicketRemoval,
  TicketsAnswer,
  TicketsEdit,
  TicketsHandover,
  TicketSplit,
  SplitQuestion,
} from "#domain/Support";
import { separableFor } from "#domain/Support";
import { withTags } from "#domain/Text";
import { TicketField } from "#domain/Vocabulary";

import * as Colleagues from "./Colleagues.ts";
import { counting, foreseen } from "./Consequences.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Described from "./Described.ts";
import * as GuestTickets from "./GuestTickets.ts";
import * as Incoming from "./Incoming.ts";
import { refuse } from "./Ledger.ts";
import {
  asked,
  audit,
  auditDeletion,
  audited,
  first,
  inquiry,
  known,
  ofAccount,
  Office,
  operation,
  requireAll,
  unfound,
} from "./Operation.ts";
import { itemName, ofService } from "./Reference.ts";
import * as ReplyTimes from "./ReplyTimes.ts";
import * as Sendings from "./Sendings.ts";
import * as Several from "./Several.ts";
import {
  answerAlike,
  asStaff,
  attend,
  checkMatter,
  colleague,
  copiesNow,
  create,
  handing,
  leave,
  locking,
  openedOf,
  ownerOf,
  planOpinion,
  record,
  recordClosing,
  referenceOf,
  Requester,
  requireTaker,
  seenBy,
  settle,
  state as stateShown,
  type Taken,
  tellRequester,
  tellWatchers,
  type Ticket,
  update,
  withCopies,
} from "./Support.ts";
import * as TicketFields from "./TicketFields.ts";

const {
  articleTickets,
  attachments,
  billables,
  emailLogs,
  heldTickets,
  incomingMails,
  invoices,
  objections,
  orders,
  projects,
  projectTickets,
  ticketAliases,
  ticketBillables,
  ticketDrafts,
  ticketFees,
  ticketMergers,
  ticketOrders,
  ticketPlans,
  ticketReplies,
  tickets,
  ticketWatchers,
} = tables;

/** What each part of a ticket says. */
const described = Effect.fnUntraced(function* (id: TicketId) {
  const { read } = yield* Database;
  const named = { columns: { name: true } } as const;
  const {
    assignee,
    closedBy,
    contact,
    copies,
    customer,
    department,
    guestName,
    invoice,
    pinned,
    priority,
    service,
    state,
    subject,
    tags,
  } = yield* known(
    read.query.tickets.findFirst({
      where: { id },
      with: {
        state: stateShown,
        assignee: { columns: { id: true, name: true } },
        contact: { columns: { name: true, email: true } },
        customer: named,
        department: named,
        service: ofService,
        invoice: { columns: { number: true } },
      },
    }),
  );
  const { Answer, Closers, Name, Priority, Service, TicketStatus } = LoggedValue.cases;
  return {
    requester: Described.text(contact?.name ?? contact?.email ?? customer?.name ?? guestName),
    subject: Described.text(subject),
    department: Name.make({ name: department.name }),
    status: TicketStatus.make({ status: state.id, name: state.name }),
    priority: Priority.make({ priority }),
    assignee: Described.colleague(assignee),
    service:
      service === undefined || service === null
        ? null
        : Service.make({ product: itemName(service), quantity: 1, domain: service.domain }),
    invoice: Described.text(invoice?.number ?? null),
    copies: Described.texts(Array.map(copies, Struct.get("email"))),
    pinned: pinned ? Answer.make({ isSo: true }) : null,
    tags: Described.texts(tags),
    closedBy: closedBy === null ? null : Closers.make({ closers: closedBy }),
  } satisfies Described.Said<TicketField>;
});

/** Changes a ticket, and writes into the log what is different then. It leads on to that entry, if there is one. */
export const changing = Effect.fnUntraced(function* <A, E, R>(ticket: Ticket, change: Effect.Effect<A, E, R>) {
  const { read } = yield* Database;
  const filedIn = known(
    read.query.tickets.findFirst({
      where: { id: ticket.id },
      columns: { departmentId: true },
      with: { state: stateShown },
    }),
  );
  const [before, former] = yield* Effect.all([described(ticket.id), filedIn]);
  yield* change;
  const [after, { departmentId, state }] = yield* Effect.all([described(ticket.id), filedIn]);
  const isTurned = (former.state.meaning === "done") !== (state.meaning === "done");
  const changes = pipe(
    TicketField.literals,
    // That it is closed or open again stands in the log already.
    Array.filter((field) => !Equal.equals(before[field], after[field]) && !(field === "status" && isTurned)),
    // What a subject said before may be the very thing that has to go.
    Array.map((field): TicketChange => ({ field, from: field === "subject" ? null : before[field], to: after[field] })),
  );
  const entry = Array.isReadonlyArrayNonEmpty(changes)
    ? yield* record(ticket, {
        _tag: "TicketEdited",
        ...referenceOf(ticket),
        changes,
        departmentId: departmentId === former.departmentId ? null : departmentId,
      })
    : null;
  if (entry === null && isTurned) yield* tellWatchers(ticket.id);
  yield* planOpinion(ticket.id);
  return entry;
});

/** Who got a ticket by a change of it, if somebody did. */
export const takenBy = (
  { assigneeId: before }: Pick<Ticket, "assigneeId">,
  now: AdminId | null | undefined,
  entry: ActivityId | null,
): Taken | null => (Predicate.isNullish(now) || now === before || entry === null ? null : { to: now, by: entry });

/** What a ticket is about has to belong to its customer. A guest has neither services nor invoices. */
const requireMatter = Effect.fnUntraced(function* (
  { customerId }: Ticket,
  matter: Pick<TicketEdit, "invoiceId" | "serviceId">,
) {
  if (Predicate.isNullish(matter.serviceId) && Predicate.isNullish(matter.invoiceId)) return;
  yield* Predicate.isNull(customerId) ? new NotFound() : ofAccount(customerId)(checkMatter(matter));
});

/** Files a ticket in another way, and tells whoever takes care of it now. */
const file = Effect.fnUntraced(function* (ticket: Ticket, adminId: AdminId, { copies, ...filing }: TicketEdit) {
  const { id } = ticket;
  const { assigneeId } = filing;
  yield* requireMatter(ticket, filing);
  yield* requireTaker(ticket, filing);
  const values = {
    ...filing,
    ...(copies === undefined ? {} : { copies: copiesNow(ticket.copies, "staff", copies) }),
  };
  const entry = yield* changing(
    ticket,
    Array.isReadonlyArrayEmpty(Struct.keys(values)) ? Effect.void : update(id, values),
  );
  yield* Sendings.follow(id, Struct.pick(values, ["assigneeId", "status"]));
  yield* handing(ticket, adminId, takenBy(ticket, assigneeId, entry), "");
});

export const edit = Effect.fn("Filing.edit")(function* (id: TicketId, { seen, ...filing }: TicketEditInput) {
  return yield* asStaff(id, (ticket, adminId) => file(ticket, adminId, filing), seen);
});

/** Gives a ticket of somebody who has left to another, or to nobody. */
export const passOn = Effect.fn("Filing.passOn")((id: TicketId, from: AdminId, assigneeId: AdminId | null) =>
  locking(
    id,
    Effect.fnUntraced(function* (ticket) {
      if (ticket.assigneeId !== from) return;
      yield* changing(ticket, update(id, { assigneeId }));
      yield* Sendings.follow(id, { assigneeId });
    }),
  ),
);

/**
 * Gives a ticket to a department and to somebody there. Whoever does that can leave them a note, and may see the ticket no
 * more afterwards. When it is to be answered stays as it was, as the customer has waited all the same.
 */
export const handOver = Effect.fn("Filing.handOver")(function* (
  id: TicketId,
  { assigneeId, departmentId, note, seen, watches }: Omit<TicketHandover, "watches"> & { readonly watches?: boolean },
) {
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket, adminId) {
      yield* requireTaker(ticket, { assigneeId });
      if (watches !== undefined) yield* watches ? attend(id, adminId) : leave(id, adminId);
      const entry = yield* changing(ticket, update(id, { assigneeId, departmentId }));
      yield* Sendings.follow(id, { assigneeId });
      yield* handing(ticket, adminId, takenBy(ticket, assigneeId, entry), note);
    }),
    seen,
  );
});

/** Says who else gets the answers in one's own ticket. They hear nothing before staff have written. */
export const share = Effect.fn("Filing.share")(function* (number: TicketNumber, { copies }: CopiesInput) {
  const { find } = yield* Requester;
  const ticket = yield* find(number);
  yield* changing(ticket, update(ticket.id, { copies: copiesNow(ticket.copies, "customer", copies) }));
});

/**
 * Names those who wrote as the side that asked, as that will be somebody else.
 * Otherwise what they wrote would stand there under the name of the other.
 */
const nameWriters = Effect.fnUntraced(function* ({ customerId, guestEmail, id }: Ticket) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const by = (author: "customer" | "guest") => and(eq(ticketReplies.ticketId, id), eq(ticketReplies.author, author));
  if (Predicate.isNull(customerId)) {
    yield* writer
      .update(ticketReplies)
      .set({ sender: guestEmail })
      .where(and(by("guest"), isNull(ticketReplies.sender)));
    return;
  }
  const { contacts, email } = yield* known(
    read.query.customers.findFirst({
      where: { id: customerId },
      columns: { email: true },
      with: { contacts: { columns: { id: true, email: true } } },
    }),
  );
  yield* Effect.forEach(contacts, (contact) =>
    writer
      .update(ticketReplies)
      .set({ author: "guest", contactId: null, sender: contact.email })
      .where(and(by("customer"), eq(ticketReplies.contactId, contact.id))),
  );
  yield* writer.update(ticketReplies).set({ author: "guest", sender: email }).where(by("customer"));
});

/** Parts a ticket from the projects, the billable items, the orders and the invoices of anybody but the one who asks there now. */
const partFromOthers = Effect.fnUntraced(function* (id: TicketId, customerId: CustomerId | null) {
  const writer = yield* Writer;
  const isOther = (owner: AnyPgColumn) => (customerId === null ? isNotNull(owner) : ne(owner, customerId));
  const theirProjects = writer.select({ id: projects.id }).from(projects).where(isOther(projects.customerId));
  const theirItems = writer.select({ id: billables.id }).from(billables).where(isOther(billables.customerId));
  const theirOrders = writer.select({ id: orders.id }).from(orders).where(isOther(orders.customerId));
  const theirInvoices = writer.select({ id: invoices.id }).from(invoices).where(isOther(invoices.customerId));

  yield* writer
    .delete(projectTickets)
    .where(and(eq(projectTickets.ticketId, id), inArray(projectTickets.projectId, theirProjects)));
  yield* writer
    .delete(ticketBillables)
    .where(and(eq(ticketBillables.ticketId, id), inArray(ticketBillables.billableId, theirItems)));
  yield* writer
    .delete(ticketOrders)
    .where(and(eq(ticketOrders.ticketId, id), inArray(ticketOrders.orderId, theirOrders)));
  yield* writer
    .delete(heldTickets)
    .where(and(eq(heldTickets.ticketId, id), inArray(heldTickets.invoiceId, theirInvoices)));
});

/**
 * Gives a ticket to a customer, be it of another one, of a guest, or of another contact. It is still about its service
 * if that goes along.
 */
export const move = Effect.fn("Filing.move")(function* (
  id: TicketId,
  { contactId, customerId }: TicketOwner,
  along: ReadonlyArray<ServiceId> = [],
) {
  const writer = yield* Writer;
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      const owner = yield* ofAccount(customerId)(ownerOf(contactId));
      const isSame = ticket.customerId === customerId;
      if (!isSame) {
        yield* nameWriters(ticket);
        // Whoever had the ticket has no way into it any more.
        yield* writer.update(ticketAliases).set({ accessKey: null }).where(eq(ticketAliases.ticketId, id));
        yield* writer.delete(objections).where(eq(objections.ticketId, id));
        // What was proposed to somebody is not for somebody else.
        yield* writer.delete(ticketFees).where(eq(ticketFees.ticketId, id));
        yield* partFromOthers(id, customerId);
      }
      yield* changing(
        ticket,
        update(id, {
          ...owner,
          guestName: null,
          guestEmail: null,
          accessKey: null,
          openerKey: null,
          accessEndsAt: null,
          serviceId:
            isSame || (Predicate.isNotNull(ticket.serviceId) && Array.contains(along, ticket.serviceId))
              ? ticket.serviceId
              : null,
          invoiceId: isSame ? ticket.invoiceId : null,
        }),
      );
    }),
  );
});

/** Changes who has to do with a ticket, on both sides. */
export const involve = Effect.fn("Filing.involve")(function* (
  id: TicketId,
  { closedBy, copies, owner, seen, watchers }: TicketPeople,
) {
  const writer = yield* Writer;
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      const watching = yield* writer
        .select({ adminId: ticketWatchers.adminId })
        .from(ticketWatchers)
        .where(eq(ticketWatchers.ticketId, id));
      const before = Array.map(watching, Struct.get("adminId"));
      yield* Effect.forEach(Array.difference(watchers, before), (adminId) =>
        Effect.andThen(Colleagues.requireAble(adminId, "Ticket"), attend(id, adminId)),
      );
      yield* Effect.forEach(Array.difference(before, watchers), (adminId) => leave(id, adminId));
      yield* changing(ticket, update(id, { closedBy, copies: copiesNow(ticket.copies, "staff", copies) }));
      const isOther = owner?.customerId !== ticket.customerId || owner.contactId !== ticket.contactId;
      if (owner !== undefined && isOther) yield* move(id, owner);
    }),
    seen,
  );
});

/** The customer who has asked, if a ticket is of one. */
const holderOf = Effect.fnUntraced(function* (id: TicketId) {
  const { read } = yield* Database;
  const { customerId } = yield* asked(read.query.tickets.findFirst({ where: { id }, columns: { customerId: true } }));
  return customerId;
});

/** What would come of giving a ticket to a customer. */
export const foreseeMove = Effect.fn("Filing.foreseeMove")(function* (id: TicketId, owner: TicketOwner) {
  const holder = yield* inquiry(holderOf(id));
  const both = Predicate.isNull(holder) ? [owner.customerId] : [holder, owner.customerId];
  return yield* foreseen(both, move(id, owner));
});

/** Those of some tickets that whoever asks sees. */
const ticketsSeen = Effect.fnUntraced(function* (ids: ReadonlyArray<TicketId>) {
  const { read } = yield* Database;
  const found = yield* read.query.tickets.findMany({
    where: { id: { in: [...ids] }, ...seenBy(yield* colleague) },
    columns: { id: true },
  });
  return Array.map(found, Struct.get("id"));
});

/** Deletes a ticket with all that was said in it. */
export const remove = Effect.fn("Filing.remove")(function* (id: TicketId) {
  const writer = yield* Writer;
  yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      yield* auditDeletion({ _tag: "TicketDeleted", ...referenceOf(ticket) }, ticket.customerId);
      yield* writer.delete(tickets).where(eq(tickets.id, id));
    }),
  );
});

/** A message that is in the ticket. About a mail that waits there staff decide in another way. */
const isReply = (ticketId: TicketId, id: TicketReplyId) =>
  and(eq(ticketReplies.ticketId, ticketId), eq(ticketReplies.id, id), eq(ticketReplies.held, false));

/** The mails that a ticket has left in wsctl: those that told of it, and those that came in for it. */
const mailsOf = (of: ReadonlyArray<TicketId>) => ({
  sent: inArray(emailLogs.ticketId, of),
  received: inArray(incomingMails.ticketId, of),
});

/** What holds some words in a ticket. A mail that came in quotes what others wrote before it. */
const holding = Effect.fnUntraced(function* (id: TicketId, { words }: Redaction) {
  const { read } = yield* Database;
  const { received, sent } = mailsOf([id]);
  const holds = (...columns: ReadonlyArray<AnyPgColumn>) =>
    or(...Array.flatMap(columns, (column) => Array.map(words, (word) => sql`strpos(${column}, ${word}) > 0`)));
  return yield* Effect.all({
    replies: read
      .select({ id: ticketReplies.id, message: ticketReplies.message })
      .from(ticketReplies)
      .where(and(eq(ticketReplies.ticketId, id), holds(ticketReplies.message))),
    sent: read
      .select({ id: emailLogs.id, subject: emailLogs.subject, body: emailLogs.body })
      .from(emailLogs)
      .where(and(sent, holds(emailLogs.subject, emailLogs.body))),
    received: read
      .select({ id: incomingMails.id, subject: incomingMails.subject, message: incomingMails.message })
      .from(incomingMails)
      .where(and(received, holds(incomingMails.subject, incomingMails.message))),
  });
});

/** Blacks out some words wherever they stand in a ticket and in its mails. The log says that it was done, and not to what. */
export const redact = Effect.fn("Filing.redact")(function* (id: TicketId, redaction: Redaction) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { now } = yield* Office;
  const without = (text: string) => redacted(text, redaction.words);
  yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      const { received, replies, sent } = yield* holding(id, redaction);
      const former = yield* read.query.ticketMergers.findMany({ where: { alias: { ticketId: id } } });
      // Somebody else has done it by now, and the log is not to say it twice.
      yield* asked(Effect.succeed(Option.getOrUndefined(Array.head([...replies, ...sent, ...received]))));
      yield* writer
        .update(tickets)
        .set({ subject: without(ticket.subject) })
        .where(eq(tickets.id, id));
      yield* Effect.forEach(former, ({ former: { subject }, id: formerId }) =>
        writer
          .update(ticketMergers)
          .set({ former: sql`${ticketMergers.former} || jsonb_build_object('subject', ${without(subject)}::text)` })
          .where(eq(ticketMergers.id, formerId)),
      );

      yield* Effect.forEach(replies, (reply) =>
        writer
          .update(ticketReplies)
          .set({ message: without(reply.message), editedAt: now })
          .where(eq(ticketReplies.id, reply.id)),
      );
      yield* Effect.forEach(sent, (mail) =>
        writer
          .update(emailLogs)
          .set({ subject: without(mail.subject), body: without(mail.body) })
          .where(eq(emailLogs.id, mail.id)),
      );
      yield* Effect.forEach(received, (mail) =>
        writer
          .update(incomingMails)
          .set({ subject: without(mail.subject), message: without(mail.message) })
          .where(eq(incomingMails.id, mail.id)),
      );
      yield* record(ticket, { _tag: "TicketRedacted", ...referenceOf(ticket) });
    }),
  );
});

/** In how much some words stand that are to be blacked out. */
export const foreseeRedaction = Effect.fn("Filing.foreseeRedaction")(function* (id: TicketId, redaction: Redaction) {
  const { read } = yield* Database;
  yield* asked(read.query.tickets.findFirst({ where: { id, ...seenBy(yield* colleague) }, columns: { id: true } }));
  const { received, replies, sent } = yield* holding(id, redaction);
  return [...counting("Messages", replies.length), ...counting("Copies", sent.length + received.length)];
});

/** Deletes a message with its files, and the mail that it came with. */
export const removeReply = Effect.fn("Filing.removeReply")(function* (ticketId: TicketId, id: TicketReplyId) {
  const writer = yield* Writer;
  return yield* asStaff(
    ticketId,
    Effect.fnUntraced(function* (ticket) {
      yield* asked(first(writer.select({ id: ticketReplies.id }).from(ticketReplies).where(isReply(ticketId, id))));
      yield* writer.delete(incomingMails).where(eq(incomingMails.replyId, id));
      yield* writer.delete(ticketReplies).where(eq(ticketReplies.id, id));
      yield* settle(ticketId);
      yield* record(ticket, { _tag: "TicketMessageDeleted", ...referenceOf(ticket) });
    }),
  );
});

/** Whether the same customer or guest has asked. */
const isOfSame = (one: Ticket, other: Ticket): boolean =>
  one.customerId === other.customerId && one.guestEmail === other.guestEmail;

const byAge = Order.combineAll([
  Order.mapInput(DateTime.Order, ({ createdAt }: Ticket) => createdAt),
  Order.mapInput(Order.String, ({ id }: Ticket) => id),
]);
const byLastReply = Order.mapInput(DateTime.Order, ({ lastReplyAt }: Ticket) => lastReplyAt);

/** A ticket with another one in it, as far as it follows from both. */
const joined = (ticket: Ticket, other: Ticket): Ticket => {
  const latest = Order.max(byLastReply)(ticket, other);
  return {
    ...ticket,
    assigneeId: ticket.assigneeId ?? other.assigneeId,
    copies: withCopies(ticket.copies, other.copies),
    createdAt: DateTime.min(ticket.createdAt, other.createdAt),
    lastReplyAt: latest.lastReplyAt,
    pinned: ticket.pinned || other.pinned,
    status: latest.status,
    tags: withTags(ticket.tags, other.tags),
  };
};

/**
 * Makes another ticket a part of one, whose number leads there from then on, and answers with the one as it is now. What
 * that changes is kept for as long as it can be undone.
 */
const takeIn = Effect.fnUntraced(function* (ticket: Ticket, other: Ticket) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { id } = ticket;
  const isTheirs = isOfSame(ticket, other);
  yield* Sendings.giveUp(other.id);
  yield* writer.insert(ticketAliases).values({
    id: other.id,
    number: other.number,
    accessKey: isTheirs && other.accessEndsAt === null ? other.accessKey : null,
    ticketId: id,
  });
  yield* writer.insert(ticketMergers).values({
    id: other.id,
    customerId: other.customerId,
    remainingId: id,
    former: sql`(select to_jsonb(former) from ${tickets} as former where former.id = ${other.id})`,
    until: CalendarDate.addDays(today, separableFor),
  });
  yield* writer.select({ begun: sql`true` }).from(sql`begin_ticket_merger(${other.id})`);
  if (!isTheirs) {
    yield* nameWriters(other);
    yield* writer.update(ticketAliases).set({ accessKey: null }).where(eq(ticketAliases.ticketId, other.id));
    yield* writer.delete(objections).where(eq(objections.ticketId, other.id));
    yield* writer.delete(ticketFees).where(eq(ticketFees.ticketId, other.id));
  }
  yield* Effect.forEach(
    [
      emailLogs,
      heldTickets,
      incomingMails,
      objections,
      ticketAliases,
      ticketBillables,
      ticketDrafts,
      ticketFees,
      ticketOrders,
      ticketPlans,
      ticketReplies,
    ],
    (table) => writer.update(table).set({ ticketId: id }).where(eq(table.ticketId, other.id)),
    { discard: true },
  );
  const here = sql<TicketId>`${id}::uuid`.as("ticket_id");
  yield* writer
    .insert(projectTickets)
    .select(
      writer
        .select({ projectId: projectTickets.projectId, ticketId: here, talkUntil: projectTickets.talkUntil })
        .from(projectTickets)
        .where(eq(projectTickets.ticketId, other.id)),
    )
    .onConflictDoUpdate({
      target: [projectTickets.projectId, projectTickets.ticketId],
      // What the project has of either of them it has of the one that is left.
      set: { talkUntil: sql`greatest(${projectTickets.talkUntil}, excluded.talk_until)` },
    });
  yield* writer
    .insert(articleTickets)
    .select(
      writer
        .select({ articleId: articleTickets.articleId, ticketId: here })
        .from(articleTickets)
        .where(eq(articleTickets.ticketId, other.id)),
    )
    .onConflictDoNothing();
  yield* writer
    .insert(ticketWatchers)
    .select(
      writer
        .select({ ticketId: here, adminId: ticketWatchers.adminId, since: ticketWatchers.since })
        .from(ticketWatchers)
        .where(eq(ticketWatchers.ticketId, other.id)),
    )
    .onConflictDoNothing();
  yield* partFromOthers(id, ticket.customerId);
  yield* TicketFields.takeOver(id, other.id);
  const now = joined(ticket, other);
  yield* update(id, Struct.pick(now, ["assigneeId", "copies", "createdAt", "pinned", "status", "tags"]));

  yield* writer.select({ ended: sql`true` }).from(sql`end_ticket_merger(${other.id})`);
  yield* writer.delete(tickets).where(eq(tickets.id, other.id));
  return now;
});

/**
 * Makes one ticket of several. All that was said is in the one that stays, and
 * belongs to whoever asked there. The numbers of the others lead to it.
 * Answers which one it is.
 */
export const merge = Effect.fn("Filing.merge")(function* ({ into, tickets: ids }: TicketMerger) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const who = yield* colleague;
  const found = yield* read.query.tickets.findMany({ where: { id: { in: [...ids] }, ...seenBy(who) } });
  yield* requireAll(ids, Array.map(found, Struct.get("id")));
  if (!Array.isArrayNonEmpty(found)) return yield* new NotFound();
  const all = Array.sort(found, byAge);
  const id = into ?? all[0].id;
  const others = Array.filter(all, (one) => one.id !== id);
  if (others.length === all.length) return yield* unfound(id);
  yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket) {
      // What becomes a part of it is not for whoever had only typed an address.
      yield* writer.update(tickets).set({ openerKey: null }).where(eq(tickets.id, id));
      yield* Effect.reduce(others, () => ticket, takeIn);
      yield* settle(id);
      const merged = Array.map(others, Struct.get("number"));
      yield* record(ticket, { _tag: "TicketsMerged", ...referenceOf(ticket), merged }, ticket);
    }),
  );
  return id;
});

/**
 * Makes a ticket that has become a part of another one a ticket of its own again, as it was. What was written since stays
 * in the other one, which is as it was before too, as far as nobody has changed that since.
 */
const separate = Effect.fn("Filing.separate")(function* (formerId: TicketId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { ticketId } = yield* asked(
    read.query.ticketAliases.findFirst({ where: { id: formerId, merger: true }, columns: { ticketId: true } }),
  );
  yield* asStaff(
    ticketId,
    Effect.fnUntraced(function* (ticket) {
      yield* writer.select({ parted: sql`true` }).from(sql`part_ticket(${formerId})`);
      // A mail about a message can be newer than the merger.
      const theirs = writer
        .select({ id: ticketReplies.id })
        .from(ticketReplies)
        .where(eq(ticketReplies.ticketId, formerId));
      yield* writer.update(incomingMails).set({ ticketId: formerId }).where(inArray(incomingMails.replyId, theirs));
      yield* writer.update(emailLogs).set({ ticketId: formerId }).where(inArray(emailLogs.replyId, theirs));
      yield* settle(ticketId);
      yield* settle(formerId);
      const { closedAt } = yield* known(read.query.tickets.findFirst({ where: { id: ticketId } }));
      if ((closedAt === null) !== (ticket.closedAt === null)) yield* recordClosing(ticket, closedAt);
      const former = yield* known(read.query.tickets.findFirst({ where: { id: formerId } }));

      // A guest may have got an account meanwhile, with the tickets that were theirs then.
      const guest =
        former.guestEmail === null
          ? undefined
          : yield* read.query.users.findFirst({ where: { email: former.guestEmail }, columns: { id: true } });
      if (guest !== undefined) yield* GuestTickets.claim(guest.id);

      yield* record(ticket, { _tag: "TicketsSeparated", ...referenceOf(ticket), other: former.number }, ticket);
      yield* audit({ _tag: "TicketsSeparated", ...referenceOf(former), other: ticket.number }, former.customerId);
    }),
  );
});

/** What wsctl says by itself of a ticket after a message. */
const statusAfter = ({ author }: Pick<typeof ticketReplies.$inferSelect, "author">) =>
  author === "staff" ? ("answered" as const) : ("open" as const);

/** What stays in a ticket if some of its messages leave it, what those are, and how both would stand. */
const parted = Effect.fnUntraced(function* (ticket: Ticket, replies: ReadonlyArray<TicketReplyId>) {
  const { read } = yield* Database;
  const all = yield* read.query.ticketReplies.findMany({ where: { ticketId: ticket.id }, orderBy: { id: "asc" } });
  const isChosen = ({ id }: Pick<(typeof all)[number], "id">) => Array.contains(replies, id);
  const [staying, leaving] = [Array.filter(all, Predicate.not(isChosen)), Array.filter(all, isChosen)];
  yield* requireAll(replies, Array.map(leaving, Struct.get("id")));
  const talkIn = (some: typeof all) => Array.filter(some, ({ held, internal }) => !held && !internal);
  const [stays, leaves] = [talkIn(staying), talkIn(leaving)];
  if (!Array.isArrayNonEmpty(stays) || !Array.isArrayNonEmpty(leaves)) return yield* refuse("ticket_without_message");
  const last = Array.lastNonEmpty(stays);
  // What staff have said of a ticket themselves stays, and so does everything if the last message does.
  const isFollowing =
    (ticket.status === "open" || ticket.status === "answered") && last.id < Array.lastNonEmpty(leaves).id;
  return {
    left: { said: staying, status: isFollowing ? statusAfter(last) : ticket.status },
    made: { said: leaving, status: statusAfter(Array.lastNonEmpty(leaves)), begin: Array.headNonEmpty(leaves) },
  };
});

/** Says how a ticket and what is taken from it would stand. */
export const foreseeSplit = Effect.fn("Filing.foreseeSplit")(function* (
  id: TicketId,
  { departmentId, priority, replies }: SplitQuestion,
) {
  const { read } = yield* Database;
  const ticket = yield* asked(read.query.tickets.findFirst({ where: { id, ...seenBy(yield* colleague) } }));
  const { left, made } = yield* parted(ticket, replies);
  const standing = Effect.fnUntraced(function* (
    { said, status: statusId }: typeof left,
    where: Pick<SplitQuestion, "departmentId" | "priority">,
  ) {
    const status = yield* known(read.query.ticketStatuses.findFirst({ where: { id: statusId }, ...stateShown }));
    const heard = Array.filter(said, ({ held }) => !held);
    const dueAt = status.meaning === "waiting" ? yield* ReplyTimes.foresee(heard, where) : null;
    return { messages: said.length, status, dueAt };
  });
  return { left: yield* standing(left, ticket), made: yield* standing(made, { departmentId, priority }) };
});

/** Makes a ticket of some messages, for whoever asked in the one that they are in. */
export const split = Effect.fn("Filing.split")(function* (
  id: TicketId,
  { assigneeId, replies, serviceId, tells, ...values }: TicketSplit,
) {
  const writer = yield* Writer;
  return yield* asStaff(
    id,
    Effect.fnUntraced(function* (ticket, adminId) {
      yield* requireMatter(ticket, { serviceId });
      yield* requireTaker(ticket, { assigneeId });
      const { left, made: taken } = yield* parted(ticket, replies);
      const made = yield* create({
        ...Struct.pick(ticket, ["contactId", "copies", "customerId", "guestEmail", "guestName", "language", "source"]),
        ...values,
        assigneeId,
        serviceId,
        status: taken.status,
        createdAt: taken.begin.createdAt,
      });
      const into = { ticketId: made.id };
      yield* writer.update(ticketReplies).set(into).where(inArray(ticketReplies.id, replies));
      yield* writer.update(incomingMails).set(into).where(inArray(incomingMails.replyId, replies));
      yield* writer.update(emailLogs).set(into).where(inArray(emailLogs.replyId, replies));
      yield* settle(id);
      if (left.status !== ticket.status) yield* update(id, { status: left.status });
      yield* settle(made.id);
      if (tells) yield* tellRequester(made, { _tag: "TicketOpened", replyId: taken.begin.id });
      yield* record(ticket, { _tag: "TicketSplit", ...referenceOf(ticket), into: made.number }, ticket);
      const entry = yield* audited({ _tag: "TicketOpened", ...referenceOf(made) }, ticket.customerId);
      yield* handing(made, adminId, takenBy({ assigneeId: null }, assigneeId, entry), "");
      return yield* openedOf(made);
    }),
  );
});

/** Does something with one ticket after the other. Those that are not there are left out. */
const withEach = <A, E, R>(ids: ReadonlyArray<TicketId>, change: (id: TicketId) => Effect.Effect<A, E, R>) =>
  Effect.forEach(
    ids,
    (id) =>
      operation(change(id)).pipe(
        Effect.asVoid,
        Effect.catchIf(Schema.is(NotFound), () => Effect.void),
      ),
    { discard: true },
  );

/** Files some tickets in the same way. */
export const editSome = Effect.fn("Filing.editSome")(
  ({ tagged = [], tickets: ids, untagged = [], ...filing }: TicketsEdit) =>
    withEach(ids, (id) =>
      asStaff(id, (ticket, adminId) =>
        file(ticket, adminId, { ...filing, tags: withTags(Array.difference(ticket.tags, untagged), tagged) }),
      ),
    ),
);

export const separateSome = Effect.fn("Filing.separateSome")(({ tickets: ids }: SomeTickets) =>
  withEach(ids, separate),
);

/** Gives the same answer in some tickets, and says where it did not. */
export const answerSome = Effect.fn("Filing.answerSome")(({ tickets: seen, ...answer }: TicketsAnswer) =>
  Several.each(seen, (ticket) => operation(answerAlike(ticket, answer))).pipe(
    Effect.map(Array.map(Struct.evolve({ id: ({ id }) => id }))),
  ),
);

/** Gives some tickets to a department and to somebody there. Whoever watches one of them goes on doing so. */
export const handOverSome = Effect.fn("Filing.handOverSome")(({ tickets: ids, ...handover }: TicketsHandover) =>
  withEach(ids, (id) => handOver(id, handover)),
);

/** The address from which whoever asked writes. */
const senderOf = Effect.fnUntraced(function* (id: TicketId) {
  const { read } = yield* Database;
  const { contact, customer, guestEmail } = yield* known(
    read.query.tickets.findFirst({
      where: { id },
      columns: { guestEmail: true },
      with: { contact: { columns: { email: true } }, customer: { columns: { email: true } } },
    }),
  );
  return yield* known(Effect.succeed(guestEmail ?? contact?.email ?? customer?.email ?? undefined));
});

/** Ignores mail from whoever asked, as theirs is unwanted, and deletes the ticket. */
const block = (id: TicketId) =>
  Effect.andThen(
    asStaff(id, () => Effect.flatMap(senderOf(id), Incoming.block)),
    remove(id),
  );

/** What goes with some tickets. */
export const foreseeRemoval = Effect.fn("Filing.foreseeRemoval")(function* ({ tickets: ids }: SomeTickets) {
  const { read } = yield* Database;
  const seen = yield* ticketsSeen(ids);
  const { received, sent } = mailsOf(seen);
  const theirs = inArray(ticketReplies.ticketId, seen);
  const counts = yield* Effect.all({
    messages: read.$count(ticketReplies, theirs),
    files: read.$count(
      attachments,
      inArray(attachments.replyId, read.select({ id: ticketReplies.id }).from(ticketReplies).where(theirs)),
    ),
    sent: read.$count(emailLogs, sent),
    received: read.$count(incomingMails, received),
  });
  return [
    ...counting("Tickets", seen.length),
    ...counting("Messages", counts.messages),
    ...counting("Files", counts.files),
    ...counting("Copies", counts.sent + counts.received),
  ];
});

export const removeSome = Effect.fn("Filing.removeSome")(({ block: blocks, tickets: ids }: TicketRemoval) =>
  withEach(ids, blocks ? block : remove),
);
