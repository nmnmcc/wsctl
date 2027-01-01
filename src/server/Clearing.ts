/**
 * Tells the national systems for invoices of the documents that are noted for them (`Clearances`). All that waits for one
 * system is done in one go, and never twice at once: first each file is written, in the order in which the documents were
 * issued, then what was written is sent, and at last the system is asked about what it still works on. While a system
 * does not answer, everything waits and is sent again. What it refuses is told to the staff.
 */
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, max, sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Match, Option, Predicate, Struct } from "effect";

import { startOfMonth } from "#domain/CalendarDate";
import type { ClearanceView, ClearedElsewhere } from "#domain/Clearances";
import { NotFound, Refused } from "#domain/Errors";
import type { ClearanceId, InvoiceId } from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import { grants } from "#domain/Permission";
import { mostSubmitted, type SubmittedDocuments } from "#domain/Submissions";

import { dayIn } from "./Books.ts";
import * as Clearances from "./Clearances.ts";
import { Database, Writer } from "./database/Database.ts";
import { clearances } from "./database/schema/index.ts";
import { clear, mailStaff } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import type { InvoiceSystem, Nature, Outcome, Record, Sent, Taken } from "./modules/InvoiceSystem.ts";
import type { ModuleError } from "./modules/ModuleError.ts";
import { asked, audit, inquiry, Office, operation } from "./Operation.ts";
import { ofName } from "./Reference.ts";
import { self } from "./Staff.ts";

type Clearance = Clearances.Clearance;

/** How long a system has before it is asked, the longest pause between two questions, and the pause after a job was given up. */
const firstLook = Duration.minutes(1);
const longestPause = Duration.hours(6);

const change = (id: ClearanceId, what: Partial<typeof clearances.$inferInsert>) =>
  Writer.use((writer) => writer.update(clearances).set(what).where(eq(clearances.id, id)));

const customerOf = Effect.fnUntraced(function* (invoiceId: InvoiceId) {
  const { read } = yield* Database;
  return yield* asked(
    read.query.invoices.findFirst({ where: { id: invoiceId }, columns: { customerId: true, number: true } }),
  );
});

/** What is told of some documents in the log of calls. */
const about = Effect.fnUntraced(function* (told: Array.NonEmptyReadonlyArray<Clearance>) {
  const [{ invoiceId }, ...others] = told;
  return {
    numbers: Array.join(
      Array.map(told, ({ document }) => document.number),
      ", ",
    ),
    concern: {
      customerId: Array.isReadonlyArrayEmpty(others) ? (yield* inquiry(customerOf(invoiceId))).customerId : null,
      matters: Array.map(Array.dedupe(Array.map(told, Struct.get("invoiceId"))), (id) => ({
        _tag: "Invoice" as const,
        id,
      })),
    },
  };
});

/**
 * Notes that a system has settled a document. If it has taken it, the customer may have it, and it is the turn of what
 * waited behind it. If it has refused an invoice, the notes for it that wait have nothing to correct.
 */
const settle = Effect.fnUntraced(function* (
  clearance: Clearance,
  outcome: Pick<typeof clearances.$inferInsert, "detail" | "mark" | "registered"> & {
    readonly state: "accepted" | "refused";
  },
) {
  const { now } = yield* Office;
  const { document, id, invoiceId, system } = clearance;
  if (outcome.state === "accepted") yield* Clearances.release(clearance);
  yield* change(id, { ...outcome, settledAt: now, dueAt: null });
  const { customerId, number } = yield* customerOf(invoiceId);
  yield* audit(
    {
      _tag: "DocumentCleared",
      invoiceId,
      invoice: number ?? "",
      correction: document.kind === "invoice" ? null : { kind: document.kind, number: document.number },
      system: yield* Modules.nameOf(system),
      state: outcome.state,
    },
    customerId,
  );
  if (outcome.state === "refused") yield* mailStaff({ _tag: "StaffClearance", clearanceId: id });
  const all = yield* Clearances.ofInvoice(invoiceId);
  const waiting = Array.filter(all, (one) => one.state === "waiting" && one.dueAt === null);
  if (Option.exists(Clearances.standingOf(all, null), ({ state }) => state === "refused")) {
    yield* Effect.forEach(
      waiting,
      (one) =>
        Effect.andThen(Clearances.release(one), change(one.id, { state: "refused", settledAt: now, isHeld: false })),
      { discard: true },
    );
  } else {
    yield* Effect.forEach(Array.take(waiting, 1), (one) => change(one.id, { dueAt: now }), { discard: true });
  }
  if (Array.isReadonlyArrayNonEmpty(waiting)) yield* clear(system);
});

/** The documents of an invoice that the system has taken, as they stand now. */
const takenAmong = (all: ReadonlyArray<Clearance>): ReadonlyArray<Taken> =>
  Array.map(
    Array.filter(all, ({ state }) => state === "accepted"),
    Struct.pick(["document", "memory", "registered"]),
  );

/** Writes the file for a document, or forgets it if the system does not want to know of it. */
const write = Effect.fnUntraced(function* (
  { system, write: writing }: Opened,
  { id, invoiceId }: Pick<Clearance, "id" | "invoiceId">,
) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const all = yield* Clearances.locked(invoiceId);
  const clearance = yield* Effect.fromOption(
    Array.findFirst(all, (one) => one.id === id),
    () => new NotFound(),
  );
  if (clearance.state !== "waiting" || clearance.content !== null) return;
  const last = yield* read.query.clearances.findFirst({
    where: { system: system.name, writtenAt: { isNotNull: true } },
    columns: { memory: true },
    orderBy: { writtenAt: "desc", id: "desc" },
  });
  const written = yield* writing(clearance.document, {
    taken: takenAmong(all),
    refused: Array.flatMap(all, ({ correctionId, memory, state }) =>
      correctionId === clearance.correctionId && state === "refused" && memory !== null ? [memory] : [],
    ),
    last: last?.memory ?? null,
    now,
  }).pipe(
    Effect.catchIf(
      (error) => error.reason === "Refused",
      ({ detail }) => Effect.as(settle(clearance, { state: "refused", detail }), undefined),
    ),
  );
  if (written === undefined) return;
  if (written === null) {
    yield* Clearances.release(clearance);
    yield* Writer.use((writer) => writer.delete(clearances).where(eq(clearances.id, id)));
    return;
  }
  yield* change(id, { ...written, writtenAt: now });
  if (!system.nature.isAwaited) yield* Clearances.release(clearance);
});

/** A system that is open for what is done in one go. */
interface Opened extends InvoiceSystem {
  readonly system: { readonly name: ModuleName; readonly nature: Nature };
}

/** A clearance whose file is written, as its driver sees it. */
const recordOf = ({ content, document, id, memory, writtenAt }: Clearance): Option.Option<Record> =>
  content === null || memory === null || writtenAt === null
    ? Option.none()
    : Option.some({ id, document, content, memory, writtenAt });
const sentOf = (clearance: Clearance): Option.Option<Sent> =>
  Option.flatMap(recordOf(clearance), (record) =>
    clearance.reference === null ? Option.none() : Option.some({ ...record, reference: clearance.reference }),
  );

/** When a system is asked again: after as long as it has had already, so that what takes long is asked for less often. */
const nextLook = ({ writtenAt }: Clearance, now: DateTime.Utc) =>
  DateTime.addDuration(
    now,
    Duration.clamp(DateTime.distance(writtenAt ?? now, now), { minimum: firstLook, maximum: longestPause }),
  );

/** Notes what a system has said of a document, unless staff have settled it in the meantime. */
const note = Effect.fnUntraced(function* (clearance: Clearance, outcome: Outcome) {
  const { now } = yield* Office;
  const all = yield* Clearances.locked(clearance.invoiceId);
  if (!Array.some(all, ({ id, settledAt }) => id === clearance.id && settledAt === null)) return;
  yield* Match.value(outcome).pipe(
    Match.discriminatorsExhaustive("state")({
      waiting: () => change(clearance.id, { state: "waiting", reference: null, dueAt: nextLook(clearance, now) }),
      sent: ({ reference }) => change(clearance.id, { state: "sent", reference, dueAt: nextLook(clearance, now) }),
      accepted: ({ mark, registered, state }) => settle(clearance, { state, registered, mark: mark ?? clearance.mark }),
      refused: ({ detail, state }) => settle(clearance, { state, detail }),
    }),
  );
});

/** Notes what was said of some documents. Of whichever nothing was said, it is not known that it came there. */
const noteAll = (told: ReadonlyArray<Clearance>, outcomes: ReadonlyArray<Outcome>, restsUntil: DateTime.Utc | null) =>
  operation(
    Effect.gen(function* () {
      yield* Effect.forEach(told, (one, at) => note(one, outcomes[at] ?? { state: "waiting" }), { discard: true });
      if (restsUntil !== null) {
        const ids = Array.map(told, Struct.get("id"));
        yield* Writer.use((writer) => writer.update(clearances).set({ restsUntil }).where(inArray(clearances.id, ids)));
      }
    }),
  );

/** The documents that were written and have not come to the system, unless it wants to rest. */
const ready = Effect.fnUntraced(function* ({ name, nature }: Opened["system"]) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const [resting] = yield* read
    .select({ until: max(clearances.restsUntil) })
    .from(clearances)
    .where(and(eq(clearances.system, name), gte(clearances.restsUntil, now)));
  if (resting !== undefined && resting.until !== null) return [];
  return yield* read.query.clearances.findMany({
    where: { system: name, state: "waiting", writtenAt: { isNotNull: true } },
    orderBy: { writtenAt: "asc", id: "asc" },
    limit: nature.most,
  });
});

const send = Effect.fnUntraced(function* (
  opened: Opened,
): Effect.fn.Return<void, ModuleError | NotFound | Refused, Working> {
  const { nature } = opened.system;
  const told = yield* inquiry(ready(opened.system));
  const records = Array.getSomes(Array.map(told, recordOf));
  if (!Array.isReadonlyArrayNonEmpty(told) || !Array.isReadonlyArrayNonEmpty(records)) return;
  const { concern, numbers } = yield* about(told);
  const { outcomes, rest } = yield* opened
    .submit(records)
    .pipe(Modules.logged(opened.system.name, "submit", numbers, concern));
  const { now } = yield* inquiry(Office);
  yield* noteAll(told, outcomes, rest === null ? null : DateTime.addDuration(now, rest));
  const isStuck = Array.every(told, (_, at) => (outcomes[at]?.state ?? "waiting") === "waiting");
  if (told.length === nature.most && rest === null && !isStuck) yield* send(opened);
});

/** The documents about which it is time to ask. */
const lookedFor = Effect.fnUntraced(function* (name: ModuleName) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  return yield* read.query.clearances.findMany({
    where: { system: name, state: "sent", dueAt: { lte: now } },
    orderBy: { id: "asc" },
  });
});

const ask = Effect.fnUntraced(function* (opened: Opened) {
  const { name, nature } = opened.system;
  yield* Effect.forEach(
    Array.chunksOf(yield* inquiry(lookedFor(name)), nature.most),
    Effect.fnUntraced(function* (told) {
      const records = Array.getSomes(Array.map(told, sentOf));
      if (!Array.isReadonlyArrayNonEmpty(records)) return;
      const { concern, numbers } = yield* about(told);
      const outcomes = yield* opened.progress(records).pipe(Modules.logged(name, "progress", numbers, concern));
      // One of which nothing is said is asked for again. It has come there once.
      yield* noteAll(
        told,
        Array.map(records, ({ reference }, at) => outcomes[at] ?? { state: "sent", reference }),
        null,
      );
    }),
    { discard: true },
  );
});

/** Does all that waits for a system. */
export const work = Effect.fn("Clearing.work")(function* (name: ModuleName) {
  const system = yield* Effect.fromOption(
    yield* Modules.invoiceSystemNamed(name),
    () => new Refused({ rule: "module_unavailable" }),
  );
  const opened: Opened = { ...(yield* Modules.chosen("invoiceSystem", name)), system };
  const unwritten = yield* Database.use(({ read }) =>
    read
      .select({ id: clearances.id, invoiceId: clearances.invoiceId })
      .from(clearances)
      .where(
        and(
          eq(clearances.system, name),
          eq(clearances.state, "waiting"),
          isNull(clearances.content),
          isNotNull(clearances.dueAt),
        ),
      )
      .orderBy(asc(clearances.id)),
  ).pipe(inquiry);
  yield* Effect.forEach(unwritten, (one) => operation(write(opened, one)), { discard: true });
  yield* send(opened);
  yield* ask(opened);
});
type Working = Effect.Services<ReturnType<typeof noteAll>>;

/** Has everything of a system wait for some hours, after nothing came of it for as long. */
export const giveUp = Effect.fn("Clearing.giveUp")(function* (system: ModuleName) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer
    .update(clearances)
    .set({ dueAt: DateTime.addDuration(now, longestPause) })
    .where(and(eq(clearances.system, system), lte(clearances.dueAt, now)));
});

/** Orders the work for each system that something is due for. */
export const orderDue = operation(
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { now } = yield* Office;
    const due = yield* read
      .selectDistinct({ system: clearances.system })
      .from(clearances)
      .where(lte(clearances.dueAt, now));
    yield* Effect.forEach(due, ({ system }) => clear(system), { discard: true });
  }),
).pipe(Effect.withSpan("Clearing.orderDue"));

const find = (id: ClearanceId) => Database.use(({ read }) => asked(read.query.clearances.findFirst({ where: { id } })));

/** A document, by what staff know it, and what the system has said of it. */
export const summaryOf = (id: ClearanceId) => find(id);

/** Whether nothing was noted of a document after this. */
const isLast = (all: ReadonlyArray<Clearance>, { correctionId, id }: Clearance) =>
  Option.exists(Clearances.standingOf(all, correctionId), (last) => last.id === id);

/** Whether it was refused only as its invoice was, so that it goes with that. */
const isBehind = ({ detail, state }: Clearance) => state === "refused" && detail === null;

/** Whether staff can have the system told again of a document, or settle it by hand. */
const canBeSettled = (all: ReadonlyArray<Clearance>, clearance: Clearance) =>
  clearance.state !== "accepted" && isLast(all, clearance) && !isBehind(clearance);

const unsettled = Effect.fnUntraced(function* (id: ClearanceId) {
  const { invoiceId } = yield* find(id);
  const all = yield* Clearances.locked(invoiceId);
  const clearance = yield* Effect.fromOption(
    Array.findFirst(all, (one) => one.id === id),
    () => new NotFound(),
  );
  return canBeSettled(all, clearance)
    ? { clearance, all }
    : yield* new Refused({ rule: isBehind(clearance) ? "document_awaits_invoice" : "document_cleared" });
});

/** The notes for an invoice that could not be told without it. */
const behind = ({ correctionId }: Clearance, all: ReadonlyArray<Clearance>) =>
  correctionId === null ? Array.filter(all, (one) => isBehind(one) && isLast(all, one)) : [];

/** Notes some documents anew, as they are to be told once more. The first ones do not wait for others. */
const renew = Effect.fnUntraced(function* (
  renewed: Array.NonEmptyReadonlyArray<Clearance>,
  dueAtOf: (clearance: Clearance) => DateTime.Utc | null,
) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const { now } = yield* Office;
  const { customer } = yield* asked(
    read.query.invoices.findFirst({
      where: { id: renewed[0].invoiceId },
      columns: {},
      with: { customer: { columns: { receiving: true } } },
    }),
  );
  yield* writer.insert(clearances).values(
    Array.map(renewed, (one) => ({
      ...Struct.pick(one, ["correctionId", "invoiceId", "isHeld", "system"]),
      // Where the buyer receives stands on no document, and is a frequent reason to refuse one.
      document: { ...one.document, buyer: { ...one.document.buyer, receivesAt: customer.receiving.systemAddress } },
      orderedAt: now,
      dueAt: dueAtOf(one),
    })),
  );
});

/**
 * Tells the system once more of a document that it has refused, with a file written anew from the settings of now, and of
 * the notes that could not be told without it. One that waits is told now, or asked for.
 */
export const again = Effect.fn("Clearing.again")(function* (id: ClearanceId) {
  const { now } = yield* Office;
  const { all, clearance } = yield* unsettled(id);
  if (clearance.state === "refused") {
    yield* renew([clearance, ...behind(clearance, all)], (one) => (one.id === id ? now : null));
  } else {
    if (clearance.dueAt === null) return yield* new Refused({ rule: "document_awaits_invoice" });
    yield* change(id, { dueAt: now });
  }
  return yield* clear(clearance.system);
});

/** Notes that somebody has told the system of a document by another way, and under what number it knows it. */
export const elsewhere = Effect.fn("Clearing.elsewhere")(function* (id: ClearanceId, { registered }: ClearedElsewhere) {
  const { all, clearance } = yield* unsettled(id);
  const waiting = behind(clearance, all);
  if (Array.isReadonlyArrayNonEmpty(waiting)) yield* renew(waiting, () => null);
  yield* settle(clearance, { state: "accepted", registered, detail: null, mark: clearance.mark });
});

/** What the systems were told of the documents of an invoice, for staff. */
export const viewOf = Effect.fn("Clearing.viewOf")(function* (invoiceId: InvoiceId) {
  const { read } = yield* Database;
  const found = yield* read.query.clearances.findMany({
    where: { invoiceId },
    with: { mails: { columns: { id: true } } },
    orderBy: { id: "asc" },
  });
  return Array.map(found, ({ mails, ...one }): ClearanceView => ({
    ...Struct.pick(one, ["id", "system", "state", "isHeld", "until", "registered", "detail", "orderedAt", "settledAt"]),
    ...Struct.pick(one.document, ["kind", "number"]),
    hasFile: Predicate.isNotNull(one.content),
    mails: mails.length,
    isUnsettled: canBeSettled(found, one),
  }));
});

/** What a system has got, for those who may see invoices. */
export const submittedTo = Effect.fn("Clearing.submittedTo")(function* (system: ModuleName) {
  const { permissions } = yield* self;
  if (!grants(permissions, "billing")) return null;
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const isIts = eq(clearances.system, system);
  const settledOn = dayIn(clearances.settledAt, DateTime.zoneToString(settings.timeZone));
  const latest = yield* read.query.clearances.findMany({
    where: { system, settledAt: { isNotNull: true } },
    with: { invoice: { columns: {}, with: { customer: ofName } } },
    orderBy: { settledAt: "desc", id: "desc" },
    limit: mostSubmitted,
  });
  return {
    waiting: yield* read.$count(clearances, and(isIts, isNull(clearances.settledAt))),
    failed: yield* read.$count(clearances, and(isIts, Clearances.isRefused)),
    entered: yield* read.$count(
      clearances,
      and(isIts, eq(clearances.state, "accepted"), sql`${settledOn} >= ${startOfMonth(today)}::date`),
    ),
    latest: Array.flatMap(latest, ({ document, invoice, invoiceId, settledAt, state }) =>
      settledAt === null
        ? []
        : [
            {
              invoiceId,
              settledAt,
              ...Struct.pick(document, ["kind", "number"]),
              customer: invoice.customer,
              state: state === "accepted" ? ("entered" as const) : ("failed" as const),
              address: null,
              payment: null,
            },
          ],
    ),
  } satisfies SubmittedDocuments;
});
