/** An installation that is gone with its machine, and comes back from a backup. */
import { assert, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Redacted, String } from "effect";
import { TestClock } from "effect/testing";

import * as Backups from "#server/Backups";
import { operation } from "#server/Operation";
import * as Envelope from "#server/security/Envelope";
import * as Sessions from "#server/Sessions";
import * as Directory from "#server/stores/Directory";
import { Storage } from "#server/stores/Storage";

import * as TestDatabase from "../support/database.ts";
import { addBucketForPictures, addPicture } from "../support/files.ts";
import { installed, meddle, run, untouched } from "../support/program.ts";
import { sealFor } from "../support/seals.ts";
import * as World from "../support/world.ts";

/** Makes a backup of an installation with a customer, a file on its machine and one in a bucket, and answers where it lies. */
const backedUp = Effect.fnUntraced(function* (key: Envelope.Key | null) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { ownerId } = yield* World.addCustomer("Ada Lovelace");
  yield* operation(Sessions.begin({ _tag: "User", id: ownerId }, ["password"]));
  const { storedAs: here } = yield* addPicture("on the machine");
  yield* addBucketForPictures;
  const { storedAs: elsewhere } = yield* addPicture("in the bucket");
  if (key !== null) yield* sealFor(key);
  const directory = yield* files.makeTempDirectoryScoped();
  const copies = yield* Directory.placeOf(directory, { isOwn: false });
  yield* Effect.provideService(
    Effect.andThen(
      Backups.save({
        target: { _tag: "Directory" },
        isElsewhere: false,
        timing: { _tag: "AfterDailyWork" },
        keepDays: 7,
        withStores: true,
        isTested: false,
      }),
      Backups.make,
    ),
    Storage,
    { ...(yield* Storage), copies },
  );
  const [name = ""] = yield* files.readDirectory(directory);
  return { file: path.join(directory, name), here, elsewhere, directory };
});

/** Databases beside that of the world, whose clients take their time from the real clock. */
const copying = Layer.effectContext(TestClock.withLive(Layer.build(TestDatabase.copying)));

/** Each command starts a program, and some of them make a whole database. */
const patience = 180_000;

layer(Layer.merge(World.layer, copying), { buildPerTest: true })("A backup", (test) => {
  test.effect(
    "brings everything back, and wsctl does nothing by itself until somebody lets it",
    () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const own = yield* Envelope.keyLike("");
        const { directory, elsewhere, file, here } = yield* backedUp(own);
        const env = yield* untouched;
        const tablesIn = meddle(env, (sql) => sql`select tablename from pg_tables where schemaname = 'public'`);

        const without = yield* run(["restore", file], env);
        assert.include(without.err, "sealed");
        assert.include(without.err, "The database is as it was.");
        assert.strictEqual(without.code, 65);
        assert.isEmpty(yield* tablesIn);

        const key = path.join(directory, "key.txt");
        yield* files.writeFileString(key, `# public key: ${own.recipient}\n${Redacted.value(own.identity)}\n`);
        const { code, err, out } = yield* run(["restore", file, "--key", key], env);
        assert.strictEqual(err, "");
        assert.strictEqual(code, 0);
        assert.include(out, "Files: 2.");
        // Nothing answers at the bucket, so its file is here now.
        assert.include(out, "lie on this machine now: 1.");
        const customers = yield* meddle(env, (sql) => sql<{ name: string }>`select name from customers`);
        assert.deepStrictEqual(customers, [{ name: "Ada Lovelace" }]);
        // Whoever has signed out since the backup, on a device that was stolen, is not signed in there again.
        assert.isEmpty(yield* meddle(env, (sql) => sql`select from sessions`));
        const away = yield* meddle(env, (sql) => sql`select from pictures where store_id is not null`);
        assert.isEmpty(away);
        const attachments = path.join(env.WSCTL_DATA_DIR, "attachments");
        assert.strictEqual(yield* files.readFileString(path.join(attachments, here)), "on the machine");
        assert.strictEqual(yield* files.readFileString(path.join(attachments, elsewhere)), "in the bucket");

        const again = yield* run(["restore", file, "--key", key], env);
        assert.include(again.err, "The database has something in it already.");
        assert.strictEqual(again.code, 65);

        const worked = yield* run(["work"], env);
        assert.include(worked.err, "Work paused since a restore");
        assert.strictEqual(worked.code, 65);
        const told = yield* run(["status"], env);
        assert.include(told.out, "Paused since the backup of");
      }).pipe(Effect.scoped),
    patience,
  );

  test.effect(
    "that breaks off begins anew with a whole one, and nothing else takes the place of an installation",
    () =>
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { directory, file } = yield* backedUp(null);
        const env = yield* untouched;

        // Whoever has a key has sealed their backups. This one is not theirs, or not as it was.
        const key = path.join(directory, "key.txt");
        yield* files.writeFileString(key, Redacted.value((yield* Envelope.keyLike("")).identity));
        const open = yield* run(["restore", file, "--key", key], env);
        assert.include(open.err, "not sealed");
        assert.strictEqual(open.code, 65);
        const none = path.join(directory, "none.txt");
        yield* files.writeFileString(none, "# public key: age1\n");
        const keyless = yield* run(["restore", file, "--key", none], env);
        assert.include(keyless.err, "no private key");
        assert.strictEqual(keyless.code, 65);
        assert.isEmpty(yield* meddle(env, (sql) => sql`select tablename from pg_tables where schemaname = 'public'`));

        const whole = yield* files.readFile(file);
        const half = path.join(directory, "half.tar");
        // Its end and the last file are missing.
        yield* files.writeFile(half, whole.subarray(0, whole.length - 2000));
        const broken = yield* run(["restore", half], env);
        assert.include(broken.err, "but not all of its files");
        assert.strictEqual(broken.code, 65);
        assert.strictEqual((yield* run(["restore", file], env)).code, 0);

        const other = path.join(directory, "other.tar");
        yield* files.writeFileString(other, String.repeat(2000)("no backup"));
        const strange = yield* run(["restore", other], yield* untouched);
        assert.include(strange.err, "This is no backup of wsctl");
        assert.strictEqual(strange.code, 65);

        const inUse = yield* run(["restore", file], yield* installed);
        assert.include(inUse.err, "Nothing was changed.");
        assert.strictEqual(inUse.code, 65);
      }).pipe(Effect.scoped),
    patience,
  );
});
