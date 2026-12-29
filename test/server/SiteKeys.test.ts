import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, String } from "effect";

import type { SshKey } from "#domain/SshKey";
import { Database } from "#server/database/Database";
import type * as Panel from "#server/modules/Panel";
import * as Provisioning from "#server/Provisioning";
import * as SiteKeys from "#server/SiteKeys";

import { edKey } from "../support/keys.ts";
import * as World from "../support/world.ts";

const fingerprint = "SHA256:ZIxlVWCs1hjCzqWdVLLafq8xD/oqnRy13gmChJRTJnU";

const held = (keys: ReadonlyArray<Panel.AccountKey> | null) =>
  Effect.flatMap(World.Outside, ({ sshKeys }) => Ref.set(sshKeys, keys));

/** What the panel was told to do with keys. */
const orders = Effect.map(
  Effect.flatMap(World.Outside, ({ calls }) => Ref.get(calls)),
  Array.filter(String.startsWith("key ")),
);

const noted = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "desc" }, limit: 4 })),
  (all) =>
    Array.filter(
      Array.map(all, ({ activity }) => activity._tag),
      String.startsWith("SshKey"),
    ),
);

const setting = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const { id } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  return { subject: { customerId, id }, as: World.asCustomer(customerId) };
});

const wanted = (name: string, key: SshKey = edKey) => ({ name, key });

layer(World.layer, { buildPerTest: true })("The SSH keys of a website", (test) => {
  test.effect("are told as people tell them apart, added under a name, and taken away again", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      assert.deepStrictEqual(yield* as(SiteKeys.view(subject)), { keys: [] });
      yield* as(SiteKeys.add(subject, wanted("jo laptop")));
      assert.deepStrictEqual(yield* as(SiteKeys.view(subject)), {
        keys: [{ id: "jo laptop", name: "jo laptop", addedAt: null, type: "ED25519", fingerprint }],
      });
      yield* as(SiteKeys.remove(subject, "jo laptop"));
      assert.deepStrictEqual(yield* as(SiteKeys.view(subject)), { keys: [] });
      assert.deepStrictEqual(yield* orders, ["key jo laptop of example.com", "key jo laptop of example.com removed"]);
      assert.deepStrictEqual(yield* noted, ["SshKeyRemoved", "SshKeyAdded"]);
    }),
  );

  test.effect("are not added twice, nor under a name that is taken, nor where nobody gets in by SSH", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* held([{ id: "1", name: "office", addedAt: null, said: { type: null, fingerprint: "SHA256:other" } }]);
      const refusal = (name: string) => Effect.flip(as(SiteKeys.add(subject, wanted(name))));
      World.isWith(yield* refusal("office"), { _tag: "Refused", rule: "ssh_key_name_taken" });
      yield* as(SiteKeys.add(subject, wanted("laptop")));
      World.isWith(yield* refusal("phone"), { _tag: "Refused", rule: "ssh_key_known" });
      yield* held(null);
      World.isWith(yield* refusal("phone"), { _tag: "Refused", rule: "ssh_not_offered" });
      assert.deepStrictEqual(yield* as(SiteKeys.view(subject)), { keys: null });
    }),
  );

  test.effect("are taken away only if the panel lists them for this very account and can tell them apart", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      const nameless = { id: null, name: "", addedAt: null, said: { type: null, fingerprint } };
      yield* held([nameless, nameless]);
      assert.lengthOf((yield* as(SiteKeys.view(subject))).keys ?? [], 1);
      const failure = yield* Effect.flip(as(SiteKeys.remove(subject, "someone")));
      assert.strictEqual(failure._tag, "NotFound");
      assert.deepStrictEqual(yield* orders, []);
    }),
  );

  test.effect("are those of its customer alone, and out of reach while it is suspended", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      const { id: other } = yield* World.addCustomer();
      const foreign = { customerId: other, id: subject.id };
      const seen = yield* Effect.flip(World.asCustomer(other)(SiteKeys.view(foreign)));
      assert.strictEqual(seen._tag, "NotFound");
      const added = yield* Effect.flip(World.asCustomer(other)(SiteKeys.add(foreign, wanted("mine"))));
      assert.strictEqual(added._tag, "NotFound");
      yield* Provisioning.work(subject, World.suspending("Unpaid"));
      World.isWith(yield* as(Provisioning.abilities(subject)), { keys: false });
      yield* Effect.flip(as(SiteKeys.add(subject, wanted("mine"))));
      assert.deepStrictEqual(yield* orders, []);
    }),
  );
});
