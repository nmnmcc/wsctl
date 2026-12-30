import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import type { AdminId, ServiceId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import * as Acceptance from "#server/Acceptance";
import { Database } from "#server/database/Database";
import { inquiry, known, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as Provisioning from "#server/Provisioning";
import * as Services from "#server/Services";
import * as Withdrawals from "#server/Withdrawals";
import * as Workbench from "#server/Workbench";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

/** A product that no panel sets up, so that staff do. */
const byHand = World.addProduct({ prices: { monthly: 1000 }, values: { module: null, moduleSettings: {} } });

/** A product for which nobody has to do anything. */
const ofNothing = World.addProduct({
  prices: { monthly: 1000 },
  values: { module: null, moduleSettings: {}, needsNothing: true, kind: "other" },
});

const ticketsNow = Effect.gen(function* () {
  const { read } = yield* Database;
  const tickets = yield* read.query.tickets.findMany({ with: { replies: true }, orderBy: { createdAt: "asc" } });
  return Array.map(tickets, ({ departmentId, replies, serviceId, status, subject }) => ({
    departmentId,
    serviceId,
    status,
    subject,
    replies: Array.map(replies, ({ adminId, author, internal }) => ({ adminId, author, internal })),
  }));
});

const todosNow = Effect.gen(function* () {
  const { read } = yield* Database;
  return yield* read.query.todos.findMany({
    columns: { title: true, work: true, about: true },
    orderBy: { id: "asc" },
  });
});

/** What waits for the staff, of any kind. */
const waitingFor = (admin: AdminId) =>
  Effect.map(inquiry(Workbench.list({})).pipe(Desk.asAdmin(admin)), ({ entries }) =>
    Array.map(entries, ({ what }) => what._tag),
  );

/** Orders a product that is paid at once, and lets wsctl do what comes of that. */
const paid = Effect.fnUntraced(function* (productId: Effect.Success<typeof byHand>) {
  const { id: customerId } = yield* World.addCustomer();
  const { invoice, order } = yield* World.order(customerId, { products: [World.cartProduct(productId)] });
  yield* World.pay(invoice, `order-${order.number}`);
  yield* World.work;
  const { read } = yield* Database;
  const { id } = yield* known(read.query.services.findFirst({ where: { orderId: order.id } }));
  return { customerId, id };
});

const done = { username: "", domain: HostName.make("example.com"), note: "", isMailed: true };
const stateOf = (id: ServiceId) => Effect.map(World.serviceNow(id), Struct.get("status"));

layer(World.layer, { buildPerTest: true })("Work by hand", (test) => {
  test.effect("is waited for by a service that no panel sets up, and its customer hears of it once it is done", () =>
    Effect.gen(function* () {
      const admin = yield* Desk.addAdmin("Ada");
      const service = yield* paid(yield* byHand);
      assert.strictEqual(yield* stateOf(service.id), "pending");
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 0);
      assert.strictEqual(yield* World.mailsOf("StaffSetup"), 1);
      assert.deepStrictEqual(yield* waitingFor(admin), ["Service"]);
      World.isWith(yield* inquiry(Services.staffView(service.id)), { isByHand: true, actions: ["terminate"] });

      yield* Provisioning.createdByHand(service, done).pipe(Desk.asAdmin(admin));
      yield* World.work;
      assert.strictEqual(yield* stateOf(service.id), "active");
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 1);
      assert.deepStrictEqual(yield* waitingFor(admin), []);
    }),
  );

  test.effect("is in the list once it is left to the staff, be its order paid and looked at or not", () =>
    Effect.gen(function* () {
      const admin = yield* Desk.addAdmin("Ada");
      const { id } = yield* World.addCustomer();
      const ordered = Effect.fnUntraced(function* (setup: "order" | "payment") {
        const values = { module: null, moduleSettings: {}, setup };
        const product = yield* World.addProduct({ prices: { monthly: 1000 }, values });
        yield* World.order(id, { products: [World.cartProduct(product)] });
        yield* World.work;
      });
      yield* ordered("payment");
      assert.notInclude(yield* waitingFor(admin), "Service");
      yield* ordered("order");
      assert.strictEqual(yield* World.mailsOf("StaffSetup"), 1);
      assert.include(yield* waitingFor(admin), "Service");
    }),
  );

  test.effect("is asked of the department that the operator chose for it, once", () =>
    Effect.gen(function* () {
      const department = yield* Desk.addDepartment("Technik");
      yield* World.setRules({ handWork: department });
      const service = yield* paid(yield* byHand);
      const ticket = {
        departmentId: department,
        serviceId: service.id,
        status: "open" as const,
        replies: [{ adminId: null, author: "staff" as const, internal: true }],
      };
      assert.deepStrictEqual(yield* ticketsNow, [{ ...ticket, subject: "Set up example.com" }]);
      assert.strictEqual(yield* World.mailsOf("TicketReplied"), 0);
      assert.strictEqual(yield* World.mailsOf("StaffTicket"), 1);
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 0);
      assert.strictEqual(yield* stateOf(service.id), "pending");

      // What staff do themselves needs no ticket.
      const admin = yield* Desk.addAdmin("Ada");
      yield* Provisioning.createdByHand(service, done).pipe(Desk.asAdmin(admin));
      yield* Provisioning.suspend(service, { _tag: "Staff", note: "" }).pipe(Desk.asAdmin(admin));
      yield* Provisioning.unsuspend(service, "any");
      assert.deepStrictEqual(Array.map(yield* ticketsNow, Struct.get("subject")), [
        "Set up example.com",
        "Resume example.com",
      ]);
    }),
  );

  test.effect("is a to-do where no department was chosen for it", () =>
    Effect.gen(function* () {
      const service = yield* paid(yield* byHand);
      const admin = yield* Desk.addAdmin("Ada");
      yield* Provisioning.createdByHand(service, done).pipe(Desk.asAdmin(admin));
      assert.deepStrictEqual(yield* todosNow, []);
      yield* Provisioning.suspend(service, { _tag: "Staff", note: "" });
      assert.deepStrictEqual(yield* todosNow, [
        { title: "example.com", work: "suspend", about: { _tag: "Service", id: service.id } },
      ]);
      assert.deepStrictEqual(yield* ticketsNow, []);
      const { entries } = yield* inquiry(Workbench.list({ kind: "Todo" })).pipe(Desk.asAdmin(admin));
      assert.deepStrictEqual(
        Array.map(entries, ({ what }) => what._tag === "Todo" && what.title),
        [{ work: "suspend", service: "example.com" }],
      );
    }),
  );

  test.effect("is asked of nobody for what needs nothing", () =>
    Effect.gen(function* () {
      yield* World.setRules({ handWork: yield* Desk.addDepartment("Technik") });
      const service = yield* paid(yield* ofNothing);
      assert.strictEqual(yield* stateOf(service.id), "active");
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 1);
      yield* Provisioning.suspend(service, { _tag: "Staff", note: "" });
      const waiting = yield* waitingFor(yield* Desk.addAdmin("Ada"));
      assert.deepStrictEqual([yield* ticketsNow, yield* todosNow, waiting], [[], [], []]);
    }),
  );

  test.effect("is waited for by an add-on that changes what no panel has set up", () =>
    Effect.gen(function* () {
      const plan = yield* byHand;
      const { customerId, id } = yield* paid(plan);
      yield* Provisioning.createdByHand({ customerId, id }, done).pipe(Desk.asAdmin(yield* Desk.addAdmin("Ada")));
      const addon = yield* World.addAddon(plan, 200, 0, "monthly", { feature: { key: "backup", value: "1" } });
      const { invoice } = yield* World.order(customerId, {
        products: [{ ...World.cartProduct(addon), parentId: id, domain: null }],
      });
      yield* World.pay(invoice, "addon");
      yield* World.work;
      const { read } = yield* Database;
      const added = yield* known(read.query.services.findFirst({ where: { parentId: id } }));
      assert.strictEqual(added.status, "pending");
      assert.strictEqual(yield* World.mailsOf("ServiceWelcome"), 1);
    }),
  );

  test.effect("is not to delete what was never set up", () =>
    Effect.gen(function* () {
      yield* World.setRules({ handWork: yield* Desk.addDepartment("Technik"), acceptPaidOrders: false });
      const { id: customerId } = yield* World.addCustomer();
      const { order } = yield* World.order(customerId, { products: [World.cartProduct(yield* byHand)] });
      const { read } = yield* Database;
      const server = yield* known(read.query.servers.findFirst());
      const { id } = yield* known(read.query.services.findFirst({ where: { orderId: order.id } }));
      const services = [{ ...World.asUsual, id, serverId: server.id, waitsFor: "staff" as const, isWelcomed: false }];
      yield* World.onAccount(customerId, Acceptance.accept(order.id, { services, domains: [] }));
      yield* operation(Orders.withOwnerOf(order.id)(Withdrawals.withdraw(order.id, { endsRunning: false })));
      yield* World.work;
      assert.deepStrictEqual([yield* ticketsNow, yield* todosNow], [[], []]);
    }),
  );

  test.effect("is not asked for services that a panel sets up", () =>
    Effect.gen(function* () {
      yield* World.setRules({ handWork: yield* Desk.addDepartment("Technik") });
      const { id: customerId } = yield* World.addCustomer();
      yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      assert.deepStrictEqual(yield* ticketsNow, []);
    }),
  );
});
