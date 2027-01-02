/** Services whose accounts the operator has taken to another server of the same panel. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, Struct } from "effect";

import { Email, HostName } from "#domain/Text";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { ModuleError } from "#server/modules/ModuleError";
import { first, known, operation } from "#server/Operation";
import * as ServerMoves from "#server/ServerMoves";

import * as World from "../support/world.ts";

/** A server with two websites, and another one of the same panel. */
const setting = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  const from = yield* World.firstServer;
  const to = yield* operation(
    Writer.use((writer) =>
      known(
        first(
          writer
            .insert(tables.servers)
            .values({ ...Struct.omit(from, ["id"]), name: "Two", hostname: HostName.make("two.example.net") })
            .returning(),
        ),
      ),
    ),
  );
  const customer = yield* World.addCustomer("Grace Hopper", { email: Email.make("grace@example.org") });
  const productId = yield* World.addProduct({ prices: { monthly: 500 } });
  const add = (username: string, values: Parameters<typeof World.addService>[3] = {}) =>
    World.addService(customer.id, productId, from.id, {
      username,
      domain: HostName.make(`${username}.example`),
      ...values,
    });
  return { add, customer, from, productId, to };
});

/** Which accounts of services the other server has, and why the rest cannot go there. */
const found = (...servers: Parameters<typeof ServerMoves.view>) =>
  Effect.map(ServerMoves.view(...servers), (view) =>
    view.found?._tag === "Told"
      ? Array.map(view.found.services, ({ hindrance, username }) => [username, hindrance?.rule ?? null])
      : view.found,
  );

layer(World.layer, { buildPerTest: true })("Services whose accounts are at another server", (test) => {
  test.effect("get that server, with their add-ons, once their accounts are found there", () =>
    Effect.gen(function* () {
      const { add, customer, from, productId, to } = yield* setting;
      const joe = yield* add("joe", { ip: "192.0.2.7", status: "suspended" });
      const addon = yield* World.addService(customer.id, productId, from.id, {
        username: "joe",
        domain: HostName.make("joe.example"),
        parentId: joe,
      });
      const ann = yield* add("ann");
      yield* World.strayAccount("joe");
      yield* World.strayAccount("ann", { domain: "other.example" });

      const before = yield* ServerMoves.view(from.id);
      assert.deepStrictEqual(before.targets, [Struct.pick(to, ["id", "name"])]);
      assert.isNull(before.found);
      // An add-on goes with its service, and is none of the list.
      assert.deepStrictEqual(yield* found(from.id, to.id), [
        ["joe", null],
        ["ann", "relocation_account_missing"],
      ]);

      const result = yield* ServerMoves.move(from.id, { toId: to.id, services: [joe, ann], isMailed: true });
      assert.strictEqual(result.moved, 1);
      assert.deepStrictEqual(
        Array.map(result.left, ({ rule, service }) => [service.id, rule]),
        [[ann, "relocation_account_missing"]],
      );
      const moved = yield* World.serviceNow(joe);
      assert.strictEqual(moved.serverId, to.id);
      assert.strictEqual((yield* World.serviceNow(addon)).serverId, to.id);
      assert.strictEqual((yield* World.serviceNow(ann)).serverId, from.id);
      // Nobody has told either panel to do anything.
      assert.deepStrictEqual(yield* World.Outside.use(({ calls }) => Ref.get(calls)), []);
      assert.deepStrictEqual(yield* found(from.id, to.id), [["ann", "relocation_account_missing"]]);
    }),
  );

  test.effect("stay where they are as long as somebody else has the account there, or shares it", () =>
    Effect.gen(function* () {
      const { add, customer, from, productId, to } = yield* setting;
      const theirs = yield* World.addCustomer("Alan Turing", { email: Email.make("alan@example.org") });
      const values = { username: "joe", domain: HostName.make("joe.example") };
      const joe = yield* add("joe");
      yield* World.addService(theirs.id, productId, to.id, values);
      yield* add("twin");
      yield* World.addService(customer.id, productId, from.id, { ...values, username: "twin" });
      // The database knows an address of the operator by the name that it is below.
      yield* World.addProduct({ prices: { monthly: 0 }, values: { temporaryUnder: HostName.make("host.example") } });
      yield* add("early", { domain: HostName.make("early.host.example") });
      yield* Effect.forEach(["joe", "twin", "early"], (username) => World.strayAccount(username));

      assert.deepStrictEqual(yield* found(from.id, to.id), [
        ["joe", "relocation_account_missing"],
        ["twin", "relocation_shared"],
        ["twin", "relocation_shared"],
        ["early", "relocation_temporary"],
      ]);
      const { moved } = yield* ServerMoves.move(from.id, { toId: to.id, services: [joe], isMailed: false });
      assert.strictEqual(moved, 0);
    }),
  );

  test.effect("never get an account that a reseller has made there", () =>
    Effect.gen(function* () {
      const { add, from, to } = yield* setting;
      const joe = yield* add("joe");
      yield* World.strayAccount("joe", { reseller: "agency" });
      assert.deepStrictEqual(yield* found(from.id, to.id), [["joe", "relocation_account_missing"]]);
      const { moved } = yield* ServerMoves.move(from.id, { toId: to.id, services: [joe], isMailed: false });
      assert.strictEqual(moved, 0);
    }),
  );

  test.effect("tell their customers the new server, unless the domain leads elsewhere anyway", () =>
    Effect.gen(function* () {
      const { add, from, to } = yield* setting;
      const services = yield* Effect.forEach(["here", "away", "unseen"], (username) =>
        Effect.andThen(World.strayAccount(username), add(username)),
      );
      const [here, away] = services;
      assert.isDefined(here);
      assert.isDefined(away);
      yield* World.led(here, HostName.make("here.example"), "here");
      yield* World.led(away, HostName.make("away.example"), "elsewhere");
      const { moved } = yield* ServerMoves.move(from.id, { toId: to.id, services, isMailed: true });
      assert.strictEqual(moved, 3);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("ServiceMoved"), 2);
    }),
  );

  test.effect("are not looked for at a server that does not answer, or at one of another panel", () =>
    Effect.gen(function* () {
      const { add, from, to } = yield* setting;
      yield* add("joe");
      const other = yield* operation(
        Writer.use((writer) =>
          known(
            first(
              writer
                .insert(tables.servers)
                .values({ ...Struct.omit(to, ["id"]), module: "plesk", name: "Three" })
                .returning(),
            ),
          ),
        ),
      );
      assert.strictEqual((yield* Effect.flip(ServerMoves.view(from.id, other.id)))._tag, "NotFound");
      yield* World.Outside.use(({ trouble }) =>
        Ref.set(trouble, new ModuleError({ reason: "Unreachable", detail: "No answer." })),
      );
      assert.strictEqual((yield* ServerMoves.view(from.id, to.id)).found?._tag, "Unanswered");
    }),
  );
});
