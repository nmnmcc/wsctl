import { assert, layer } from "@effect/vitest";
import { Array, Effect, HashMap, Redacted, Ref, Struct } from "effect";

import { Refused } from "#domain/Errors";
import type { Settings as Rules } from "#domain/Settings";
import { Database } from "#server/database/Database";
import * as Machines from "#server/Machines";
import { ModuleError } from "#server/modules/ModuleError";
import { Office, operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as Services from "#server/Services";
import * as Settings from "#server/Settings";

import * as Desk from "../support/desk.ts";
import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const allow = (customerActions: Rules["customerActions"]) =>
  operation(Office.use(({ settings }) => Settings.save({ ...settings, customerActions })));

const lastActivity = Database.use(({ read }) => read.query.activities.findFirst({ orderBy: { id: "desc" } }));

const calls = Effect.flatMap(World.Outside, (outside) => Ref.get(outside.calls));

layer(World.layer, { buildPerTest: true })("A virtual machine", (test) => {
  test.effect("is restarted and reinstalled by staff, which the log keeps", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      assert.deepStrictEqual((yield* Provisioning.abilities(subject)).actions, [
        "start",
        "shutdown",
        "reboot",
        "reinstall",
      ]);
      yield* Provisioning.act(subject, "reboot");
      yield* Provisioning.act(subject, "reinstall");
      assert.deepStrictEqual(Array.takeRight(yield* calls, 2), ["reboot example.com", "reinstall example.com"]);
      const last = yield* lastActivity;
      assert.deepInclude(last?.activity, { _tag: "ServiceActed", action: "reinstall" });
      assert.strictEqual(last?.actor, "system");
    }),
  );

  test.effect("is restarted by its customer only if the operator allows it", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      const { customerId } = subject;
      assert.deepStrictEqual((yield* World.asCustomer(customerId)(Provisioning.abilities(subject))).actions, []);
      const refused = yield* Effect.flip(World.asCustomer(customerId)(Provisioning.act(subject, "reboot")));
      assert.deepStrictEqual(refused, new Refused({ rule: "action_not_offered" }));

      yield* allow(["reboot"]);
      assert.deepStrictEqual((yield* World.asCustomer(customerId)(Provisioning.abilities(subject))).actions, [
        "reboot",
      ]);
      yield* World.asCustomer(customerId)(Provisioning.act(subject, "reboot"));
      const last = yield* lastActivity;
      assert.strictEqual(last?.actor, "customer");
      assert.deepInclude(last?.activity, { _tag: "ServiceActed", action: "reboot" });
      const reinstalling = yield* Effect.flip(World.asCustomer(customerId)(Provisioning.act(subject, "reinstall")));
      assert.deepStrictEqual(reinstalling, new Refused({ rule: "action_not_offered" }));
    }),
  );

  test.effect("is left alone while it is suspended", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      yield* Provisioning.suspend(subject, { _tag: "Staff", note: "" });
      const refused = yield* Effect.flip(Provisioning.act(subject, "start"));
      assert.deepStrictEqual(refused, new Refused({ rule: "service_not_active" }));
      assert.deepStrictEqual((yield* Provisioning.abilities(subject)).actions, []);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A machine whose service is suspended", (test) => {
  const suspended = Effect.gen(function* () {
    const subject = yield* World.runningMachine;
    const clerk = Desk.asAdmin(yield* Desk.addAdmin("Clara"));
    yield* clerk(Provisioning.suspend(subject, { _tag: "Staff", note: "Port scans" }));
    return { clerk, subject };
  });

  test.effect("is reinstalled by staff alone, and is off again after that", () =>
    Effect.gen(function* () {
      const { clerk, subject } = yield* suspended;
      assert.strictEqual(yield* answerOf(Machines.act(subject, "reinstall")), "service_not_active");
      yield* allow(["reinstall"]);
      const customer = World.asCustomer(subject.customerId);
      assert.strictEqual(yield* answerOf(customer(Machines.act(subject, "reinstall"))), "service_not_active");
      assert.deepStrictEqual((yield* customer(Provisioning.abilities(subject))).actions, []);
      yield* clerk(Machines.act(subject, "reinstall"));
      assert.deepStrictEqual(Array.takeRight(yield* calls, 2), ["reinstall example.com", "suspend example.com"]);
      World.isWith(yield* World.serviceNow(subject.id), {
        status: "suspended",
        suspension: { _tag: "Staff", note: "Port scans" },
      });
      assert.deepStrictEqual(yield* World.waiting, []);
    }),
  );

  test.effect("is started, restarted and shut down by nobody", () =>
    Effect.gen(function* () {
      const { clerk, subject } = yield* suspended;
      const before = yield* calls;
      const answers = yield* Effect.forEach(["start", "reboot", "shutdown"] as const, (action) =>
        answerOf(clerk(Machines.act(subject, action))),
      );
      assert.deepStrictEqual(answers, Array.replicate("service_not_in_state", 3));
      assert.deepStrictEqual(yield* calls, before);
    }),
  );

  test.effect("is told to be off later if its panel fails while it is made anew", () =>
    Effect.gen(function* () {
      const { clerk, subject } = yield* suspended;
      const { trouble } = yield* World.Outside;
      yield* Ref.set(trouble, new ModuleError({ reason: "Unreachable", detail: "Nobody answers." }));
      yield* Effect.flip(clerk(Machines.act(subject, "reinstall")));
      yield* Ref.set(trouble, undefined);
      assert.deepStrictEqual(yield* World.waiting, ["alignStatus"]);
      yield* World.work;
      assert.deepStrictEqual(Array.takeRight(yield* calls, 1), ["suspend example.com"]);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The connections of a machine", (test) => {
  const open = { outgoing: true, ssh: true, incoming: true };
  const passing = Effect.fnUntraced(function* (subject: Provisioning.Subject) {
    const machine = yield* Machines.view(subject);
    return machine?.connections;
  });
  /** A machine at a panel that has a firewall for it. */
  const guarded = Effect.gen(function* () {
    const subject = yield* World.runningMachine;
    const { accounts } = yield* World.Outside;
    yield* Ref.update(accounts, HashMap.map(Struct.assign({ machine: { ...World.idle, connections: open } })));
    return subject;
  });

  test.effect("are stopped and let through one by one, which the log keeps", () =>
    Effect.gen(function* () {
      const subject = yield* guarded;
      assert.deepStrictEqual(yield* passing(subject), open);
      yield* Machines.letThrough(subject, "outgoing", false);
      yield* Machines.letThrough(subject, "incoming", false);
      // What is on the pages is asked anew after a change.
      assert.deepStrictEqual(yield* passing(subject), { outgoing: false, ssh: true, incoming: false });
      yield* Machines.letThrough(subject, "outgoing", true);
      assert.deepStrictEqual(yield* passing(subject), { ...open, incoming: false });
      const last = yield* lastActivity;
      assert.deepInclude(last?.activity, { _tag: "ConnectionsSwitched", connection: "outgoing", isOpen: true });
    }),
  );

  test.effect("are stopped while the service is suspended too, and not once it is over", () =>
    Effect.gen(function* () {
      const subject = yield* guarded;
      const clerk = Desk.asAdmin(yield* Desk.addAdmin("Clara"));
      yield* clerk(Provisioning.suspend(subject, { _tag: "Staff", note: "Port scans" }));
      yield* clerk(Machines.letThrough(subject, "outgoing", false));
      assert.deepStrictEqual(yield* clerk(passing(subject)), { ...open, outgoing: false });
      yield* clerk(Provisioning.terminate(subject, "asked"));
      assert.strictEqual(yield* answerOf(clerk(Machines.letThrough(subject, "outgoing", true))), "service_not_active");
    }),
  );

  test.effect("are switched only where the panel can do that", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      assert.isNull(yield* passing(subject));
      assert.strictEqual(yield* answerOf(Machines.letThrough(subject, "ssh", false)), "module_unavailable");
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The password of a machine", (test) => {
  test.effect("is chosen by whoever asks, where the panel takes one", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      assert.strictEqual((yield* Provisioning.abilities(subject)).password, "reader");
      yield* Provisioning.setPassword(subject, World.password("Another-Password-1"));
      const shown = yield* operation(Services.withOwnerOf(subject.id)(Services.password(subject.id)));
      assert.strictEqual(Redacted.value(shown), "Another-Password-1");
      // Without a choice wsctl makes one, as for a new account.
      const made = yield* Provisioning.setPassword(subject, World.password(null));
      assert.lengthOf(Redacted.value(made), 20);
      const kept = yield* operation(Services.withOwnerOf(subject.id)(Services.password(subject.id)));
      assert.strictEqual(Redacted.value(kept), Redacted.value(made));
    }),
  );

  test.effect("is chosen by a cloud that chooses passwords, and kept and shown once to its customer", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningCloudMachine;
      const { customerId } = subject;
      assert.strictEqual((yield* World.asCustomer(customerId)(Provisioning.abilities(subject))).password, "panel");
      const made = yield* World.asCustomer(customerId)(Provisioning.setPassword(subject, World.password(null)));
      assert.strictEqual(Redacted.value(made), World.chosenElsewhere);
      assert.deepStrictEqual(Array.takeRight(yield* calls, 1), ["new password example.com"]);
      const last = yield* lastActivity;
      assert.strictEqual(last?.actor, "customer");
      assert.deepInclude(last?.activity, { _tag: "ServiceActed", action: "password" });
      const shown = yield* operation(Services.withOwnerOf(subject.id)(Services.password(subject.id)));
      assert.strictEqual(Redacted.value(shown), World.chosenElsewhere);
      const refused = yield* Effect.flip(Provisioning.setPassword(subject, World.password("Another-Password-1")));
      assert.deepStrictEqual(refused, new Refused({ rule: "module_unavailable" }));
    }),
  );

  test.effect("cannot be made anew while the machine is suspended", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningCloudMachine;
      yield* Provisioning.suspend(subject, { _tag: "Staff", note: "" });
      const refused = yield* Effect.flip(Provisioning.setPassword(subject, World.password(null)));
      assert.deepStrictEqual(refused, new Refused({ rule: "service_not_active" }));
      assert.isNull((yield* Provisioning.abilities(subject)).password);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A hosting account", (test) => {
  test.effect("has nothing that is done to machines", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.running(customerId, product);
      assert.deepStrictEqual((yield* Provisioning.abilities({ customerId, id })).actions, []);
      const refused = yield* Effect.flip(Provisioning.act({ customerId, id }, "reboot"));
      assert.deepStrictEqual(refused, new Refused({ rule: "module_unavailable" }));
    }),
  );
});
