/** The console of a machine, to which its provider lets one browser once, and wsctl nobody but the customer. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Ref, String, Struct } from "effect";

import { Database } from "#server/database/Database";
import { policy } from "#server/http/Policy";
import { inquiry, ofAccount } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import * as Provisioning from "#server/Provisioning";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const calls = World.Outside.use((outside) => Ref.get(outside.calls));
const logged = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } })),
  Array.filter(({ activity }) => activity._tag === "ConsoleOpened"),
);

layer(World.layer, { buildPerTest: true })("The console of a machine", (test) => {
  test.effect("is what its provider gives for once, and each time is in the log", () =>
    Effect.gen(function* () {
      const machine = yield* World.runningCloudMachine;
      const access = yield* Provisioning.openConsole(machine);
      assert.strictEqual(Redacted.value(access.url), "wss://console.hetzner.cloud/?token=one");
      assert.strictEqual(Redacted.value(access.password), "only-once");
      assert.strictEqual(Array.lastNonEmpty(["", ...(yield* calls)]), "console example.com");
      const [entry, ...others] = yield* logged;
      assert.isEmpty(others);
      World.isWith(entry, { customerId: machine.customerId });
      // It says whose machine it was, and nothing of what let somebody in.
      assert.sameMembers(Struct.keys(entry?.activity ?? {}), ["_tag", "service", "serviceId"]);
      const [call] = yield* Database.use(({ read }) =>
        read.query.moduleLogs.findMany({ where: { action: "console" }, orderBy: { id: "desc" } }),
      );
      const { username } = yield* World.serviceNow(machine.id);
      World.isWith(call, { module: "hetzner", request: username, response: "", failed: false });
    }),
  );

  test.effect("is at a host that the plugin names, or nobody is let to it", () =>
    Effect.gen(function* () {
      const machine = yield* World.runningCloudMachine;
      const { console } = yield* World.Outside;
      for (const url of [
        "wss://console.example.net/?token=one",
        "ws://console.hetzner.cloud/",
        "https://console.hetzner.cloud/",
      ]) {
        yield* Ref.set(console, new URL(url));
        const refused = yield* Effect.flip(Provisioning.openConsole(machine));
        World.isWith(refused, { _tag: "ModuleError", reason: "Refused" });
      }
      assert.isEmpty(yield* logged);
    }),
  );

  test.effect("is only there where the provider has one, and for a machine that runs", () =>
    Effect.gen(function* () {
      const other = yield* World.runningMachine;
      const { customerId } = yield* World.serviceNow(other.id);
      assert.strictEqual(yield* answerOf(Provisioning.openConsole({ customerId, id: other.id })), "module_unavailable");
      const machine = yield* World.runningCloudMachine;
      const { abilities } = yield* inquiry(
        ofAccount(machine.customerId)(OwnServices.view(World.contactOf(machine.customerId, ["services"]), machine.id)),
      );
      assert.isTrue(abilities.console);
      const { id: stranger } = yield* World.addCustomer("Mallory");
      assert.strictEqual(yield* answerOf(Provisioning.openConsole({ ...machine, customerId: stranger })), "NotFound");
      yield* Provisioning.terminate(machine, "asked");
      assert.strictEqual(yield* answerOf(Provisioning.openConsole(machine)), "service_not_active");
    }),
  );

  test.effect("is given twenty times in an hour, and no more", () =>
    Effect.gen(function* () {
      const machine = yield* World.runningCloudMachine;
      yield* Effect.replicateEffect(Provisioning.openConsole(machine), 20);
      assert.strictEqual((yield* Effect.flip(Provisioning.openConsole(machine)))._tag, "TooMany");
    }),
  );

  test.effect("is the only host that pages connect to besides their own, and nothing is loaded from it", () =>
    Effect.gen(function* () {
      assert.isEmpty(yield* Provisioning.consoleHosts);
      yield* World.runningCloudMachine;
      const sockets = yield* Provisioning.consoleHosts;
      assert.deepStrictEqual(sockets, ["console.hetzner.cloud"]);
      const written = policy(null, { hosts: [], isStyled: false, sockets });
      const naming = Array.filter(String.split("; ")(written), String.includes("hetzner"));
      assert.deepStrictEqual(naming, ["connect-src 'self' wss://console.hetzner.cloud"]);
    }),
  );
});
