import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, OrderId, ServiceId } from "#domain/Ids";
import type { DecidedChange } from "#domain/Upgrades";
import { inquiry, known, ofAccount } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as OrderStates from "#server/OrderStates";
import * as ServiceChanges from "#server/ServiceChanges";
import * as Services from "#server/Services";
import * as Upgrades from "#server/Upgrades";

import * as World from "../support/world.ts";

/** A service with a small plan, a big one that it can have instead, and backups for 3.00 a month that only the big one has. */
const scene = Effect.gen(function* () {
  const { id } = yield* World.addCustomer();
  const small = yield* World.addProduct({ prices: { monthly: 1000 } });
  const big = yield* World.addProduct({ prices: { monthly: 4000, annually: 40_000 }, package: "business" });
  yield* World.makeExchangeable(small, big);
  const backups = yield* World.addAddon(big, 300, 500);
  const service = yield* World.running(id, small);
  // 16 of the 31 days are left that are paid for.
  yield* World.setDay("2025-01-30");
  return { id, small, big, backups, service };
});

const wanted = Effect.fnUntraced(function* (id: ServiceId, values: Partial<DecidedChange>) {
  const { choices, cycle, productId, quantity } = yield* World.serviceNow(id);
  assert(productId !== null);
  return { productId, cycle, quantity, choices, starts: "paid", addons: [], ...values } satisfies DecidedChange;
});

/** What a quote says in short: what is due for the change, for each add-on, and altogether. */
const quote = (customerId: CustomerId, id: ServiceId, values: Partial<DecidedChange>) =>
  Effect.flatMap(wanted(id, values), (change) =>
    Effect.map(World.onAccount(customerId, ServiceChanges.quote(id, change)), ({ addons, change: own, invoice }) => ({
      change: own && Number(own.due.amount),
      addons: Array.map(addons, ({ first, product, recurring, setup, shares, ...addon }) => ({
        ...addon,
        id: product.id,
        first: Number(first.amount),
        recurring: Number(recurring.amount),
        setup: Number(setup.amount),
        days: Array.map(shares, Struct.pick(["days", "of"])),
      })),
      invoice: invoice && Number(invoice.due.amount),
    })),
  );

const decide = (customerId: CustomerId, id: ServiceId, values: Partial<DecidedChange>) =>
  Effect.flatMap(wanted(id, values), (change) => World.onAccount(customerId, ServiceChanges.decide(id, change)));

const refusal = <A, E extends object, R>(effect: Effect.Effect<A, E, R>, rule: string) =>
  Effect.map(Effect.flip(effect), (error) => World.isWith(error, { _tag: "Refused", rule }));

const onlyAddonOf = (id: ServiceId) =>
  Effect.flatMap(inquiry(Services.addonsOf(id)), (addons) => Effect.fromOption(Array.head(addons)));

const orderOf = (customerId: CustomerId, id: Parameters<typeof Orders.find>[0]) =>
  inquiry(ofAccount(customerId)(known(Orders.find(id))));

const stateOf = (id: OrderId) => inquiry(OrderStates.stateOf(id));

const share = (price: number) => Math.round((price * 16) / 31);

layer(World.layer, { buildPerTest: true })("Changes of a service with add-ons", (test) => {
  test.effect("are one order with one invoice, and all of it holds once that is paid", () =>
    Effect.gen(function* () {
      const { backups, big, id, service, small } = yield* scene;
      const change = { productId: big, addons: [{ productId: backups, quantity: 1 }] };
      const total = share(4000) - share(1000) + share(300) + 500;
      assert.deepStrictEqual(yield* quote(id, service.id, change), {
        change: share(4000) - share(1000),
        addons: [
          {
            id: backups,
            quantity: 1,
            cycle: "monthly",
            recurring: 300,
            first: share(300),
            setup: 500,
            days: [{ days: 16, of: 31 }],
          },
        ],
        invoice: total,
      });

      const invoice = yield* decide(id, service.id, change);
      assert(invoice !== undefined);
      World.isWith(invoice, { total, status: "unpaid", dueOn: "2025-02-13" });
      World.isWith(yield* World.serviceNow(service.id), { productId: small });
      World.isWith(yield* orderOf(id, invoice.order), { status: "pending", total });
      assert.strictEqual(
        yield* stateOf(invoice.order),
        "unpaid",
        "it is accepted by its payment, and nobody has to look",
      );
      const added = yield* onlyAddonOf(service.id);
      World.isWith(added, { productId: backups, status: "pending", orderId: invoice.order });

      yield* World.pay(invoice, "all of it");
      yield* World.work;
      World.isWith(yield* World.serviceNow(service.id), { productId: big, recurringAmount: 4000 });
      World.isWith(yield* World.serviceNow(added.id), {
        status: "active",
        nextDue: "2025-02-15",
        recurringAmount: 300,
      });
      World.isWith(yield* orderOf(id, invoice.order), { status: "active" });
      assert.strictEqual(yield* stateOf(invoice.order), "active");
    }),
  );

  test.effect("leave the order that it came with as it was, which says beside it what it is now", () =>
    Effect.gen(function* () {
      const { big, id, service } = yield* scene;
      const { orderId } = yield* World.serviceNow(service.id);
      assert(orderId !== null);
      const ordered = Effect.map(inquiry(Orders.staffView(orderId)), ({ services }) => services[0]);
      const before = yield* ordered;
      assert(before !== undefined);
      World.isWith(before, { cycle: "monthly", recurring: World.dollars(1000), now: null });

      const invoice = yield* decide(id, service.id, { productId: big, cycle: "annually" });
      assert(invoice !== undefined);
      yield* World.pay(invoice, "a year");
      const after = yield* ordered;
      assert(after !== undefined);
      World.isWith(after, { ...Struct.pick(before, ["cycle", "options", "product", "quantity", "recurring"]) });
      assert(after.now !== null);
      World.isWith(after.now, { cycle: "annually", quantity: 1, recurring: World.dollars(40_000) });
      assert.notDeepEqual(after.now.product, before.product);
    }),
  );

  test.effect("have the add-ons follow the term that the service gets", () =>
    Effect.gen(function* () {
      const { big, id, service } = yield* scene;
      const yearly = yield* World.addAddon(big, 3000, 0, "annually");
      const change = {
        productId: big,
        cycle: "annually",
        addons: [{ productId: yearly, quantity: 1 }],
      } satisfies Partial<DecidedChange>;
      const [added] = (yield* quote(id, service.id, change)).addons;
      assert(added !== undefined);
      World.isWith(added, { cycle: "annually", recurring: 3000, first: 3000 });
      const invoice = yield* decide(id, service.id, change);
      assert(invoice !== undefined);
      yield* World.pay(invoice, "a year");
      yield* World.work;
      const changed = yield* World.serviceNow(service.id);
      World.isWith(changed, { cycle: "annually", nextDue: "2026-01-30" });
      World.isWith(yield* onlyAddonOf(service.id), { status: "active", ...Struct.pick(changed, ["cycle", "nextDue"]) });
    }),
  );

  test.effect("that make it cheaper hold at once with their credit, and the add-ons once they are paid", () =>
    Effect.gen(function* () {
      yield* World.setRules({ creditDowngrades: true, applyCredit: false });
      const { big, id, small } = yield* scene;
      const large = yield* World.running(id, big);
      yield* World.setDay("2025-02-14");
      const report = yield* World.addAddon(small, 200, 0);
      const change = { productId: small, addons: [{ productId: report, quantity: 1 }] };
      const quoted = yield* quote(id, large.id, change);
      assert(quoted.change !== null && quoted.change < 0);
      assert.strictEqual(quoted.invoice, quoted.addons[0]?.first ?? null);

      const invoice = yield* decide(id, large.id, change);
      assert(invoice !== undefined);
      World.isWith(invoice, { total: quoted.invoice });
      World.isWith(yield* World.serviceNow(large.id), { productId: small });
      assert.strictEqual(yield* World.creditOf(id), Math.abs(quoted.change));
      World.isWith(yield* onlyAddonOf(large.id), { status: "pending" });
      World.isWith(yield* orderOf(id, invoice.order), { status: "active" });
      yield* World.pay(invoice, "the add-on");
      yield* World.work;
      World.isWith(yield* onlyAddonOf(large.id), { status: "active" });
    }),
  );

  test.effect("that hold at once cost nothing before the renewal, which bills all of it", () =>
    Effect.gen(function* () {
      const { backups, big, id, service } = yield* scene;
      const change = {
        productId: big,
        starts: "now",
        addons: [{ productId: backups, quantity: 1 }],
      } satisfies Partial<DecidedChange>;
      assert.deepStrictEqual(yield* quote(id, service.id, change), {
        change: 0,
        addons: [{ id: backups, quantity: 1, cycle: "monthly", recurring: 300, first: 0, setup: 0, days: [] }],
        invoice: null,
      });
      assert.isUndefined(yield* decide(id, service.id, change));
      yield* World.work;
      World.isWith(yield* World.serviceNow(service.id), { productId: big });
      World.isWith(yield* onlyAddonOf(service.id), { status: "active", nextDue: "2025-02-15" });
      yield* World.liveThrough("2025-02-10");
      assert.deepStrictEqual(Array.map(yield* World.unpaid(id), Struct.get("total")), [4300]);
    }),
  );

  test.effect("may leave the service as it is otherwise, but wait for no renewal", () =>
    Effect.gen(function* () {
      const { backups, big, id, service, small } = yield* scene;
      const extra = yield* World.addAddon(small, 200, 0);
      const addons = [{ productId: extra, quantity: 1 }];
      World.isWith(yield* quote(id, service.id, { addons }), { change: null, invoice: share(200) });
      const invoice = yield* decide(id, service.id, { addons, dueOn: CalendarDate.make("2025-02-05") });
      assert(invoice !== undefined);
      World.isWith(invoice, { total: share(200), dueOn: "2025-02-05" });
      World.isWith(yield* orderOf(id, invoice.order), { status: "active" });

      yield* refusal(quote(id, service.id, { addons, starts: "renewal" }), "upgrade_not_offered");
      yield* refusal(decide(id, service.id, { addons, productId: big, starts: "renewal" }), "upgrade_not_offered");
      // The small plan has no backups, and the big one nothing else.
      yield* refusal(quote(id, service.id, { addons: [{ productId: backups, quantity: 1 }] }), "addon_not_offered");
      yield* refusal(quote(id, service.id, { addons, productId: big }), "addon_not_offered");
      yield* refusal(quote(id, service.id, {}), "upgrade_changes_nothing");
    }),
  );

  test.effect("are withdrawn as a whole, by staff or by whatever is ordered instead", () =>
    Effect.gen(function* () {
      const { backups, big, id, service, small } = yield* scene;
      const change = { productId: big, addons: [{ productId: backups, quantity: 1 }] };
      const isGone = Effect.fnUntraced(function* (invoice: Effect.Success<ReturnType<typeof decide>>) {
        assert(invoice !== undefined);
        World.isWith(yield* World.invoiceNow(invoice.id), { status: "cancelled" });
        const { services, status } = yield* orderOf(id, invoice.order);
        assert.deepStrictEqual([status, ...Array.map(services, Struct.get("status"))], ["cancelled", "cancelled"]);
      });
      const waiting = Effect.map(World.unpaid(id), Array.map(Struct.get("id")));

      const first = yield* decide(id, service.id, change);
      const second = yield* decide(id, service.id, { productId: big });
      yield* isGone(first);
      assert.deepStrictEqual(yield* waiting, [second?.id]);

      const third = yield* decide(id, service.id, change);
      const own = yield* World.onAccount(
        id,
        ServiceChanges.order(service.id, { productId: big, cycle: "monthly", quantity: 1, choices: [] }),
      );
      yield* isGone(third);
      assert.deepStrictEqual(yield* waiting, [own?.id]);

      const fourth = yield* decide(id, service.id, change);
      yield* World.onAccount(id, ServiceChanges.giveUp(service.id));
      yield* isGone(fourth);
      assert.deepStrictEqual(yield* waiting, []);
      World.isWith(yield* World.serviceNow(service.id), { productId: small });
      World.isWith(yield* Effect.flip(World.onAccount(id, ServiceChanges.giveUp(service.id))), { _tag: "NotFound" });
    }),
  );

  test.effect("show for each plan which add-ons it has", () =>
    Effect.gen(function* () {
      const { backups, big, id, service, small } = yield* scene;
      const { plans } = yield* World.onAccount(id, Upgrades.staffPlans(service.id));
      const addonsIn = (productId: string) =>
        Array.map(
          Array.filter(plans, ({ cycle, product }) => product.id === productId && cycle === "monthly"),
          ({ addons }) => Array.map(addons, ({ cycle, id: addon, price }) => [addon, cycle, Number(price.amount)]),
        );
      assert.deepStrictEqual(addonsIn(big), [[[backups, "monthly", 300]]]);
      assert.deepStrictEqual(addonsIn(small), [[]]);
    }),
  );
});
