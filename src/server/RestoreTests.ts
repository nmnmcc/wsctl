/**
 * Restores a backup beside the database in use, into one that is there for nothing else and only for as long as that takes.
 * A backup that nobody has ever restored is only hoped to be one.
 */
import { PgClient } from "@effect/sql-pg";
import { Array, Effect, FileSystem, HashSet, Layer, Path, type Redacted, Ref, Stream } from "effect";

import type { Restored } from "#domain/Backups";

import * as Archive from "./Archive.ts";
import { Database } from "./database/Database.ts";
import { Dumper } from "./database/Dumper.ts";
import * as Postgres from "./database/Postgres.ts";
import { customers, invoices } from "./database/schema/index.ts";
import type { Kept } from "./stores/Stores.ts";
import * as Stores from "./stores/Stores.ts";

const keyOf = ({ storeId, storedAs }: Kept) => `${storeId} ${storedAs}`;

/** Counts what came back. */
const count = Effect.fnUntraced(function* (
  there: ReadonlyArray<Kept>,
  { withStores }: { readonly withStores: boolean },
) {
  const { read } = yield* Database;
  const names = HashSet.fromIterable(Array.map(there, keyOf));
  const expected = Array.filter(yield* Stores.recorded, ({ storeId }) => withStores || storeId === null);
  return {
    customers: yield* Effect.orDie(read.$count(customers)),
    invoices: yield* Effect.orDie(read.$count(invoices)),
    files: there.length,
    lost: Array.filter(expected, (one) => !HashSet.has(names, keyOf(one))).length,
  } satisfies Restored;
});

/** Restores a backup, and answers what was in it. */
export const restored = Effect.fn("RestoreTests.restored")(function* (
  content: Archive.Content,
  asked: { readonly identities: ReadonlyArray<Redacted.Redacted>; readonly withStores: boolean },
) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dump = path.join(yield* Effect.orDie(files.makeTempDirectoryScoped()), "database.dump");
  const there = yield* Ref.make(Array.empty<Kept>());
  yield* Archive.unpack(content, asked.identities, {
    database: (bytes) =>
      Stream.run(bytes, files.sink(dump, { mode: 0o600 })).pipe(
        Effect.catchTag("PlatformError", (error) => Effect.die(error)),
      ),
    file: (file, _size, bytes) => Effect.andThen(Stream.runDrain(bytes), Ref.update(there, Array.append(file))),
  });
  const url = yield* Dumper.use(({ restoreBeside }) => restoreBeside(dump));
  const client = PgClient.layer({ url, maxConnections: 1, applicationName: Postgres.applicationName });
  const database = yield* Layer.build(Layer.provide(Postgres.layer, client));
  return yield* Effect.provideContext(count(yield* Ref.get(there), asked), database);
}, Effect.scoped);
