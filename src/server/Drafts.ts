/**
 * What staff have begun to write in tickets, which is there again on another
 * device, and who has a ticket open, so that no two of them answer at once.
 */
import { and, eq, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, pipe, Predicate, Record, Result, Struct } from "effect";

import {
  allOf,
  blankDraft,
  type DraftInput,
  type Drafts,
  type DraftSave,
  type DraftState,
  type DraftView,
  isBlank,
  presence,
  type Present,
  type PresentInTicket,
  type Sending,
  type Unsent,
} from "#domain/Drafts";
import { NotFound } from "#domain/Errors";
import type { AdminId, DraftId, TicketId } from "#domain/Ids";
import type { StaffReplyInput } from "#domain/Support";

import type { StoredFile } from "./Attachments.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { first, known, Office } from "./Operation.ts";
import * as Support from "./Support.ts";

const { ticketDrafts, ticketVisits } = tables;

/** Who acts, and the ticket that they see under this ID. */
const here = Effect.fnUntraced(function* (id: TicketId) {
  const who = yield* Support.colleague;
  return { adminId: who.adminId, ticketId: yield* Support.sighted(who, id) };
});

const named = { columns: { id: true, name: true } } as const;

type Row = typeof ticketDrafts.$inferSelect;

export const draftOf = (row: Row): DraftView =>
  Struct.pick(row, ["id", "number", "changedAt", "internal", "message", "note", "unsent"]);

/** What becomes of a ticket with an answer that waits. */
export const sendingOf = (
  ticket: Pick<typeof tables.tickets.$inferSelect, "assigneeId">,
  { adminId, answer, sendsAt }: Pick<typeof tables.ticketSendings.$inferSelect, "adminId" | "answer" | "sendsAt">,
  files: number,
): Sending => {
  const { internal = false, message, note = "", status } = answer;
  return {
    message,
    internal,
    note,
    files,
    sendsAt,
    status: status ?? (internal ? null : "answered"),
    assigneeId: Support.takerOf(ticket, adminId, answer),
  };
};

/** What has something in it. */
const written = { OR: [{ message: { ne: "" } }, { note: { ne: "" } }] };

export const view = Effect.fn("Drafts.view")(function* (id: TicketId) {
  const { read } = yield* Database;
  const { adminId, ticketId } = yield* here(id);
  const found = yield* read.query.ticketDrafts.findMany({
    where: { ticketId, ...written },
    with: { admin: named },
    orderBy: { begunAt: "asc", id: "asc" },
  });
  const sent = yield* read.query.ticketSendings.findFirst({
    where: { ticketId, adminId },
    with: { files: true, ticket: { columns: { assigneeId: true } } },
  });
  const [own, others] = Array.partition(found, (draft) =>
    draft.adminId === adminId ? Result.succeed(draftOf(draft)) : Result.fail(draft),
  );
  return {
    own,
    sending: pipe(
      Option.fromUndefinedOr(sent),
      Option.map(({ files, ticket, ...sending }) => sendingOf(ticket, sending, files.length)),
      Option.getOrNull,
    ),
    others: Array.map(Record.values(Array.groupBy(others, Struct.get("adminId"))), (theirs) => ({
      ...Array.headNonEmpty(theirs).admin,
      ...allOf(theirs),
      changedAt: Array.max(Array.map(theirs, Struct.get("changedAt")), DateTime.Order),
    })),
  } satisfies Drafts;
});

const isOne = (adminId: AdminId, id: DraftId) => and(eq(ticketDrafts.adminId, adminId), eq(ticketDrafts.id, id));

/** What somebody has in drafts of a ticket. */
const begunBy = Effect.fnUntraced(function* (ticketId: TicketId, adminId: AdminId) {
  const writer = yield* Writer;
  return yield* writer
    .select()
    .from(ticketDrafts)
    .where(and(eq(ticketDrafts.ticketId, ticketId), eq(ticketDrafts.adminId, adminId), isNotBlank))
    .orderBy(ticketDrafts.begunAt, ticketDrafts.id);
});
const isNotBlank = or(ne(ticketDrafts.message, ""), ne(ticketDrafts.note, ""));

/**
 * Brings a draft into a state, unless a later one is there. One that is empty keeps its number, so that no older state
 * that arrives afterwards brings a text back.
 */
const put = Effect.fnUntraced(function* (
  { adminId, ticketId }: Pick<Row, "adminId" | "ticketId">,
  { id, number }: DraftState,
  draft: DraftInput,
  unsent: Unsent | null = null,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const values = isBlank(draft) ? { ...blankDraft, unsent: null } : { ...draft, unsent };
  yield* writer
    .insert(ticketDrafts)
    .values({ ...values, id, number, ticketId, adminId, begunAt: now, changedAt: now })
    .onConflictDoUpdate({
      target: [ticketDrafts.adminId, ticketDrafts.id],
      set: {
        ...values,
        // The ticket of a window becomes another one if it was a part of that for a while.
        ticketId,
        number,
        changedAt: now,
        // Whoever comes back to it later, or has sent it, begins to write again.
        begunAt: sql`case when ${lt(ticketDrafts.changedAt, DateTime.subtractDuration(now, presence))} or not (${isNotBlank})
          then excluded.begun_at else ${ticketDrafts.begunAt} end`,
      },
      // Once a state has nothing in it any more, that is the last word on it.
      setWhere: (isBlank(draft) ? lte : lt)(ticketDrafts.number, number),
    });
});

/** Leaves nothing in drafts of somebody whose text is somewhere else by now. */
export const takeIn = (where: Pick<Row, "adminId" | "ticketId">, states: ReadonlyArray<DraftState>) =>
  Effect.forEach(states, (state) => put(where, state, blankDraft), { discard: true });

/** Answers in a ticket. Nothing is left in the drafts of which the answer consists. */
export const answer = Effect.fn("Drafts.answer")(function* (
  ticketId: TicketId,
  { cannedFiles = [], takesIn = [], ...input }: StaffReplyInput,
  files: ReadonlyArray<StoredFile>,
) {
  const { adminId } = yield* Support.colleague;
  yield* Support.answer(ticketId, input, yield* Support.withCannedFiles(cannedFiles, files));
  yield* takeIn({ adminId, ticketId }, takesIn);
});

/** Keeps what the one who acts has written so far in one window, with what they have taken in there. */
export const save = Effect.fn("Drafts.save")(function* (
  ticket: TicketId,
  id: DraftId,
  { number, takesIn, ...draft }: DraftSave,
) {
  const writer = yield* Writer;
  const where = yield* here(ticket);
  const { adminId } = where;
  const before = yield* writer
    .select()
    .from(ticketDrafts)
    .where(
      and(eq(ticketDrafts.adminId, adminId), inArray(ticketDrafts.id, [id, ...Array.map(takesIn, Struct.get("id"))])),
    );
  yield* takeIn(where, takesIn);
  // That something came back stays with it until it is sent or thrown away.
  const unsent = pipe(Array.map(before, Struct.get("unsent")), Array.findFirst(Predicate.isNotNull), Option.getOrNull);
  yield* put(where, { id, number }, draft, unsent);
  const kept = draftOf(yield* known(first(writer.select().from(ticketDrafts).where(isOne(adminId, id)))));
  return isBlank(kept) ? null : kept;
});

/** Adds a draft of somebody that they have not written in a window: they go on with it in the next one. */
export const add = Effect.fnUntraced(function* (
  row: Pick<Row, "adminId" | "begunAt" | "ticketId"> & DraftInput & { readonly unsent?: Unsent },
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  return draftOf(
    yield* known(
      first(
        writer
          .insert(ticketDrafts)
          .values({ ...row, id: sql`uuidv7()`, number: 0, changedAt: now })
          .returning(),
      ),
    ),
  );
});

/** Goes on with the drafts of a colleague. */
export const take = Effect.fn("Drafts.take")(function* (id: TicketId, from: AdminId) {
  const { now } = yield* Office;
  const { adminId, ticketId } = yield* here(id);
  const theirs = yield* begunBy(ticketId, from);
  if (Array.isReadonlyArrayEmpty(theirs)) return yield* new NotFound();
  yield* takeIn({ ticketId, adminId: from }, theirs);
  return yield* add({ ...allOf(theirs), ticketId, adminId, begunAt: now });
});

/** Who else has some tickets open, with what they write there. */
const presentIn = Effect.fnUntraced(function* (where: { readonly ticketId?: TicketId }) {
  // It becomes another one as time goes by.
  yield* beyond;
  const { read } = yield* Database;
  const { now } = yield* Office;
  const who = yield* Support.colleague;
  const since = { gte: DateTime.subtractDuration(now, presence) };
  const others = { ...where, adminId: { ne: who.adminId }, ticket: Support.seenBy(who) };
  const visits = yield* read.query.ticketVisits.findMany({
    where: { ...others, seenAt: since },
    with: { admin: named },
    orderBy: { begunAt: "asc", adminId: "asc" },
  });
  const drafts = yield* read.query.ticketDrafts.findMany({
    where: { ...others, ...written, changedAt: since },
    orderBy: { changedAt: "desc" },
  });
  return Array.map(visits, ({ admin, begunAt, ticketId }) => ({
    ticketId,
    present: {
      ...admin,
      since: begunAt,
      writes: pipe(
        Array.findFirst(drafts, (draft) => draft.ticketId === ticketId && draft.adminId === admin.id),
        Option.map(({ begunAt: from, internal }) => ({ internal, since: from })),
        Option.getOrNull,
      ),
    } satisfies Present,
  }));
});

/** Says that the one who acts has a ticket open, and answers who else has. */
export const arrive = Effect.fn("Drafts.arrive")(function* (id: TicketId) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { adminId, ticketId } = yield* here(id);
  yield* writer
    .insert(ticketVisits)
    .values({ ticketId, adminId, begunAt: now, seenAt: now })
    .onConflictDoUpdate({
      target: [ticketVisits.ticketId, ticketVisits.adminId],
      set: {
        seenAt: now,
        begunAt: sql`case when ${lt(ticketVisits.seenAt, DateTime.subtractDuration(now, presence))}
          then excluded.begun_at else ${ticketVisits.begunAt} end`,
      },
    });
  yield* Support.looked(ticketId, adminId);
  return Array.map(yield* presentIn({ ticketId }), Struct.get("present"));
});

/** Says that the one who acts has closed the page of a ticket. One that is gone by then nobody has open. */
export const leave = Effect.fn("Drafts.leave")(function* (id: TicketId) {
  const writer = yield* Writer;
  const { adminId } = yield* Support.colleague;
  yield* writer.delete(ticketVisits).where(and(eq(ticketVisits.ticketId, id), eq(ticketVisits.adminId, adminId)));
});

/** Who else has a ticket open, for the list of tickets. */
export const present = Effect.map(presentIn({}), (visits): ReadonlyArray<PresentInTicket> =>
  Array.map(Record.values(Array.groupBy(visits, Struct.get("ticketId"))), (each) => ({
    ticketId: Array.headNonEmpty(each).ticketId,
    present: Array.map(each, Struct.get("present")),
  })),
).pipe(Effect.withSpan("Drafts.present"));
