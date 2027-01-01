/**
 * Takes in what suppliers send to the operator as e-invoices. Every access point and national system that hands such
 * documents out is asked again and again for what has arrived. What is new there is noted, and taken in by a job of its own,
 * so that one that cannot be read keeps no other from it. The files are kept as they came. If the operator wants it so, they
 * are sent on by mail, once the scanner has looked at them.
 */
import { and, eq, exists, ilike, inArray, isNotNull, isNull, not, or, sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, pipe, Predicate, String, Struct } from "effect";

import type { ArrivalId, SupplierFileId, SupplierInvoiceId } from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import { oneMore, pageOf } from "#domain/Page";
import type { InboxView, SupplierInvoiceFilter, SupplierInvoiceView } from "#domain/SupplierInvoices";
import type { Email } from "#domain/Text";

import { sending, type StoredFile, withFiles } from "./Attachments.ts";
import { Database, Writer } from "./database/Database.ts";
import { arrivals, inboxes, supplierFiles, supplierInvoices } from "./database/schema/index.ts";
import { after, containing } from "./database/Search.ts";
import { lookIntoInbox, mail, takeIn as orderTaking } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import type { Received } from "./modules/Inbox.ts";
import { refused } from "./modules/ModuleError.ts";
import { asked, audit, first, inquiry, known, Office, operation } from "./Operation.ts";

/** How long an inbox rests after wsctl has looked into it, and after that was given up, which staff hear of each time. */
const pause = Duration.hours(1);
const rest = Duration.days(1);
/** So much of what was there before is looked through again, as a document can take days until it is there. */
const overlap = Duration.days(7);
/** What is older when wsctl looks for the first time was taken in by somebody else. */
const beginning = Duration.days(30);

/** Orders a look into each inbox whose time has come, or into which wsctl has never looked. */
export const orderDue = operation(
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { now } = yield* Office;
    const resting = yield* read.query.inboxes.findMany({
      where: { dueAt: { gt: now } },
      columns: { source: true },
    });
    const due = Array.difference(yield* Modules.receiving, Array.map(resting, Struct.get("source")));
    yield* Effect.forEach(due, lookIntoInbox, { discard: true });
  }),
).pipe(Effect.withSpan("Receiving.orderDue"));

const schedule = (source: ModuleName, times: Pick<typeof inboxes.$inferInsert, "dueAt" | "lookedAt">) =>
  Writer.use((writer) =>
    writer
      .insert(inboxes)
      .values({ source, ...times })
      .onConflictDoUpdate({ target: inboxes.source, set: times }),
  );

/** Notes what is in an inbox and was not seen there before, and orders that it is taken in. */
const note = Effect.fnUntraced(function* (
  source: ModuleName,
  lookedAt: DateTime.Utc,
  references: ReadonlyArray<string>,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  if (Array.isReadonlyArrayNonEmpty(references)) {
    const fresh = yield* writer
      .insert(arrivals)
      .values(Array.map(Array.dedupe(references), (reference) => ({ source, reference, seenAt: now })))
      .onConflictDoNothing()
      .returning({ id: arrivals.id });
    yield* Effect.forEach(fresh, ({ id }) => orderTaking(id), { discard: true });
  }
  yield* schedule(source, { lookedAt, dueAt: DateTime.addDuration(now, pause) });
}, operation);

/** Looks into an inbox for what has arrived since the last time. */
export const look = Effect.fn("Receiving.look")(function* (source: ModuleName) {
  const { read } = yield* Database;
  const now = yield* DateTime.now;
  const inbox = yield* Modules.inboxOf(source);
  if (inbox === null) {
    // It may hand something out after an update of its plugin.
    return yield* operation(schedule(source, { dueAt: DateTime.addDuration(now, rest) }));
  }
  const before = yield* inquiry(read.query.inboxes.findFirst({ where: { source }, columns: { lookedAt: true } }));
  const lookedAt = before?.lookedAt ?? null;
  const since =
    lookedAt === null ? DateTime.subtractDuration(now, beginning) : DateTime.subtractDuration(lookedAt, overlap);
  const references = yield* inbox
    .arrived(since)
    .pipe(Modules.logged(source, "arrived", DateTime.formatIso(since), Modules.nothing));
  return yield* note(source, now, references);
});

/** Has an inbox rest for a day, after nothing came of looking into it for as long. */
export const giveUp = Effect.fn("Receiving.giveUp")(function* (source: ModuleName) {
  const { now } = yield* Office;
  yield* schedule(source, { dueAt: DateTime.addDuration(now, rest) });
});

const arrivalOf = (id: ArrivalId) =>
  Database.use(({ read }) =>
    asked(read.query.arrivals.findFirst({ where: { id }, with: { invoice: { columns: { id: true } } } })),
  );

/** The document that a job is about, by its name where it came from. */
export const nameOf = (id: ArrivalId) => Effect.map(arrivalOf(id), Struct.get("reference"));

/** What a supplier has written, on one line. */
const line = (text: string) =>
  pipe(text, String.replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}\s]+/gu, " "), String.trim, String.slice(0, 200));

const enter = Effect.fnUntraced(function* (
  { id: arrivalId, source }: typeof arrivals.$inferSelect,
  { number: given, supplier: { name, taxId }, ...received }: Omit<Received, "files">,
  files: ReadonlyArray<StoredFile>,
) {
  const number = line(given);
  const supplier = line(name);
  const writer = yield* Writer;
  const { settings } = yield* Office;
  const { id: invoiceId } = yield* known(
    first(
      writer
        .insert(supplierInvoices)
        .values({
          ...received,
          arrivalId,
          number,
          supplier,
          supplierTaxId: taxId === null ? null : line(taxId),
          forwardedTo: settings.supplierInvoicesTo,
        })
        .returning({ id: supplierInvoices.id }),
    ),
  );
  yield* writer.insert(supplierFiles).values(Array.map(files, (file) => ({ ...file, invoiceId })));
  yield* audit({
    _tag: "SupplierInvoiceReceived",
    supplierInvoiceId: invoiceId,
    supplier,
    number,
    kind: received.kind,
    total: received.total,
    source: yield* Modules.nameOf(source),
  });
});

/** Takes in one document, unless that was done before. */
export const takeIn = Effect.fn("Receiving.takeIn")(function* (id: ArrivalId) {
  const { invoice, ...arrival } = yield* inquiry(arrivalOf(id));
  if (invoice !== null) return;
  const { reference, source } = arrival;
  const inbox = yield* Modules.inboxOf(source).pipe(
    Effect.filterOrElse(Predicate.isNotNull, () => refused("It does not hand out any more what suppliers have sent.")),
  );
  const { files, ...received } = yield* inbox
    .fetched(reference)
    .pipe(Modules.logged(source, "fetched", reference, Modules.nothing));
  yield* withFiles(files, (stored) => enter(arrival, received, stored), "suppliers", "suppliers");
  yield* forwardDue;
});

/** Sends on what is to be sent on and has no file at which the scanner has not looked. */
const forwardReady = Effect.gen(function* () {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const waiting = writer
    .select({ one: sql`1` })
    .from(supplierFiles)
    .where(and(eq(supplierFiles.invoiceId, supplierInvoices.id), sql`${supplierFiles.scan} ->> '_tag' = 'Waiting'`));
  const ready = yield* writer
    .update(supplierInvoices)
    .set({ forwardedAt: now })
    .where(and(isNotNull(supplierInvoices.forwardedTo), isNull(supplierInvoices.forwardedAt), not(exists(waiting))))
    .returning({ id: supplierInvoices.id, to: supplierInvoices.forwardedTo });
  yield* Effect.forEach(
    ready,
    ({ id: supplierInvoiceId, to }) =>
      mail(
        { _tag: "Addresses", customerId: null, to: Array.fromNullishOr(to) },
        { _tag: "StaffSupplierInvoice", supplierInvoiceId },
      ),
    { discard: true },
  );
});

/** Sends on what could not be before, as its files had not been looked at. */
export const forwardDue = operation(forwardReady).pipe(Effect.withSpan("Receiving.forwardDue"));

/** Sends an invoice on to an address, also one that was sent on before. */
export const forward = Effect.fn("Receiving.forward")(function* (id: SupplierInvoiceId, to: Email) {
  const writer = yield* Writer;
  const { kind, number, supplier } = yield* asked(
    first(
      writer
        .update(supplierInvoices)
        .set({ forwardedTo: to, forwardedAt: null })
        .where(eq(supplierInvoices.id, id))
        .returning(Struct.pick(supplierInvoices, ["kind", "number", "supplier"])),
    ),
  );
  yield* audit({ _tag: "SupplierInvoiceForwarded", supplierInvoiceId: id, supplier, number, kind, to });
  yield* forwardReady;
});

/** What suppliers have sent, the latest first. */
export const list = Effect.fn("Receiving.list")(function* ({ before, id, search, ...asking }: SupplierInvoiceFilter) {
  const { read } = yield* Database;
  const like = search === undefined || search === "" ? undefined : containing(search);
  const found = yield* read.query.supplierInvoices.findMany({
    where: {
      id: after(before),
      RAW: (table) =>
        and(
          id === undefined ? undefined : eq(table.id, id),
          like === undefined
            ? undefined
            : or(ilike(table.number, like), ilike(table.supplier, like), ilike(table.supplierTaxId, like)),
        ) ?? sql`true`,
    },
    columns: { arrivalId: false },
    with: {
      arrival: { columns: { source: true } },
      files: { columns: { id: true, name: true, size: true, scan: true }, orderBy: { id: "asc" } },
      expense: { columns: { id: true } },
    },
    orderBy: { id: "desc" },
    limit: oneMore(asking),
  });
  return pageOf(
    Array.map(found, ({ arrival, expense, supplier: name, supplierTaxId: taxId, ...invoice }): SupplierInvoiceView => ({
      ...invoice,
      ...arrival,
      supplier: { name, taxId },
      expenseId: expense?.id ?? null,
    })),
    asking,
  );
});

/** Where wsctl looks for them now, as far as it has got an answer there. */
export const inboxesNow = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read
    .select({ name: inboxes.source, lookedAt: inboxes.lookedAt })
    .from(inboxes)
    .where(inArray(inboxes.source, [...(yield* Modules.receiving)]))
    .orderBy(inboxes.source);
  return Array.flatMap(found, ({ lookedAt, name }): ReadonlyArray<InboxView> =>
    lookedAt === null ? [] : [{ name, lookedAt }],
  );
}).pipe(Effect.withSpan("Receiving.inboxesNow"));

/** A file of one of them. */
export const download = Effect.fn("Receiving.download")(function* (id: SupplierFileId) {
  const { read } = yield* Database;
  return yield* sending(yield* asked(read.query.supplierFiles.findFirst({ where: { id } })));
});
