import { assert, layer } from "@effect/vitest";
import {
  Array,
  Context,
  Effect,
  Exit,
  Fiber,
  Layer,
  Logger,
  Option,
  Queue,
  Redacted,
  Ref,
  Schema,
  Struct,
} from "effect";
import { TestClock } from "effect/testing";

import type { Activity as Entry } from "#domain/Activity";
import { kindOf } from "#domain/Connections";
import type * as Activity from "#plugin/Activity";
import * as Connector from "#plugin/Connector";
import * as Failure from "#plugin/Failure";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import * as Connections from "#server/Connections";
import { Database } from "#server/database/Database";
import * as Ledger from "#server/Ledger";
import * as Modules from "#server/Modules";
import { audit, inquiry, operation } from "#server/Operation";
import * as Plugins from "#server/Plugins";

import * as World from "../support/world.ts";

/** What the plugin "attentive" hears of. */
class Heard extends Context.Service<Heard, Queue.Queue<Activity.Heard>>()("wsctl/test/Heard") {}

const texts = { en: { about: "Listens." } };

/** Hears of payments and does well with them, and hears of other things and does not. */
const attentive = (heard: Heard["Service"]) =>
  Plugin.make({
    name: "attentive",
    texts,
    provides: {},
    listens: {
      InvoicePaid: (entry) => Queue.offer(heard, entry),
      AccountCreated: () => Failure.refused("There is no room for more accounts."),
      DailyWorkOrdered: (entry) => Effect.andThen(Queue.offer(heard, entry), Effect.never),
      HostedLooksOrdered: () => Effect.interrupt,
    },
  });

/** What the CRM was told, with the key that it was told it with. */
class Told extends Context.Service<Told, Queue.Queue<string>>()("wsctl/test/Told") {}

/** Tells a CRM of new accounts. The key that staff have entered decides how that goes. */
const crm = (told: Told["Service"]) =>
  Plugin.make({
    name: "customers",
    texts: {
      en: {
        about: "Tells.",
        connectors: { crm: { label: "CRM", about: "Customers", settings: { key: { label: "Key" } } } },
      },
    },
    provides: {
      connectors: {
        crm: Connector.make({
          settings: Schema.Struct({ key: Setting.Secret }),
          open: ({ key }) => {
            const known = Redacted.value(key);
            return Effect.succeed({
              trial: known === "wrong" ? Failure.refused(`Nobody has the key ${known}.`) : Effect.void,
              note: (what: string) =>
                known === "busy" ? Failure.unreachable(`Back soon, ${known}.`) : Queue.offer(told, `${known} ${what}`),
            });
          },
          listens: { AccountCreated: ({ activity }, { note }) => note(activity._tag) },
        }),
      },
    },
  });

/** One whose connector has its name, as `wsctl plugins new` gives it, and which listens by itself as well. */
const twin = (told: Told["Service"]) =>
  Plugin.make({
    name: "twin",
    texts: {
      en: { about: "Tells twice.", connectors: { twin: { label: "Twin", about: "Tells", settings: {} } } },
    },
    provides: {
      connectors: {
        twin: Connector.make({
          settings: Schema.Struct({}),
          open: () => Effect.succeed({ trial: Effect.void }),
          listens: { AccountCreated: () => Queue.offer(told, "the connector") },
        }),
      },
    },
    listens: { AccountCreated: () => Failure.unreachable("The plugin has no time.") },
  });

const saveKey = (key: string, enabled = true) =>
  Connections.save("connector", { name: "crm", enabled, settings: { key: Redacted.make(key) } });

/** Breaks as soon as an invoice is paid: its function throws. */
const broken = Plugin.make({
  name: "broken",
  texts,
  provides: {},
  listens: { InvoicePaid: () => Effect.logDebug(decodeURIComponent("%")) },
});

const world = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(Effect.all([Heard, Told]), ([heard, told]) => [broken, attentive(heard), crm(told), twin(told)]),
    ),
  ),
  Layer.provideMerge(Layer.effect(Heard, Queue.unbounded<Activity.Heard>())),
  Layer.provideMerge(Layer.effect(Told, Queue.unbounded<string>())),
);

/** An invoice of twelve dollars. */
const billed = Effect.gen(function* () {
  const customer = yield* World.addCustomer();
  const plan = yield* World.addProduct({ prices: { monthly: 1200 } });
  const { invoice } = yield* World.order(customer.id, { products: [World.cartProduct(plan)] });
  return invoice;
});

const failures = Database.use(({ read }) => read.query.failures.findMany());
const statusOf = (invoice: Ledger.Invoice) => Effect.map(World.invoiceNow(invoice.id), ({ status }) => status);

/** The jobs that wait for a plugin. */
const waitingFor = (plugin: string) =>
  Effect.map(
    World.Outside.use(({ waiting }) => Ref.get(waiting)),
    (all) =>
      Array.filter(
        Array.map(all, ({ job }) => job),
        (job) => job._tag === "Hear" && job.listener.name === plugin,
      ),
  );

const onlyFor = Effect.fnUntraced(function* (plugin: string) {
  const [job, ...more] = yield* waitingFor(plugin);
  assert(job !== undefined);
  assert.isEmpty(more);
  return job;
});

const happens = (activity: Entry) => operation(audit(activity));

/** What the page of the plugins says of one of them. */
const shown = Effect.fnUntraced(function* (name: string) {
  const { plugins } = yield* inquiry(Plugins.list);
  const plugin = Array.findFirst(plugins, (one) => one.name === name);
  return yield* Effect.fromOption(plugin);
});

/** The lines that the program writes meanwhile, with what stands beside them. */
const linesOf = Effect.fnUntraced(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  const lines = Array.empty<string>();
  const logger = Logger.map(Logger.formatLogFmt, (line) => lines.push(line));
  yield* Effect.provideService(Effect.exit(effect), Logger.CurrentLoggers, new Set([logger]));
  return Array.join(lines, "\n");
});

layer(world, { buildPerTest: true })("Plugins that listen", (test) => {
  test.effect("cannot stop what happens: one that throws leaves the payment booked", () =>
    Effect.gen(function* () {
      const invoice = yield* billed;
      assert.isTrue(yield* World.pay(invoice, "payment-1"));
      assert.strictEqual(yield* statusOf(invoice), "paid");

      const job = yield* onlyFor("broken");
      assert.isTrue(Exit.isFailure(yield* Effect.exit(World.handle(job, 1))));
      assert.isEmpty(yield* failures);
      yield* World.handle(job, 8);
      const [failure, ...more] = yield* failures;
      assert(failure !== undefined);
      assert.isEmpty(more);
      assert.strictEqual(failure.subject, "broken InvoicePaid");
      assert.strictEqual(failure.trouble._tag, "Fault");
      assert.strictEqual(yield* statusOf(invoice), "paid");
    }),
  );

  test.effect("hear of it once it is done, with its entry of the log, whatever other plugins do", () =>
    Effect.gen(function* () {
      const invoice = yield* billed;
      yield* World.pay(invoice, "payment-1");
      const heard = yield* Heard;
      assert.strictEqual(yield* Queue.size(heard), 0);
      yield* World.work;

      assert.strictEqual(yield* Queue.size(heard), 1);
      const entry = yield* Queue.take(heard);
      World.isWith(entry, {
        activity: { _tag: "InvoicePaid", invoiceId: invoice.id, invoice: "INV-1" },
        customerId: invoice.customerId,
        userId: null,
        actor: "system",
        actorId: null,
      });
      const { read } = yield* Database;
      const logged = yield* read.query.activities.findFirst({ where: { id: entry.id } });
      assert.deepStrictEqual(logged?.createdAt, entry.at);
    }),
  );

  test.effect("hear nothing of what was undone", () =>
    Effect.gen(function* () {
      const invoice = yield* billed;
      yield* Effect.exit(
        operation(
          Effect.andThen(
            audit({ _tag: "InvoicePaid", invoiceId: invoice.id, invoice: "1" }),
            Ledger.refuse("invoice_not_unpaid"),
          ),
        ),
      );
      assert.isEmpty(yield* waitingFor("attentive"));
    }),
  );

  test.effect("are shown to staff with what they hear of", () =>
    Effect.gen(function* () {
      const { plugins } = yield* inquiry(Plugins.list);
      const hears = (name: string) =>
        Array.findFirst(plugins, (plugin) => plugin.name === name).pipe(
          Option.map(Struct.get("hears")),
          Option.getOrUndefined,
        );
      assert.deepStrictEqual(hears("broken"), ["InvoicePaid"]);
      assert.sameMembers(
        [...(hears("attentive") ?? [])],
        ["InvoicePaid", "AccountCreated", "DailyWorkOrdered", "HostedLooksOrdered"],
      );
      assert.isEmpty(hears("stripe"));
    }),
  );

  test.effect("are given up at once if they refuse, and left alone if they are switched off", () =>
    Effect.gen(function* () {
      yield* happens({ _tag: "AccountCreated" });
      const job = yield* onlyFor("attentive");
      yield* operation(Modules.switchPlugin("attentive", false));
      yield* World.handle(job, 1);
      assert.isEmpty(yield* failures);

      yield* operation(Modules.switchPlugin("attentive", true));
      yield* World.handle(job, 1);
      const [failure] = yield* failures;
      assert.deepStrictEqual(failure?.trouble, {
        _tag: "Elsewhere",
        detail: "There is no room for more accounts.",
      });
    }),
  );

  test.effect("do not end the worker that tells them if they interrupt themselves", () =>
    Effect.gen(function* () {
      yield* happens({ _tag: "HostedLooksOrdered", names: 1 });
      yield* World.handle(yield* onlyFor("attentive"), 8);
      assert.lengthOf(yield* failures, 1);
    }),
  );

  test.effect("do not hold up the others for longer than two minutes", () =>
    Effect.gen(function* () {
      yield* happens({ _tag: "DailyWorkOrdered", tasks: null });
      const job = yield* onlyFor("attentive");
      const told = yield* Effect.forkChild(Effect.exit(World.handle(job, 1)));
      yield* Queue.take(yield* Heard);
      yield* TestClock.adjust("119 seconds");
      assert.isUndefined(told.pollUnsafe());
      yield* TestClock.adjust("1 second");
      assert.isTrue(Exit.isFailure(yield* Fiber.join(told)));
    }),
  );

  test.effect("are seen to fail as often as they do, while they are told again", () =>
    Effect.gen(function* () {
      const { hearing } = yield* shown("broken");
      assert.deepStrictEqual(hearing, { failedAt: null, failures: 0 });
      yield* World.pay(yield* billed, "payment-1");
      const job = yield* onlyFor("broken");
      const lines = yield* linesOf(
        Effect.andThen(Effect.exit(World.handle(job, 1)), Effect.exit(World.handle(job, 2))),
      );
      assert.isEmpty(yield* failures);
      assert.include(lines, 'subject="broken InvoicePaid"');
      const { hearing: failing } = yield* shown("broken");
      assert.strictEqual(failing.failures, 2);
      assert.isNotNull(failing.failedAt);
      const { read } = yield* Database;
      const calls = yield* read.query.moduleLogs.findMany({ where: { module: "broken" } });
      assert.deepStrictEqual(Array.map(calls, Struct.pick(["action", "request", "response", "failed"])), [
        ...Array.replicate({ action: "hear InvoicePaid", request: "", response: "Fault: URIError", failed: true }, 2),
      ]);

      // What a plugin says itself is in the log of the program too.
      yield* happens({ _tag: "AccountCreated" });
      const latest = Array.last(yield* waitingFor("attentive"));
      const said = yield* linesOf(Effect.flatMap(Effect.fromOption(latest), (told) => World.handle(told, 1)));
      assert.include(said, 'subject="attentive AccountCreated"');
      assert.include(said, "There is no room for more accounts.");
    }),
  );
});

layer(world, { buildPerTest: true })("A connector of a plugin", (test) => {
  test.effect("hears with the settings that staff gave it, and nothing before it is on", () =>
    Effect.gen(function* () {
      const told = yield* Told;
      yield* happens({ _tag: "AccountCreated" });
      yield* World.handle(yield* onlyFor("crm"), 1);
      assert.strictEqual(yield* Queue.size(told), 0);

      World.isWith(yield* Effect.flip(saveKey("wrong")), {
        _tag: "ModuleError",
        reason: "Refused",
        detail: "Nobody has the key ••••••••.",
        system: "CRM",
      });
      yield* saveKey("first");
      yield* World.handle(yield* onlyFor("crm"), 1);
      yield* saveKey("second");
      yield* World.handle(yield* onlyFor("crm"), 1);
      yield* saveKey("second", false);
      yield* World.handle(yield* onlyFor("crm"), 1);
      assert.deepStrictEqual(yield* Queue.takeAll(told), ["first AccountCreated", "second AccountCreated"]);
      const connection = Array.findFirst(
        yield* inquiry(Connections.standing),
        ({ what }) => kindOf(what) === "connector",
      );
      World.isWith(Option.getOrThrow(connection), { state: "off" });
    }),
  );

  test.effect("can have the name of its plugin, and neither is taken for the other", () =>
    Effect.gen(function* () {
      yield* Connections.save("connector", { name: "twin", enabled: true, settings: {} });
      yield* happens({ _tag: "AccountCreated" });
      const jobs = yield* waitingFor("twin");
      assert.lengthOf(jobs, 2);
      yield* Effect.forEach(jobs, (job) => Effect.exit(World.handle(job, 1)));
      assert.deepStrictEqual(yield* Queue.takeAll(yield* Told), ["the connector"]);
      const { hearing, modules } = yield* shown("twin");
      assert.deepStrictEqual([hearing.failures, Array.map(modules, Struct.get("failures"))], [1, [0]]);
    }),
  );

  test.effect("is seen to fail, and never says its secret", () =>
    Effect.gen(function* () {
      yield* saveKey("busy");
      yield* happens({ _tag: "AccountCreated" });
      yield* Effect.exit(World.handle(yield* onlyFor("crm"), 1));
      const { modules } = yield* shown("customers");
      assert.deepStrictEqual(Array.map(modules, Struct.get("failures")), [1]);
      const { read } = yield* Database;
      const call = yield* read.query.moduleLogs.findFirst({ where: { module: "crm" } });
      assert.strictEqual(call?.response, "Unreachable: Back soon, ••••••••.");
    }),
  );
});
