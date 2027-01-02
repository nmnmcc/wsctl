/**
 * What a backup is, wherever it lies: one tar archive. `database.dump` comes first and holds the database as `pg_dump`
 * writes it in its custom format, with everything in it, also the secrets that are sealed with `WSCTL_SECRET_KEY`, but
 * not that key. `attachments/` holds the files that lie on the machine, and `stores/` those of each file store, by its ID.
 * All of it can be sealed for a key of which wsctl knows only the public half.
 */
import {
  Array,
  Effect,
  FileSystem,
  HashSet,
  Option,
  type Redacted,
  Result,
  Schema,
  Sink,
  Stream,
  String,
} from "effect";
import { Tar } from "effect/encoding";

import { StoreId } from "#domain/Ids";

import { Database } from "./database/Database.ts";
import { stores } from "./database/schema/index.ts";
import type { Listed, Place } from "./modules/FileStore.ts";
import { type ModuleError, refused, unreachable } from "./modules/ModuleError.ts";
import * as Envelope from "./security/Envelope.ts";
import type { Kept } from "./stores/Stores.ts";
import * as Stores from "./stores/Stores.ts";

const dumpName = "database.dump";
const ownFiles = "attachments";
const storeFiles = "stores";

/** Whoever unpacks a backup is the only one on that machine who can read it. */
const ownersOnly = { mode: 0o600 };
const directory = (path: string) => Tar.directory(path, { mode: 0o700 });

/** The files of a backup that lie in one place, as the place lists them. */
export interface Held {
  readonly storeId: StoreId | null;
  readonly place: Place;
  readonly files: ReadonlyArray<Listed>;
}

/** What lies on the machine, and in each store as far as a record names it, as others may keep theirs in the same one. */
export const held = Effect.fn("Archive.held")(function* ({ withStores }: { readonly withStores: boolean }) {
  // Files that come later are in the next backup, and those that are gone by then are left out.
  const at = Effect.fnUntraced(function* (storeId: StoreId | null) {
    const place = yield* Stores.placeOf(storeId);
    return { storeId, place, files: yield* Stream.runCollect(place.list) } satisfies Held;
  });
  const own = yield* at(null);
  if (!withStores) return [own];
  const ids = yield* Database.use(({ read }) => read.select({ id: stores.id }).from(stores)).pipe(Effect.orDie);
  const recorded = yield* Stores.recorded;
  const others = yield* Effect.forEach(ids, ({ id }) =>
    Effect.map(at(id), (one): Held => {
      const names = HashSet.fromIterable(
        Array.filterMap(recorded, ({ storeId, storedAs }) =>
          storeId === id ? Result.succeed(storedAs) : Result.failVoid,
        ),
      );
      return { ...one, files: Array.filter(one.files, ({ name }) => HashSet.has(names, name)) };
    }),
  );
  return [own, ...others];
});

/** Packs a dump of the database with files. */
export const pack = Effect.fn("Archive.pack")(function* (
  dump: string,
  places: ReadonlyArray<Held>,
  recipients: ReadonlyArray<string>,
) {
  const files = yield* FileSystem.FileSystem;
  const { size } = yield* Effect.orDie(files.stat(dump));
  const from = ({ files: listed, place, storeId }: Held) => {
    const folder = storeId === null ? ownFiles : `${storeFiles}/${storeId}`;
    // Whoever restores it finds the directory also if there is no file yet.
    return Stream.concat(
      Stream.make(directory(folder)),
      Stream.map(Stream.fromIterable(listed), (file) =>
        Tar.fileStream(`${folder}/${file.name}`, file.size, place.read(file.name), ownersOnly),
      ),
    );
  };
  const entries: Stream.Stream<Tar.Entry<ModuleError>> = Stream.concat(
    Stream.make(Tar.fileStream(dumpName, Number(size), Stream.orDie(files.stream(dump)), ownersOnly)),
    Stream.flatMap(Stream.fromIterable(places), from),
  );
  const packed = entries.pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    // A file that has grown or shrunk meanwhile is another one the next time.
    Stream.catchTag("TarError", ({ message }) => Stream.fromEffect(unreachable(message))),
  );
  return Array.isReadonlyArrayNonEmpty(recipients) ? Envelope.close(recipients)(packed) : packed;
});

/** What becomes of what is in a backup, as it comes. */
export interface Taker<E, R> {
  readonly database: (content: Stream.Stream<Uint8Array, ModuleError>) => Effect.Effect<void, E, R>;
  /** One file, with its size in bytes. */
  readonly file: (
    file: Kept,
    size: number,
    content: Stream.Stream<Uint8Array, ModuleError>,
  ) => Effect.Effect<void, E, R>;
}

const isStore = Schema.is(StoreId);

/** Which file a path in a backup stands for. wsctl names no file in another way, so nothing else becomes a path here. */
const fileAt = (path: string): Option.Option<Kept> => {
  const parts = String.split(path, "/");
  const storedAs = Array.lastNonEmpty(parts);
  const folders = Array.initNonEmpty(parts);
  if (!Stores.isOwnName(storedAs)) return Option.none();
  const [folder, store, ...deeper] = folders;
  if (folder === ownFiles && store === undefined) return Option.some({ storeId: null, storedAs });
  return folder === storeFiles && isStore(store) && Array.isReadonlyArrayEmpty(deeper)
    ? Option.some({ storeId: store, storedAs })
    : Option.none();
};

/** A backup as it comes from where it lies. */
export type Content = Stream.Stream<Uint8Array, ModuleError>;

/**
 * Opens a backup if it is sealed, for which one of the keys is needed. Whoever has keys has sealed theirs, so one without a
 * seal is not theirs: it may have been put in the place of theirs by somebody who does not know for whom they seal.
 */
const opened = (content: Content, identities: ReadonlyArray<Redacted.Redacted>) =>
  Stream.unwrap(
    Effect.map(Stream.peel(content, Sink.head<Uint8Array>()), ([start, rest]): Content => {
      const whole = Stream.concat(Stream.fromIterable(Option.toArray(start)), rest);
      const hasKeys = Array.isReadonlyArrayNonEmpty(identities);
      if (Option.exists(start, Envelope.isClosed)) {
        return hasKeys
          ? Envelope.open(identities)(whole)
          : Stream.fromEffect(refused("The backup is sealed, and only its private key opens it."));
      }
      return hasKeys
        ? Stream.fromEffect(
            refused(
              "The backup is not sealed, although there is a key for it. Somebody else may have put it there in the place of a sealed one.",
            ),
          )
        : whole;
    }),
  );

/** Goes through a backup from its beginning to its end. */
export const unpack = Effect.fn("Archive.unpack")(function* <E, R>(
  content: Content,
  identities: ReadonlyArray<Redacted.Redacted>,
  { database, file }: Taker<E, R>,
) {
  const found = yield* opened(content, identities).pipe(
    Stream.pipeThroughChannelOrFail(Tar.decode<ModuleError>()),
    Stream.catchTag("TarError", ({ message }) =>
      Stream.fromEffect(refused(`This is no backup of wsctl, or a damaged one: ${message}`)),
    ),
    Stream.runFoldEffect(
      () => false,
      (hasDatabase, { body, header: { path, size, type } }): Effect.Effect<boolean, E | ModuleError, R> => {
        const bytes = Stream.catchTag(body, "TarError", ({ message }) => Stream.fromEffect(unreachable(message)));
        if (type !== "File") return Effect.succeed(hasDatabase);
        if (path === dumpName) return Effect.as(database(bytes), true);
        return hasDatabase
          ? Option.match(fileAt(path), {
              onNone: () => Effect.as(Stream.runDrain(bytes), true),
              onSome: (one) => Effect.as(file(one, size, bytes), true),
            })
          : refused("This is no backup of wsctl, as it does not begin with its database.");
      },
    ),
  );
  if (!found) return yield* refused("This is no backup of wsctl, as it has no database.");
  return undefined;
});
