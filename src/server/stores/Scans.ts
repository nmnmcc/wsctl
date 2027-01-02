/**
 * What happens to a file between the moment it is sent and the one in which others can load it: a scanner looks at it, if
 * whoever runs wsctl has named one. That takes a moment as a rule. If the scanner is away, or takes longer than anybody
 * waits for a page, the file is there but closed, and wsctl looks again by itself. One in which something was found stays
 * closed until staff open it, who are told of it. So does one that is larger than the scanner takes.
 *
 * So it is with what people hand to each other. What pages show at once, such as a logo or the picture of a colleague, is
 * refused unless it has passed: whoever sends it is there and can send another, and no page ever lacks one.
 */
import { and, eq, isNotNull, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { Array, Data, Effect, Option, Schema, Stream, Struct } from "effect";

import { Refused } from "#domain/Errors";
import type { RecordId } from "#domain/Matter";
import { type InParts, oneMore, pageOf } from "#domain/Page";
import { type FileKind, Held, Scan } from "#domain/StoredFile";
import { ClosedFile, type FilePlace, type ScannerState } from "#domain/Stores";

import { Actor, system } from "../Actor.ts";
import { Database, Writer } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import { mailStaff } from "../Jobs.ts";
import { type ModuleError, refusalOf, unreachable } from "../modules/ModuleError.ts";
import { Scanner, type Scanning } from "../modules/Scanner.ts";
import { asked, audit, operation } from "../Operation.ts";
import * as Outages from "../Outages.ts";
import * as Stores from "./Stores.ts";

const { attachments, campaignFiles, cannedFiles, customerFiles, downloadVersions, expenseFiles, isClosed } = tables;
const {
  mailTemplates,
  projectFiles,
  quoteFiles,
  quoteMessages,
  sendingFiles,
  supplierFiles,
  templateFiles,
  ticketReplies,
} = tables;

/** What a file belongs to, as JSON. */
const placed = (tag: Exclude<FilePlace["_tag"], "Template">, id: SQLWrapper) =>
  sql`jsonb_build_object('_tag', ${tag}::text, 'id', ${id})`;

/** Whose files can be closed, and what each of them belongs to. */
const places = [
  { table: cannedFiles, kind: "attachments", place: placed("CannedReply", cannedFiles.cannedReplyId) },
  {
    table: attachments,
    kind: "attachments",
    place: sql`(select ${placed("Ticket", ticketReplies.ticketId)} from ${ticketReplies}
      where ${ticketReplies.id} = ${attachments.replyId})`,
  },
  { table: sendingFiles, kind: "attachments", place: placed("Ticket", sendingFiles.ticketId) },
  { table: projectFiles, kind: "attachments", place: placed("Project", projectFiles.projectId) },
  {
    table: quoteFiles,
    kind: "attachments",
    place: sql`(select ${placed("Quote", quoteMessages.quoteId)} from ${quoteMessages}
      where ${quoteMessages.id} = ${quoteFiles.messageId})`,
  },
  { table: customerFiles, kind: "accounts", place: placed("Customer", customerFiles.customerId) },
  {
    table: templateFiles,
    kind: "mails",
    place: sql`(select jsonb_build_object('_tag', 'Template', 'id', ${mailTemplates.id}, 'message', ${mailTemplates.message})
      from ${mailTemplates} where ${mailTemplates.id} = ${templateFiles.templateId})`,
  },
  { table: campaignFiles, kind: "mails", place: placed("Campaign", campaignFiles.campaignId) },
  { table: downloadVersions, kind: "downloads", place: placed("Download", downloadVersions.downloadId) },
  { table: supplierFiles, kind: "suppliers", place: placed("SupplierInvoice", supplierFiles.invoiceId) },
  { table: expenseFiles, kind: "suppliers", place: placed("Expense", expenseFiles.expenseId) },
] as const satisfies ReadonlyArray<{ readonly table: unknown; readonly kind: FileKind; readonly place: SQL }>;

/** The tables that say of their files whether they are closed. */
export const scanned = Array.map(places, ({ table }) => table);
type Scanned = (typeof scanned)[number];

const isHeld = Schema.is(Held);
const passed = Scan.cases.Passed.make({});
const waiting = Scan.cases.Waiting.make({});

const name = "The scanner of files";

/** For so long whoever sends a file waits for what the scanner says of it. */
const patience = "10 seconds";

/** The store did not give the file away, so that the scanner is not to blame. */
class Unread extends Data.TaggedError("Unread")<{ readonly detail: string }> {}

const read = (file: Stores.Kept) =>
  Stream.unwrap(Effect.map(Stores.placeOf(file.storeId), (place) => place.read(file.storedAs))).pipe(
    Stream.mapError(({ detail }) => new Unread({ detail })),
  );

const away = ({ detail }: ModuleError) => Outages.began(name, `Files wait until it looks at them: ${detail}`);

/** What a scanner says of a file, as far as it says something. What fails is written into the log, and tried again. */
const looked = (scanner: Scanning, file: Stores.Kept) =>
  scanner.scan(read(file)).pipe(
    Effect.tap(Outages.ended(name)),
    Effect.catchTags({
      ModuleError: (error) => Effect.as(away(error), waiting),
      Unread: ({ detail }) =>
        Effect.as(
          Effect.logWarning("A file could not be read for the scanner", { name: file.storedAs, detail }),
          waiting,
        ),
    }),
  );

/** Looks at a file that has just been written, for as long as anybody waits for that. */
export const first = Effect.fn("Scans.first")(function* (file: Stores.Kept) {
  const scanner = yield* Scanner;
  if (scanner === null) return passed;
  return yield* Effect.timeoutOrElse(looked(scanner, file), {
    duration: patience,
    orElse: () => Effect.succeed(waiting),
  });
});

/** What is to be shown at once, without what the scanner says of it. */
export const passing = <File extends { readonly scan: Scan }>({ scan, ...file }: File) =>
  Scan.match(scan, {
    Passed: () => Effect.succeed(file),
    Waiting: () => Effect.fail(new Refused({ rule: "file_unscanned" })),
    Found: ({ what }) => Effect.fail(new Refused({ rule: "file_held", ...(what === null ? {} : { detail: what }) })),
    TooLarge: () => Effect.fail(new Refused({ rule: "file_held" })),
  });

const isStill = (scan: SQLWrapper, tag: Scan["_tag"]) => sql`${scan} ->> '_tag' = ${tag}`;

/** Writes down what holds for a file from now on, in whichever record it is by then, and answers what it is called. */
const settle = Effect.fnUntraced(function* (storedAs: string, scan: Scan, isMeant: (scan: SQLWrapper) => SQL) {
  const writer = yield* Writer;
  const rows = yield* Effect.forEach(scanned, (table: Scanned) =>
    writer
      .update(table)
      .set({ scan })
      .where(and(eq(table.storedAs, storedAs), isMeant(table.scan)))
      .returning({ name: table.name }),
  );
  return Option.flatMapNullishOr(Array.head(Array.flatten(rows)), Struct.get("name"));
});

/** Says in the log and to staff which files nobody can load for good, and why, once there is a record of them. */
export const tell = Effect.fnUntraced(function* (files: ReadonlyArray<{ readonly name: string; readonly scan: Scan }>) {
  const held = Array.flatMap(files, ({ name: file, scan }) => (isHeld(scan) ? [{ name: file, scan }] : []));
  if (!Array.isReadonlyArrayNonEmpty(held)) return;
  yield* Effect.forEach(held, (one) => audit({ _tag: "FileHeld", ...one }), { discard: true });
  yield* mailStaff({ _tag: "StaffFilesHeld", files: held });
});

/** So many are looked at in a round. */
const most = 20;

/** Looks at the files that wait for it. Without a scanner nothing holds them up any more. */
export const run = Effect.gen(function* () {
  const { read: reading } = yield* Database;
  const rows = yield* Effect.forEach(scanned, (table: Scanned) =>
    reading
      .select({ storedAs: table.storedAs, storeId: table.storeId })
      .from(table)
      .where(and(isNotNull(table.storedAs), isClosed(table.scan), isStill(table.scan, "Waiting")))
      // One that always fails does not stand in the way of the others.
      .orderBy(sql`random()`)
      .limit(most)
      .pipe(Effect.orDie),
  );
  const scanner = yield* Scanner;
  yield* Effect.forEach(
    Array.flatten(rows),
    Effect.fnUntraced(function* ({ storedAs, storeId }) {
      if (storedAs === null) return;
      const scan = scanner === null ? passed : yield* looked(scanner, { storedAs, storeId });
      if (scan._tag === "Waiting") return;
      yield* operation(
        Effect.gen(function* () {
          const called = yield* settle(storedAs, scan, (state) => isStill(state, "Waiting"));
          if (Option.isSome(called)) yield* tell([{ name: called.value, scan }]);
        }),
      );
    }),
    { discard: true },
  );
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("Scans.run"));

const everyClosed = sql.join(
  Array.map(
    places,
    ({ kind, place, table }) => sql`
      select ${table.id} as id, ${table.storedAs} as "storedAs", ${table.name} as name, ${table.size}::float8 as size,
        ${kind}::text as kind, ${table.scan} as scan, ${place} as place
      from ${table} where ${isClosed(table.scan)}`,
  ),
  sql` union all `,
);
const decodeClosed = Schema.decodeUnknownEffect(Schema.Array(ClosedFile));

/**
 * A part of the files that nobody can load, and what each belongs to, the latest first. What goes along with many answers
 * is there once, for the canned reply that it came with.
 */
export const closed = Effect.fn("Scans.closed")(function* ({ before, limit }: InParts<RecordId>) {
  const { stream } = yield* Database;
  const rows = yield* Stream.runCollect(
    stream(sql`
      select * from (select distinct on ("storedAs") * from (${everyClosed}) as named order by "storedAs", id) as closed
      ${before === undefined ? sql`` : sql`where id < ${before}`}
      order by id desc limit ${oneMore({ limit })}`),
  );
  return pageOf(yield* Effect.orDie(decodeClosed(rows)), { limit });
});

/** Looks once more at a file that is closed, as after the scanner has learnt something or takes larger files. */
export const again = Effect.fn("Scans.again")(function* (storedAs: string) {
  const { read: reading } = yield* Database;
  const rows = yield* Effect.forEach(scanned, (table: Scanned) =>
    reading
      .select({ storeId: table.storeId })
      .from(table)
      .where(and(eq(table.storedAs, storedAs), isClosed(table.scan)))
      .pipe(Effect.orDie),
  );
  const { storeId } = yield* asked(Effect.succeed(Array.flatten(rows)[0]));
  const scanner = yield* Scanner;
  const scan =
    scanner === null
      ? passed
      : yield* scanner.scan(read({ storedAs, storeId })).pipe(
          Effect.catchTags({
            ModuleError: (error) => Effect.fail(refusalOf(error)),
            Unread: ({ detail }) => Effect.fail(new Refused({ rule: "file_not_read", detail })),
          }),
        );
  yield* operation(asked(Effect.map(settle(storedAs, scan, isClosed), Option.getOrUndefined)));
  return scan;
});

/** Lets a file through, whatever the scanner says of it. */
export const release = Effect.fn("Scans.release")(function* (storedAs: string) {
  const called = yield* asked(Effect.map(settle(storedAs, passed, isClosed), Option.getOrUndefined));
  return yield* audit({ _tag: "FileReleased", name: called });
});

/** For so long whoever looks at a page waits for the scanner. */
const glance = "3 seconds";

/** Whether there is a scanner, and whether it answers. */
export const state: Effect.Effect<ScannerState, never, Scanner> = Effect.gen(function* () {
  const scanner = yield* Scanner;
  if (scanner === null) return { _tag: "None" } as const;
  return yield* scanner.about.pipe(
    Effect.timeoutOrElse({ duration: glance, orElse: () => unreachable("no answer") }),
    Effect.match({
      onFailure: ({ detail }): ScannerState => ({ _tag: "Silent", detail }),
      onSuccess: (about): ScannerState => ({ _tag: "Answering", about }),
    }),
  );
}).pipe(Effect.withSpan("Scans.state"));
