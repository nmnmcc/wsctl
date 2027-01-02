import { assert, it, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Ref, Schema, Struct } from "effect";
import { TestClock } from "effect/testing";

import { type CourseSpan, type MachineMoment, MachineRead } from "#domain/Machines";
import { OwnServiceView } from "#domain/Services";
import { HostName } from "#domain/Text";
import * as Hosted from "#server/Hosted";
import * as Limits from "#server/Limits";
import * as Machines from "#server/Machines";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, ofAccount } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import type { Subject } from "#server/Provisioning";
import * as Provisioning from "#server/Provisioning";

import * as Desk from "../support/desk.ts";
import { answerOf } from "../support/desk.ts";
import { edKey } from "../support/keys.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

/** How often a panel was asked what a machine does. */
const asked = World.Outside.use(({ questions }) =>
  Effect.map(
    Ref.get(questions),
    Array.countBy((question) => question === "machine example.com"),
  ),
);

const page = ({ customerId, id }: Subject) =>
  inquiry(ofAccount(customerId)(OwnServices.view(World.contactOf(customerId, ["services"]), id))).pipe(
    Effect.flatMap(Schema.decodeEffect(Schema.toType(OwnServiceView), { onExcessProperty: "error" })),
  );

const welcome = ({ customerId, id: serviceId }: Subject, number: number) =>
  Post.deliver({ _tag: "Customer", id: customerId }, { _tag: "ServiceWelcome", serviceId }, Post.mailOf(number));

/** Where the name of a service leads. */
const leading = ({ customerId, id }: Subject) =>
  Effect.map(inquiry(ofAccount(customerId)(Hosted.ofService(id))), (look) => look?.leading);

const midnight = DateTime.makeUnsafe("2026-12-30T00:00:00Z");
/** What was measured some minutes before midnight. */
const at = (minutes: number, load: number | null) => ({
  ...World.unmeasured,
  at: DateTime.subtract(midnight, { minutes }),
  load,
});
const toldIn = (span: CourseSpan, ...moments: ReadonlyArray<MachineMoment>) =>
  Array.map(Machines.averaged(moments, span, midnight), (one) => [DateTime.formatIso(one.at), one.load, one.sent]);

it("What a machine did is told in parts that people can tell from each other, without those of which nothing is known", () => {
  const moments = [at(0, 0.5), at(1, 0.25), at(4, 0.75), at(5, null), at(59, 1), at(200, 1)];
  assert.deepStrictEqual(toldIn("hour", ...moments), [
    ["2026-12-29T23:55:00.000Z", 0.5, null],
    ["2026-12-30T00:00:00.000Z", 0.5, null],
  ]);
  assert.deepStrictEqual(toldIn("day", ...moments), [
    ["2026-12-29T20:00:00.000Z", 1, null],
    ["2026-12-29T23:00:00.000Z", 2 / 3, null],
    ["2026-12-30T00:00:00.000Z", 0.5, null],
  ]);
  assert.deepStrictEqual(toldIn("month"), []);
});

layer(World.layer, { buildPerTest: true })("What a machine did before", (test) => {
  test.effect("is told to whoever has it while its service runs, and only where its panel knows", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningCloudMachine;
      assert.isTrue((yield* Provisioning.abilities(subject)).course);
      const [moment, ...others] = (yield* Machines.course(subject, "hour")) ?? [];
      assert.deepStrictEqual(others, []);
      assert.deepStrictEqual(moment && Struct.omit(moment, ["at"]), {
        ...World.unmeasured,
        load: 0.375,
        received: 2000,
      });
      const other = yield* World.addCustomer("Grace Hopper");
      assert.strictEqual(yield* answerOf(Machines.course({ ...subject, customerId: other.id }, "day")), "NotFound");
      const customer = World.asCustomer(subject.customerId);
      yield* Provisioning.suspend(subject, { _tag: "Staff", note: "" });
      assert.strictEqual(yield* answerOf(customer(Machines.course(subject, "day"))), "service_not_active");
      const quiet = yield* World.runningMachine;
      assert.isFalse((yield* Provisioning.abilities(quiet)).course);
      assert.strictEqual(yield* answerOf(Machines.course(quiet, "day")), "module_unavailable");
    }),
  );
});

layer(World.layer, { buildPerTest: true })("What a machine does", (test) => {
  test.effect("is asked of its panel once in a minute at most, and again after something was done to it", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      assert.isTrue((yield* Provisioning.abilities(subject)).machine);
      const read = yield* Machines.view(subject);
      yield* Schema.decodeEffect(Schema.toType(Schema.NullOr(MachineRead)), { onExcessProperty: "error" })(read);
      assert.deepStrictEqual(read && Struct.omit(read, ["readAt"]), World.idle);
      yield* World.tellState(subject.id, { isRunning: false, load: null });
      assert.deepStrictEqual(yield* Machines.view(subject), read);
      assert.strictEqual(yield* asked, 1);
      yield* TestClock.adjust("1 minute");
      assert.isFalse((yield* Machines.view(subject))?.isRunning);
      assert.strictEqual(yield* asked, 2);
      yield* World.tellState(subject.id, { isRunning: true });
      yield* Machines.act(subject, "start");
      assert.isTrue((yield* Machines.view(subject))?.isRunning);
    }),
  );

  test.effect("is told without the addresses of the network that it is in", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      const told = ["203.0.113.24", "2001:db8:2f0::/64"];
      yield* World.tellState(subject.id, {
        addresses: Array.map(["10.0.0.5", ...told, "192.168.1.5", "fd00:1::/64", "fe80::5"], (address) => ({
          address,
          reverse: null,
        })),
      });
      const read = yield* Machines.view(subject);
      assert.deepStrictEqual(Array.map(read?.addresses ?? [], Struct.get("address")), told);
    }),
  );

  test.effect("is told to nobody but whoever has it, and only while its service runs", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      yield* Machines.view(subject);
      const other = yield* World.addCustomer("Grace Hopper");
      assert.strictEqual(yield* answerOf(Machines.view({ ...subject, customerId: other.id })), "NotFound");
      yield* Provisioning.suspend(subject, { _tag: "Staff", note: "" });
      yield* TestClock.adjust("1 minute");
      assert.strictEqual(yield* answerOf(Machines.view(subject)), "service_not_active");
      const hosting = yield* World.running(subject.customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      const website = { ...subject, id: hosting.id };
      assert.isFalse((yield* Provisioning.abilities(website)).machine);
      assert.strictEqual(yield* answerOf(Machines.view(website)), "module_unavailable");
    }),
  );

  test.effect("is told to staff also while its service is suspended, as it is from then on", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      const clerk = Desk.asAdmin(yield* Desk.addAdmin("Clara"));
      assert.isTrue((yield* clerk(Machines.view(subject)))?.isRunning);
      yield* clerk(Provisioning.suspend(subject, { _tag: "Staff", note: "" }));
      yield* World.tellState(subject.id, { isRunning: false, load: null });
      assert.isFalse((yield* clerk(Machines.view(subject)))?.isRunning);
      World.isWith(yield* clerk(Provisioning.abilities(subject)), { machine: true, login: false, password: null });
      const customer = World.asCustomer(subject.customerId);
      World.isWith(yield* customer(Provisioning.abilities(subject)), { machine: false, actions: [] });
      assert.strictEqual(yield* answerOf(customer(Machines.view(subject))), "service_not_active");
    }),
  );

  test.effect("is not known while its panel does not answer, or was asked too often", () =>
    Effect.gen(function* () {
      const subject = yield* World.runningMachine;
      yield* World.tellState(subject.id, new ModuleError({ reason: "Unreachable", detail: "Nobody answers." }));
      assert.isNull(yield* Machines.view(subject));
      yield* World.tellState(subject.id, {});
      yield* TestClock.adjust("5 seconds");
      assert.isNotNull(yield* Machines.view(subject));
      const { serverId } = yield* World.serviceNow(subject.id);
      const questions = yield* asked;
      yield* TestClock.adjust("1 minute");
      yield* Effect.replicateEffect(
        Limits.isWithin(["machines", `${serverId}`], { limit: 1000, window: "1 hour" }),
        1000,
        { discard: true },
      );
      assert.isNull(yield* Machines.view(subject));
      assert.strictEqual(yield* asked, questions);
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("The page and the mails about a machine", (test) => {
  test.effect("have its own address, and nothing of what it runs on", () =>
    Effect.gen(function* () {
      const machine = yield* World.runningMachine;
      World.isWith(yield* page(machine), { server: null, ip: "", location: "" });
      yield* welcome(machine, 1);
      const cloud = yield* World.runningCloudMachine;
      World.isWith(yield* page(cloud), { server: null, ip: "203.0.113.24" });
      yield* welcome(cloud, 2);
      const texts = Array.map(yield* Post.letters, ({ text }) => text);
      assert.isFalse(Array.some(texts, (text) => /pve\.example\.net|api\.hetzner\.cloud/u.test(text)));
      assert.isTrue(Array.some(texts, (text) => /IP address: 203\.0\.113\.24/u.test(text)));
    }),
  );

  test.effect("do not say that its name leads elsewhere, as long as its address is not known here", () =>
    Effect.gen(function* () {
      const name = HostName.make("example.com");
      yield* World.Outside.use(({ websites }) =>
        Ref.set(websites, { [name]: { addresses: ["203.0.113.24"], shows: null } }),
      );
      const machine = yield* World.runningMachine;
      const cloud = yield* World.runningCloudMachine;
      yield* Hosted.look([name]);
      assert.strictEqual(yield* leading(machine), "unknown");
      assert.strictEqual(yield* leading(cloud), "here");
    }),
  );

  test.effect("have its key as ssh-keygen shows it", () =>
    Effect.gen(function* () {
      const { customerId } = yield* World.runningMachine;
      const product = yield* World.addProduct({
        prices: { monthly: 1000 },
        values: { kind: "server", module: World.container.name, moduleSettings: World.container.settings },
      });
      const { id } = yield* World.running(customerId, product, {
        products: [{ ...World.cartProduct(product), sshKey: edKey }],
      });
      assert.deepStrictEqual((yield* page({ customerId, id })).sshKey, {
        key: edKey,
        name: "jo@example.com",
        type: "ED25519",
        fingerprint: "SHA256:ZIxlVWCs1hjCzqWdVLLafq8xD/oqnRy13gmChJRTJnU",
      });
    }),
  );
});
