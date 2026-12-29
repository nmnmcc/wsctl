import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Schema, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, ServiceId } from "#domain/Ids";
import { PriceChangeOrder } from "#domain/PriceChanges";
import { type Cancellation, OwnServiceEntry, OwnServiceView } from "#domain/Services";
import { HostName } from "#domain/Text";
import type { ContactPermission } from "#domain/Vocabulary";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Endings from "#server/Endings";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import * as PriceChanges from "#server/PriceChanges";
import * as Services from "#server/Services";
import * as Upgrades from "#server/Upgrades";
import * as Withdrawals from "#server/Withdrawals";

import * as World from "../support/world.ts";

/** Refuses what has more in it than its schema tells. */
const exact = { onExcessProperty: "error" } as const;

const only = (id: CustomerId) =>
  Effect.gen(function* () {
    const { entries } = yield* inquiry(ofAccount(id)(OwnServices.list({})));
    yield* Schema.decodeEffect(Schema.toType(Schema.Array(OwnServiceEntry)), exact)(entries);
    assert.strictEqual(entries.length, 1);
    return yield* Effect.fromNullishOr(entries[0]);
  });

/** What the page of a service tells a contact with these rights. */
const page = (customerId: CustomerId, id: ServiceId, ...permissions: ReadonlyArray<ContactPermission>) =>
  Effect.gen(function* () {
    const session = World.contactOf(customerId, ["services", "billing", ...permissions]);
    const view = yield* inquiry(ofAccount(customerId)(OwnServices.view(session, id)));
    return yield* Schema.decodeEffect(Schema.toType(OwnServiceView), exact)(view);
  });

const cancel = (customerId: CustomerId, id: ServiceId, kind: Cancellation["kind"]) =>
  World.onAccount(customerId, Endings.request(id, { kind, reason: "Too slow", stopDomain: false }));

const validUntil = DateTime.makeUnsafe("2025-04-15T00:00:00Z");

const look = (name: HostName) => ({
  name,
  checkedAt: DateTime.makeUnsafe("2025-01-15T00:00:00Z"),
  addresses: ["192.0.2.10"],
  nameservers: null,
  certificate: { _tag: "Shown", issuer: "An authority", validUntil, problem: null } as const,
  certificateState: "valid" as const,
});

layer(World.layer, { buildPerTest: true })("The services that a customer has", (test) => {
  test.effect("are told with their add-ons, and with what both cost together in each cycle", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const monthly = yield* World.addAddon(product, 300, 0);
      yield* World.running(id, product, {
        products: [{ ...World.cartProduct(product), addons: [{ productId: monthly, quantity: 1 }] }],
      });
      const entry = yield* only(id);
      assert.deepStrictEqual(entry.addons, [{ product: { en: "Backups" }, quantity: 1 }]);
      assert.deepStrictEqual(entry.prices, [{ cycle: "monthly", price: World.dollars(1300) }]);
      World.isWith(entry, { isWebsite: true, cancellation: null });

      yield* World.onAccount(id, Endings.request(entry.id, { kind: "end_of_period", reason: "", stopDomain: false }));
      World.isWith(yield* only(id), { cancellation: { endsOn: "2025-02-15", isOwn: true } });
    }),
  );

  test.effect("say when they end by themselves and are deleted, and whether another plan is there to go on with", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const trial = yield* World.addProduct({ prices: { monthly: 0 }, values: { termDays: 14 } });
      const { id: serviceId } = yield* World.running(id, trial);
      World.isWith(yield* only(id), { lastDay: { day: "2025-01-29", hasOtherPlans: false } });
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* operation(
        Writer.use((writer) =>
          writer.insert(tables.productUpgrades).values({ productId: trial, upgradeId: plan, by: "customer" }),
        ),
      );
      World.isWith(yield* only(id), { lastDay: { day: "2025-01-29", hasOtherPlans: true } });
      yield* World.setRules({ keepEndedFor: 5 });
      World.isWith(yield* page(id, serviceId), { endsOn: "2025-01-29", deletedOn: "2025-02-03" });
    }),
  );

  test.effect("tell a price that is planned with all that they cost then, and not only with their plan", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const productId = yield* World.addProduct({ prices: { monthly: 1000 } });
      const storage = yield* World.addAddon(productId, 100, 0, "monthly", { quantities: "scaling" });
      const { id: serviceId } = yield* World.running(id, productId, {
        products: [{ ...World.cartProduct(productId), addons: [{ productId: storage, quantity: 3 }] }],
      });
      World.isWith(yield* page(id, serviceId), { later: null });
      assert.deepStrictEqual((yield* only(id)).addons, [{ product: { en: "Backups" }, quantity: 3 }]);
      const change = {
        _tag: "Product",
        productId,
        prices: [{ currency: "USD", cycle: "monthly", price: 1100 }],
        reach: "everybody",
      } as const;
      const terms = { sparesUnlisted: false, sparesPromoted: false, notice: null };
      const order = yield* Schema.decodeEffect(PriceChangeOrder)({ change, count: 1, day: World.begin, ...terms });
      yield* operation(PriceChanges.plan(order));
      const { later, prices } = yield* page(id, serviceId);
      assert.deepStrictEqual(prices, [{ cycle: "monthly", price: World.dollars(1300) }]);
      assert.deepStrictEqual(later, {
        from: CalendarDate.make("2025-02-15"),
        prices: [{ cycle: "monthly", price: World.dollars(1400) }],
      });
    }),
  );

  test.effect("show the change that was ordered for them until it is paid or taken back", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const small = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Starter" } } });
      const big = yield* World.addProduct({ prices: { monthly: 4000 }, values: { name: { en: "Business" } } });
      yield* World.makeExchangeable(small, big);
      const { id: serviceId } = yield* World.running(id, small);
      const order = World.onAccount(
        id,
        Upgrades.order(serviceId, { productId: big, cycle: "monthly", quantity: 1, choices: [] }),
      );
      const awaited = Effect.map(page(id, serviceId), Struct.get("awaitedChange"));
      assert.isNull(yield* awaited);

      const first = yield* known(order);
      const change = yield* known(Effect.map(awaited, (one) => one ?? undefined));
      const plan = { quantity: 1, cycle: "monthly" } as const;
      assert.deepStrictEqual(change.from, { ...plan, product: { en: "Starter" } });
      assert.deepStrictEqual(change.to, { ...plan, product: { en: "Business" } });
      World.isWith(change, { isCancellable: true });
      assert.strictEqual(change.order.id, first.order);
      World.isWith(change.owed ?? undefined, { id: first.id, balance: World.dollars(3000), hold: null });
      const own = World.contactOf(id, ["services"]);
      const unseen = yield* inquiry(ofAccount(id)(OwnServices.view(own, serviceId)));
      assert.isNull(unseen.awaitedChange?.owed);

      yield* World.onAccount(id, Withdrawals.cancel(first.order));
      assert.isNull(yield* awaited);

      const second = yield* known(order);
      yield* World.pay(second, "change");
      const { awaitedChange, changes, product } = yield* page(id, serviceId);
      assert.deepStrictEqual([awaitedChange, changes.length, product], [null, 1, { en: "Business" }]);
    }),
  );

  test.effect("say how much space they use, and until when the certificate of their website is valid", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const service = yield* World.running(id, yield* World.addProduct({ prices: { monthly: 1000 } }));
      World.isWith(yield* only(id), { space: null, certificate: null });

      const tell = (diskMegabytes: number) =>
        World.onAccount(
          id,
          Services.reportUsage(service.id, {
            diskMegabytes,
            diskLimit: 1000,
            trafficMegabytes: null,
            trafficLimit: null,
          }),
        );
      yield* tell(300);
      yield* World.setDay("2025-01-16");
      yield* tell(400);
      World.isWith((yield* only(id)).space ?? undefined, {
        day: "2025-01-16",
        usedMegabytes: 400,
        limitMegabytes: 1000,
      });

      const lookAt = (name: string) =>
        operation(
          Effect.gen(function* () {
            const writer = yield* Writer;
            const domain = HostName.make(name);
            yield* writer.insert(tables.looks).values(look(domain));
            yield* writer.delete(tables.hostedLooks);
            yield* writer
              .insert(tables.hostedLooks)
              .values({ serviceId: service.id, domain, leading: "here", mailLeading: "here" });
          }),
        );
      yield* lookAt("example.net");
      World.isWith(yield* only(id), { certificate: null });
      yield* lookAt("example.com");
      assert.deepStrictEqual((yield* only(id)).certificate, { state: "valid", validUntil });
    }),
  );

  test.effect("are websites only where they are hosting", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      yield* World.running(id, yield* World.addProduct({ prices: { monthly: 1000 }, values: { kind: "server" } }));
      World.isWith(yield* only(id), { isWebsite: false });
    }),
  );

  test.effect("say on their page what comes next, and which changes there have been", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const small = yield* World.addProduct({ prices: { monthly: 1000 } });
      const big = yield* World.addProduct({ prices: { monthly: 4000 } });
      yield* World.makeExchangeable(small, big);
      const { id } = yield* World.running(customerId, small);
      World.isWith(yield* page(customerId, id), {
        site: "example.com",
        owed: null,
        changes: [],
        suspendedOn: null,
        deletedOn: null,
        cancellation: null,
        isMetered: false,
      });
      const change = { productId: big, cycle: "monthly", quantity: 1, choices: [] } as const;
      const invoice = yield* Effect.fromNullishOr(yield* World.onAccount(customerId, Upgrades.order(id, change)));
      assert.deepStrictEqual((yield* page(customerId, id)).changes, []);
      yield* World.setDay("2025-01-16");
      yield* World.pay(invoice, "change");
      yield* World.work;
      assert.deepStrictEqual((yield* page(customerId, id)).changes, [
        { on: CalendarDate.make("2025-01-16"), product: { en: "Plan 2" }, quantity: 1, cycle: "monthly" },
      ]);
    }),
  );

  test.effect("say what is owed for them, since when they are suspended for it, and when they are deleted", () =>
    Effect.gen(function* () {
      yield* World.setRules({ suspendAfter: 3, terminateAfter: 10 });
      const { id: customerId } = yield* World.addCustomer();
      const { id } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      yield* World.liveThrough("2025-02-15");
      const [invoice] = yield* World.unpaid(customerId);
      const owed = { id: invoice?.id, dueOn: "2025-02-15", balance: World.dollars(1000), hold: null, isWaived: true };
      const late = yield* page(customerId, id);
      World.isWith(late, { status: "active", suspendedOn: null, deletedOn: null });
      World.isWith(late.owed ?? undefined, owed);
      yield* World.liveThrough("2025-02-18");
      const stopped = yield* page(customerId, id);
      // They hear of it on the next morning, and have a week from then on.
      World.isWith(stopped, { status: "suspended", suspendedOn: "2025-02-18", deletedOn: "2025-02-26" });
      World.isWith(stopped.owed ?? undefined, owed);
      // The invoice is for those who see invoices. The others see what becomes of the service.
      const session = World.contactOf(customerId, ["services"]);
      const told = yield* inquiry(ofAccount(customerId)(OwnServices.view(session, id)));
      World.isWith(told, { status: "suspended", suspendedOn: "2025-02-18", deletedOn: "2025-02-26", owed: null });
      World.isWith(told.outlook ?? undefined, { invoice: null, method: null });
      yield* World.liveThrough("2025-02-19");
      World.isWith(yield* page(customerId, id), { status: "suspended", deletedOn: "2025-02-26" });
      yield* World.liveThrough("2025-02-25");
      World.isWith(yield* World.serviceNow(id), { status: "suspended" });
      yield* World.liveThrough("2025-02-26");
      World.isWith(yield* World.serviceNow(id), { status: "terminated" });
    }),
  );

  test.effect("say whether their invoice falls with them when they are cancelled", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const domains = Array.map(["one.example", "two.example"], (name) => HostName.make(name));
      const [one, two] = yield* Effect.forEach(domains, (domain) =>
        World.running(customerId, product, { products: [{ ...World.cartProduct(product), domain }] }),
      );
      assert(one !== undefined && two !== undefined);
      yield* World.liveThrough("2025-02-15");
      const [invoice, ...others] = yield* World.unpaid(customerId);
      assert(invoice !== undefined);
      assert.isEmpty(others);
      World.isWith((yield* page(customerId, one.id)).owed ?? undefined, { isWaived: false });

      yield* cancel(customerId, one.id, "end_of_period");
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "unpaid", payable: 1000 });
      const left = yield* page(customerId, one.id);
      assert.isNull(left.owed);
      World.isWith(left.cancellation ?? undefined, { endsOn: "2025-02-15", reason: "Too slow" });

      World.isWith((yield* page(customerId, two.id)).owed ?? undefined, { isWaived: true });
      yield* cancel(customerId, two.id, "end_of_period");
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "cancelled" });
    }),
  );

  test.effect("cost their customer what the invoice will say, with the taxes, and staff read what was agreed", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true });
      yield* World.addTax(null, 19_000);
      const plan = yield* World.addProduct({ prices: { monthly: 455 } });
      const bigger = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.makeExchangeable(plan, bigger);
      const backups = yield* World.addAddon(plan, 265, 0);
      const { id } = yield* World.addCustomer();
      const service = yield* World.running(id, plan, {
        products: [{ ...World.cartProduct(plan), addons: [{ productId: backups, quantity: 1 }] }],
      });
      // One invoice has both, and its taxes are rounded once: 7.20 and 1.37 of them.
      const monthly = [{ cycle: "monthly", price: World.dollars(857) } as const];
      const own = yield* only(id);
      assert.deepStrictEqual(own.prices, monthly);
      assert.deepStrictEqual(own.recurring, World.dollars(541));
      const seen = yield* page(id, service.id);
      assert.deepStrictEqual(seen.prices, monthly);
      assert.deepStrictEqual(
        Array.map(seen.addons, ({ recurring }) => recurring),
        [World.dollars(315)],
      );
      World.isWith(yield* inquiry(Services.staffView(service.id)), { recurring: World.dollars(455) });

      const { plans } = yield* World.onAccount(id, Upgrades.plans(service.id));
      assert.deepStrictEqual(Array.map(plans, Struct.get("recurring")), [World.dollars(541), World.dollars(1190)]);
      const change = { productId: bigger, cycle: "monthly", quantity: 1, choices: [] } as const;
      World.isWith(yield* World.onAccount(id, Upgrades.quote(service.id, change)), { recurring: World.dollars(1190) });
      const { plans: offered } = yield* World.onAccount(id, Upgrades.staffPlans(service.id));
      assert.deepStrictEqual(Array.map(offered, Struct.get("recurring")), [World.dollars(455), World.dollars(1000)]);
    }),
  );

  test.effect(
    "are found by their domain, the one that goes on before those that ended, and only by their customer",
    () =>
      Effect.gen(function* () {
        const { id: customerId } = yield* World.addCustomer();
        const product = yield* World.addProduct({ prices: { monthly: 1000 } });
        const domain = HostName.make("example.com");
        const siteOf = (id: CustomerId) =>
          Effect.map(
            inquiry(ofAccount(id)(OwnServices.site(World.contactOf(id, ["services"]), domain))),
            Struct.get("id"),
          );
        const { id: first } = yield* World.running(customerId, product);
        const { id: second } = yield* World.running(customerId, product);
        assert.strictEqual(yield* siteOf(customerId), second);
        yield* cancel(customerId, second, "immediate");
        yield* World.work;
        World.isWith(yield* World.serviceNow(second), { status: "cancelled" });
        assert.strictEqual(yield* siteOf(customerId), first);
        assert.strictEqual((yield* page(customerId, first)).site, domain);
        assert.isNull((yield* page(customerId, second)).site);

        const other = yield* World.addCustomer("Mallory");
        World.isWith(yield* Effect.flip(siteOf(other.id)), { _tag: "NotFound" });
        World.isWith(yield* Effect.flip(page(other.id, first)), { _tag: "NotFound" });
      }),
  );
});
