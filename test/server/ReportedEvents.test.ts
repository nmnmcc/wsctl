/** What other programs report with a key, and who is told of it. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Layer, Redacted, Ref, Schema, String } from "effect";
import { HttpServer } from "effect/http";

import { Event, type EventName, type HookConditions, unconditional } from "#domain/Hooks";
import type { ActivityId } from "#domain/Ids";
import type { Permission } from "#domain/Permission";
import { EventNoted } from "#domain/ReportedEvents";
import { Line } from "#domain/Text";
import * as Hooks from "#server/hooks/Hooks";
import { Backend } from "#server/http/Backend";
import * as Keys from "#server/Keys";
import { inquiry, operation } from "#server/Operation";
import * as Timeline from "#server/Timeline";

import { jsonOf, send } from "../support/calls.ts";
import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const services = Backend.layer.pipe(Layer.provide(HttpServer.layerServices), Layer.provideMerge(Post.layer));

const full = { name: "Disk of web1 almost full", text: "95 % of 2 TB are used.", address: null, customerId: null };

/** Calls wsctl with a key that has these permissions. */
const programWith = Effect.fnUntraced(function* (permissions: ReadonlyArray<Permission>, owner = "Ada") {
  const id = yield* Desk.addAdmin(owner, [], { notices: { reported: "now" } });
  const { key } = yield* operation(
    Keys.addForStaff(id, { description: "Monitoring", permissions, networks: [], days: null }),
  );
  const headers = { authorization: `Bearer ${Redacted.value(key)}` };
  return {
    read: (path: string) => Effect.map(send(path, { headers }), ({ status }) => status),
    report: (body: Schema.Json) => send("/api/staff/events", { method: "POST", headers, body }),
  };
});

const noted = (answer: Response): Effect.Effect<ActivityId> =>
  jsonOf(answer).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(EventNoted)),
    Effect.map(({ id }) => id),
    Effect.orDie,
  );

const addHook = (name: string, conditions: Partial<HookConditions>, ...events: ReadonlyArray<EventName>) =>
  operation(
    Hooks.add({
      name,
      enabled: true,
      events,
      conditions: { ...unconditional, ...conditions },
      withContact: false,
      language: "en",
      destination: { _tag: "Program", url: `https://${String.toLowerCase(name)}.example/` },
    }),
  );

const told = World.Outside.use(({ told: all }) => Ref.get(all)).pipe(
  Effect.flatMap(
    Effect.forEach(({ body }) => Schema.decodeEffect(Schema.fromJsonString(Schema.toCodecJson(Event)))(body)),
  ),
);

layer(services, { buildPerTest: true })("Events that programs report", (test) => {
  test.effect("are in the log with the customer, and go to the programs that wait for them", () =>
    Effect.gen(function* () {
      const customer = yield* World.addCustomer("Grace Hopper");
      const { report } = yield* programWith(["events.report"]);
      yield* addHook("Disks", { words: [Line.make("DISK full")] }, "EventReported");
      yield* addHook("Backups", { words: [Line.make("backup")] }, "EventReported");
      yield* addHook("Everything", {}, "EventReported");

      const address = "https://monitoring.example/hosts/web1";
      const id = yield* noted(yield* report({ ...full, address, customerId: customer.id }));
      World.isWith((yield* inquiry(Timeline.view(id))).entry, {
        _tag: "Activity",
        actor: "admin",
        name: "Ada",
        program: "Monitoring",
        customer: { id: customer.id, name: "Grace Hopper" },
        activity: { _tag: "EventReported", name: full.name, text: full.text, address },
      });

      yield* World.work;
      assert.sameMembers(
        Array.map(yield* World.Outside.use(({ told: all }) => Ref.get(all)), ({ url }) => url),
        ["https://disks.example/", "https://everything.example/"],
      );
      for (const event of yield* told) {
        assert.strictEqual(event.link, address);
        assert.strictEqual(event.customer?.id, customer.id);
      }
    }),
  );

  test.effect("go by mail to administrators that want to hear of them, with a way to whatever says more", () =>
    Effect.gen(function* () {
      const customer = yield* World.addCustomer("Grace Hopper");
      const { report } = yield* programWith(["events.report"]);
      yield* Desk.addAdmin("Charles");

      // That there is a new key they hear as well.
      yield* Post.send;
      yield* Post.clear;
      const address = "https://monitoring.example/hosts/web1";
      yield* report({ ...full, address, customerId: customer.id });
      yield* Post.send;
      const letter = yield* Post.onlyLetter;
      assert.strictEqual(letter.recipient, "ada@staff.example");
      assert.strictEqual(letter.subject, full.name);
      for (const words of [full.text, "Grace Hopper", address]) assert.include(letter.text, words);

      yield* Post.clear;
      const id = yield* noted(yield* report({ ...full, text: "" }));
      yield* Post.send;
      assert.include((yield* Post.onlyLetter).text, `/admin/records/${id}`);
    }),
  );

  test.effect("need a permission of their own, which shows nothing of wsctl", () =>
    Effect.gen(function* () {
      const monitoring = yield* programWith(["events.report"]);
      assert.deepStrictEqual(
        yield* Effect.forEach(["timeline", "customers", "hooks", "settings", "reports/servers"], (path) =>
          monitoring.read(`/api/staff/${path}`),
        ),
        Array.makeBy(5, () => 403),
      );
      const reader = yield* programWith(["logs", "settings.change"], "Charles");
      assert.strictEqual((yield* reader.report(full)).status, 403);
    }),
  );

  test.effect("are refused with a page that is none, and about a customer whom nobody knows", () =>
    Effect.gen(function* () {
      const { report } = yield* programWith(["events.report"]);
      const statusOf = (values: Partial<Record<keyof typeof full, string>>) =>
        Effect.map(report({ ...full, ...values }), ({ status }) => status);
      assert.strictEqual(yield* statusOf({ address: "javascript:alert(1)" }), 400);
      assert.strictEqual(yield* statusOf({ name: "" }), 400);
      assert.strictEqual(yield* statusOf({ text: String.repeat(2001)("a") }), 400);
      assert.strictEqual(yield* statusOf({ customerId: "0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708" }), 404);
      assert.strictEqual(yield* World.mailsOf("StaffReported"), 0);
    }),
  );

  test.effect("come no more once there were too many in an hour", () =>
    Effect.gen(function* () {
      const { report } = yield* programWith(["events.report"]);
      const statuses = yield* Effect.forEach(Array.range(1, 121), () =>
        Effect.map(report({ ...full }), ({ status }) => status),
      );
      assert.deepStrictEqual(Array.dedupe(Array.take(statuses, 120)), [200]);
      assert.strictEqual(statuses[120], 429);
    }),
  );
});
