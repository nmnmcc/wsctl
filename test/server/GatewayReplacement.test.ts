/** What becomes of services, invoices and customers when the operator leaves a payment provider. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Option, Redacted, Struct } from "effect";

import type { CustomerId } from "#domain/Ids";
import { GatewayName, ModuleName } from "#domain/Modules";
import * as Connections from "#server/Connections";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as GatewayReplacement from "#server/GatewayReplacement";
import * as Modules from "#server/Modules";
import { inquiry, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import { Registry } from "#server/plugins/Registry";

import * as World from "../support/world.ts";

const stripe = GatewayName.make("stripe");
const mollie = GatewayName.make("mollie");

/** Has a second provider in the world, which keeps cards as the first one does. */
const besides = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Registry, (modules) =>
    Effect.flatMap(Effect.orDie(Effect.fromNullishOr(modules.gateway.get("stripe"))), (played) =>
      Effect.provideService(
        Effect.andThen(
          Payments.saveGateway({
            name: "mollie",
            enabled: true,
            settings: {
              restrictedKey: Redacted.make("rk_1"),
              webhookSecret: Redacted.make("whsec"),
              keepMethods: true,
              publishableKey: "",
            },
          }),
          effect,
        ),
        Registry,
        { ...modules, gateway: new Map(modules.gateway).set("mollie", { ...played, name: "mollie" }) },
      ),
    ),
  );

/** A customer who pays a service, its renewal, a domain and everything else through the provider that is left. */
const paying = Effect.fnUntraced(function* () {
  const { customer, domain } = yield* World.holding({ name: "example.com" });
  const service = yield* World.running(customer.id, yield* World.addProduct({ prices: { monthly: 1000 } }));
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const gateway = stripe;
      yield* writer.update(tables.customers).set({ gateway }).where(eq(tables.customers.id, customer.id));
      yield* writer.update(tables.services).set({ gateway }).where(eq(tables.services.id, service.id));
      yield* writer.update(tables.domains).set({ gateway }).where(eq(tables.domains.id, domain.id));
    }),
  );
  return customer.id;
});

/** Through which provider everything of a customer is paid. */
const waysOf = Effect.fnUntraced(function* (customerId: CustomerId) {
  const { read } = yield* Database;
  const where = { customerId };
  const columns = { gateway: true } as const;
  const [services, domains, invoices] = yield* Effect.all([
    read.query.services.findMany({ where, columns }),
    read.query.domains.findMany({ where, columns }),
    read.query.invoices.findMany({ where, columns: { ...columns, status: true }, orderBy: { id: "asc" } }),
  ]);
  const customer = yield* read.query.customers.findFirst({ where: { id: customerId }, columns });
  return {
    customer: customer?.gateway,
    services: Array.map(services, Struct.get("gateway")),
    domains: Array.map(domains, Struct.get("gateway")),
    invoices: Array.flatMap(invoices, ({ gateway, status }) => (gateway === null ? [] : [`${status} ${gateway}`])),
  };
});

const standing = Effect.map(
  inquiry(Connections.account("gateway", ModuleName.make("stripe"))),
  ({ account, standing: found }) => ({ isOn: account.enabled, use: found?.use ?? undefined }),
);

const replaced = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } })),
  Array.flatMap(({ activity, customerId }) =>
    activity._tag === "GatewayReplaced" ? [{ customerId, ...Struct.pick(activity, ["former", "gateway"]) }] : [],
  ),
);

layer(World.layer, { buildPerTest: true })("A payment provider that is left", (test) => {
  test.effect("is replaced wherever something is still to be paid", () =>
    Effect.gen(function* () {
      const id = yield* paying();
      const other = yield* World.addCustomer();
      yield* World.liveThrough("2025-02-01");
      const [paid] = yield* World.unpaid(id);
      assert.isDefined(paid);
      yield* World.pay(paid, "pi_1");
      yield* World.liveThrough("2025-03-01");
      World.isWith((yield* standing).use, { services: 1, domains: 1, invoices: 1, customers: 1, keeping: 0 });

      yield* besides(GatewayReplacement.replace(stripe, { by: mollie, asks: false }));
      assert.deepStrictEqual(yield* waysOf(id), {
        customer: "mollie",
        services: ["mollie"],
        domains: ["mollie"],
        // What was paid says through what it was paid.
        invoices: ["paid stripe", "unpaid mollie"],
      });
      const none = { services: 0, domains: 0, invoices: 0, customers: 0, keeping: 0, alone: null };
      assert.deepStrictEqual(yield* standing, { isOn: false, use: none });
      // The log of those whom it concerns tells of it, and no other one.
      assert.deepStrictEqual(yield* replaced, [{ customerId: id, former: "stripe", gateway: "mollie" }]);
      assert.notStrictEqual(other.id, id);
    }),
  );

  test.effect("leaves the choice to each customer if nothing takes its place", () =>
    Effect.gen(function* () {
      const id = yield* paying();
      yield* GatewayReplacement.replace(stripe, { by: null, asks: false });
      World.isWith(yield* waysOf(id), { customer: null, services: [null], domains: [null] });
      assert.deepStrictEqual(yield* replaced, [{ customerId: id, former: "stripe", gateway: "" }]);
    }),
  );

  test.effect("has those asked for a payment method who have left one nowhere else", () =>
    Effect.gen(function* () {
      const alone = yield* World.addCustomer();
      yield* World.addPayMethod(alone.id, "one");
      yield* World.addPayMethod(alone.id, "two");
      const both = yield* World.addCustomer();
      yield* World.addPayMethod(both.id, "three");
      yield* World.addPayMethod(both.id, "four", mollie);
      // As long as no other provider keeps any, nobody can be asked.
      World.isWith((yield* standing).use, { keeping: 2, alone: null });
      World.isWith(yield* Effect.flip(GatewayReplacement.replace(stripe, { by: null, asks: true })), {
        rule: "gateway_disabled",
      });
      yield* besides(
        Effect.gen(function* () {
          World.isWith((yield* standing).use, { keeping: 2, alone: 1 });
          yield* GatewayReplacement.replace(stripe, { by: mollie, asks: true });
        }),
      );
      yield* World.liveThrough("2025-01-16");
      assert.strictEqual(yield* World.mailsOf("PayMethodWanted"), 1);
    }),
  );

  test.effect("is replaced by none that is off, and not by itself", () =>
    Effect.gen(function* () {
      const id = yield* paying();
      const refused = (by: GatewayName) => Effect.flip(GatewayReplacement.replace(stripe, { by, asks: false }));
      World.isWith(yield* refused(mollie), { rule: "gateway_disabled" });
      World.isWith(yield* refused(stripe), { rule: "gateway_disabled" });
      World.isWith(yield* waysOf(id), { services: ["stripe"] });
      assert.isTrue((yield* standing).isOn);
    }),
  );

  test.effect("still pays back what was paid through it", () =>
    Effect.gen(function* () {
      yield* GatewayReplacement.replace(stripe, { by: null, asks: false });
      assert.isTrue(Option.isSome(yield* Effect.option(Modules.formerGateway(stripe))));
      assert.isTrue(Option.isNone(yield* Effect.option(Modules.gateway(stripe))));
    }),
  );
});
