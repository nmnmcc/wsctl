import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Predicate, Ref, Stream } from "effect";
import { TestClock } from "effect/testing";

import { CalendarDate } from "#domain/CalendarDate";
import type { SiteBackup } from "#domain/SiteBackups";
import { Failure } from "#plugin/index";
import { Database } from "#server/database/Database";
import type * as Panel from "#server/modules/Panel";
import * as Provisioning from "#server/Provisioning";
import * as SiteBackups from "#server/SiteBackups";

import * as World from "../support/world.ts";

const at = DateTime.makeUnsafe;

const backup = (id: string, madeAt: SiteBackup["madeAt"]): SiteBackup => ({
  id,
  madeAt,
  parts: ["files", "databases", "mail"],
  megabytes: 1228.8,
});
const older = backup("older", at("2025-01-13T02:00:00Z"));
const later = backup("later", at("2025-01-14T02:00:00Z"));
const fresh = backup("fresh", at("2025-01-15T12:00:10Z"));

const outside = <A, E, R>(how: (outside: World.Outside["Service"]) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(World.Outside, how);

/** What the panel says that it has, and what became of what was brought back. */
const held = (
  backups: ReadonlyArray<SiteBackup>,
  { most = null, restored = "running" }: { readonly most?: number | null; readonly restored?: Panel.RestoreState } = {},
) => outside(({ backups: ref }) => Ref.set(ref, { backups, most, restored }));

const trouble = (error: Failure.ModuleError | undefined) => outside((all) => Ref.set(all.trouble, error));

/** What the panel was told to do at the backups. */
const orders = Effect.map(
  outside(({ calls }) => Ref.get(calls)),
  Array.filter((call) => /^(backup|restore) /.test(call)),
);

/** What the log says of the backups, the latest first. */
const noted = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "desc" }, limit: 6 })),
  (all) =>
    Array.filter(
      Array.map(all, ({ activity }) => activity._tag),
      (tag) => /^Site(Backup|Restore)/.test(tag),
    ),
);

const setting = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  const { id: customerId } = yield* World.addCustomer();
  const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  yield* held([older, later]);
  return { customerId, subject: { customerId, id: service.id }, as: World.asCustomer(customerId) };
});

const files = { parts: ["files"], savesFirst: false } as const;

layer(World.layer, { buildPerTest: true })("The backups of a service", (test) => {
  test.effect("are told by the panel, the latest first", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      assert.deepStrictEqual(yield* as(SiteBackups.view(subject)), {
        backups: [later, older],
        most: null,
        turns: [{ _tag: "Daily", weekdays: [1, 3, 5], kept: 5 }],
        // It is a Wednesday, and none was made on it yet.
        next: CalendarDate.make("2025-01-15"),
        makes: true,
        allowed: null,
        restores: true,
        downloads: true,
        packs: ["website", "mail"],
        always: ["databases"],
        passwords: ["mail"],
        keptFor: 7,
        run: null,
      });
      // Some panels tell only the day of a backup.
      yield* held([later, backup("day", CalendarDate.make("2025-01-15"))]);
      assert.strictEqual((yield* as(SiteBackups.view(subject))).backups[0]?.id, "day");
    }),
  );

  test.effect("are made when a customer orders one, which goes on until it is there", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteBackups.make(subject));
      assert.strictEqual((yield* as(SiteBackups.view(subject))).run?.step, "making");
      assert.deepStrictEqual(yield* orders, []);
      const second = yield* Effect.flip(as(SiteBackups.make(subject)));
      assert.isTrue(Predicate.isTagged(second, "Refused") && second.rule === "action_in_progress");

      yield* SiteBackups.run;
      assert.deepStrictEqual(yield* orders, ["backup example.com"]);
      yield* TestClock.adjust("1 minute");
      yield* SiteBackups.run;
      assert.strictEqual((yield* as(SiteBackups.view(subject))).run?.step, "making");

      yield* held([older, later, fresh]);
      yield* TestClock.adjust("1 minute");
      yield* SiteBackups.run;
      const { run } = yield* as(SiteBackups.view(subject));
      assert.strictEqual(run?.step, "done");
      assert.isNotNull(run?.endedAt);
      assert.deepStrictEqual(yield* orders, ["backup example.com"]);
      assert.deepStrictEqual(yield* noted, ["SiteBackupOrdered"]);
    }),
  );

  test.effect("bring back what was chosen, with what the panel never leaves out", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteBackups.restore(subject, "older", files));
      yield* SiteBackups.run;
      assert.deepStrictEqual(yield* orders, ["restore example.com older files,databases"]);
      yield* TestClock.adjust("1 minute");
      yield* SiteBackups.run;
      assert.strictEqual((yield* as(SiteBackups.view(subject))).run?.step, "restoring");
      yield* held([older, later], { restored: "done" });
      yield* TestClock.adjust("1 minute");
      yield* SiteBackups.run;
      const { run } = yield* as(SiteBackups.view(subject));
      assert.strictEqual(run?.step, "done");
      assert.deepStrictEqual(run?.restores?.madeAt, older.madeAt);
      assert.deepStrictEqual(yield* noted, ["SiteRestored", "SiteRestoreOrdered"]);
    }),
  );

  test.effect("are brought back only once what is there now is saved", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteBackups.restore(subject, "older", { ...files, savesFirst: true }));
      yield* SiteBackups.run;
      yield* TestClock.adjust("10 minutes");
      yield* SiteBackups.run;
      assert.deepStrictEqual(yield* orders, ["backup example.com"]);
      yield* held([older, later, fresh]);
      yield* TestClock.adjust("1 minute");
      yield* SiteBackups.run;
      yield* SiteBackups.run;
      assert.deepStrictEqual(yield* orders, ["backup example.com", "restore example.com older files,databases"]);
    }),
  );

  test.effect("are not saved first if the one that is wanted would give way", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* held([older, later], { most: 2 });
      const refused = yield* Effect.flip(as(SiteBackups.restore(subject, "older", { ...files, savesFirst: true })));
      assert.isTrue(Predicate.isTagged(refused, "Refused") && refused.rule === "backup_gives_way");
      yield* as(SiteBackups.restore(subject, "later", { ...files, savesFirst: true }));
    }),
  );

  test.effect("wait for a panel that does not answer, and end with one that refuses", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteBackups.restore(subject, "older", files));
      yield* trouble(new Failure.ModuleError({ reason: "Unreachable", detail: "gone" }));
      yield* SiteBackups.run;
      yield* trouble(undefined);
      assert.strictEqual((yield* as(SiteBackups.view(subject))).run?.step, "restoring");
      yield* trouble(new Failure.ModuleError({ reason: "Refused", detail: "no" }));
      yield* TestClock.adjust("1 minute");
      yield* SiteBackups.run;
      yield* trouble(undefined);
      assert.strictEqual((yield* as(SiteBackups.view(subject))).run?.step, "failed");
      assert.deepStrictEqual(yield* orders, []);
      assert.deepStrictEqual(yield* noted, ["SiteRestoreFailed", "SiteRestoreOrdered"]);
      // Whoever wants to can try again.
      yield* as(SiteBackups.restore(subject, "older", files));
    }),
  );

  test.effect("are given up after a day of which nothing came", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteBackups.make(subject));
      yield* SiteBackups.run;
      yield* TestClock.adjust("25 hours");
      yield* SiteBackups.run;
      assert.strictEqual((yield* as(SiteBackups.view(subject))).run?.step, "failed");
      assert.deepStrictEqual(yield* noted, ["SiteBackupFailed", "SiteBackupOrdered"]);
    }),
  );

  test.effect("are there as files, of which the log knows, also while the service is suspended", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* Provisioning.work(subject, World.suspending("Unpaid"));
      World.isWith(yield* as(SiteBackups.view(subject)), {
        makes: false,
        restores: false,
        downloads: true,
        packs: ["website", "mail"],
      });
      const { content, name } = yield* as(SiteBackups.download(subject, "older"));
      assert.strictEqual(yield* Stream.mkString(Stream.decodeText(content)), "older of example.com");
      // The panel had written a path.
      assert.strictEqual(name, "..-older-of-example.com.tar.gz");
      yield* as(SiteBackups.pack(subject, "mail"));
      assert.deepStrictEqual(yield* noted, ["SiteBackupDownloaded", "SiteBackupDownloaded"]);
      const refused = yield* Effect.all([
        Effect.flip(as(SiteBackups.make(subject))),
        Effect.flip(as(SiteBackups.restore(subject, "older", files))),
      ]);
      assert.deepStrictEqual(
        Array.map(refused, (failure) => ("rule" in failure ? failure.rule : failure._tag)),
        ["service_not_active", "service_not_active"],
      );
      assert.deepStrictEqual(yield* orders, []);
    }),
  );

  test.effect("are handed out only so often in a day", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* Effect.forEach(Array.range(1, 10), () => as(SiteBackups.download(subject, "older")));
      assert.strictEqual((yield* Effect.flip(as(SiteBackups.pack(subject, "website"))))._tag, "TooMany");
    }),
  );

  test.effect("are never those of others, and nothing is brought back that a backup does not have", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      const { id: other } = yield* World.addCustomer();
      const theirs = { customerId: other, id: subject.id };
      yield* held([{ ...older, parts: ["files"] }]);
      const failures = yield* Effect.all([
        Effect.flip(World.asCustomer(other)(SiteBackups.view(theirs))),
        Effect.flip(World.asCustomer(other)(SiteBackups.make(theirs))),
        Effect.flip(World.asCustomer(other)(SiteBackups.restore(theirs, "older", files))),
        Effect.flip(World.asCustomer(other)(SiteBackups.download(theirs, "older"))),
        Effect.flip(World.asCustomer(other)(SiteBackups.pack(theirs, "website"))),
        Effect.flip(as(SiteBackups.download(subject, "elsewhere"))),
        Effect.flip(as(SiteBackups.restore(subject, "elsewhere", files))),
        Effect.flip(as(SiteBackups.restore(subject, "older", { ...files, parts: ["mail"] }))),
      ]);
      assert.deepStrictEqual(
        Array.map(failures, ({ _tag }) => _tag),
        Array.map(failures, () => "NotFound"),
      );
      yield* SiteBackups.run;
      assert.deepStrictEqual(yield* orders, []);
    }),
  );

  test.effect("are not ordered without an end", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      const orderAndFail = Effect.gen(function* () {
        yield* as(SiteBackups.make(subject));
        yield* TestClock.adjust("1 minute");
        yield* held([older, later, backup(DateTime.formatIso(yield* DateTime.now), yield* DateTime.now)]);
        yield* SiteBackups.run;
        yield* TestClock.adjust("1 minute");
        yield* SiteBackups.run;
      });
      yield* Effect.repeat(orderAndFail, { times: 9 });
      const refused = yield* Effect.flip(as(SiteBackups.make(subject)));
      assert.strictEqual(refused._tag, "TooMany");
    }),
  );
});
