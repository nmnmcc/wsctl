/** The versions of the files that customers can have: which there are, and whether they can be downloaded. */
import { and, desc, eq, gt, isNotNull, isNull, lt, not, or, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { Array, DateTime, Effect, Predicate, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import {
  type DownloadProblem,
  type NewVersion,
  type VersionInput,
  type VersionRecord,
  withdrawnFor,
} from "#domain/Downloads";
import { NotFound } from "#domain/Errors";
import type { DownloadId, DownloadVersionId } from "#domain/Ids";
import { type InParts, oneMore, pageOf } from "#domain/Page";
import type { Translated } from "#domain/Translated";

import { sending, type StoredFile } from "./Attachments.ts";
import { Database, Writer } from "./database/Database.ts";
import { isAfter } from "./database/Paging.ts";
import * as tables from "./database/schema/index.ts";
import { searchableOf } from "./database/Words.ts";
import { refuse } from "./Ledger.ts";
import { Links } from "./modules/Links.ts";
import { asked, audit, first, inquiry, known, Office, officeWording } from "./Operation.ts";
import * as Stores from "./stores/Stores.ts";

const { downloads, downloadVersions: versions, isClosed } = tables;

type Row = typeof versions.$inferSelect;

/** Whether one is offered. That nobody can load it is another thing, which is told to staff alone. */
export const isOffered = isNull(versions.keptUntil);
/** Whether customers can have one, as far as it depends on the version. */
export const isThere = and(isOffered, or(isNull(versions.scan), not(isClosed(versions.scan))));

/** Which of several is the latest. */
export const latestFirst = [desc(versions.publishedOn), desc(versions.id)] as const;
/** The same for the queries about records. */
export const inOrder = { publishedOn: "desc", id: "desc" } as const;

/** Whether one comes after another in the list. */
export const isBehind = (row: Pick<typeof versions, "id" | "publishedOn">, before: DownloadVersionId) =>
  isAfter({ id: row.id, at: row.publishedOn }, { table: versions, id: versions.id, at: versions.publishedOn }, before);

export const fileOf = ({ name, scan, size: bytes }: Pick<Row, "name" | "scan" | "size">) =>
  Predicate.isNull(name) || Predicate.isNull(bytes) || Predicate.isNull(scan) ? null : { name, size: bytes, scan };

export const recordOf = ({ checkedAt, problem, ...row }: Omit<Row, "storedAs">): VersionRecord => ({
  ...Struct.pick(row, [
    "id",
    "number",
    "publishedOn",
    "notes",
    "url",
    "isAnnounced",
    "mailed",
    "downloads",
    "keptUntil",
  ]),
  file: fileOf(row),
  checked: Predicate.isNull(checkedAt) ? null : { at: checkedAt, problem },
});

/** Takes a file for oneself until the end of the operation, so that its versions change one after the other. */
const locked = (id: DownloadId) =>
  Writer.use((writer) =>
    asked(
      first(
        writer
          .select(Struct.pick(downloads, ["title", "body"]))
          .from(downloads)
          .where(eq(downloads.id, id))
          .for("update"),
      ),
    ),
  );

/** By which words a file is found: those that say what it is, and what the versions are called that are offered. */
export const indexed = Effect.fnUntraced(function* (
  id: DownloadId,
  { body, title }: { readonly title: Translated; readonly body: Translated },
) {
  const writer = yield* Writer;
  const offered = yield* writer
    .select(Struct.pick(versions, ["name", "number", "url"]))
    .from(versions)
    .where(and(eq(versions.downloadId, id), isOffered))
    .orderBy(...latestFirst);
  const tags = Array.flatMap(offered, ({ name, number, url }) =>
    Array.fromNullishOr(number).concat(name ?? url?.href ?? []),
  );
  yield* writer
    .update(downloads)
    .set({ searchable: searchableOf({ title, body, tags: Array.dedupe(tags) }) })
    .where(eq(downloads.id, id));
});

type Place = Pick<Row, "name" | "scan" | "size" | "storedAs" | "storeId" | "url">;

/** Where a version is: here, if a file came with it, and else at its address. */
const placeOf = Effect.fnUntraced(function* (url: URL | null, file: StoredFile | undefined) {
  if (file !== undefined) return { ...file, url: null } satisfies Place;
  if (Predicate.isNull(url)) return yield* refuse("download_empty");
  return { name: null, size: null, storedAs: null, storeId: null, scan: null, url } satisfies Place;
});

/** What is said of a version. Nothing has come out that is to come. */
const saidOf = Effect.fnUntraced(function* (input: VersionInput) {
  const { today } = yield* Office;
  if (CalendarDate.isAfter(input.publishedOn, today)) return yield* refuse("version_in_future");
  return Struct.pick(input, ["number", "publishedOn", "notes", "isAnnounced"]);
});

const log = Effect.fnUntraced(function* (
  change: "VersionOffered" | "VersionReleased" | "VersionWithdrawn",
  downloadId: DownloadId,
  title: Translated,
  number: string | null,
) {
  const { translate } = yield* officeWording;
  yield* audit({ _tag: change, downloadId, name: translate(title), number });
});

/** Puts a version to a file, of which nobody else changes the versions meanwhile. */
const put = Effect.fnUntraced(function* (
  id: DownloadId,
  input: VersionInput & Pick<NewVersion, "url">,
  file: StoredFile | undefined,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const place = yield* placeOf(input.url, file);
  const said = yield* saidOf(input);
  const version = yield* known(
    first(
      writer
        .insert(versions)
        .values({
          downloadId: id,
          ...said,
          ...place,
          // A file that has just arrived is there. What another server has is not known before wsctl has asked.
          checkedAt: Predicate.isNull(place.storedAs) ? null : now,
        })
        .returning({ id: versions.id }),
    ),
  );
  return version.id;
});

/** The first version of a file that has just been written down. */
export const begin = Effect.fn("DownloadVersions.begin")(function* (
  id: DownloadId,
  input: VersionInput & Pick<NewVersion, "url">,
  file?: StoredFile,
) {
  yield* put(id, input, file);
  yield* indexed(id, yield* locked(id));
});

/** Those that are withdrawn and can be offered again. The others are deleted with the rest of what has no use any more. */
const isKept = Effect.map(Office, ({ now }) => gt(versions.keptUntil, now));

/** Takes what readers can have away from them, but keeps it for some time. */
const retired = Effect.map(Office, ({ now }) => ({ keptUntil: DateTime.add(now, { days: withdrawnFor }) }));

export const add = Effect.fn("DownloadVersions.add")(function* (id: DownloadId, input: NewVersion, file?: StoredFile) {
  const writer = yield* Writer;
  const download = yield* locked(id);
  if (input.isReplacing) {
    const latest = writer
      .select({ id: versions.id })
      .from(versions)
      .where(and(eq(versions.downloadId, id), isOffered))
      .orderBy(...latestFirst)
      .limit(1);
    yield* writer
      .update(versions)
      .set(yield* retired)
      .where(eq(versions.id, sql`(${latest})`));
  }
  const version = yield* put(id, input, file);
  yield* indexed(id, download);
  yield* log("VersionReleased", id, download.title, input.number);
  return version;
});

/** Changes a version of a file, and answers what it is called then. */
const change = Effect.fnUntraced(function* (
  id: DownloadId,
  version: DownloadVersionId,
  values: PgUpdateSetSource<typeof versions>,
  isMeant = isOffered,
) {
  const writer = yield* Writer;
  const download = yield* locked(id);
  const { number } = yield* asked(
    first(
      writer
        .update(versions)
        .set(values)
        .where(and(eq(versions.id, version), eq(versions.downloadId, id), isMeant))
        .returning({ number: versions.number }),
    ),
  );
  yield* indexed(id, download);
  return { ...download, number };
});

export const edit = Effect.fn("DownloadVersions.edit")(function* (
  id: DownloadId,
  version: DownloadVersionId,
  input: VersionInput,
) {
  const { isAnnounced, ...said } = yield* saidOf(input);
  const { title } = yield* change(id, version, {
    ...said,
    // What has gone out stays so.
    isAnnounced: sql`${versions.mailed} is not null or ${isAnnounced}`,
  });
  const { translate } = yield* officeWording;
  yield* audit({ _tag: "RecordSaved", record: "download", name: translate(title) });
});

export const withdraw = Effect.fn("DownloadVersions.withdraw")(function* (id: DownloadId, version: DownloadVersionId) {
  const { number, title } = yield* change(id, version, yield* retired);
  yield* log("VersionWithdrawn", id, title, number);
});

export const offer = Effect.fn("DownloadVersions.offer")(function* (id: DownloadId, version: DownloadVersionId) {
  const { number, title } = yield* change(id, version, { keptUntil: null }, yield* isKept);
  yield* log("VersionOffered", id, title, number);
});

/** The versions of a file for staff, the latest first, with those that customers cannot have any more. */
export const records = Effect.fn("DownloadVersions.records")(function* (
  id: DownloadId,
  { before, limit }: InParts<DownloadVersionId> = {},
) {
  const { read } = yield* Database;
  yield* asked(read.query.downloads.findFirst({ where: { id }, columns: { id: true } }));
  const isStill = or(isOffered, yield* isKept);
  const found = yield* read
    .select()
    .from(versions)
    .where(and(eq(versions.downloadId, id), isStill, before === undefined ? undefined : isBehind(versions, before)))
    .orderBy(...latestFirst)
    .limit(oneMore({ limit }));
  return pageOf(Array.map(found, recordOf), { limit });
});

/** A version that is here, to be sent to staff: the one that they name, or else the latest. */
export const sendingOwn = Effect.fn("DownloadVersions.sendingOwn")(function* (
  id: DownloadId,
  version?: DownloadVersionId,
) {
  const { read } = yield* Database;
  const which = version === undefined ? isOffered : and(eq(versions.id, version), or(isOffered, yield* isKept));
  const {
    name,
    size: bytes,
    storedAs,
    storeId,
    scan,
  } = yield* asked(
    first(
      read
        .select(Struct.pick(versions, ["name", "size", "storedAs", "storeId", "scan"]))
        .from(versions)
        .where(and(eq(versions.downloadId, id), which))
        .orderBy(...latestFirst)
        .limit(1),
    ),
  );
  // What is elsewhere is loaded from there.
  if (Predicate.isNull(name) || Predicate.isNull(bytes) || Predicate.isNull(storedAs) || Predicate.isNull(scan)) {
    return yield* new NotFound();
  }
  return yield* sending({ name, size: bytes, storedAs, storeId, scan });
});

/** Those of which it is time to look whether they can be downloaded. */
const due = Effect.map(Office, ({ now }) =>
  and(isOffered, or(isNull(versions.checkedAt), lt(versions.checkedAt, DateTime.subtract(now, { hours: 12 })))),
);

/** At how many `checkAll` would look. */
export const checkable = Effect.gen(function* () {
  const { read } = yield* Database;
  return yield* read.$count(versions, yield* due);
});

/** Why a version cannot be downloaded, or nothing if it can. */
const problemOf = Effect.fnUntraced(function* ({
  storeId,
  storedAs,
  url,
}: Pick<Place, "storedAs" | "storeId" | "url">) {
  const silent: DownloadProblem = { _tag: "Silent" };
  if (Predicate.isNotNull(url)) {
    const { ask } = yield* Links;
    return yield* Effect.match(ask(url), {
      onFailure: () => silent,
      onSuccess: (status): DownloadProblem | null => (status < 300 ? null : { _tag: "Refused", status }),
    });
  }
  if (Predicate.isNull(storedAs)) return null;
  return yield* Effect.match(Stores.check({ storeId, storedAs }), {
    onFailure: ({ reason }): DownloadProblem => (reason === "Unreachable" ? silent : { _tag: "Missing" }),
    onSuccess: () => null,
  });
});

/** Looks whether each version can be downloaded, wherever it is, and answers at how many it has looked. */
export const checkAll = Effect.gen(function* () {
  const { transaction } = yield* Database;
  const found = yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      return yield* read
        .select(Struct.pick(versions, ["id", "storedAs", "storeId", "url"]))
        .from(versions)
        .where(yield* due);
    }),
  );
  yield* Effect.forEach(
    found,
    ({ id, ...place }) =>
      Effect.gen(function* () {
        const problem = yield* problemOf(place);
        const checkedAt = yield* DateTime.now;
        yield* transaction(
          Writer.use((writer) => writer.update(versions).set({ checkedAt, problem }).where(eq(versions.id, id))),
        );
      }),
    { concurrency: 4, discard: true },
  );
  return found.length;
}).pipe(Effect.withSpan("DownloadVersions.checkAll"));

/** How many of those that are offered cannot be downloaded, or nothing if nobody has looked at any yet. */
export const broken = Effect.gen(function* () {
  const { read } = yield* Database;
  return (yield* read.$count(versions, and(isOffered, isNotNull(versions.checkedAt)))) === 0
    ? null
    : yield* read.$count(versions, and(isOffered, isNotNull(versions.problem)));
});
