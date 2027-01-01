import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Schema, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { NotFound } from "#domain/Errors";
import type { CustomerId, ProductId } from "#domain/Ids";
import { PromotionCode } from "#domain/Promotions";
import { Rate } from "#domain/Rate";
import { Slug } from "#domain/Text";
import type { TrackingLinkFilter, TrackingLinkInput } from "#domain/TrackingLinks";
import { Actor } from "#server/Actor";
import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as HeldOrders from "#server/HeldOrders";
import { inquiry, operation } from "#server/Operation";
import * as OrderList from "#server/OrderList";
import * as Orders from "#server/Orders";
import * as Pricing from "#server/Pricing";
import * as Promotions from "#server/Promotions";
import * as TrackingLinks from "#server/TrackingLinks";
import * as Withdrawals from "#server/Withdrawals";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const flyer = Slug.make("flyer");
const link = (values: Partial<TrackingLinkInput> = {}): TrackingLinkInput => ({
  name: "Flyer at the fair",
  slug: flyer,
  target: "/store/web-hosting",
  promotionId: null,
  days: 30,
  ...values,
});
const add = (values: Partial<TrackingLinkInput> = {}) => operation(TrackingLinks.add(link(values)));
const list = (filter: TrackingLinkFilter = {}) =>
  Effect.map(inquiry(TrackingLinks.list(filter)), Struct.get("entries"));

const from =
  (ip: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(effect, Actor, { _tag: "Guest", ip });
const follow = (ip: string, slug = flyer) => from(ip)(TrackingLinks.follow(slug));
const begin = (ip: string, slug = flyer) => from(ip)(TrackingLinks.begin(slug));

const buy = (customer: CustomerId, product: ProductId, slug = flyer) =>
  World.order(customer, { products: [World.cartProduct(product)] }, null, { link: slug });

const promotion = (code: string) =>
  operation(
    Promotions.add({
      code: PromotionCode.make(code),
      discount: { _tag: "Percent", rate: Rate.make(10_000) },
      recurring: false,
      renewals: null,
      cycles: [],
      products: [],
      ...Pricing.unconditional,
      subject: { _tag: "Products" },
      startsOn: null,
      endsOn: null,
      maxUses: null,
      oncePerCustomer: false,
      newCustomersOnly: false,
      presentCustomersOnly: false,
      groups: [],
      notes: "",
    }),
  );

layer(World.layer, { buildPerTest: true })("Links that count", (test) => {
  test.effect("have everybody counted once a day who follows them, and who begins a cart then", () =>
    Effect.gen(function* () {
      const id = yield* add();
      yield* add({ slug: Slug.make("other") });
      assert.deepStrictEqual(yield* follow("192.0.2.1"), { target: "/store/web-hosting", promotion: null, days: 30 });
      yield* follow("192.0.2.1");
      yield* follow("192.0.2.2");
      yield* begin("192.0.2.1");
      yield* begin("192.0.2.1");
      yield* World.setDay("2025-01-17");
      yield* follow("192.0.2.1");
      // They have followed it the day before yesterday, and buy only now.
      yield* begin("192.0.2.2");
      World.isWith(yield* inquiry(TrackingLinks.view(id)), {
        visitors: 3,
        carts: 2,
        orders: 0,
        createdOn: World.begin,
      });
      const { span } = yield* inquiry(TrackingLinks.use(id));
      assert.deepStrictEqual(
        [span.step, ...Array.map(span.parts, ({ carts, from: day, visitors }) => `${day}: ${visitors}, ${carts}`)],
        ["day", "2025-01-15: 2, 1", "2025-01-16: 0, 0", "2025-01-17: 1, 1"],
      );
      assert.isTrue(Schema.is(NotFound)(yield* Effect.flip(follow("192.0.2.1", Slug.make("nowhere")))));
      assert.isTrue(Schema.is(NotFound)(yield* Effect.flip(begin("192.0.2.1", Slug.make("nowhere")))));
    }),
  );

  test.effect("say what was ordered because of them, and how much of that is paid", () =>
    Effect.gen(function* () {
      const id = yield* add();
      const other = yield* add({ name: "Newsletter", slug: Slug.make("newsletter") });
      const { id: customer } = yield* World.addCustomer();
      const starter = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Starter" } } });
      const { invoice, order } = yield* buy(customer, starter);
      yield* World.pay(invoice, "one");
      const { order: withdrawn } = yield* buy(customer, starter);
      yield* World.onAccount(customer, Withdrawals.cancel(withdrawn.id));
      yield* buy(customer, starter);
      // Neither a link that is not there nor none at all keeps anybody from ordering.
      yield* buy(customer, starter, Slug.make("nowhere"));
      yield* World.order(customer, { products: [World.cartProduct(starter)] });

      const use = yield* inquiry(TrackingLinks.use(id));
      World.isWith(use, { ordered: World.dollars(2000), income: World.dollars(1000), paid: 1 });
      assert.deepStrictEqual(
        Array.map(use.sold, ({ income, ordered, orders, product }) => [product, orders, ordered.amount, income.amount]),
        [[{ en: "Starter" }, 2, 2000, 1000]],
      );
      assert.deepStrictEqual(
        Array.map(yield* list(), ({ id: which, orders }) => [which, orders]),
        [
          [other, 0],
          [id, 2],
        ],
      );
      assert.deepStrictEqual(yield* inquiry(TrackingLinks.incomes({})), [
        { id, ordered: World.dollars(2000), income: World.dollars(1000) },
      ]);
      assert.deepStrictEqual(yield* inquiry(TrackingLinks.incomes({ search: "newsl" })), []);
      const { entries } = yield* inquiry(OrderList.list({ trackingLinkId: id }));
      assert.lengthOf(entries, 3);
      World.isWith(yield* inquiry(Orders.staffView(order.id)), { trackingLink: { id, name: "Flyer at the fair" } });
    }),
  );

  test.effect("count what somebody else decides about once they do", () =>
    Effect.gen(function* () {
      const id = yield* add();
      const { id: customer } = yield* World.addCustomer();
      const starter = yield* World.addProduct({ prices: { monthly: 1000 } });
      const cart = { products: [World.cartProduct(starter)], domains: [], promotion: null };
      const held = yield* World.onAccount(
        customer,
        HeldOrders.hold({ cart, link: flyer, notes: "", referrer: null, registrant: null }),
      );
      yield* World.onAccount(customer, HeldOrders.place(held.order, {}));
      World.isWith(yield* inquiry(TrackingLinks.view(id)), { orders: 1 });
    }),
  );

  test.effect("bring the code of their promotion as long as it can be used", () =>
    Effect.gen(function* () {
      const usable = yield* promotion("SPRING");
      const stopped = yield* promotion("GONE");
      yield* operation(Promotions.stop(stopped, { isStopped: true }));
      const id = yield* add({ promotionId: usable });
      yield* add({ slug: Slug.make("late"), promotionId: stopped });
      World.isWith(yield* follow("192.0.2.1"), { promotion: "SPRING" });
      World.isWith(yield* follow("192.0.2.1", Slug.make("late")), { promotion: null });
      World.isWith(yield* inquiry(TrackingLinks.view(id)), { code: "SPRING" });
      assert.lengthOf(yield* list({ promotionId: usable }), 1);
      // Without its promotion a link still leads somewhere.
      yield* operation(Promotions.remove(usable));
      World.isWith(yield* follow("192.0.2.1"), { promotion: null });
    }),
  );

  test.effect("have an address of their own, and leave the orders as they are when they go", () =>
    Effect.gen(function* () {
      const id = yield* add();
      assert.strictEqual(yield* answerOf(add({ name: "Another one" })), "tracking_links_slug_taken");
      yield* operation(TrackingLinks.edit(id, link({ slug: Slug.make("fair"), days: 7 })));
      World.isWith(yield* follow("192.0.2.1", Slug.make("fair")), { days: 7 });
      const { id: customer } = yield* World.addCustomer();
      const starter = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { order } = yield* buy(customer, starter, Slug.make("fair"));
      yield* operation(TrackingLinks.remove(id));
      World.isWith(yield* inquiry(Orders.staffView(order.id)), { trackingLink: null });
      const { read } = yield* Database;
      assert.strictEqual(yield* read.$count(tables.trackingLinkDays, eq(tables.trackingLinkDays.linkId, id)), 0);
      assert.isTrue(Schema.is(NotFound)(yield* Effect.flip(operation(TrackingLinks.remove(id)))));
      assert.strictEqual(order.total, Amount.make(1000));
    }),
  );
});
