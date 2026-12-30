/** The rules that come with wsctl for who pays less, who has more time and who earns more, in whole orders. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import { type ModuleInput, ModuleName } from "#domain/Modules";
import * as Affiliates from "#server/Affiliates";
import { Database } from "#server/database/Database";
import * as Modules from "#server/Modules";
import { known, operation } from "#server/Operation";

import * as World from "../support/world.ts";

const use = (name: string, settings: ModuleInput["settings"]) =>
  operation(Modules.save("decider", { name: ModuleName.make(name), enabled: true, settings }));

const reasons = Effect.map(
  Database.use(({ read }) => read.query.decisions.findMany({ orderBy: { id: "asc" } })),
  Array.map(({ by, reason: { en } }) => `${by}: ${en}`),
);

/** What waited until when, and by which rule. */
const waits = Effect.map(
  Database.use(({ read }) => read.query.decisions.findMany({ orderBy: { id: "asc" } })),
  Array.map(({ by, decision }): ReadonlyArray<string | null> => [
    by,
    decision._tag,
    "until" in decision ? decision.until : null,
  ]),
);

const lateFee = { after: 7, fee: { _tag: "Fixed", amount: 250 }, minimum: null } as const;

layer(World.layer, { buildPerTest: true })("The deciders that come with wsctl", (test) => {
  test.effect("let several of a product cost less each, and then the whole order", () =>
    Effect.gen(function* () {
      yield* use("product-volume", { steps: "3 10" });
      yield* use("order-volume", { steps: "20 5", currency: "USD" });
      const { id: customerId } = yield* World.addCustomer();
      const productId = yield* World.addProduct({ prices: { monthly: 1000 }, values: { quantities: "several" } });
      const order = (quantity: number) =>
        Effect.map(
          World.order(customerId, { products: [{ ...World.cartProduct(productId), domain: null, quantity }] }),
          ({ invoice: { total } }) => total,
        );
      assert.strictEqual(yield* order(1), 1000);
      assert.strictEqual(yield* order(2), 1900);
      assert.strictEqual(yield* order(3), 2565);
      assert.deepStrictEqual(yield* reasons, [
        "order-volume: 5% off a large order",
        ...Array.replicate("product-volume: 10% off from 3 on", 3),
        "order-volume: 5% off a large order",
      ]);
    }),
  );

  test.effect("let a domain cost less the more of them somebody has already", () =>
    Effect.gen(function* () {
      yield* use("domain-volume", { steps: "2 50", renewals: true });
      const { id: customerId } = yield* World.addCustomer();
      const order = (name: string) => World.order(customerId, { domains: [World.cartDomain(name)] });
      yield* order("one.com");
      yield* order("two.com");
      const all = yield* Database.use(({ read }) => read.query.domains.findMany({ orderBy: { id: "asc" } }));
      assert.deepStrictEqual(
        Array.map(all, ({ firstAmount, recurringAmount }) => [firstAmount, recurringAmount] as const),
        [
          [1200, 1200],
          [600, 600],
        ],
      );
    }),
  );

  test.effect("charge and suspend nobody on a weekend", () =>
    Effect.gen(function* () {
      yield* World.setRules({ lateFee });
      yield* use("weekends", { weekend: "saturday" });
      const { id: customerId } = yield* World.addCustomer();
      const { id } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      yield* World.liveThrough("2025-02-01");
      const { id: invoiceId } = yield* known(Effect.map(World.unpaid(customerId), ([first]) => first));
      // A Saturday, and then the Monday after it.
      yield* World.liveThrough("2025-02-22");
      World.isWith(yield* World.invoiceNow(invoiceId), { lateFeeAdded: false });
      World.isWith(yield* World.serviceNow(id), { status: "active" });
      assert.deepStrictEqual(yield* waits, [
        ["weekends", "LateFee", "2025-02-24"],
        ["weekends", "Suspension", "2025-02-24"],
      ]);
      yield* World.liveThrough("2025-02-24");
      World.isWith(yield* World.invoiceNow(invoiceId), { lateFeeAdded: true });
      World.isWith(yield* World.serviceNow(id), { status: "suspended" });
      assert.lengthOf(yield* waits, 2);
    }),
  );

  test.effect("give whoever has paid more often more time", () =>
    Effect.gen(function* () {
      yield* use("regular-customers", { paid: 2, days: 30 });
      const { id: regular } = yield* World.addCustomer("Regular");
      const { id: another } = yield* World.addCustomer("Another");
      const productId = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: first } = yield* World.running(regular, productId);
      const { id: second } = yield* World.running(another, productId);
      yield* World.order(regular, { products: [World.cartProduct(productId)] }).pipe(
        Effect.flatMap(({ invoice }) => World.pay(invoice, "again")),
      );
      yield* World.liveThrough("2025-02-01");
      yield* World.liveThrough("2025-02-25");
      World.isWith(yield* World.serviceNow(first), { status: "active" });
      World.isWith(yield* World.serviceNow(second), { status: "suspended" });
      yield* World.liveThrough("2025-03-16");
      World.isWith(yield* World.serviceNow(first), { status: "active" });
      yield* World.liveThrough("2025-03-17");
      World.isWith(yield* World.serviceNow(first), { status: "suspended" });
    }),
  );

  test.effect("have an affiliate earn more from the second service on", () =>
    Effect.gen(function* () {
      yield* World.setRules({ affiliates: true });
      yield* use("affiliate-steps", { steps: "2 25", renewals: false });
      const { id: seller } = yield* World.addCustomer("Seller");
      yield* World.onAccount(seller, Affiliates.join({ code: "seller" }));
      const { id: customerId } = yield* World.addCustomer("Buyer");
      const cart = { products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))] };
      const buy = Effect.fnUntraced(function* (reference: string) {
        const { invoice } = yield* World.order(customerId, cart, "seller");
        yield* World.pay(invoice, reference);
        yield* World.work;
      });
      yield* buy("first");
      yield* buy("second");
      const all = yield* Database.use(({ read }) => read.query.commissions.findMany({ orderBy: { id: "asc" } }));
      assert.deepStrictEqual(
        Array.map(all, ({ earned }): number => earned),
        [100, 250],
      );
    }),
  );
});
