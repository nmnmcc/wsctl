import { NodeServices } from "@effect/platform-node";
import { PgClient } from "@effect/sql-pg";
import { assert, layer } from "@effect/vitest";
import {
  Array,
  Cause,
  Config,
  Context,
  DateTime,
  Duration,
  Effect,
  FileSystem,
  HashMap,
  Layer,
  Number,
  Option,
  Order,
  Path,
  Ref,
  Stream,
  String,
  Struct,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { Tar } from "effect/encoding";
import { ChildProcess } from "effect/process";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";

import { type BackupPlan, type SftpTarget, stateOf } from "#domain/Backups";
import type { StoreId } from "#domain/Ids";
import { Email, HostName } from "#domain/Text";
import * as Backups from "#server/Backups";
import { Database } from "#server/database/Database";
import { Dumper } from "#server/database/Dumper";
import * as tables from "#server/database/schema/index";
import * as Failures from "#server/Failures";
import * as Health from "#server/Health";
import type { Place } from "#server/modules/FileStore";
import { inquiry, operation } from "#server/Operation";
import * as Envelope from "#server/security/Envelope";
import * as Directory from "#server/stores/Directory";
import { Storage } from "#server/stores/Storage";
import * as Stores from "#server/stores/Stores";
import * as Support from "#server/Support";

import * as TestDatabase from "../support/database.ts";
import { addDepartment, answerOf, upload } from "../support/desk.ts";
import { addBucketForPictures, addPicture } from "../support/files.ts";
import * as S3 from "../support/s3.ts";
import { answerWith, sealFor } from "../support/seals.ts";
import { SftpServer, type Trouble, user } from "../support/sftp.ts";
import * as World from "../support/world.ts";

const addBucket = Stores.add({
  name: "Backups",
  service: "s3",
  settings: {
    ...S3.keys,
    endpoint: "https://s3.eu-west-1.example",
    region: "eu-west-1",
    pathStyle: false,
    bucket: "wsctl-files",
    prefix: "wsctl/",
  },
});

/** What nobody has said otherwise, and nowhere to go yet. */
const usual: BackupPlan = {
  target: null,
  isElsewhere: false,
  timing: { _tag: "AfterDailyWork" },
  keepDays: 7,
  withStores: true,
  isTested: false,
};

const inBucket = (storeId: StoreId): BackupPlan => ({ ...usual, target: { _tag: "Store", storeId }, keepDays: 2 });

/** How each was made, the latest first: what became of it, and its steps with what stood against them. */
const course = Effect.map(inquiry(Backups.runs()), ({ entries }) =>
  Array.map(entries, (run) => ({
    state: stateOf(run),
    steps: Array.map(run.steps, ({ step, trouble }) => (trouble === null ? step : `${step} failed`)),
  })),
);

const at = (moment: string) => TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(moment)));

const names = Effect.map(inquiry(Backups.copies), Array.map(Struct.get("name")));

/** A server that takes the copies by SFTP, and the key of wsctl. */
const atServer = Effect.gen(function* () {
  const server = yield* SftpServer;
  yield* server.authorize(yield* Backups.makeKey());
  yield* Backups.save({
    ...usual,
    target: {
      _tag: "Sftp",
      host: HostName.make("127.0.0.1"),
      port: server.port,
      user,
      directory: "backups",
      hostKey: server.hostKey,
    },
  });
  return {
    ...server,
    is: (trouble: Trouble) => Ref.set(server.trouble, trouble),
    /** The names of all that lies there. */
    held: Effect.map(Ref.get(server.files), (files) =>
      Array.sort(Array.fromIterable(HashMap.keys(files)), Order.String),
    ),
  };
});

/** The entries of a backup, by their paths, with what they hold. Nobody but their owner reads what is unpacked. */
const unpacked = <E>(content: Stream.Stream<Uint8Array, E>) =>
  content.pipe(
    Stream.pipeThroughChannel(Tar.decode()),
    Stream.tap(({ header: { mode, path } }) =>
      Effect.sync(() => assert.strictEqual(mode, String.endsWith("/")(path) ? 0o700 : 0o600)),
    ),
    Stream.mapEffect((entry) =>
      Effect.map(Stream.mkUint8Array(entry.body), (bytes) => [entry.header.path, bytes] as const),
    ),
    Stream.runCollect,
    Effect.map(HashMap.fromIterable),
  );

/** The paths of all that is in a copy. */
const pathsOf = (name: string) =>
  Effect.map(Effect.flatMap(Backups.copy(name), unpacked), (entries) =>
    Array.sort(Array.fromIterable(HashMap.keys(entries)), Order.String),
  );

/** What the last test has found in a copy that it has restored. */
const lastFound = Effect.map(inquiry(Backups.view), ({ lastTest }) => lastTest?.found ?? undefined);

const tags = Effect.map(
  inquiry(Database.use(({ read }) => read.query.activities.findMany({ columns: { activity: true } }))),
  Array.map(({ activity }) => activity._tag),
);

/** Restores a dump into an empty database of its own, as the guide says, and answers the names of its customers, and on how much somebody works there. */
const restore = (dump: Uint8Array) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = path.join(yield* files.makeTempDirectoryScoped(), "database.dump");
    yield* files.writeFile(file, dump);
    const server = yield* SqlClient.SqlClient;
    const name = `wsctl_restored_${yield* (yield* SecureRandom.SecureRandom).uuidV4()}`;
    yield* Effect.acquireRelease(server`CREATE DATABASE ${server(name)}`, () =>
      Effect.orDie(server`DROP DATABASE ${server(name)} WITH (FORCE)`),
    );
    const address = new URL(yield* Config.String("WSCTL_TEST_DATABASE_URL"));
    address.pathname = `/${name}`;
    const restoring = yield* ChildProcess.make("pg_restore", ["--no-owner", `--dbname=${address.href}`, file]);
    assert.strictEqual(yield* restoring.exitCode, 0);
    const restoredDatabase = yield* Layer.build(
      PgClient.layerConfig({ url: Config.Redacted("WSCTL_TEST_DATABASE_URL"), database: Config.succeed(name) }),
    );
    const sql = Context.get(restoredDatabase, SqlClient.SqlClient);
    const rows = yield* sql<{ readonly name: string }>`SELECT name FROM customers`;
    const leases = yield* sql`SELECT FROM leases`;
    return { customers: Array.map(rows, Struct.get("name")), busy: leases.length };
  });

/** Beside the database of the test, on the same server. */
const restored = (dump: Uint8Array) =>
  Effect.scoped(
    Effect.flatMap(Layer.build(Layer.merge(NodeServices.layer, TestDatabase.copying)), (outside) =>
      Effect.provideContext(restore(dump), outside),
    ),
  );

layer(Layer.provideMerge(SftpServer.layer, World.layer), { buildPerTest: true })("Backups", (test) => {
  test.effect("are not made while they have nowhere to go", () =>
    Effect.gen(function* () {
      yield* Backups.order;
      assert.deepStrictEqual(yield* World.waiting, []);
      assert.deepStrictEqual(yield* names, []);
    }),
  );

  test.effect("hold the database and the files on the machine, and can be restored", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Ada Lovelace");
      const departmentId = yield* addDepartment("Support");
      yield* Support.openAsGuest(
        {
          name: "Grace Hopper",
          email: Email.make("grace@example.org"),
          language: "en",
          departmentId,
          subject: "Hosting",
          message: "How much is it?",
          answers: {},
        },
        [upload("a.txt", "kept on the machine")],
      );
      yield* Backups.save(inBucket(yield* addBucket));
      yield* Backups.order;
      assert.deepStrictEqual(yield* World.waiting, ["backup"]);
      yield* World.work;

      const [name] = yield* names;
      assert.isDefined(name);
      const entries = yield* unpacked(yield* Backups.copy(name ?? ""));
      const paths = Array.fromIterable(HashMap.keys(entries));
      const file = Option.getOrElse(
        Array.findFirst(paths, (one) => /^attachments\/./u.test(one)),
        () => "",
      );
      const content = Option.getOrElse(HashMap.get(entries, file), () => new Uint8Array());
      assert.strictEqual(new TextDecoder().decode(content), "kept on the machine");
      const dump = Option.getOrElse(HashMap.get(entries, "database.dump"), () => new Uint8Array());
      // What was under way when it was made is not under way where it is restored.
      const { busy, customers } = yield* restored(dump);
      assert.include(customers, "Ada Lovelace");
      assert.strictEqual(busy, 0);
      assert.includeMembers(yield* tags, ["BackupsPlanned", "BackupMade", "BackupTaken"]);
    }),
  );

  test.effect("can be taken at once while they have nowhere to go, and leave nothing behind", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Ada Lovelace");
      const { busy, name } = yield* Effect.scoped(
        Effect.gen(function* () {
          const copy = yield* Backups.taken;
          const entries = yield* unpacked(copy.content);
          const dump = Option.getOrElse(HashMap.get(entries, "database.dump"), () => new Uint8Array());
          const found = yield* restored(dump);
          assert.include(found.customers, "Ada Lovelace");
          return { busy: found.busy, name: copy.name };
        }),
      );
      assert.strictEqual(busy, 0);
      assert.match(name, /^wsctl-\d{8}T\d{6}Z\.tar$/u);
      // It lies nowhere, so nobody is told that there is one.
      assert.deepStrictEqual(yield* names, []);
      assert.lengthOf(
        Array.filter(yield* tags, (tag) => tag === "BackupTaken"),
        1,
      );
    }),
  );

  test.effect("are kept for as many days as the plan says, and the newest in any case", () =>
    Effect.gen(function* () {
      const storeId = yield* addBucket;
      yield* Backups.save(inBucket(storeId));
      for (const day of ["2025-01-15", "2025-01-16", "2025-01-17", "2025-01-18"]) {
        yield* World.setDay(day);
        yield* Backups.make;
        yield* World.work;
      }
      assert.deepStrictEqual(yield* names, [
        "wsctl-20250118T120000Z.tar",
        "wsctl-20250117T120000Z.tar",
        "wsctl-20250116T120000Z.tar",
      ]);
      // They lie apart from the files of wsctl, which the daily sweep looks after.
      const objects = yield* Ref.get((yield* S3.ObjectStore).objects);
      assert.isTrue(HashMap.some(objects, (_, key) => String.includes("/wsctl/backups/wsctl-2025")(key)));
      assert.strictEqual(yield* answerOf(Backups.copy("wsctl-20250115T120000Z.tar")), "NotFound");
      assert.strictEqual(yield* answerOf(Backups.copy("wsctl-20250118T120000Z.tar/../x")), "NotFound");
      assert.lengthOf(yield* course, 3, "what is known of a copy goes with it");
      // The bucket stays while backups go there.
      assert.strictEqual(yield* answerOf(operation(Stores.remove(storeId))), "in_use");
    }),
  );

  test.effect(
    "are missed once the last one is more than a day old, and until somebody says where they go or that they are made elsewhere",
    () =>
      Effect.gen(function* () {
        const nowhere = { _tag: "BackupLate", isPlanned: false, madeAt: null } as const;
        const told = Effect.map(inquiry(Health.state), ({ findings, vitals }) => ({
          backups: vitals.backups,
          missed: Array.filter(findings, ({ _tag }) => _tag === "BackupLate"),
        }));
        assert.deepStrictEqual(yield* told, { backups: null, missed: [nowhere] });

        yield* Backups.save(inBucket(yield* addBucket));
        assert.deepStrictEqual(yield* told, { backups: { madeAt: null, keyProvenAt: null }, missed: [] });
        yield* TestClock.adjust("30 hours");
        assert.deepStrictEqual(yield* told, {
          backups: { madeAt: null, keyProvenAt: null },
          missed: [{ _tag: "BackupLate", isPlanned: true, madeAt: null }],
        });

        const madeAt = yield* DateTime.now;
        yield* Backups.make;
        yield* TestClock.adjust("25 hours");
        assert.deepStrictEqual(yield* told, { backups: { madeAt, keyProvenAt: null }, missed: [] });
        yield* TestClock.adjust("5 hours");
        assert.deepStrictEqual(yield* told, {
          backups: { madeAt, keyProvenAt: null },
          missed: [{ _tag: "BackupLate", isPlanned: true, madeAt }],
        });

        yield* Backups.save(usual);
        assert.deepStrictEqual(yield* told, { backups: null, missed: [nowhere] });
        yield* Backups.save({ ...usual, isElsewhere: true });
        assert.deepStrictEqual(yield* told, { backups: null, missed: [] });
      }),
  );

  test.effect("go by SFTP to the server whose key wsctl knows, and which knows the key of wsctl", () =>
    Effect.gen(function* () {
      const server = yield* SftpServer;
      const sftp = (values: Partial<SftpTarget> = {}): BackupPlan => ({
        ...usual,
        target: {
          _tag: "Sftp",
          host: HostName.make("127.0.0.1"),
          port: server.port,
          user,
          directory: "backups",
          hostKey: server.hostKey,
          ...values,
        },
      });
      // Without a key of its own, and with one that the server does not know yet.
      assert.strictEqual(yield* answerOf(Backups.save(sftp())), "sftp_key_missing");
      const publicKey = yield* Backups.makeKey();
      assert.isTrue(String.startsWith("ssh-ed25519 ")(publicKey));
      World.isWith(yield* Effect.flip(Backups.save(sftp())), {
        rule: "file_not_written",
        detail: "127.0.0.1 does not accept the key of wsctl for backups. Is its line in ~/.ssh/authorized_keys there?",
      });
      yield* server.authorize(publicKey);
      // Another server might stand in between.
      const other = "SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU";
      World.isWith(yield* Effect.flip(Backups.save(sftp({ hostKey: other }))), { rule: "file_not_written" });
      assert.include(yield* tags, "BackupKeyMade");
      assert.notInclude(yield* tags, "BackupsPlanned");

      yield* Backups.save(sftp());
      yield* Backups.make;
      const [name] = yield* names;
      assert.isDefined(name);
      assert.isTrue(HashMap.has(yield* Ref.get(server.files), `backups/${name ?? ""}`));
      const entries = yield* unpacked(yield* Backups.copy(name ?? ""));
      assert.isTrue(HashMap.has(entries, "database.dump"));
      assert.isTrue(HashMap.has(entries, "attachments/"), "also if there is no file yet");
    }),
  );

  test.effect("go into the directory that whoever runs wsctl has named, and into none that a page names", () =>
    Effect.gen(function* () {
      const plan: BackupPlan = { ...usual, target: { _tag: "Directory" } };
      assert.strictEqual(yield* answerOf(Backups.save(plan)), "backup_directory_missing");
      assert.isNull((yield* inquiry(Backups.view)).directory);

      const files = yield* FileSystem.FileSystem;
      const directory = yield* files.makeTempDirectoryScoped();
      const copies = yield* Directory.placeOf(directory, { isOwn: false });
      const named = Effect.provideService(Storage, { ...(yield* Storage), copies });
      yield* named(Backups.save(plan));
      World.isWith(yield* named(inquiry(Backups.view)), { place: directory, directory, target: { _tag: "Directory" } });
      yield* named(Backups.make);
      const [name] = yield* named(names);
      assert.isDefined(name);
      assert.deepStrictEqual(yield* files.readDirectory(directory), [name]);
      assert.isTrue(HashMap.has(yield* unpacked(yield* named(Backups.copy(name ?? ""))), "database.dump"));

      // The disk is not mounted any more.
      yield* files.remove(directory, { recursive: true });
      World.isWith(yield* Effect.flip(named(Backups.make)), {
        reason: "Refused",
        detail: `${directory} is not there.`,
      });
    }),
  );

  test.effect("leave nothing on a server that is full", () =>
    Effect.gen(function* () {
      const server = yield* atServer;
      yield* server.is("full");
      World.isWith(yield* Effect.flip(Backups.make), { reason: "Refused" });
      assert.deepStrictEqual(yield* server.held, []);
    }),
  );

  test.effect("do not wait for a server that has stopped answering", () =>
    Effect.gen(function* () {
      const server = yield* atServer;
      yield* server.is("silent");
      const minutes = Effect.forever(
        Effect.andThen(TestClock.adjust("1 minute"), TestClock.withLive(Effect.sleep("20 millis"))),
      );
      World.isWith(yield* Effect.raceFirst(Effect.flip(Backups.make), minutes), { reason: "Unreachable" });
    }),
  );

  test.effect("leave no more than one unfinished file wherever the connection breaks off, until the next copy", () =>
    Effect.gen(function* () {
      const server = yield* atServer;
      yield* server.is("hangs_up_on_write");
      yield* Effect.forEach(Array.range(1, 3), () =>
        Effect.gen(function* () {
          World.isWith(yield* Effect.flip(Backups.make), { reason: "Unreachable" });
          yield* TestClock.adjust("10 minutes");
        }),
      );
      assert.lengthOf(yield* server.held, 1);
      assert.deepStrictEqual(yield* names, [], "half a copy is none");
      yield* server.is("none");
      yield* Backups.make;
      assert.deepStrictEqual(yield* server.held, ["backups/wsctl-20250115T123000Z.tar"]);
    }),
  );

  test.effect("are made once, whatever becomes of the old ones", () =>
    Effect.gen(function* () {
      const server = yield* atServer;
      const old = ["backups/wsctl-20250101T120000Z.tar", "backups/wsctl-20250102T120000Z.tar"];
      yield* Ref.update(server.files, (files) =>
        Array.reduce(old, files, (all, path) => HashMap.set(all, path, new Uint8Array([1]))),
      );
      yield* server.is("hangs_up_on_remove");
      const madeAt = yield* DateTime.now;
      const ended = yield* Effect.exit(World.handle({ _tag: "Backup" }, 1));
      assert.strictEqual(ended._tag, "Success", "the copy is there, so the job is done");
      assert.deepStrictEqual((yield* inquiry(Health.state)).vitals.backups, { madeAt, keyProvenAt: null });
      const all = [...old, "backups/wsctl-20250115T120000Z.tar"];
      assert.deepStrictEqual(yield* server.held, all);
      yield* World.work;
      assert.deepStrictEqual(yield* server.held, all);
      yield* server.is("none");
      yield* Backups.prune;
      assert.deepStrictEqual(yield* server.held, ["backups/wsctl-20250115T120000Z.tar"]);
    }),
  );

  test.effect("are read again, and are none if that is not what was written", () =>
    Effect.gen(function* () {
      const server = yield* atServer;
      yield* server.is("spoils");
      World.isWith(yield* Effect.flip(Backups.make), { reason: "Unreachable" });
      assert.deepStrictEqual(yield* server.held, [], "a wrong copy does not stay");
      yield* TestClock.adjust("1 minute");
      yield* server.is("full");
      yield* Effect.flip(Backups.make);
      assert.deepStrictEqual(yield* course, [
        { state: "failed", steps: ["dump", "connect", "write failed"] },
        { state: "failed", steps: ["dump", "connect", "write", "verify failed"] },
      ]);
      World.isWith(yield* inquiry(Backups.view), { failures: 2, madeAt: null, place: "127.0.0.1" });

      yield* TestClock.adjust("1 minute");
      yield* server.is("none");
      const madeAt = yield* DateTime.now;
      yield* Backups.make;
      assert.deepStrictEqual((yield* course)[0], { state: "verified", steps: ["dump", "connect", "write", "verify"] });
      World.isWith(yield* inquiry(Backups.view), { failures: 0, madeAt });
    }),
  );

  test.effect("that cannot be restored change nothing, and say why", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const sql = yield* SqlClient.SqlClient;
      const { dump, restore: putBack } = yield* Dumper;
      // This belongs to no schema, so it is still there when the one of the backup comes.
      yield* Effect.orDie(sql`create publication everything`);
      const file = yield* files.makeTempFileScoped();
      yield* dump(file);
      const { detail } = yield* Effect.flip(putBack(file));
      assert.include(detail, 'publication "everything" already exists');
      assert.notInclude(detail, "drop cascades");
      assert.strictEqual(yield* Database.use(({ read }) => read.$count(tables.currencies)), 2);
    }),
  );

  test.effect("take the place of all that is there, and leave nothing of it", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const sql = yield* SqlClient.SqlClient;
      const { dump, restore: putBack } = yield* Dumper;
      const schemas = Effect.map(
        Effect.orDie(sql<{ name: string }>`select nspname as name from pg_namespace order by nspname`),
        Array.map(({ name }) => name),
      );
      const before = yield* schemas;
      const file = yield* files.makeTempFileScoped();
      yield* dump(file);
      yield* World.addCustomer("Ada Lovelace");
      yield* Effect.orDie(sql`create schema elsewhere`);
      yield* Effect.orDie(sql`create table elsewhere.notes (text text)`);
      yield* putBack(file);
      assert.strictEqual(yield* Database.use(({ read }) => read.$count(tables.customers)), 0);
      assert.deepStrictEqual(yield* schemas, before);
    }),
  );

  test.effect("tell how large they are, and of what version", () =>
    Effect.gen(function* () {
      yield* atServer;
      yield* Backups.make;
      const [run] = (yield* inquiry(Backups.runs())).entries;
      const [copy] = yield* inquiry(Backups.copies);
      assert.isDefined(run);
      assert.strictEqual(run?.name, copy?.name);
      assert.strictEqual(run?.writtenBytes, copy?.size);
      assert.isAbove(run?.databaseBytes ?? 0, 0);
      assert.strictEqual(run?.attachmentBytes, 0);
      assert.match(run?.version ?? "", /^\d+\.\d+\.\d+/u);
    }),
  );

  test.effect("that failed are no failed work any more once there is one", () =>
    Effect.gen(function* () {
      const server = yield* atServer;
      const failed = Effect.map(inquiry(Failures.list({})), ({ entries }) => Array.map(entries, ({ task }) => task));
      yield* server.is("full");
      yield* World.handle({ _tag: "Backup" }, 1);
      assert.deepStrictEqual(yield* failed, ["backup"]);
      yield* server.is("none");
      yield* Backups.make;
      assert.deepStrictEqual(yield* failed, []);
    }),
  );

  test.effect("are made once a day at an hour of their own, if they have one, and not after the daily work then", () =>
    Effect.gen(function* () {
      yield* World.setRules({ timeZone: "Europe/Berlin" });
      const next = Effect.map(inquiry(Backups.view), ({ nextAt }) =>
        nextAt === null ? null : DateTime.formatIso(nextAt),
      );
      const asks = Effect.map(
        World.waiting,
        Array.filter((task) => task === "backup"),
      );
      yield* at("2025-03-28T10:00:00Z");
      yield* Backups.save({ ...inBucket(yield* addBucket), timing: { _tag: "AtHours", hour: 5, every: 24 } });
      assert.strictEqual(yield* World.dailyWork, 0);
      // The hour has passed when it is chosen, and the clocks are set to summer time in the night after the next.
      yield* Backups.orderOnTime;
      assert.isEmpty(yield* asks);
      assert.strictEqual(yield* next, "2025-03-29T04:00:00.000Z");

      yield* at("2025-03-29T03:59:00Z");
      yield* Backups.orderOnTime;
      assert.isEmpty(yield* asks);
      yield* at("2025-03-29T04:00:00Z");
      yield* Backups.orderOnTime;
      yield* Backups.orderOnTime;
      assert.lengthOf(yield* asks, 1);
      yield* World.work;
      assert.lengthOf(yield* names, 1);
      yield* Backups.orderOnTime;
      assert.isEmpty(yield* asks);
      assert.strictEqual(yield* next, "2025-03-30T03:00:00.000Z");
    }),
  );

  test.effect("are planned for a place only once it was tried, which can be done before", () =>
    Effect.gen(function* () {
      const target = { _tag: "Store", storeId: yield* addBucket } as const;
      const { isDown } = yield* S3.ObjectStore;
      yield* Backups.attempt(target);
      yield* Ref.set(isDown, true);
      const failed = yield* Effect.flip(Backups.attempt(target));
      World.isWith(failed, { reason: "Unreachable", system: "Backups" });
      World.isWith(yield* inquiry(Backups.view), { target: null, place: null, nextAt: null });
      yield* Ref.set(isDown, false);
      yield* Backups.save({ ...usual, target, keepDays: 30 });
      World.isWith(yield* inquiry(Backups.view), {
        timing: { _tag: "AfterDailyWork" },
        keepDays: 30,
        place: "Backups",
        // The daily work begins at 3 o'clock.
        nextAt: DateTime.makeUnsafe("2025-01-15T03:00:00Z"),
      });

      yield* Backups.save(usual);
      assert.include(yield* tags, "BackupsStopped");
    }),
  );

  test.effect("are made every few hours, and after two days only the last of each day stays", () =>
    Effect.gen(function* () {
      yield* World.setRules({ timeZone: "Europe/Berlin" });
      const next = Effect.map(inquiry(Backups.view), ({ nextAt }) =>
        nextAt === null ? null : DateTime.formatIso(nextAt),
      );
      yield* at("2025-01-15T12:30:00Z");
      const plan: BackupPlan = { ...inBucket(yield* addBucket), timing: { _tag: "AtHours", hour: 20, every: 6 } };
      yield* Backups.save({ ...plan, keepDays: 4 });
      // At 2, 8, 14 and 20 o'clock in Berlin.
      assert.strictEqual(yield* next, "2025-01-15T13:00:00.000Z");
      const isLate = Effect.map(inquiry(Backups.state), (state) => state?.isLate);
      for (const hour of Array.range(13, 13 + 60)) {
        yield* at("2025-01-15T00:00:00Z");
        yield* TestClock.adjust(Duration.hours(hour));
        yield* Backups.orderOnTime;
        yield* World.work;
      }
      // It is 1 o'clock on the 18th.
      assert.strictEqual(yield* next, "2025-01-18T07:00:00.000Z");
      assert.deepStrictEqual(yield* names, [
        "wsctl-20250118T010000Z.tar",
        "wsctl-20250117T190000Z.tar",
        "wsctl-20250117T130000Z.tar",
        "wsctl-20250117T070000Z.tar",
        "wsctl-20250117T010000Z.tar",
        "wsctl-20250116T190000Z.tar",
        "wsctl-20250116T130000Z.tar",
        "wsctl-20250116T070000Z.tar",
        "wsctl-20250116T010000Z.tar",
        "wsctl-20250115T190000Z.tar",
      ]);
      const [newest, , , , , last, sixth] = yield* inquiry(Backups.copies);
      assert.deepStrictEqual(
        Array.map([newest, last, sixth], (copy) => copy && DateTime.formatIso(copy.keptUntil)),
        ["2025-01-22T01:00:00.000Z", "2025-01-20T19:00:00.000Z", "2025-01-18T13:00:00.000Z"],
      );
      assert.isFalse(yield* isLate);
      yield* TestClock.adjust("9 hours");
      assert.isTrue(yield* isLate, "the next one should have come after six hours");
    }),
  );

  test.effect("are sealed for a key that wsctl does not have, and only once somebody has shown that they have it", () =>
    Effect.gen(function* () {
      const key = yield* Envelope.keyLike("");
      const { recipient } = key;
      const seal = Effect.map(inquiry(Backups.view), Struct.get("seal"));
      const misspelt = `${String.slice(0, -1)(recipient)}${String.endsWith("q")(recipient) ? "p" : "q"}`;
      assert.strictEqual(yield* answerOf(Backups.challenge({ recipient: misspelt })), "recipient_unfit");

      // Whoever asks gets no further, and neither does whoever makes something up.
      yield* Backups.save({ ...inBucket(yield* addBucket), isTested: true });
      const answer = yield* answerWith(key);
      const now = DateTime.toEpochMillis(yield* DateTime.now);
      const other = yield* Envelope.keyLike("");
      const another = yield* answerWith(other);
      yield* Effect.forEach(
        ["", "yes", `${now}`, `${now}.`, `${now + 1}.${String.split(".")(answer)[1]}`, another],
        (said) =>
          Effect.gen(function* () {
            assert.strictEqual(yield* answerOf(Backups.seal({ recipient, answer: said })), "seal_unproven", said);
          }),
      );
      assert.isNull(yield* seal);
      yield* Backups.make;
      assert.deepStrictEqual(yield* names, ["wsctl-20250115T120000Z.tar"]);

      yield* TestClock.adjust("2 hours");
      yield* Backups.seal({ recipient, answer });
      assert.deepStrictEqual(yield* seal, { recipient, provenAt: DateTime.makeUnsafe("2025-01-15T12:00:00Z") });
      yield* Backups.make;
      const [name = ""] = yield* names;
      assert.strictEqual(name, "wsctl-20250115T140000Z.tar.age");
      const content = yield* Stream.mkUint8Array(yield* Backups.copy(name));
      assert.isTrue(Envelope.isClosed(content));
      const entries = yield* unpacked(Envelope.open([key.identity])(Stream.make(content)));
      assert.isTrue(HashMap.has(entries, "database.dump"));
      World.isWith(yield* Effect.flip(Stream.runDrain(Envelope.open([other.identity])(Stream.make(content)))), {
        reason: "Refused",
      });
      assert.includeMembers(yield* tags, ["BackupsPlanned", "BackupsSealed"]);
    }),
  );

  test.effect("say when somebody last had the key, which no test of theirs does", () =>
    Effect.gen(function* () {
      const key = yield* Envelope.keyLike("");
      const { recipient } = key;
      const provenAt = Effect.map(inquiry(Backups.view), ({ seal }) => seal && DateTime.formatIso(seal.provenAt));
      yield* Backups.save({ ...inBucket(yield* addBucket), isTested: true });
      yield* sealFor(key);

      yield* TestClock.adjust("8 days");
      yield* Backups.make;
      World.isWith(yield* lastFound, { files: 0, lost: 0 });
      assert.strictEqual(yield* provenAt, "2025-01-15T12:00:00.000Z");

      // What was opened long ago says nothing of today.
      const kept = yield* answerWith(key);
      yield* TestClock.adjust("25 hours");
      assert.strictEqual(yield* answerOf(Backups.seal({ recipient, answer: kept })), "seal_unproven");
      assert.strictEqual(yield* provenAt, "2025-01-15T12:00:00.000Z");
      yield* sealFor(key);
      assert.strictEqual(yield* provenAt, "2025-01-24T13:00:00.000Z");
      const { vitals } = yield* inquiry(Health.state);
      assert.deepStrictEqual(vitals.backups?.keyProvenAt, DateTime.makeUnsafe("2025-01-24T13:00:00Z"));

      // Another plan leaves the key as it is, and without a plan it stays as well.
      yield* Backups.save(usual);
      assert.strictEqual(yield* provenAt, "2025-01-24T13:00:00.000Z");

      yield* Backups.unseal;
      assert.isNull(yield* provenAt);
      World.isWith(yield* Effect.flip(Backups.unseal), { _tag: "NotFound" });
      assert.includeMembers(yield* tags, ["BackupsSealed", "BackupSealProven", "BackupsUnsealed"]);
    }),
  );

  test.effect("are sealed for no key in the database without the moment at which somebody had it", () =>
    Effect.gen(function* () {
      yield* Backups.save(usual);
      const { recipient } = yield* Envelope.keyLike("");
      const sql = yield* SqlClient.SqlClient;
      const error = yield* Effect.flip(sql`update backup_plan set sealed_for = ${recipient}`);
      assert.include(Cause.pretty(Cause.fail(error)), "backup_plan_seal");
    }),
  );

  test.effect("have the files of stores as well, as far as wsctl knows of them, unless the plan leaves them out", () =>
    Effect.gen(function* () {
      const storeId = yield* addBucketForPictures;
      const { storedAs } = yield* addPicture("in the bucket");
      // Somebody else keeps something in the same place.
      yield* (yield* Stores.placeOf(storeId)).write("strange.txt", Stream.make(new Uint8Array([1])));
      yield* Backups.save({ ...inBucket(storeId), isTested: true });
      yield* Backups.make;
      const [first = ""] = yield* names;
      assert.deepStrictEqual(yield* pathsOf(first), [
        "attachments/",
        "database.dump",
        `stores/${storeId}/`,
        `stores/${storeId}/${storedAs}`,
      ]);
      World.isWith(yield* lastFound, { files: 1, lost: 0 });

      yield* TestClock.adjust("1 day");
      yield* Backups.save({ ...inBucket(storeId), withStores: false });
      yield* Backups.make;
      const [second = ""] = yield* names;
      assert.deepStrictEqual(yield* pathsOf(second), ["attachments/", "database.dump"]);
    }),
  );

  test.effect("are tested beside the database in use, and never in the place of one that wsctl has not made", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const sql = yield* SqlClient.SqlClient;
      const { dump, restoreBeside } = yield* Dumper;
      const [current] = yield* Effect.orDie(sql<{ name: string }>`select current_database() as name`);
      const beside = `${current?.name ?? ""}_test`;
      const there = Effect.orDie(
        sql<{ oid: number; mark: string | null }>`
          select oid, shobj_description(oid, 'pg_database') as mark from pg_database where datname = ${beside}
        `,
      );
      const create = Effect.orDie(sql`create database ${sql(beside)} template template0`);
      const drop = Effect.orDie(sql`drop database if exists ${sql(beside)} with (force)`);
      yield* Effect.addFinalizer(() => drop);

      yield* create;
      const before = yield* there;
      yield* Backups.save({ ...inBucket(yield* addBucket), isTested: true });
      yield* Backups.make;
      assert.deepStrictEqual(yield* there, before, "it is somebody else's");
      const { lastTest } = yield* inquiry(Backups.view);
      assert.isNull(lastTest?.found ?? null);
      assert.include(lastTest?.trouble?._tag === "Elsewhere" ? lastTest.trouble.detail : "", "wsctl has not made");

      yield* drop;
      const file = yield* files.makeTempFileScoped();
      yield* dump(file);
      const [made] = yield* Effect.scoped(Effect.andThen(restoreBeside(file), there));
      assert.isDefined(made);
      assert.isEmpty(yield* there);

      // One was left behind, as the program has ended in between.
      yield* create;
      yield* Effect.orDie(sql`comment on database ${sql(beside)} is ${sql.literal(`'${made?.mark ?? ""}'`)}`);
      yield* Effect.scoped(restoreBeside(file));
      assert.isEmpty(yield* there);
    }),
  );

  test.effect("are restored to test them only if they are still what wsctl has written", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* files.makeTempDirectoryScoped();
      const copies = yield* Directory.placeOf(directory, { isOwn: false });
      const storage = yield* Storage;
      const writing = (place: Place) => Effect.provideService(Storage, { ...storage, copies: place });
      const plan: BackupPlan = { ...usual, target: { _tag: "Directory" } };
      yield* World.addCustomer("Ada Lovelace");
      yield* writing(copies)(Effect.andThen(Backups.save(plan), Backups.make));
      const [earlier = ""] = yield* files.readDirectory(directory);
      const strange = yield* files.readFile(path.join(directory, earlier));

      const sealing = Effect.flatMap(Envelope.keyLike(""), sealFor);
      yield* Effect.forEach([Effect.void, sealing], (before) =>
        Effect.gen(function* () {
          yield* TestClock.adjust("8 days");
          yield* before;
          // Whoever can write there waits until wsctl has looked at it.
          const readings = yield* Ref.make(0);
          const swapping: Place = {
            ...copies,
            read: (name) =>
              Stream.unwrap(
                Effect.map(Ref.getAndUpdate(readings, Number.increment), (times) =>
                  times === 0 ? copies.read(name) : Stream.make(strange),
                ),
              ),
          };
          yield* writing(copies)(Backups.save({ ...plan, isTested: true }));
          yield* writing(swapping)(Backups.make);
          assert.strictEqual(yield* Ref.get(readings), 2);
          const { lastTest } = yield* inquiry(Backups.view);
          assert.isNotNull(lastTest);
          assert.isNull(lastTest?.found ?? null, "nothing of it has come into a database");
        }),
      );
    }),
  );

  test.effect("are restored once a week to test them, and staff hear of it if that fails", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Ada Lovelace");
      yield* Backups.save({ ...inBucket(yield* addBucket), isTested: true });
      const failures = Effect.map(inquiry(Health.state), ({ findings }) =>
        Array.filter(findings, ({ _tag }) => _tag === "RestoreFailed"),
      );
      const tested = Effect.map(inquiry(Backups.runs()), ({ entries }) =>
        Array.map(entries, ({ test: came }) => (came === null ? null : (came.found ?? "failed"))),
      );
      const well = { customers: 1, invoices: 0, files: 0, lost: 0 };
      yield* Backups.make;
      assert.deepStrictEqual(yield* tested, [well]);
      assert.isEmpty(yield* failures);
      assert.include((yield* inquiry(Health.state)).fine, "RestoreFailed");

      yield* TestClock.adjust("1 day");
      yield* Backups.make;
      assert.deepStrictEqual(yield* tested, [null, well], "it was tested yesterday");

      // A record names a file that somebody has removed behind the back of wsctl.
      const { storedAs } = yield* addPicture("a picture");
      yield* (yield* Storage).disk.remove(storedAs);
      yield* TestClock.adjust("6 days");
      yield* Backups.make;
      assert.deepStrictEqual((yield* tested)[0], { ...well, lost: 1 });
      World.isWith((yield* failures)[0], { lost: 1, trouble: null });
      // The copy is there, whatever its test says.
      World.isWith(yield* inquiry(Backups.view), { failures: 0, madeAt: yield* DateTime.now });
    }),
  );
});
