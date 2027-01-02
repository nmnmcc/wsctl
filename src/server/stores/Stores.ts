/**
 * Where the files of each kind lie, and how they get from one store to
 * another. A file is written into the home of its kind, and read and removed
 * where its record says that it lies; nothing else in wsctl knows which store
 * that is.
 *
 * A file that moves is copied first, then its record follows, and only then
 * is the old copy removed. A move that breaks off leaves at most a copy that
 * nothing refers to, which the daily sweep removes.
 */
import { and, count, eq, inArray, isNotNull, notInArray, sql, sum } from "drizzle-orm";
import {
  Array,
  DateTime,
  Duration,
  Effect,
  Equivalence,
  HashMap,
  HashSet,
  Number,
  Option,
  Record,
  Result,
  type Schema,
  Stream,
  Struct,
} from "effect";

import { Refused, type Rule } from "#domain/Errors";
import type { StoreId } from "#domain/Ids";
import { FileKind } from "#domain/StoredFile";
import { type FilesView, type Homes, type StoreEdit, type StoreInput, type StoreView } from "#domain/Stores";

import { Database, Writer } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import { Jobs } from "../Jobs.ts";
import * as Modules from "../Modules.ts";
import type { Listed, Place } from "../modules/FileStore.ts";
import { isModuleError, isRefusal, type ModuleError, unreachable } from "../modules/ModuleError.ts";
import { asked, audit, first, known, operation } from "../Operation.ts";
import * as Outages from "../Outages.ts";
import { fileStoreOf, type Registry } from "../plugins/Registry.ts";
import type { Vault } from "../security/Vault.ts";
import { closed as closedPlace, Storage } from "./Storage.ts";

/** A file as its record knows it: by its name, and by the store in which it lies, or none for the machine itself. */
export interface Kept {
  readonly storedAs: string;
  readonly storeId: StoreId | null;
}

const {
  attachments,
  campaignFiles,
  cannedFiles,
  customerFiles,
  disputeFiles,
  downloadVersions,
  expenseFiles,
  fileHomes,
  lookFiles,
  pictures,
  portraits,
  projectFiles,
  quoteFiles,
  sendingFiles,
  stores,
  supplierFiles,
  templateFiles,
} = tables;

/** The tables whose rows are files of a kind. Projects and quotes keep theirs as the desk does. */
type Table =
  | typeof attachments
  | typeof campaignFiles
  | typeof cannedFiles
  | typeof projectFiles
  | typeof quoteFiles
  | typeof sendingFiles
  | typeof templateFiles
  | typeof downloadVersions
  | typeof lookFiles
  | typeof pictures
  | typeof customerFiles
  | typeof disputeFiles
  | typeof expenseFiles
  | typeof portraits
  | typeof supplierFiles;
const records: { readonly [kind in FileKind]: ReadonlyArray<Table> } = {
  attachments: [attachments, cannedFiles, sendingFiles, projectFiles, quoteFiles],
  mails: [templateFiles, campaignFiles],
  downloads: [downloadVersions],
  pictures: [pictures],
  accounts: [customerFiles, disputeFiles],
  portraits: [portraits],
  suppliers: [supplierFiles, expenseFiles],
  look: [lookFiles],
};

const storeAt = Effect.fnUntraced(function* (id: StoreId) {
  const { read } = yield* Database;
  return yield* asked(first(read.select().from(stores).where(eq(stores.id, id)).pipe(Effect.orDie)));
});

/** A store as its service opens it. One whose settings nobody can read any more, or that they do not open, answers nothing. */
const opening = Effect.fnUntraced(function* (id: StoreId) {
  const { name, service, settings } = yield* storeAt(id);
  const { open } = yield* fileStoreOf(service);
  return yield* Effect.matchEffect(Modules.settingsIn("store", settings), {
    onFailure: () => unreachable("The key that has sealed its settings is not in WSCTL_SECRET_KEY."),
    onSuccess: open,
  }).pipe(
    Effect.catch((error) => {
      const place = closedPlace(`The store ${name}`, Effect.fail(error));
      return Effect.succeed({ ...place, folder: () => place });
    }),
  );
});

/** The place of a store, or the machine itself without one. Files refer to stores that are there. */
export const placeOf = Effect.fnUntraced(function* (storeId: StoreId | null) {
  const { disk } = yield* Storage;
  return storeId === null ? disk : yield* Effect.orDie(opening(storeId));
});

/** A folder of its own in a store, where the files of wsctl never lie. */
export const within = (storeId: StoreId, folder: string) =>
  Effect.map(opening(storeId), (store) => store.folder(folder));

/** The store into which new files of a kind go. */
export const homeOf = (kind: FileKind) =>
  Database.use(({ read }) =>
    read.select({ storeId: fileHomes.storeId }).from(fileHomes).where(eq(fileHomes.kind, kind)),
  ).pipe(
    Effect.orDie,
    Effect.map((rows) => Option.getOrNull(Option.map(Array.head(rows), Struct.get("storeId")))),
  );

/**
 * Whoever sends a file that cannot be stored learns no more than that. The log says why, as that is for whoever runs
 * wsctl.
 */
const storedIn =
  ({ title }: Place) =>
  <A, E, R>(writing: Effect.Effect<A, E | ModuleError, R>): Effect.Effect<A, E | Refused, R> =>
    // oxlint-disable-next-line effecttsgo/catch-conditional-refail-to-catch-if -- Of errors that are a parameter, `catchIf` cannot say which remain.
    Effect.catch(
      Effect.tap(writing, () => Outages.ended(title)),
      (error): Effect.Effect<never, E | Refused> =>
        isModuleError(error)
          ? Effect.andThen(
              Outages.began(title, `Files cannot be stored: ${error.detail}`),
              Effect.fail(new Refused({ rule: "file_not_stored" })),
            )
          : Effect.fail(error),
    );

/** Writes a file, and answers how large it is. */
export const write = <E, R>({ storeId, storedAs }: Kept, content: Stream.Stream<Uint8Array, E, R>) =>
  Effect.flatMap(placeOf(storeId), (place) => storedIn(place)(place.write(storedAs, content)));

/** Writes a file where files of its kind go, and tells where that is and how large it is. */
export const keep = Effect.fn("Stores.keep")(function* <E, R>(
  kind: FileKind,
  storedAs: string,
  content: Stream.Stream<Uint8Array, E, R>,
) {
  const storeId = yield* homeOf(kind);
  return { size: yield* write({ storeId, storedAs }, content), storeId };
});

/** What a file holds. */
export const contentOf = ({ storeId, storedAs }: Kept) =>
  Stream.unwrap(Effect.map(placeOf(storeId), (place) => place.read(storedAs))).pipe(Stream.orDie);

/** What a file holds, as a stream that needs nothing more, such as an answer takes it. */
export const opened = (file: Kept) =>
  Effect.map(Effect.context<Database | Registry | Storage | Vault>(), (services) =>
    Stream.provideContext(contentOf(file), services),
  );

/** Looks whether a file is in its store, as its record says. */
export const check = Effect.fn("Stores.check")(function* ({ storeId, storedAs }: Kept) {
  const place = yield* placeOf(storeId);
  yield* Stream.runHead(place.read(storedAs));
});

/** Removes a file, if it is there. */
export const discard = ({ storeId, storedAs }: Kept) =>
  Effect.flatMap(placeOf(storeId), (place) => place.remove(storedAs));

/** For how long a store is waited for that is only looked at. */
const patience = "3 seconds";

/** The places into which new files go: a store by its name, or the machine without one. */
export const receiving = Effect.gen(function* () {
  const { read } = yield* Database;
  const chosen = yield* Effect.orDie(
    read
      .selectDistinct({ id: stores.id, name: stores.name })
      .from(fileHomes)
      .innerJoin(stores, eq(stores.id, fileHomes.storeId)),
  );
  const kinds = yield* Effect.orDie(read.$count(fileHomes));
  return [...(kinds < FileKind.literals.length ? [{ id: null, name: null }] : []), ...chosen];
}).pipe(Effect.withSpan("Stores.receiving"));

/** Each of them, and why it takes no files now, if it does not. */
export const looks = Effect.flatMap(
  receiving,
  Effect.forEach(
    ({ id, name }) =>
      Effect.flatMap(placeOf(id), ({ look }) => look).pipe(
        Effect.timeoutOrElse({ duration: patience, orElse: () => unreachable("no answer") }),
        Effect.match({
          onFailure: ({ detail }) => ({ store: name, detail }),
          onSuccess: () => ({ store: name, detail: null }),
        }),
      ),
    { concurrency: 5 },
  ),
).pipe(Effect.withSpan("Stores.looks"));

const sameBytes = Array.makeEquivalence(Equivalence.strictEqual<number>());

/** The file of every trial, so that one that breaks off leaves nothing that the next does not remove. */
const tried = "wsctl-trial";

/** What is told of a step of a trial that the place does not allow. */
const forbidden = {
  write: "file_not_written",
  read: "file_not_read",
  list: "files_not_listed",
  remove: "file_not_removed",
} as const satisfies Record<keyof NonNullable<Place["rights"]>, Rule>;

/** Writes, reads, lists and removes a file of its own, so that a store that does not work is not taken. */
export const trial = Effect.fn("Stores.trial")(function* (place: Place) {
  const written = new TextEncoder().encode("wsctl tries whether it can keep files here.");
  /** Whoever set up the place learns which step it does not allow, and what the right to that is called there. */
  const step = <A>(name: keyof typeof forbidden, doing: Effect.Effect<A, ModuleError>) =>
    Effect.catchIf(doing, isRefusal, ({ detail }) => {
      const right = place.rights?.[name];
      return Effect.fail(
        new Refused({ rule: forbidden[name], detail: right === undefined ? detail : `${detail}, ${right}` }),
      );
    });
  yield* step("write", place.write(tried, Stream.succeed(written)));
  const read = yield* step("read", Stream.mkUint8Array(place.read(tried)));
  if (!sameBytes([...read], [...written])) {
    yield* Effect.ignore(place.remove(tried));
    return yield* new Refused({ rule: "file_not_read", detail: "What was read was not what had been written." });
  }
  yield* step("list", Stream.runDrain(Stream.take(place.list, 1)));
  return yield* step("remove", place.remove(tried));
});

interface Counted {
  readonly kind: FileKind;
  readonly storeId: StoreId | null;
  readonly files: number;
  readonly bytes: number;
}

/**
 * How many files of each kind lie in each store, and how large they are together, the machine itself as `null`. One that
 * several records name is there once.
 */
const counted = Effect.gen(function* () {
  const { read } = yield* Database;
  const ofKind = (kind: FileKind) =>
    read
      .select({
        storeId: sql<StoreId | null>`store_id`,
        files: count(),
        bytes: sum(sql`size`).mapWith(globalThis.Number),
      })
      .from(
        sql`(${sql.join(
          Array.map(
            records[kind],
            (table) => sql`select ${table.storedAs} as stored_as, ${table.storeId} as store_id, ${table.size} as size
              from ${table} where ${table.storedAs} is not null`,
          ),
          sql` union `,
        )}) as files`,
      )
      .groupBy(sql`store_id`)
      .pipe(
        Effect.orDie,
        Effect.map(Array.map(({ bytes, files, storeId }): Counted => ({ kind, storeId, files, bytes: bytes ?? 0 }))),
      );

  const rows = yield* Effect.forEach(FileKind.literals, ofKind, { concurrency: "unbounded" });
  return Array.flatten(rows);
});

const filesIn = (rows: ReadonlyArray<Counted>) => Number.sumAll(Array.map(rows, Struct.get("files")));
const bytesIn = (rows: ReadonlyArray<Counted>) => Number.sumAll(Array.map(rows, Struct.get("bytes")));

/** How many files there are of all kinds, and how large they are together. */
export const total = Effect.map(counted, (rows) => ({
  files: filesIn(rows),
  bytes: bytesIn(rows),
}));

export const view = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.select().from(stores).orderBy(stores.name).pipe(Effect.orDie);
  const homes = yield* read.select().from(fileHomes).pipe(Effect.orDie);
  const files = yield* counted;
  const homeOfKind = (kind: FileKind) =>
    Option.getOrNull(
      Option.map(
        Array.findFirst(homes, (home) => home.kind === kind),
        Struct.get("storeId"),
      ),
    );
  return {
    stores: yield* Effect.forEach(
      found,
      Effect.fnUntraced(function* ({ id, name, service, settings: sealed }) {
        const module = yield* fileStoreOf(service);
        const settings = yield* Effect.option(Modules.settingsIn("store", sealed));
        return {
          id,
          name,
          service: yield* Modules.fileStoreView(module),
          ...(Option.isNone(settings) ? { settings: null, secrets: [] } : yield* Modules.shown(module, settings.value)),
          files: filesIn(Array.filter(files, ({ storeId }) => storeId === id)),
        } satisfies StoreView;
      }),
    ),
    services: yield* Modules.fileStoreList,
    kinds: Array.map(FileKind.literals, (kind) => {
      const home = homeOfKind(kind);
      const ofKind = Array.filter(files, (row) => row.kind === kind);
      return {
        kind,
        home,
        files: filesIn(ofKind),
        bytes: bytesIn(ofKind),
        elsewhere: filesIn(Array.filter(ofKind, ({ storeId }) => storeId !== home)),
      };
    }),
  } satisfies Omit<FilesView, "scanner">;
}).pipe(Effect.withSpan("Stores.view"));

/** Asks for a move of the files of a kind that do not lie in its home. One that is under way follows the home as it is. */
const orderMove = (kind: FileKind) => Jobs.use((jobs) => jobs.offer({ _tag: "Move", kind }, { id: `move:${kind}` }));

export const add = Effect.fn("Stores.add")(function* ({ name, service, settings: given }: StoreInput) {
  const module = yield* Modules.fileStoreInUse(service);
  const entered = yield* Modules.accepted(module, given);
  yield* trial(yield* module.open(entered));
  const settings = yield* Modules.sealedOf("store", entered);
  return yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { id } = yield* known(
        first(writer.insert(stores).values({ name, service, settings }).returning({ id: stores.id })),
      );
      yield* audit({ _tag: "RecordSaved", record: "store", name });
      return id;
    }),
  );
});

export const edit = Effect.fn("Stores.edit")(function* (id: StoreId, { name, settings: given }: StoreEdit) {
  const { service, settings: sealed } = yield* storeAt(id);
  const module = yield* fileStoreOf(service);
  // If their key is lost, all of them are entered again, also where the files lie.
  const before = yield* Effect.option(Modules.settingsIn("store", sealed));
  // What says where the files lie stays, whatever is sent.
  const stay = Record.filter(Option.getOrElse(before, Record.empty<string, Schema.Json>), (_, setting) =>
    Array.contains(module.nature.where, setting),
  );
  const entered = yield* Modules.accepted(module, given, before, stay);
  yield* trial(yield* module.open(entered));
  const settings = yield* Modules.sealedOf("store", entered);
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* asked(
        first(writer.update(stores).set({ name, settings }).where(eq(stores.id, id)).returning({ id: stores.id })),
      );
      yield* audit({ _tag: "RecordSaved", record: "store", name });
    }),
  );
});

/** Removes a store in which no file lies and into which none goes. */
export const remove = Effect.fn("Stores.remove")(function* (id: StoreId) {
  const writer = yield* Writer;
  const { name } = yield* asked(first(writer.delete(stores).where(eq(stores.id, id)).returning({ name: stores.name })));
  return yield* audit({ _tag: "RecordDeleted", record: "store", name });
});

/** Says where the files of each kind go from now on, and has those that lie elsewhere follow. */
export const saveHomes = Effect.fn("Stores.saveHomes")(function* (homes: Homes) {
  const writer = yield* Writer;
  const before = yield* writer.select().from(fileHomes).for("update");
  const named = yield* writer.select({ id: stores.id, name: stores.name }).from(stores);
  yield* Effect.forEach(
    FileKind.literals,
    Effect.fnUntraced(function* (kind) {
      const home = homes[kind];
      const was = Option.getOrNull(
        Option.map(
          Array.findFirst(before, (row) => row.kind === kind),
          Struct.get("storeId"),
        ),
      );
      if (home === was) return;
      if (home === null) yield* writer.delete(fileHomes).where(eq(fileHomes.kind, kind));
      else {
        yield* writer
          .insert(fileHomes)
          .values({ kind, storeId: home })
          .onConflictDoUpdate({ target: fileHomes.kind, set: { storeId: home } });
      }
      const store = Option.getOrNull(
        Option.map(
          Array.findFirst(named, (row) => row.id === home),
          Struct.get("name"),
        ),
      );
      yield* audit({ _tag: "FileHomeChanged", fileKind: kind, store });
      yield* orderMove(kind);
    }),
    { discard: true },
  );
});

/** Every file that a record names, once, with the store in which it lies. */
export const recorded = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* Effect.forEach(Array.flatten(Record.values(records)), (table: Table) =>
    read
      .selectDistinct({ storedAs: table.storedAs, storeId: table.storeId })
      .from(table)
      .where(isNotNull(table.storedAs))
      .pipe(Effect.orDie),
  );
  const files = Array.filterMap(Array.flatten(found), ({ storeId, storedAs }) =>
    storedAs === null ? Result.failVoid : Result.succeed([`${storeId} ${storedAs}`, { storeId, storedAs }] as const),
  );
  return Array.fromIterable(HashMap.values(HashMap.fromIterable<string, Kept>(files)));
}).pipe(Effect.withSpan("Stores.recorded"));

/** Has the records of some files of a store say that they lie on the machine itself, where somebody has put them. */
export const takenHome = (storeId: StoreId, names: ReadonlyArray<string>) =>
  Writer.use((writer) =>
    Effect.forEach(
      Array.flatten(Record.values(records)),
      (table: Table) =>
        writer
          .update(table)
          .set({ storeId: null })
          .where(and(eq(table.storeId, storeId), inArray(table.storedAs, [...names]))),
      { discard: true },
    ),
  );

/** The kinds of which some files lie elsewhere, as after a move that was given up. */
export const astrayKinds = Effect.map(view, ({ kinds }) => Array.filter(kinds, ({ elsewhere }) => elsewhere > 0));

/** Asks again for the moves of all of them, and answers how many files that are. */
export const resume = Effect.gen(function* () {
  const kinds = yield* astrayKinds;
  yield* Effect.forEach(kinds, ({ kind }) => orderMove(kind), { discard: true });
  return Number.sumAll(Array.map(kinds, Struct.get("elsewhere")));
}).pipe(Effect.withSpan("Stores.resume"));

/** A few files at a time, so that each round goes where the home of the kind is then. */
const batch = 20;

/** Files of a kind that do not lie in a store, but for those that could not be moved before. */
const astray = Effect.fnUntraced(function* (kind: FileKind, home: StoreId | null, skipped: ReadonlyArray<string>) {
  const { read } = yield* Database;
  const rows = yield* Effect.forEach(records[kind], (table: Table) =>
    read
      .select({ storedAs: table.storedAs, storeId: table.storeId })
      .from(table)
      .where(
        and(
          isNotNull(table.storedAs),
          sql`${table.storeId} is distinct from ${home}`,
          Array.isReadonlyArrayNonEmpty(skipped) ? notInArray(table.storedAs, [...skipped]) : undefined,
        ),
      )
      .limit(batch)
      .pipe(Effect.orDie),
  );
  const named = Array.filterMap(Array.flatten(rows), ({ storeId, storedAs }) =>
    storedAs === null ? Result.failVoid : Result.succeed({ storedAs, storeId }),
  );
  return Array.take(
    Array.dedupeWith(named, (one, other) => one.storedAs === other.storedAs),
    batch,
  );
});

/** Has the records of a file say that it lies in its new store, if they still say where the file was copied from. */
const settle = (kind: FileKind, { storeId, storedAs }: Kept, home: StoreId | null) =>
  // Nothing that the rules forbid stands against it: the home of a kind is not removed.
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      // Whoever has a file go along with something else holds the record that it is from. Once all of them are free, the
      // new one is there as well.
      yield* Effect.forEach(records[kind], (table: Table) =>
        writer.select({ storedAs: table.storedAs }).from(table).where(eq(table.storedAs, storedAs)).for("update"),
      );
      const rows = yield* Effect.forEach(records[kind], (table: Table) =>
        writer
          .update(table)
          .set({ storeId: home })
          .where(and(eq(table.storedAs, storedAs), sql`${table.storeId} is not distinct from ${storeId}`))
          .returning({ storedAs: table.storedAs }),
      );
      return Array.isReadonlyArrayNonEmpty(Array.flatten(rows));
    }),
  ).pipe(Effect.orDie);

const moveOne = Effect.fnUntraced(function* (kind: FileKind, file: Kept, home: StoreId | null) {
  const from = yield* placeOf(file.storeId);
  const to = yield* placeOf(home);
  yield* to.write(file.storedAs, from.read(file.storedAs));
  // A record that changed meanwhile keeps its file where it is. The copy is for the sweep.
  if (!(yield* settle(kind, file, home))) return;
  yield* Effect.catch(from.remove(file.storedAs), ({ detail }) =>
    Effect.logWarning("A file was moved, but its copy in the old place stays", { name: file.storedAs, detail }),
  );
});

interface Moving {
  readonly moved: number;
  readonly failed: ReadonlyArray<{ readonly storedAs: string; readonly detail: string }>;
  /** Whether no file was left to move. */
  readonly isOver: boolean;
}

/** Moves some files of a kind into its home, and tells whether any were left to move. */
const round = Effect.fnUntraced(function* (kind: FileKind, { failed, moved }: Moving) {
  const home = yield* homeOf(kind);
  const files = yield* astray(kind, home, Array.map(failed, Struct.get("storedAs")));
  const results = yield* Effect.forEach(files, (file) =>
    Effect.result(Effect.mapError(moveOne(kind, file, home), ({ detail }) => ({ storedAs: file.storedAs, detail }))),
  );
  return {
    moved: moved + Array.getSuccesses(results).length,
    failed: [...failed, ...Array.getFailures(results)],
    isOver: !Array.isReadonlyArrayNonEmpty(files),
  };
});

/** Moves the files of a kind into its home, as far as they can go. Those that could not are tried again later. */
export const move = Effect.fn("Stores.move")(function* (kind: FileKind) {
  let moving: Moving = { moved: 0, failed: [], isOver: false };
  while (!moving.isOver) moving = yield* round(kind, moving);
  const { failed, moved } = moving;
  if (moved > 0) yield* operation(audit({ _tag: "FilesMoved", fileKind: kind, files: moved }));
  return yield* Option.match(Array.head(failed), {
    onNone: () => Effect.void,
    onSome: ({ detail }) => unreachable(`${failed.length} files could not be moved. The first: ${detail}`),
  });
});

/** Whether wsctl gives files such names. */
export const isOwnName = (name: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(name);

/** The names among some that a record refers to, in whichever store. */
const referred = Effect.fnUntraced(function* (names: ReadonlyArray<string>) {
  const { read } = yield* Database;
  const found = yield* Effect.forEach(Array.flatten(Record.values(records)), (table: Table) =>
    read
      .select({ storedAs: table.storedAs })
      .from(table)
      .where(inArray(table.storedAs, [...names]))
      .pipe(Effect.orDie),
  );
  return HashSet.fromIterable(
    Array.filterMap(Array.flatten(found), ({ storedAs }) =>
      storedAs === null ? Result.failVoid : Result.succeed(storedAs),
    ),
  );
});

/**
 * The files in a place that no record refers to, such as those of deleted
 * accounts. One that was just written may have no record yet.
 */
const unusedIn = (place: Place) =>
  DateTime.now.pipe(
    Effect.map((now) => {
      const then = DateTime.subtractDuration(now, Duration.days(1));
      return place.list.pipe(
        Stream.filter(({ modified, name }: Listed) => isOwnName(name) && DateTime.isLessThan(modified, then)),
        Stream.map(Struct.get("name")),
        Stream.grouped(1000),
        Stream.mapEffect((names) =>
          Effect.map(referred(names), (used) => Array.filter(names, (name) => !HashSet.has(used, name))),
        ),
      );
    }),
    Stream.unwrap,
  );

/**
 * Goes through the unused files on the machine and in every store, and answers how many there are. A store that fails
 * does not keep the others from being gone through.
 */
const throughUnused = Effect.fnUntraced(function* (
  does: (place: Place, names: ReadonlyArray<string>) => Effect.Effect<unknown, ModuleError>,
) {
  const { read } = yield* Database;
  const ids = yield* read.select({ id: stores.id }).from(stores).pipe(Effect.orDie);
  const results = yield* Effect.forEach([null, ...Array.map(ids, Struct.get("id"))], (id) =>
    Effect.gen(function* () {
      const place = yield* placeOf(id);
      return yield* Stream.runFoldEffect(
        unusedIn(place),
        () => 0,
        (before, names) => Effect.as(does(place, names), before + names.length),
      );
    }).pipe(Effect.result),
  );
  return yield* Option.match(Array.head(Array.getFailures(results)), {
    onNone: () => Effect.succeed(Number.sumAll(Array.getSuccesses(results))),
    onSome: Effect.fail,
  });
});

/** How many files no record refers to. */
export const unused = throughUnused(() => Effect.void).pipe(Effect.withSpan("Stores.unused"));

/** Removes the files that no record refers to, and answers how many there were. */
export const sweep = throughUnused((place, names) => Effect.forEach(names, place.remove, { discard: true })).pipe(
  Effect.withSpan("Stores.sweep"),
);
