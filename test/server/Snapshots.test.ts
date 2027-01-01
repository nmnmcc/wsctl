/** Snapshots of a machine that its customer makes and deletes, as many as the product allows. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, DateTime, Effect, Layer, Predicate, Redacted, Ref, Schema, Struct } from "effect";
import { TestClock } from "effect/testing";

import { NotFound } from "#domain/Errors";
import { OwnAmount } from "#domain/OwnAmount";
import type { SiteBackup } from "#domain/SiteBackups";
import { HostName } from "#domain/Text";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import { Database } from "#server/database/Database";
import { inquiry, ofAccount, operation } from "#server/Operation";
import type * as Provisioning from "#server/Provisioning";
import * as Servers from "#server/Servers";
import * as Services from "#server/Services";
import * as SiteBackups from "#server/SiteBackups";

import * as World from "../support/world.ts";

const nothing = () => Effect.void;

/** The snapshots that there are, the latest last. */
class Kept extends Context.Service<Kept, Ref.Ref<ReadonlyArray<SiteBackup>>>()("test/server/Snapshots/Kept") {}

/** A hypervisor that makes a snapshot at once. */
const attic = (kept: Ref.Ref<ReadonlyArray<SiteBackup>>) =>
  Plugin.make({
    name: "attic",
    texts: {
      en: {
        about: "It keeps things.",
        panels: {
          attic: {
            label: "Attic",
            about: "The panel of the attic.",
            access: { key: { label: "Token" } },
            settings: { snapshots: { label: "Snapshots" } },
          },
        },
      },
    },
    provides: {
      panels: {
        attic: Panel.make({
          settings: Schema.Struct({ snapshots: Setting.optional(Setting.Number) }),
          access: ["key"],
          port: 443,
          usernameLength: 16,
          options: ["snapshots"],
          driver: Effect.succeed({
            test: nothing,
            open: (_, { snapshots }) => ({
              create: ({ username }: Panel.Account) => Effect.succeed({ username, data: {} }),
              earlier: () => Effect.succeedNone,
              suspend: nothing,
              unsuspend: nothing,
              terminate: nothing,
              change: nothing,
              backups: {
                all: () => Effect.map(Ref.get(kept), (backups) => ({ backups, most: null })),
                snapshots: {
                  outlast: false,
                  most: () => Effect.succeed(snapshots ?? 0),
                  make: () =>
                    Effect.flatMap(DateTime.now, (madeAt) =>
                      Ref.update(kept, (all) => [
                        ...all,
                        { id: `${all.length + 1}`, madeAt, parts: ["files" as const], megabytes: 100 },
                      ]),
                    ),
                  remove: (_account: Panel.Held, id: string) =>
                    Ref.update(
                      kept,
                      Array.filter((one) => one.id !== id),
                    ),
                },
              },
            }),
          }),
        }),
      },
    },
  });

const installed = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(Kept, (kept) => [attic(kept)]),
    ),
  ),
  Layer.provideMerge(Layer.effect(Kept, Ref.make<ReadonlyArray<SiteBackup>>([]))),
);

/** A machine whose product allows so many. */
const machine = Effect.fn(function* (snapshots: number | null) {
  yield* World.setDay("2025-01-15");
  yield* operation(
    Servers.add({
      name: "Attic",
      hostname: HostName.make("attic.example.net"),
      ip: "192.0.2.7",
      port: null,
      verified: true,
      username: "",
      nameservers: [],
      maxAccounts: null,
      maxStorage: null,
      disabled: false,
      groupName: "",
      location: "",
      monthlyCost: OwnAmount.make(0),
      publicName: "",
      checks: [],
      statusUrl: null,
      module: "attic",
      secret: Redacted.make("token"),
    }),
  );
  const productId = yield* World.addProduct({
    prices: { monthly: 0 },
    values: { module: "attic", moduleSettings: { snapshots } },
  });
  const { id: customerId } = yield* World.addCustomer();
  const { id } = yield* World.running(customerId, productId);
  return { subject: { customerId, id }, as: World.asCustomer(customerId) };
});

const ruleOf = (failure: unknown) =>
  Predicate.isTagged(failure, "Refused") && "rule" in failure ? failure.rule : null;

/** What becomes of its snapshots when the machine is made anew. */
const onReinstall = ({ customerId, id }: Provisioning.Subject) =>
  inquiry(ofAccount(customerId)(Effect.flatMap(Services.serviceOf(id), SiteBackups.onReinstall)));

/** Has what was ordered done, and a while go by. */
const later = Effect.gen(function* () {
  yield* SiteBackups.run;
  yield* TestClock.adjust("1 minute");
  yield* SiteBackups.run;
});

layer(installed, { buildPerTest: true })("The snapshots of a machine", (test) => {
  test.effect("are made and deleted by its customer, who has no more than so many, and stay as long as they like", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* machine(2);
      const shelf = as(SiteBackups.view(subject));
      assert.deepInclude(yield* shelf, { allowed: 2, backups: [], keptFor: null, makes: true });
      yield* as(SiteBackups.make(subject));
      yield* later;
      yield* as(SiteBackups.make(subject));
      yield* later;
      assert.deepStrictEqual(Array.map((yield* shelf).backups, Struct.get("id")), ["2", "1"]);
      assert.strictEqual(ruleOf(yield* Effect.flip(as(SiteBackups.make(subject)))), "snapshots_full");

      yield* TestClock.adjust("60 days");
      yield* SiteBackups.run;
      assert.strictEqual((yield* shelf).backups.length, 2);

      yield* as(SiteBackups.remove(subject, "1"));
      assert.deepStrictEqual(Array.map((yield* shelf).backups, Struct.get("id")), ["2"]);
      const last = yield* Database.use(({ read }) => read.query.activities.findFirst({ orderBy: { id: "desc" } }));
      assert.strictEqual(last?.activity._tag, "SiteBackupRemoved");
      assert.deepStrictEqual(yield* Effect.flip(as(SiteBackups.remove(subject, "1"))), new NotFound());
    }),
  );

  test.effect("are not deleted while one is made", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* machine(3);
      yield* as(SiteBackups.make(subject));
      yield* later;
      yield* as(SiteBackups.make(subject));
      assert.strictEqual(ruleOf(yield* Effect.flip(as(SiteBackups.remove(subject, "1")))), "action_in_progress");
    }),
  );

  test.effect("are for wsctl alone where the product allows none", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* machine(null);
      assert.deepInclude(yield* as(SiteBackups.view(subject)), { allowed: null, keptFor: null, makes: false });
      assert.strictEqual(ruleOf(yield* Effect.flip(as(SiteBackups.make(subject)))), "module_unavailable");
      assert.strictEqual(ruleOf(yield* Effect.flip(as(SiteBackups.remove(subject, "1")))), "module_unavailable");
    }),
  );

  test.effect("are not made by wsctl before the machine is made anew, as they would go with it", () =>
    Effect.gen(function* () {
      const { subject } = yield* machine(1);
      assert.deepStrictEqual(yield* onReinstall(subject), { snapshotFor: null, losesSnapshots: true });
    }),
  );
});
