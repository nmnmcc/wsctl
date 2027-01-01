import { assert, layer } from "@effect/vitest";
import { Effect, Option } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { ProductId } from "#domain/Ids";
import type { Retirement } from "#domain/Products";
import { PromotionCode, type PromotionInput } from "#domain/Promotions";
import { Rate } from "#domain/Rate";
import { Slug } from "#domain/Text";
import { inquiry, operation } from "#server/Operation";
import * as Pricing from "#server/Pricing";
import * as Products from "#server/Products";
import * as Promotions from "#server/Promotions";
import * as Store from "#server/Store";

import * as World from "../support/world.ts";

/** Ends the sale of a product so many days after the test begins. */
const retire = (id: ProductId, days: number, replacementId: Retirement["replacementId"] = null) =>
  operation(Products.retire(id, { on: CalendarDate.addDays(World.begin, days), replacementId }));

/** The product that visitors see at an address. */
const at = (slug: string) =>
  Effect.map(
    Effect.option(inquiry(Store.product(Slug.make(slug), { customerId: null, language: "en" }))),
    Option.match({ onNone: () => null, onSome: ({ id }) => id }),
  );

const plan = World.addProduct({ prices: { monthly: 1000 } });

const promotion: Omit<PromotionInput, "code"> = {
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
};

layer(World.layer, { buildPerTest: true })("The end of the sale of a product", (test) => {
  test.effect("comes on its day, and its address then leads to what stands in for it", () =>
    Effect.gen(function* () {
      const old = yield* plan;
      const next = yield* plan;
      yield* retire(old, 1, next);
      yield* Products.retireDue;
      World.isWith(yield* inquiry(Products.view(old)), { status: "listed" });
      assert.strictEqual(yield* at("plan-1"), old);

      yield* World.setDay("2025-01-16");
      yield* Products.retireDue;
      World.isWith(yield* inquiry(Products.view(old)), { status: "retired" });
      assert.strictEqual(yield* at("plan-1"), next);
      assert.strictEqual(yield* at("plan-2"), next);
    }),
  );

  test.effect("leaves what there is of it, of which staff read before", () =>
    Effect.gen(function* () {
      const [id, other] = [yield* plan, yield* plan];
      const { id: customer } = yield* World.addCustomer();
      yield* World.order(customer, { products: [World.cartProduct(id)] });
      yield* World.order(customer, { products: [World.cartProduct(other)] });
      const named = { ...promotion, products: [id] };
      yield* operation(Promotions.add({ ...named, code: PromotionCode.make("NOW") }));
      yield* operation(
        Promotions.add({ ...named, code: PromotionCode.make("OVER"), endsOn: CalendarDate.addDays(World.begin, -1) }),
      );
      // One for every product goes on without it.
      yield* operation(Promotions.add({ ...promotion, code: PromotionCode.make("ALL") }));
      assert.deepStrictEqual(yield* inquiry(Products.outlook(id)), {
        pendingOrders: 1,
        promotions: 1,
        bundles: 0,
      });
    }),
  );

  test.effect("is taken back until then, and afterwards by putting the product on sale", () =>
    Effect.gen(function* () {
      const id = yield* plan;
      yield* retire(id, 1);
      yield* operation(Products.keep(id));
      World.isWith(yield* inquiry(Products.view(id)), { status: "listed", retirement: null });

      yield* retire(id, 1);
      yield* operation(Products.setStatus(id, "unlisted"));
      assert.isNotNull((yield* inquiry(Products.view(id))).retirement, "hiding it says nothing of its end");

      yield* retire(id, 0);
      assert.isNull(yield* at("plan-1"));
      yield* operation(Products.keep(id));
      assert.isNull(yield* at("plan-1"));
      yield* operation(Products.setStatus(id, "listed"));
      World.isWith(yield* inquiry(Products.view(id)), { status: "listed", retirement: null });
    }),
  );

  test.effect("leads on to the last one that is sold, and nowhere if none is", () =>
    Effect.gen(function* () {
      const first = yield* plan;
      const second = yield* plan;
      const third = yield* plan;
      yield* retire(first, 0, second);
      yield* retire(second, 0, third);
      assert.strictEqual(yield* at("plan-1"), third);

      yield* retire(third, 0, first);
      assert.isNull(yield* at("plan-1"));
      yield* operation(Products.setStatus(first, "listed"));
      assert.strictEqual(yield* at("plan-2"), first);

      yield* retire(first, 0, first);
      assert.deepStrictEqual((yield* inquiry(Products.view(first))).retirement, {
        on: World.begin,
        replacementId: null,
      });
    }),
  );
});
