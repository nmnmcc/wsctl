import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, HashMap, Option, Redacted, Ref, Struct } from "effect";
import { TestClock } from "effect/testing";

import { CalendarDate } from "#domain/CalendarDate";
import type { ServerId, ServiceId } from "#domain/Ids";
import type { ByHandInput, SetupInput } from "#domain/Services";
import { HostName } from "#domain/Text";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Failures from "#server/Failures";
import { provision } from "#server/Jobs";
import { refused } from "#server/modules/ModuleError";
import { first, inquiry, known, ofAccount, operation } from "#server/Operation";
import * as OrderList from "#server/OrderList";
import * as Orders from "#server/Orders";
import * as OwnServices from "#server/OwnServices";
import * as Provisioning from "#server/Provisioning";
import * as Search from "#server/Search";
import * as ServiceList from "#server/ServiceList";
import * as Services from "#server/Services";
import * as Systems from "#server/Systems";
import * as Withdrawals from "#server/Withdrawals";
import * as Workbench from "#server/Workbench";
import * as Worker from "#server/Worker";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const troubledBy = (detail: string | null) =>
  World.Outside.use(({ trouble }) =>
    detail === null
      ? Ref.set(trouble, undefined)
      : Effect.flatMap(Effect.flip(refused(detail)), (error) => Ref.set(trouble, error)),
  );

/** What was given up that a server was to do. */
const givenUpAt = (serverId: ServerId) =>
  Effect.map(inquiry(Failures.list({ serverId })), ({ entries }) => Array.map(entries, Struct.get("task")));

/** A service that is paid for, and that its panel has refused to set up. */
const refusedOne = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const plan = yield* World.addProduct({ prices: { monthly: 1000 }, package: "business" });
  const { invoice, order } = yield* World.order(customerId, {
    products: [{ ...World.cartProduct(plan), domain: HostName.make("ada.example") }],
  });
  yield* World.pay(invoice, `order-${order.number}`);
  yield* troubledBy("The disk is full.");
  yield* World.work;
  yield* troubledBy(null);
  const { read } = yield* Database;
  const service = yield* known(read.query.services.findFirst({ where: { orderId: order.id } }));
  return { customerId, id: service.id, order, service };
});

const addServer = (name: string) =>
  Effect.gen(function* () {
    const { read } = yield* Database;
    const server = Struct.omit(yield* known(read.query.servers.findFirst()), ["id"]);
    const { id } = yield* operation(
      Writer.use((writer) =>
        known(
          first(
            writer
              .insert(tables.servers)
              .values({ ...server, name })
              .returning({ id: tables.servers.id }),
          ),
        ),
      ),
    );
    return id;
  });

const viewOf = (id: ServiceId) => inquiry(Services.staffView(id));

const again = (service: Pick<Services.Service, "customerId" | "id">, values: Partial<SetupInput> = {}) =>
  Effect.gen(function* () {
    const { serverId, username } = yield* World.serviceNow(service.id);
    yield* Provisioning.createAgain(service, { serverId, username, ...values });
  });

const byHand = ({ domain, username }: Services.Service, values: Partial<ByHandInput> = {}): ByHandInput => ({
  username,
  domain,
  note: "",
  isMailed: true,
  ...values,
});

layer(World.layer, { buildPerTest: true })("A service that could not be set up", (test) => {
  test.effect("says why, how often it was tried, and where", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      const { failedSetup, status } = yield* viewOf(one.id);
      assert.strictEqual(status, "pending");
      // Its customer reads that it takes longer, and nothing of the reasons.
      const own = OwnServices.view(World.contactOf(one.customerId, ["services"]), one.id);
      assert.isTrue((yield* inquiry(ofAccount(one.customerId)(own))).isDelayed);
      World.isWith(failedSetup ?? undefined, {
        attempts: 1,
        trouble: { _tag: "Elsewhere", detail: "The disk is full." },
      });
      const [attempt] = failedSetup?.latest ?? [];
      World.isWith(attempt, { detail: "The disk is full.", took: 0 });
      const { read } = yield* Database;
      const { hostname, id: serverId } = yield* known(read.query.servers.findFirst());
      // The one that has no port of its own answers where every such panel does.
      assert.deepStrictEqual(attempt?.server, { id: serverId, name: "One", hostname, port: 2087 });
      const isLettingIn = inquiry(Systems.isLettingIn(serverId));
      assert.isFalse(yield* isLettingIn);

      // Whoever tries it by hand reads what the panel says now.
      yield* TestClock.adjust("1 hour");
      yield* troubledBy("There is no such package.");
      yield* Effect.flip(again(one));
      yield* troubledBy(null);
      World.isWith((yield* viewOf(one.id)).failedSetup ?? undefined, {
        attempts: 2,
        trouble: { _tag: "Elsewhere", detail: "There is no such package." },
      });
      yield* again(one);
      assert.isTrue(yield* isLettingIn);
    }),
  );

  test.effect("says so from the first try on, and when the next one is", () =>
    Effect.gen(function* () {
      const { due, trouble } = yield* World.Outside;
      const { id: customerId } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 }, package: "business" });
      const { invoice, order } = yield* World.order(customerId, {
        products: [{ ...World.cartProduct(plan), domain: HostName.make("ada.example") }],
      });
      yield* World.pay(invoice, `order-${order.number}`);
      const { read } = yield* Database;
      const { id } = yield* known(read.query.services.findFirst({ where: { orderId: order.id } }));
      yield* Ref.set(trouble, World.unreachable);
      yield* World.work;
      assert.deepStrictEqual(yield* World.failures, [], "it is tried again by itself");

      const at = DateTime.add(yield* DateTime.now, { minutes: 1 });
      yield* Ref.set(due, [{ id: `create:${id}`, at }]);
      World.isWith((yield* viewOf(id)).failedSetup ?? undefined, {
        attempts: 1,
        trouble: { _tag: "Elsewhere", detail: "No answer." },
        isWelcomed: true,
        nextAt: at,
      });
      const states = Effect.gen(function* () {
        const services = yield* inquiry(ServiceList.list({ status: "failed" }));
        const orders = yield* inquiry(OrderList.list({ status: "failed" }));
        return [services.entries.length, orders.entries.length];
      });
      assert.deepStrictEqual(yield* states, [1, 1]);
      // It may work a minute later, so its customer does not have to know yet.
      const own = OwnServices.view(World.contactOf(customerId, ["services"]), id);
      assert.isFalse((yield* inquiry(ofAccount(customerId)(own))).isDelayed);

      yield* Ref.set(trouble, undefined);
      yield* Worker.handle(
        { _tag: "Provision", serviceId: id, work: "create" },
        { id: `create:${id}`, attempt: 2, occasion: null },
      );
      World.isWith(yield* viewOf(id), { status: "active", failedSetup: null });
      assert.deepStrictEqual(yield* states, [0, 0]);
    }),
  );

  test.effect("says the same at its order, in the search and among what waits, and is tried again from there", () =>
    Effect.gen(function* () {
      const { due, hurried, trouble } = yield* World.Outside;
      const { id: customerId } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 }, package: "business" });
      const { invoice, order } = yield* World.order(customerId, {
        products: [{ ...World.cartProduct(plan), domain: HostName.make("ada.example") }],
      });
      yield* World.pay(invoice, `order-${order.number}`);
      yield* Ref.set(trouble, World.unreachable);
      yield* World.work;
      const { read } = yield* Database;
      const { id } = yield* known(read.query.services.findFirst({ where: { orderId: order.id } }));
      const at = DateTime.add(yield* DateTime.now, { minutes: 1 });
      yield* Ref.set(due, [{ id: `create:${id}`, at }]);

      // It is tried again by itself.
      const viewed = yield* inquiry(Orders.staffView(order.id));
      World.isWith(viewed, { state: "failed", failures: [] });
      const [retried] = viewed.retried;
      World.isWith(retried, { task: "create", tries: 1, nextAt: at, matter: { _tag: "Service", id } });
      World.isWith(retried?.trouble, { _tag: "Elsewhere", detail: "No answer." });

      const ada = yield* Desk.addAdmin("Ada");
      const { entries } = yield* inquiry(Workbench.list({ kind: "Service" })).pipe(Desk.asAdmin(ada));
      const [waiting] = entries;
      World.isWith(waiting?.record ?? undefined, { _tag: "Service", hasFailed: true });
      const [found] = yield* inquiry(Search.find({ q: order.number })).pipe(Desk.asAdmin(ada));
      World.isWith(found?.entries[0], { _tag: "Order", state: "failed" });

      const tryAgain = World.onAccount(customerId, Orders.tryAgain(order.id));
      yield* tryAgain;
      assert.deepStrictEqual(yield* Ref.get(hurried), [`create:${id}`]);

      // Then wsctl gives it up.
      yield* Worker.handle(
        { _tag: "Provision", serviceId: id, work: "create" },
        { id: `create:${id}`, attempt: 100, occasion: null },
      );
      const [failure] = (yield* inquiry(Orders.staffView(order.id))).failures;
      World.isWith(failure, { task: "create" });
      yield* tryAgain;
      assert.deepStrictEqual(yield* World.failures, []);
      assert.deepStrictEqual(yield* World.waiting, ["create"]);

      yield* Ref.set(trouble, undefined);
      yield* World.work;
      World.isWith(yield* World.serviceNow(id), { status: "active" });
      World.isWith(yield* inquiry(Orders.staffView(order.id)), { state: "active", failures: [], retried: [] });
      World.isWith(yield* Effect.flip(tryAgain), { rule: "order_has_no_failure" });
    }),
  );

  test.effect("keeps in mind whether its customer was to be told", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      assert.isTrue((yield* viewOf(one.id)).failedSetup?.isWelcomed);
      yield* operation(provision(one.id, "createSilently"));
      yield* troubledBy("The disk is full.");
      yield* World.work;
      yield* troubledBy(null);
      assert.isFalse((yield* viewOf(one.id)).failedSetup?.isWelcomed);
      yield* again(one);
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 0);
    }),
  );

  test.effect("is tried again as it was, also without a mail to its customer", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      yield* operation(Failures.settleSetup([one.id]));
      yield* operation(provision(one.id, "createSilently"));
      yield* troubledBy("The disk is full.");
      yield* World.work;
      yield* troubledBy(null);
      yield* Provisioning.work(one, { _tag: "Create" });
      yield* World.work;
      World.isWith(yield* World.serviceNow(one.id), { status: "active" });
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 0);
    }),
  );

  test.effect("is set up with what staff correct, and is not among the failures then", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      const second = yield* addServer("Two");
      yield* again(one, { serverId: second, username: "ada", password: Redacted.make("A better password 7") });
      yield* World.work;
      World.isWith(yield* World.serviceNow(one.id), { status: "active", serverId: second, username: "ada" });
      const { accounts } = yield* World.Outside;
      const account = HashMap.get(yield* Ref.get(accounts), "ada");
      assert.strictEqual(Option.getOrThrow(account).password, "A better password 7");
      assert.isNull((yield* viewOf(one.id)).failedSetup);
      assert.deepStrictEqual(yield* World.failures, []);
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 1);

      // It is set up, and there is nothing to try any more.
      World.isWith(yield* Effect.flip(again(one)), { rule: "service_not_in_state" });
    }),
  );

  test.effect("keeps what was tried if the panel refuses once more", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      yield* troubledBy("The name is taken.");
      yield* Effect.flip(again(one, { username: "ada" }));
      World.isWith(yield* World.serviceNow(one.id), { status: "pending", username: "ada" });
      assert.lengthOf(yield* World.failures, 1);
    }),
  );

  test.effect("counts as set up once staff have made its account, with what the panel knows of it", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      const { accounts, calls } = yield* World.Outside;
      yield* Ref.update(accounts, (all) =>
        HashMap.set(all, one.service.username, {
          domain: "ada.example",
          package: "business",
          quantity: 1,
          options: {},
          password: "",
          isSuspended: false,
          links: [],
        }),
      );
      yield* Provisioning.createdByHand(one, byHand(one.service));
      yield* World.work;
      World.isWith(yield* World.serviceNow(one.id), {
        status: "active",
        moduleData: { home: `/home/${one.service.username}` },
      });
      assert.notInclude(yield* Ref.get(calls), "create ada.example");
      assert.deepStrictEqual(yield* World.failures, []);
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 1);
      World.isWith(yield* Effect.flip(Provisioning.createdByHand(one, byHand(one.service))), {
        rule: "service_not_in_state",
      });
    }),
  );

  test.effect(
    "has the name, the domain and the days that staff say it has, and tells nobody if they do not want that",
    () =>
      Effect.gen(function* () {
        const one = yield* refusedOne;
        const { id } = one;
        yield* World.setRules({ panelLinks: [] });
        yield* Provisioning.createdByHand(
          one,
          byHand(one.service, {
            username: "",
            domain: HostName.make("lovelace.example"),
            nextDue: CalendarDate.make("2025-03-01"),
            note: "Made at the panel.",
            isMailed: false,
          }),
        );
        yield* World.work;
        World.isWith(yield* World.serviceNow(id), {
          status: "active",
          username: one.service.username,
          domain: "lovelace.example",
          nextDue: "2025-03-01",
          notes: "Made at the panel.",
        });
        assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 0);
        assert.deepStrictEqual(yield* World.failures, []);
      }),
  );

  test.effect("is tried with another domain, and with or without the mail to the customer", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      yield* again(one, { domain: HostName.make("lovelace.example"), isMailed: false });
      yield* World.work;
      World.isWith(yield* World.serviceNow(one.id), { status: "active", domain: "lovelace.example" });
      assert.include(yield* Ref.get((yield* World.Outside).calls), "create lovelace.example");
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 0);
    }),
  );

  test.effect("is no failure any more if its order is withdrawn, also when that comes back", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      yield* World.onAccount(one.customerId, Withdrawals.withdraw(one.order.id, { endsRunning: false }));
      assert.deepStrictEqual(yield* World.failures, []);
      yield* World.onAccount(one.customerId, Withdrawals.reopen(one.order.id));
      assert.isNull((yield* viewOf(one.id)).failedSetup);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("What was given up", (test) => {
  test.effect("is found by the server that was to do it, and some of it is done again", () =>
    Effect.gen(function* () {
      const one = yield* refusedOne;
      const { serverId } = one.service;
      const server = yield* known(Effect.succeed(serverId ?? undefined));
      yield* operation(Failures.record({ _tag: "Usage", serverId: server }, "One", { _tag: "Fault" }));
      yield* operation(Failures.record({ _tag: "TaxRates" }, "EU", { _tag: "Fault" }));
      assert.deepStrictEqual(yield* givenUpAt(server), ["usage", "create"]);
      assert.deepStrictEqual(yield* givenUpAt(yield* addServer("Two")), []);

      const [, setup] = (yield* inquiry(Failures.list({ serverId: server }))).entries;
      const { id } = yield* known(Effect.succeed(setup));
      yield* operation(Failures.retryAll({ ids: [id] }));
      assert.deepStrictEqual(yield* World.waiting, ["create"]);
      assert.lengthOf(yield* World.failures, 2);
      // Somebody else may have been quicker.
      yield* operation(Failures.retryAll({ ids: [id] }));
      assert.lengthOf(yield* World.failures, 2);
    }),
  );
});
