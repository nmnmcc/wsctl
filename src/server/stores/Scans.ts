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
import { Array, Data, Effect, Option, Stream, Struct } from "effect";

import { Refused } from "#domain/Errors";
import { type FileKind, Scan } from "#domain/StoredFile";
import type { FilePlace, ScannerState } from "#domain/Stores";

import { Actor, system } from "../Actor.ts";
import { Database, Writer } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import { mailStaff } from "../Jobs.ts";
import { type ModuleError, refusalOf, unreachable } from "../modules/ModuleError.ts";
import { Scanner, type Scanning } from "../modules/Scanner.ts";
import { asked, audit, operation } from "../Operation.ts";
import * as Outages from "../Outages.ts";
import * as Stores from "./Stores.ts";

const { attachments, cannedFiles, customerFiles, downloadVersions, isClosed, mailTemplates, projectFiles } = tables;
const { quoteFiles, quoteMessages, sendingFiles, templateFiles, ticketReplies } = tables;

/** Whose files can be closed. */
export const scanned = [
  cannedFiles,
  attachments,
  sendingFiles,
  projectFiles,
  quoteFiles,
  customerFiles,
  templateFiles,
  downloadVersions,
] as const;
type Scanned = (typeof scanned)[number];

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

/** Says in the log and to staff what was found in files, once there is a record of them. */
export const tell = Effect.fnUntraced(function* (files: ReadonlyArray<{ readonly name: string; readonly scan: Scan }>) {
  const found = Array.flatMap(files, ({ name: file, scan }) =>
    scan._tag === "Found" ? [{ name: file, what: scan.what }] : [],
  );
  if (!Array.isReadonlyArrayNonEmpty(found)) return;
  yield* Effect.forEach(found, (one) => audit({ _tag: "FileHeld", ...one }), { discard: true });
  yield* mailStaff({ _tag: "StaffFilesHeld", files: found });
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

/** So many of them are listed, of each table. */
const mostListed = 100;

/** The files that nobody can load, and what each belongs to. */
export const closed = Effect.gen(function* () {
  const { read: reading } = yield* Database;
  const shown = ["storedAs", "storeId", "name", "size", "scan"] as const;
  type Row<Id> = Pick<typeof attachments.$inferSelect, (typeof shown)[number]> & { readonly id: Id };
  const of = <Id>(rows: ReadonlyArray<Row<Id>>, kind: FileKind, placeOf: (id: Id) => FilePlace) =>
    Array.map(rows, ({ id, ...file }) => ({ ...file, kind, place: placeOf(id) }));

  const inTickets = yield* reading
    .select({ ...Struct.pick(attachments, shown), id: ticketReplies.ticketId })
    .from(attachments)
    .innerJoin(ticketReplies, eq(ticketReplies.id, attachments.replyId))
    .where(isClosed(attachments.scan))
    .limit(mostListed);
  const onTheirWay = yield* reading
    .select({ ...Struct.pick(sendingFiles, shown), id: sendingFiles.ticketId })
    .from(sendingFiles)
    .where(isClosed(sendingFiles.scan))
    .limit(mostListed);
  const inProjects = yield* reading
    .select({ ...Struct.pick(projectFiles, shown), id: projectFiles.projectId })
    .from(projectFiles)
    .where(isClosed(projectFiles.scan))
    .limit(mostListed);
  const inQuotes = yield* reading
    .select({ ...Struct.pick(quoteFiles, shown), id: quoteMessages.quoteId })
    .from(quoteFiles)
    .innerJoin(quoteMessages, eq(quoteMessages.id, quoteFiles.messageId))
    .where(isClosed(quoteFiles.scan))
    .limit(mostListed);
  const withCanned = yield* reading
    .select({ ...Struct.pick(cannedFiles, shown), id: cannedFiles.cannedReplyId })
    .from(cannedFiles)
    .where(isClosed(cannedFiles.scan))
    .limit(mostListed);
  const ofAccounts = yield* reading
    .select({ ...Struct.pick(customerFiles, shown), id: customerFiles.customerId })
    .from(customerFiles)
    .where(isClosed(customerFiles.scan))
    .limit(mostListed);
  const ofTemplates = yield* reading
    .select({ ...Struct.pick(templateFiles, shown), id: Struct.pick(mailTemplates, ["id", "message"]) })
    .from(templateFiles)
    .innerJoin(mailTemplates, eq(mailTemplates.id, templateFiles.templateId))
    .where(isClosed(templateFiles.scan))
    .limit(mostListed);
  const toDownload = yield* reading
    .select({ ...Struct.pick(downloadVersions, shown), id: downloadVersions.downloadId })
    .from(downloadVersions)
    .where(isClosed(downloadVersions.scan))
    .limit(mostListed);

  // What stands elsewhere has no file here, and is not closed.
  const here = Array.flatMap(toDownload, ({ id, name: called, scan, size, storeId, storedAs }) =>
    called === null || size === null || storedAs === null || scan === null
      ? []
      : [{ id, name: called, size, scan, storeId, storedAs }],
  );
  return Array.take(
    [
      ...of([...inTickets, ...onTheirWay], "attachments", (id) => ({ _tag: "Ticket", id })),
      ...of(inProjects, "attachments", (id) => ({ _tag: "Project", id })),
      ...of(inQuotes, "attachments", (id) => ({ _tag: "Quote", id })),
      ...of(withCanned, "attachments", (id) => ({ _tag: "CannedReply", id })),
      ...of(ofAccounts, "accounts", (id) => ({ _tag: "Customer", id })),
      ...of(ofTemplates, "mails", (template) => ({ _tag: "Template", ...template })),
      ...of(here, "downloads", (id) => ({ _tag: "Download", id })),
    ],
    mostListed,
  );
}).pipe(Effect.orDie, Effect.withSpan("Scans.closed"));

/** The same without where they lie, which is nobody's business. */
export const listed = Effect.map(closed, Array.map(Struct.omit(["storeId"])));

/** Looks once more at a file that is closed, as after the scanner has learnt something or takes larger files. */
export const again = Effect.fn("Scans.again")(function* (storedAs: string) {
  const found = Array.findFirst(yield* closed, (file) => file.storedAs === storedAs);
  const file = yield* asked(Effect.succeed(Option.getOrUndefined(found)));
  const scanner = yield* Scanner;
  const scan =
    scanner === null
      ? passed
      : yield* scanner.scan(read(file)).pipe(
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
