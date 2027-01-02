/**
 * Brings back everything from a backup, into a database that has nothing yet.
 *
 * What has happened since the backup was made is known to people, and not to wsctl. So from the same moment on in which the
 * tables are there, it does nothing by itself: no mail goes out, nobody is charged, and nothing is set up or switched off
 * until somebody lets it go on.
 */
import { isNull, sql } from "drizzle-orm";
import {
  Array,
  Cache,
  type Cause,
  Data,
  DateTime,
  Effect,
  Exit,
  FileSystem,
  HashMap,
  Number,
  Option,
  Path,
  type Redacted,
  Ref,
  Schedule,
  Schema,
  Stream,
} from "effect";

import { areCurrent } from "#domain/Health";
import type { StoreId } from "#domain/Ids";

import * as Archive from "./Archive.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { Dumper } from "./database/Dumper.ts";
import { restorations } from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import * as Migrations from "./Migrations.ts";
import { asked, audit, inquiry, Office, operation } from "./Operation.ts";
import { ofProgress, Unready } from "./Requirements.ts";
import { Storage } from "./stores/Storage.ts";
import * as Stores from "./stores/Stores.ts";
import * as Versions from "./Versions.ts";

/** The database has something in it, which a backup would take the place of. */
export class Occupied extends Data.TaggedError("Occupied") {}

/** A backup could not be restored, or not all of it. */
export class Unrestored extends Data.TaggedError("Unrestored")<{
  readonly cause: Cause.Cause<unknown>;
  /** Whether its database is there, and files may be missing. */
  readonly isBegun: boolean;
}> {}

/** The backup since which everything stands still, if that is so. */
const found = Database.use(({ read }) =>
  read.query.restorations.findFirst({
    where: { endedAt: { isNull: true } },
    columns: { id: true, madeAt: true, at: true, filesAt: true },
    orderBy: { id: "desc" },
  }),
).pipe(Effect.orDie);

export const standing = Effect.map(found, (one) => one ?? null);

/** Fails while everything stands still. */
export const expectNone = Effect.flatMap(standing, (one) => (one === null ? Effect.void : refuse("work_paused")));

/** Waits until nothing stands still any more. */
export const awaited = inquiry(Effect.andThen(beyond, standing)).pipe(
  Effect.tapCause((cause) => Effect.logError("It is not known whether the work is paused", cause)),
  Effect.exit,
  Effect.repeat({
    schedule: Schedule.spaced("5 seconds"),
    until: (exit) => Exit.isSuccess(exit) && exit.value === null,
  }),
  Effect.asVoid,
  Effect.withSpan("Restorations.awaited"),
);

/** Lets everything go on, as people have seen to what the backup does not know. */
export const resume = operation(
  Effect.gen(function* () {
    const { madeAt } = yield* asked(found);
    const writer = yield* Writer;
    const { now } = yield* Office;
    yield* writer.update(restorations).set({ endedAt: now }).where(isNull(restorations.endedAt));
    yield* audit({ _tag: "WorkResumed", madeAt });
  }),
).pipe(Effect.withSpan("Restorations.resume"));

const Vacancy = Schema.Struct({ isEmpty: Schema.Boolean, hasRestorations: Schema.Boolean });

/** Whether nothing is lost if a backup takes the place of what is there: nothing, or a backup that came without all its files. */
const isVacant = Effect.gen(function* () {
  const { read, stream } = yield* Database;
  const { hasRestorations, isEmpty } = yield* stream(sql`
    select not exists (
      select from pg_class join pg_namespace on pg_namespace.oid = relnamespace
      where relkind in ('r', 'p') and nspname !~ '^pg_' and nspname <> 'information_schema'
    ) as "isEmpty", to_regclass('public.restorations') is not null as "hasRestorations"
  `).pipe(
    Stream.runHead,
    Effect.flatMap(Effect.fromOption),
    Effect.flatMap(Schema.decodeUnknownEffect(Vacancy)),
    Effect.orDie,
  );
  if (isEmpty || !hasRestorations) return isEmpty;
  const begun = yield* Effect.orDie(
    read.query.restorations.findFirst({
      where: { endedAt: { isNull: true }, filesAt: { isNull: true } },
      columns: { id: true },
    }),
  );
  return begun !== undefined;
});

/** A copy is made while its own run is the newest one that the database knows. */
const marking = "insert into public.restorations (made_at) select max(started_at) from public.backup_runs;";

/** What came of it. */
export interface Brought {
  readonly madeAt: DateTime.Utc;
  /** How many files there were, and how many of them lie on this machine now and no longer in a store. */
  readonly files: number;
  readonly taken: number;
}

/** Restores a backup, of which one of the keys opens the seal if it has one. */
export const restore = Effect.fn("Restorations.restore")(function* (
  content: Archive.Content,
  identities: ReadonlyArray<Redacted.Redacted>,
) {
  if (!(yield* isVacant)) return yield* new Occupied();
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { transaction } = yield* Database;
  const { disk } = yield* Storage;
  const isBegun = yield* Ref.make(false);
  const count = yield* Ref.make(0);
  const taken = yield* Ref.make(HashMap.empty<StoreId, ReadonlyArray<string>>());
  /** What lies in a store, by its name. One that does not answer has nothing, as far as anybody knows. */
  const there = yield* Cache.make({
    capacity: Infinity,
    lookup: (storeId: StoreId) =>
      Stores.placeOf(storeId).pipe(
        Effect.flatMap(({ list }) => Stream.runCollect(list)),
        Effect.map((listed) => HashMap.fromIterable(Array.map(listed, ({ name, size }) => [name, size] as const))),
        Effect.catchCause((cause) =>
          Effect.as(
            Effect.logWarning("A file store does not answer, so its files come to this machine", cause),
            HashMap.empty<string, number>(),
          ),
        ),
      ),
  });

  return yield* Effect.gen(function* () {
    const dump = path.join(yield* files.makeTempDirectoryScoped(), "database.dump");
    yield* Archive.unpack(content, identities, {
      database: (bytes) =>
        Effect.gen(function* () {
          yield* Stream.run(bytes, files.sink(dump, { mode: 0o600 }));
          yield* Dumper.use(({ restore: put }) => put(dump, marking));
          yield* files.remove(dump);
          yield* Ref.set(isBegun, true);
          const tables = yield* Migrations.progress;
          if (Array.isReadonlyArrayNonEmpty(tables.unknown)) {
            return yield* new Unready({ lacks: [ofProgress(tables)] });
          }
          return undefined;
        }),
      file: ({ storeId, storedAs }, size, bytes) =>
        Effect.gen(function* () {
          yield* Ref.update(count, Number.increment);
          if (storeId !== null) {
            if (Option.contains(HashMap.get(yield* Cache.get(there, storeId), storedAs), size)) {
              return yield* Stream.runDrain(bytes);
            }
            yield* Ref.update(
              taken,
              HashMap.modifyAt(storeId, (names) =>
                Option.some(Array.append(Option.getOrElse(names, Array.empty<string>), storedAs)),
              ),
            );
          }
          return yield* Effect.asVoid(disk.write(storedAs, bytes));
        }),
    });
    // The files are there before, so that `wsctl rollback` after this keeps them.
    if (!areCurrent(yield* Migrations.progress)) yield* Versions.upgrade([]);
    const atHome = yield* Ref.get(taken);
    const { madeAt } = yield* asked(found);
    yield* transaction(
      Effect.gen(function* () {
        const writer = yield* Writer;
        yield* Effect.forEach(HashMap.toEntries(atHome), ([storeId, names]) => Stores.takenHome(storeId, names));
        yield* writer
          .update(restorations)
          .set({ filesAt: yield* DateTime.now })
          .where(isNull(restorations.endedAt));
      }),
    );
    return {
      madeAt,
      files: yield* Ref.get(count),
      taken: Array.reduce(HashMap.toValues(atHome), 0, (sum, names) => sum + names.length),
    } satisfies Brought;
  }).pipe(
    Effect.scoped,
    Effect.catchCause((cause) =>
      Effect.flatMap(Ref.get(isBegun), (begun) => Effect.fail(new Unrestored({ cause, isBegun: begun }))),
    ),
  );
});
