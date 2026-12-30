/** Files that customers can have. They stand in the sections of the help, and some are only for who has a product. */
import { and, countDistinct, eq, exists, inArray, isNull, or, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, Effect, Option, Predicate, Record, Struct } from "effect";

import type { Activity } from "#domain/Activity";
import type { DownloadView } from "#domain/Content";
import {
  type DownloadAccess,
  type DownloadEntry,
  type DownloadFigures,
  type DownloadFilter,
  type DownloadInput,
  type DownloadRecord,
  type NewDownload,
  type VersionEntry,
  type VersionView,
} from "#domain/Downloads";
import type { CategoryId, DownloadId, DownloadVersionId, ServiceId } from "#domain/Ids";
import { type InParts, oneMore, pageOf } from "#domain/Page";
import type { Translated } from "#domain/Translated";
import { OpenCustomerStatus, type Readers, RunningServiceStatus } from "#domain/Vocabulary";

import { Actor, columns, system } from "./Actor.ts";
import { sending, type StoredFile } from "./Attachments.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { matching } from "./database/Words.ts";
import * as Versions from "./DownloadVersions.ts";
import { mailCustomer } from "./Jobs.ts";
import * as Limits from "./Limits.ts";
import { asked, audit, first, inquiry, known, officeWording, operation } from "./Operation.ts";
import * as Reach from "./Reach.ts";
import { admitted, type Reader, reading, sections, shownSections } from "./Readers.ts";
import { permitted } from "./Staff.ts";
import { Tallies } from "./Tallies.ts";

const { customers, downloadProducts, downloads, downloadVersions: versions, services } = tables;

/** The add-ons of a service, which are services of their own. */
const addons = alias(services, "addons");
/** What such a service belongs to. */
const parents = alias(services, "parents");

const log = Effect.fnUntraced(function* (
  change: Extract<Activity["_tag"], "RecordDeleted" | "RecordSaved">,
  name: Translated,
) {
  const { translate } = yield* officeWording;
  yield* audit({ _tag: change, record: "download", name: translate(name) });
});

const isNow = { keptUntil: { isNull: true } } as const;
/** What staff see of a file besides itself: for whom it is, and the latest of the versions that are offered. */
const around = {
  products: { columns: { id: true } },
  versions: { where: isNow, orderBy: Versions.inOrder, limit: 1 },
} as const;

type Row = typeof downloads.$inferSelect;

const recordOf = (
  {
    access,
    offered,
    products,
    versions: [latest],
    ...row
  }: Omit<Row, "searchable"> & {
    readonly products: ReadonlyArray<Pick<typeof tables.products.$inferSelect, "id">>;
    readonly versions: ReadonlyArray<typeof versions.$inferSelect>;
    readonly offered: number;
  },
  servicesOf: (id: DownloadId) => number | null,
): DownloadRecord => ({
  ...Struct.pick(row, ["id", "categoryId", "title", "body", "position", "downloads"]),
  access: access === "Owners" ? { _tag: access, products: Array.map(products, Struct.get("id")) } : { _tag: access },
  latest: latest === undefined ? null : Versions.recordOf(latest),
  versions: offered,
  services: access === "Owners" ? servicesOf(row.id) : null,
});

const rowOf = (input: DownloadInput) => ({
  ...Struct.pick(input, ["categoryId", "title", "body", "position"]),
  access: input.access._tag,
});

const saveOwners = Effect.fnUntraced(function* (downloadId: DownloadId, access: DownloadAccess) {
  const writer = yield* Writer;
  yield* writer.delete(downloadProducts).where(eq(downloadProducts.downloadId, downloadId));
  const products = access._tag === "Owners" ? access.products : [];
  if (Array.isReadonlyArrayNonEmpty(products)) {
    yield* writer.insert(downloadProducts).values(Array.map(products, (productId) => ({ downloadId, productId })));
  }
});

export const add = Effect.fn("Downloads.add")(function* ({ version, ...input }: NewDownload, file?: StoredFile) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(downloads)
        // The words by which it is found come with its version.
        .values({ ...rowOf(input), searchable: "" })
        .returning({ id: downloads.id }),
    ),
  );
  yield* saveOwners(id, input.access);
  yield* Versions.begin(id, version, file);
  yield* log("RecordSaved", input.title);
  return id;
});

export const edit = Effect.fn("Downloads.edit")(function* (id: DownloadId, input: DownloadInput) {
  const writer = yield* Writer;
  yield* asked(
    first(writer.update(downloads).set(rowOf(input)).where(eq(downloads.id, id)).returning({ id: downloads.id })),
  );
  yield* Versions.indexed(id, input);
  yield* saveOwners(id, input.access);
  yield* log("RecordSaved", input.title);
});

export const remove = Effect.fn("Downloads.remove")(function* (id: DownloadId) {
  const writer = yield* Writer;
  const { title } = yield* asked(
    first(writer.delete(downloads).where(eq(downloads.id, id)).returning({ title: downloads.title })),
  );
  yield* log("RecordDeleted", title);
});

const isRunning = ({ status }: { readonly status: SQLWrapper }) => inArray(status, RunningServiceStatus.literals);

/** Whether a service gives the files of its product. An add-on gives nothing as long as what it belongs to does not run. */
const isGiving = Effect.map(Database, ({ read }) =>
  and(
    isRunning(services),
    or(
      isNull(services.parentId),
      exists(
        read
          .select({ id: parents.id })
          .from(parents)
          .where(and(eq(parents.id, services.parentId), isRunning(parents))),
      ),
    ),
  ),
);

/** The services that give a file, by their product or by one of their add-ons, as far as whoever asks gets to them. */
const ownersOf = Effect.gen(function* () {
  const { read } = yield* Database;
  const isReached = yield* Reach.ofServices;
  const gives = yield* isGiving;
  const ofProduct = exists(
    read
      .select({ id: downloadProducts.productId })
      .from(downloadProducts)
      .where(and(eq(downloadProducts.downloadId, downloads.id), eq(downloadProducts.productId, services.productId))),
  );
  // The files of its running add-ons are those of a service as well.
  const ofAddon = exists(
    read
      .select({ id: addons.id })
      .from(addons)
      .innerJoin(downloadProducts, eq(downloadProducts.productId, addons.productId))
      .where(and(eq(downloadProducts.downloadId, downloads.id), eq(addons.parentId, services.id), isRunning(addons))),
  );
  return (which: SQL | undefined) =>
    exists(
      read
        .select({ id: services.id })
        .from(services)
        .where(and(which, isReached(services), gives, or(ofProduct, ofAddon))),
    );
});

/** For how many running services customers can have some files. Who may not see services does not learn it. */
const servicesOf = Effect.fnUntraced(function* (ids: ReadonlyArray<DownloadId>) {
  const { read } = yield* Database;
  if (!(yield* permitted)("services")) return () => null;
  const { downloadId, productId } = downloadProducts;
  const found = yield* (
    read
      // Whoever has it by the service and by its add-on has it once.
      .select({ id: downloadId, many: countDistinct(sql`coalesce(${services.parentId}, ${services.id})`) })
      .from(downloadProducts)
      .innerJoin(services, eq(services.productId, productId))
      .where(and(inArray(downloadId, ids), yield* isGiving))
      .groupBy(downloadId)
  );
  return (id: DownloadId) =>
    Option.match(
      Array.findFirst(found, (row) => row.id === id),
      { onNone: () => 0, onSome: ({ many }) => many },
    );
});

/** How many versions of a file are offered. */
const offeredOf = Effect.map(
  Database,
  ({ read }) =>
    ({ id }: Pick<typeof downloads, "id">) =>
      read.$count(versions, and(eq(versions.downloadId, id), Versions.isOffered)),
);

/** The files for staff, the newest first. */
export const records = Effect.fn("Downloads.records")(function* ({
  before,
  link,
  place,
  search = "",
  ...where
}: DownloadFilter) {
  const { read } = yield* Database;
  const isBroken = { versions: { ...isNow, problem: { isNotNull: true } } } as const;
  const found = yield* read.query.downloads.findMany({
    where: {
      ...where,
      ...(before === undefined ? {} : { id: { lt: before } }),
      AND: [
        place === undefined
          ? {}
          : { versions: { ...isNow, url: { [place === "here" ? "isNull" : "isNotNull"]: true } } },
        link === undefined
          ? {}
          : link === "broken"
            ? isBroken
            : { versions: { ...isNow, checkedAt: { isNotNull: true } }, NOT: isBroken },
      ],
      RAW: ({ searchable }: Pick<typeof downloads, "searchable">) =>
        Option.getOrElse(
          Option.map(matching(searchable, search), (match) => match.where),
          () => sql`true`,
        ),
    },
    orderBy: { id: "desc" },
    limit: oneMore(where),
    with: around,
    extras: { offered: yield* offeredOf },
  });
  const { entries, next } = pageOf(found, where);
  const many = yield* servicesOf(Array.map(entries, Struct.get("id")));
  return { entries: Array.map(entries, (entry) => recordOf(entry, many)), next };
});

/** How many files there are, and how many for whom. */
export const figures = Effect.gen(function* () {
  const { read } = yield* Database;
  const access = { Everyone: null, Customers: null, Owners: null, Nobody: null } satisfies Record<
    DownloadAccess["_tag"],
    null
  >;
  return {
    all: yield* read.$count(downloads),
    access: yield* Effect.all(Record.map(access, (_, name) => read.$count(downloads, eq(downloads.access, name)))),
  } satisfies DownloadFigures;
}).pipe(Effect.withSpan("Downloads.figures"));

export const record = Effect.fn("Downloads.record")(function* (id: DownloadId) {
  const { read } = yield* Database;
  const found = yield* asked(
    read.query.downloads.findFirst({ where: { id }, with: around, extras: { offered: yield* offeredOf } }),
  );
  return recordOf(found, yield* servicesOf([id]));
});

/** Which files somebody can have, wherever they stand. */
const isFor = Effect.fnUntraced(function* ({ customer }: Reader) {
  const owned = yield* ownersOf;
  return or(
    eq(downloads.access, "Everyone"),
    Predicate.isNull(customer) ? undefined : eq(downloads.access, "Customers"),
    customer?.seesServices === true
      ? and(eq(downloads.access, "Owners"), owned(eq(services.customerId, customer.id)))
      : undefined,
  );
});

/**
 * What readers get of each file: the latest version that they can have. While a new one waits for the scanner, that is the
 * one before it. A file without any is not there for them.
 */
const latestOf = Effect.map(Database, ({ read }) =>
  read
    .selectDistinctOn([versions.downloadId], {
      downloadId: versions.downloadId,
      versionId: versions.id,
      ...Struct.pick(versions, ["number", "publishedOn", "name", "size", "scan"]),
      many: sql<number>`(count(*) over (partition by ${versions.downloadId}))::int`.as("many"),
    })
    .from(versions)
    .where(Versions.isThere)
    .orderBy(versions.downloadId, ...Versions.latestFirst)
    .as("latest"),
);

const versionOf = ({
  versionId,
  ...row
}: Pick<typeof versions.$inferSelect, "name" | "number" | "publishedOn" | "scan" | "size"> & {
  readonly versionId: DownloadVersionId;
}): VersionEntry => ({
  id: versionId,
  ...Struct.pick(row, ["number", "publishedOn"]),
  file: Versions.fileOf(row),
});

/** The files that readers can have as far as it depends on their versions, each with the latest of these. */
const shown = Effect.gen(function* () {
  const { read } = yield* Database;
  const latest = yield* latestOf;
  return read
    .select({
      ...Struct.pick(downloads, ["id", "categoryId", "title", "body", "position"]),
      latest: {
        versionId: latest.versionId,
        number: latest.number,
        publishedOn: latest.publishedOn,
        name: latest.name,
        size: latest.size,
        scan: latest.scan,
      },
      many: latest.many,
    })
    .from(downloads)
    .innerJoin(latest, eq(latest.downloadId, downloads.id));
});
type Shown = Effect.Success<Effect.Success<typeof shown>>[number];

const entryOf = (language: Reader["language"]) =>
  Effect.map(reading(language), (read) => (row: Shown): DownloadEntry => ({
    id: row.id,
    title: read(row.title),
    body: read(row.body),
    latest: versionOf(row.latest),
    versions: row.many,
  }));

/** The files in some sections that a reader can have, with their places. */
export const listIn = Effect.fn("Downloads.listIn")(function* (reader: Reader, among: ReadonlyArray<CategoryId>) {
  const entry = yield* entryOf(reader.language);
  const found = yield* (yield* shown).where(and(inArray(downloads.categoryId, among), yield* isFor(reader)));
  return Array.map(found, (row) => ({ ...Struct.pick(row, ["categoryId", "position"]), entry: entry(row) }));
});

const mostFound = 50;

/** The sections that somebody sees. */
const seenBy = (reader: Reader) => Effect.map(shownSections(reader), Array.map(Struct.get("id")));

/** Some files, as far as a reader can have them wherever they stand. */
export const some = Effect.fn("Downloads.some")(function* (reader: Reader, ids: ReadonlyArray<DownloadId>) {
  const found = yield* (yield* shown)
    .where(and(inArray(downloads.id, ids), inArray(downloads.categoryId, yield* seenBy(reader)), yield* isFor(reader)))
    .orderBy(downloads.position, downloads.id);
  return Array.map(found, yield* entryOf(reader.language));
});

/** The files that have what a reader looks for, the best ones first, with their places. */
export const search = Effect.fn("Downloads.search")(function* (
  reader: Reader,
  wanted: string,
  among: ReadonlyArray<CategoryId>,
) {
  const match = matching(downloads.searchable, wanted);
  if (Option.isNone(match)) return [];
  const { orderBy, where } = match.value;
  const found = yield* (yield* shown)
    .where(and(inArray(downloads.categoryId, among), yield* isFor(reader), where))
    .orderBy(...orderBy, downloads.id)
    .limit(mostFound);
  const entry = yield* entryOf(reader.language);
  return Array.map(found, (row) => ({ categoryId: row.categoryId, entry: entry(row) }));
});

/** The files that come with one service. Those that others can have as well stand in the help. */
export const ofService = Effect.fn("Downloads.ofService")(function* (id: ServiceId, reader: Reader) {
  const owned = yield* ownersOf;
  const { customer } = reader;
  if (Predicate.isNull(customer)) return [];
  const found = yield* (yield* shown)
    .where(
      and(
        eq(downloads.access, "Owners"),
        inArray(downloads.categoryId, yield* seenBy(reader)),
        owned(and(eq(services.id, id), eq(services.customerId, customer.id))),
      ),
    )
    .orderBy(downloads.position, downloads.id);
  return Array.map(found, yield* entryOf(reader.language));
});

/** For whom a file is at most. Who has what it belongs to is another question. */
export const readersOf: Readonly<Record<DownloadAccess["_tag"], Readers>> = {
  Everyone: "everyone",
  Customers: "customers",
  Owners: "customers",
  Nobody: "nobody",
};

/** What a reader may see of a file, and the section in which it stands for them. */
const allowed = Effect.fnUntraced(function* (id: DownloadId, reader: Reader) {
  const { read } = yield* Database;
  const found = yield* asked(
    read.query.downloads.findFirst({ where: { id }, columns: { access: true, categoryId: true } }),
  );
  const section = yield* admitted({ categoryId: found.categoryId, readers: readersOf[found.access] }, reader);
  return { section, isPublic: found.access === "Everyone" && section.readers === "everyone" };
});

/** A file on its own page. */
export const view = Effect.fn("Downloads.view")(function* (id: DownloadId, reader: Reader) {
  const { isPublic, section } = yield* allowed(id, reader);
  const found = yield* asked(first((yield* shown).where(and(eq(downloads.id, id), yield* isFor(reader)))));
  const inLanguage = yield* reading(reader.language);
  return {
    ...(yield* entryOf(reader.language))(found),
    path: Array.map(section.path, (category) => ({ id: category.id, name: inLanguage(category.name) })),
    hasFeed: isPublic,
  } satisfies DownloadView;
});

/** The versions of a file that a reader can have, the latest first, with what is new in each. */
export const versionsFor = Effect.fn("Downloads.versionsFor")(function* (
  id: DownloadId,
  reader: Reader,
  { before, limit }: InParts<DownloadVersionId> = {},
) {
  const { read } = yield* Database;
  yield* allowed(id, reader);
  const inLanguage = yield* reading(reader.language);
  const found = yield* read
    .select({
      versionId: versions.id,
      ...Struct.pick(versions, ["number", "publishedOn", "notes", "name", "size", "scan"]),
    })
    .from(versions)
    .innerJoin(downloads, eq(downloads.id, versions.downloadId))
    .where(
      and(
        eq(downloads.id, id),
        Versions.isThere,
        yield* isFor(reader),
        before === undefined ? undefined : Versions.isBehind(versions, before),
      ),
    )
    .orderBy(...Versions.latestFirst)
    .limit(oneMore({ limit }));
  return pageOf(
    Array.map(found, ({ notes, ...row }): VersionView => ({ ...versionOf(row), notes: inLanguage(notes) })),
    { limit },
  );
});

/** Finds what a reader gets of a file, the latest version or the one that they name: where it is elsewhere, or what is here. */
export const find = Effect.fn("Downloads.find")(function* (
  id: DownloadId,
  reader: Reader,
  version?: DownloadVersionId,
) {
  const { read } = yield* Database;
  yield* allowed(id, reader);
  const {
    name,
    scan,
    size: bytes,
    storeId,
    storedAs,
    url,
    ...found
  } = yield* asked(
    first(
      read
        .select(Struct.pick(versions, ["id", "name", "scan", "size", "storeId", "storedAs", "url"]))
        .from(versions)
        .innerJoin(downloads, eq(downloads.id, versions.downloadId))
        .where(
          and(
            eq(downloads.id, id),
            Versions.isThere,
            yield* isFor(reader),
            version === undefined ? undefined : eq(versions.id, version),
          ),
        )
        .orderBy(...Versions.latestFirst)
        .limit(1),
    ),
  );
  return Predicate.isNotNull(url)
    ? ({ _tag: "Elsewhere", id: found.id, url } as const)
    : Predicate.isNotNull(name) &&
        Predicate.isNotNull(bytes) &&
        Predicate.isNotNull(storedAs) &&
        Predicate.isNotNull(scan)
      ? ({
          _tag: "Here",
          id: found.id,
          file: yield* sending({ name, size: bytes, storedAs, storeId, scan }),
        } as const)
      : yield* Effect.die(`The version ${found.id} is nowhere`);
});

/** Counts that a version was downloaded. Somebody who does so several times a day counts once. */
export const count = Effect.fn("Downloads.count")(function* (version: DownloadVersionId) {
  const { ip } = columns(yield* Actor);
  if (!(yield* Limits.isFirst(["download", version, Limits.visitorOf(ip)], "1 day"))) return;
  yield* Tallies.use(({ load }) => load(version));
});

/** The versions of which customers are to be told and can be: who has their products can load them by now. */
const toTell = and(
  eq(versions.isAnnounced, true),
  isNull(versions.mailed),
  Versions.isThere,
  eq(downloads.access, "Owners"),
);

/** Tells the customers with the products of a file of a version, unless somebody did so or took it back meanwhile. */
const tell = Effect.fnUntraced(function* (id: DownloadVersionId) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const found = yield* first(
    writer
      .select(Struct.pick(downloads, ["id", "categoryId"]))
      .from(versions)
      .innerJoin(downloads, eq(downloads.id, versions.downloadId))
      .where(and(eq(versions.id, id), toTell))
      .for("update", { of: versions, skipLocked: true }),
  );
  if (found === undefined) return;
  // As long as customers do not see the section, they would find nothing.
  const isSeen = Array.some(
    yield* sections,
    (section) => section.id === found.categoryId && section.readers !== "nobody",
  );
  if (!isSeen) return;
  const owned = yield* ownersOf;
  const those = yield* read
    .select({ id: customers.id })
    .from(customers)
    .innerJoin(downloads, eq(downloads.id, found.id))
    .where(and(inArray(customers.status, OpenCustomerStatus.literals), owned(eq(services.customerId, customers.id))))
    .orderBy(customers.id);
  yield* Effect.forEach(those, (customer) => mailCustomer(customer.id, { _tag: "VersionReleased", versionId: id }), {
    discard: true,
  });
  yield* writer.update(versions).set({ mailed: those.length }).where(eq(versions.id, id));
});

/** Tells customers of the versions of which staff want them to know, once they can have them. */
export const announce = Effect.gen(function* () {
  const found = yield* inquiry(
    Database.use(({ read }) =>
      read
        .select({ id: versions.id })
        .from(versions)
        .innerJoin(downloads, eq(downloads.id, versions.downloadId))
        .where(toTell)
        .orderBy(versions.id),
    ),
  );
  yield* Effect.forEach(found, ({ id }) => operation(tell(id)), { discard: true });
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("Downloads.announce"));
