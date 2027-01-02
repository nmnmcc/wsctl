/** The console of a machine, to which its provider lets one browser once, and wsctl nobody but the customer. */
import { NodeHttpServer } from "@effect/platform-node";
import * as NodeWS from "@effect/platform-node/NodeWS";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Exit, Fiber, Layer, Predicate, Queue, Redacted, Ref, Schema, String, Struct } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import * as Socket from "effect/socket/Socket";
import { TestClock } from "effect/testing";

import { customerCookie } from "#domain/api/Access";
import type { CustomerId } from "#domain/Ids";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Consoles from "#server/Consoles";
import { Database } from "#server/database/Database";
import * as ConsoleRoutes from "#server/http/Consoles";
import { policy } from "#server/http/Policy";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import * as Provisioning from "#server/Provisioning";
import * as Sessions from "#server/Sessions";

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
      const access = yield* Consoles.open(machine);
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
        const refused = yield* Effect.flip(Consoles.open(machine));
        World.isWith(refused, { _tag: "ModuleError", reason: "Refused" });
      }
      assert.isEmpty(yield* logged);
    }),
  );

  test.effect("is only there where the provider has one, and for a machine that runs", () =>
    Effect.gen(function* () {
      const other = yield* World.runningMachine;
      const { customerId } = yield* World.serviceNow(other.id);
      assert.strictEqual(yield* answerOf(Consoles.open({ customerId, id: other.id })), "module_unavailable");
      const machine = yield* World.runningCloudMachine;
      const { abilities } = yield* inquiry(
        ofAccount(machine.customerId)(OwnServices.view(World.contactOf(machine.customerId, ["services"]), machine.id)),
      );
      assert.isTrue(abilities.console);
      const { id: stranger } = yield* World.addCustomer("Mallory");
      assert.strictEqual(yield* answerOf(Consoles.open({ ...machine, customerId: stranger })), "NotFound");
      yield* Provisioning.terminate(machine, "asked");
      assert.strictEqual(yield* answerOf(Consoles.open(machine)), "service_not_active");
    }),
  );

  test.effect("is given twenty times in an hour, and no more", () =>
    Effect.gen(function* () {
      const machine = yield* World.runningCloudMachine;
      yield* Effect.replicateEffect(Consoles.open(machine), 20);
      assert.strictEqual((yield* Effect.flip(Consoles.open(machine)))._tag, "TooMany");
    }),
  );

  test.effect("is the only host that pages connect to besides their own, and nothing is loaded from it", () =>
    Effect.gen(function* () {
      assert.isEmpty(yield* Consoles.hosts);
      yield* World.runningCloudMachine;
      const sockets = yield* Consoles.hosts;
      assert.deepStrictEqual(sockets, ["console.hetzner.cloud"]);
      const written = policy(null, { hosts: [], isStyled: false, sockets });
      const naming = Array.filter(String.split("; ")(written), String.includes("hetzner"));
      assert.deepStrictEqual(naming, ["connect-src 'self' wss://console.hetzner.cloud"]);
    }),
  );
});

/** A machine whose screen shows what is typed in capital letters. */
const typewriter = Plugin.make({
  name: "typewriter",
  texts: {
    en: {
      about: "It types.",
      panels: {
        typewriter: {
          label: "Typewriter",
          about: "The panel of a typewriter.",
          access: { key: { label: "Token" } },
          settings: {},
        },
      },
    },
  },
  provides: {
    panels: {
      typewriter: Panel.make({
        settings: Schema.Struct({}),
        access: ["key"],
        port: 443,
        usernameLength: 16,
        options: [],
        driver: Effect.succeed({
          test: () => Effect.void,
          open: () => ({
            create: ({ username }: Panel.Account) => Effect.succeed({ username, data: {} }),
            earlier: () => Effect.succeedNone,
            suspend: () => Effect.void,
            unsuspend: () => Effect.void,
            terminate: () => Effect.void,
            change: () => Effect.void,
            console: () =>
              Effect.succeed({
                url: new URL("wss://typewriter.example.net/screen?ticket=one"),
                password: Redacted.make("only-once"),
              }),
            relay: Effect.fnUntraced(function* (_account: Panel.Held, { href }: URL) {
              const typed = yield* Queue.make<string | Uint8Array>();
              yield* Queue.offer(typed, href);
              const writeAll = (pieces: ReadonlyArray<string | Uint8Array>) =>
                Effect.asVoid(
                  Queue.offerAll(
                    typed,
                    Array.map(pieces, (piece) => (Predicate.isString(piece) ? String.toUpperCase(piece) : piece)),
                  ),
                );
              return Socket.make({
                reader: Effect.succeed({ pull: Queue.takeAll(typed), upgrade: () => Effect.void }),
                writer: Effect.succeed({
                  write: (piece) => (Socket.isCloseEvent(piece) ? Effect.void : writeAll([piece])),
                  writeAll,
                }),
              });
            }),
          }),
        }),
      }),
    },
  },
});

/** The address of wsctl in tests, which is not where it listens there. */
const origin = "https://my.example";

const served = HttpRouter.serve(ConsoleRoutes.layer).pipe(
  Layer.provideMerge(NodeHttpServer.layerTest),
  Layer.provideMerge(NodeWS.layerWebSocketConstructor),
  Layer.provideMerge(World.layer.pipe(Layer.provide(Layer.succeed(World.Others, [typewriter])))),
);

/** What a browser has that connects to an address that was given for it: its first messages, and a way to type. */
const browser = Effect.fnUntraced(function* (given: string, headers: Readonly<Record<string, string>>) {
  const { address } = yield* HttpServer.HttpServer;
  const port = "port" in address ? address.port : 0;
  const { pathname, search } = new URL(given);
  const socket = yield* Socket.makeWebSocket(`ws://127.0.0.1:${port}${pathname}${search}`, { headers });
  const { pull } = yield* socket.reader;
  return { pull, write: (yield* socket.writer).write };
});

layer(served, { buildPerTest: true })("A console that only wsctl gets to", (test) => {
  const machine = World.machineAt({ name: "typewriter", settings: {} }, "typewriter.example.net");

  /** The cookie of somebody who signs in to the account. */
  const cookieOf = Effect.fnUntraced(function* (customerId: CustomerId) {
    const owner = yield* World.ownerOf(customerId);
    const token = yield* operation(Sessions.begin(owner, ["password"]));
    return `${customerCookie.key}=${Redacted.value(token)}`;
  });

  test.effect("is at an address of wsctl, which passes on what comes from both sides", () =>
    Effect.gen(function* () {
      const subject = yield* machine;
      const cookie = yield* cookieOf(subject.customerId);
      const { url } = yield* Consoles.open(subject);
      const address = Redacted.value(url);
      // Nobody reads there where the machine is.
      assert.match(address, /^wss:\/\/my\.example\/console\?note=[\w-]+$/u);
      const { pull, write } = yield* browser(address, { cookie, origin });
      assert.deepStrictEqual([...(yield* pull)], ["wss://typewriter.example.net/screen?ticket=one"]);
      yield* write("hello");
      assert.deepStrictEqual([...(yield* pull)], ["HELLO"]);
      // The address lets one browser in. Whoever has read it since, in a history or a log, gets nowhere with it.
      const { reason } = yield* Effect.flip(browser(address, { cookie, origin }));
      assert.strictEqual(reason._tag, "SocketOpenError");
      // So each connection to the machine has an address of its own, and those are counted.
      const again = yield* browser(Redacted.value((yield* Consoles.open(subject)).url), { cookie, origin });
      assert.lengthOf([...(yield* again.pull)], 1);
    }).pipe(Effect.scoped),
  );

  test.effect("ends within a minute after the customer has signed out", () =>
    Effect.gen(function* () {
      const subject = yield* machine;
      const cookie = yield* cookieOf(subject.customerId);
      const { pull } = yield* browser(Redacted.value((yield* Consoles.open(subject)).url), { cookie, origin });
      yield* pull;
      yield* operation(Sessions.end(Redacted.make(String.slice(customerCookie.key.length + 1)(cookie))));
      const ended = yield* Effect.forkChild(Effect.exit(pull));
      yield* TestClock.adjust("1 minute");
      assert.isTrue(Exit.isFailure(yield* Fiber.join(ended)));
    }).pipe(Effect.scoped),
  );

  test.effect("lets in nobody else, no page of another website, and nobody with what wsctl has not written", () =>
    Effect.gen(function* () {
      const subject = yield* machine;
      const cookie = yield* cookieOf(subject.customerId);
      const { id: stranger } = yield* World.addCustomer("Mallory");
      const theirs = yield* cookieOf(stranger);
      const address = Redacted.value((yield* Consoles.open(subject)).url);
      for (const [given, headers] of [
        [address, { cookie: theirs, origin }],
        [address, { origin }],
        [address, { cookie, origin: "https://evil.example" }],
        [address, { cookie }],
        [`${address}A`, { cookie, origin }],
        ["wss://my.example/console", { cookie, origin }],
        ["wss://my.example/console?note=made-up", { cookie, origin }],
      ] as const) {
        const { reason } = yield* Effect.flip(browser(given, headers));
        assert.strictEqual(reason._tag, "SocketOpenError");
      }
      // None of them has used up what is the customer's.
      const { pull } = yield* browser(address, { cookie, origin });
      assert.lengthOf([...(yield* pull)], 1);
    }).pipe(Effect.scoped),
  );
});
