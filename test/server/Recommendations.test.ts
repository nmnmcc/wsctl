import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import type { CustomerId, ProductId } from "#domain/Ids";
import type { ProductInput } from "#domain/Products";
import { ProductStatus } from "#domain/Vocabulary";
import { inquiry, operation } from "#server/Operation";
import * as Products from "#server/Products";
import type * as Shoppers from "#server/Shoppers";
import * as Store from "#server/Store";

import * as World from "../support/world.ts";

const guest: Shoppers.Visitor = { customerId: null, language: "en" };

const recommending = (id: ProductId, recommended: ProductInput["recommended"]) =>
  Effect.gen(function* () {
    const { id: _id, ...now } = yield* inquiry(Products.view(id));
    yield* operation(Products.edit(id, { ...now, recommended }));
  });

const plan = (values = {}) => World.addProduct({ prices: { monthly: 1000 }, values });
const plainly = (...ids: ReadonlyArray<ProductId>) => Array.map(ids, (id) => ({ id, reason: {} }));

const shown = (products: ReadonlyArray<ProductId>, customerId: CustomerId | null = null) =>
  Effect.map(inquiry(Store.recommended(products, { ...guest, customerId })), ({ products: all }) =>
    Array.map(all, ({ id }) => id),
  );

layer(World.layer, { buildPerTest: true })("What goes well with a product", (test) => {
  test.effect("is shown with its price and the reason, in the order of the operator, three at most", () =>
    Effect.gen(function* () {
      const [main, first, second, third, fourth] = yield* Effect.all([plan(), plan(), plan(), plan(), plan()]);
      yield* recommending(main, [
        { id: second, reason: { en: "It keeps copies", de: "Damit gibt es Kopien" } },
        ...plainly(first, third, fourth),
      ]);
      assert.deepStrictEqual(yield* shown([main]), [second, first, third]);
      const { products } = yield* inquiry(Store.recommended([main], { ...guest, language: "de" }));
      World.isWith(products[0], {
        reason: { text: "Damit gibt es Kopien", language: "de" },
        group: "hosting",
        offers: [{ cycle: "monthly", price: 1000, setupFee: 0, before: null }],
      });
      World.isWith(products[1], { reason: null });
      assert.deepStrictEqual(yield* shown([first]), []);
      // A copy of a product recommends the same.
      const copy = yield* operation(Products.duplicate(main));
      assert.deepStrictEqual((yield* inquiry(Products.view(copy))).recommended.length, 4);
    }),
  );

  test.effect("of several has the best for each before the second for any, and none of them", () =>
    Effect.gen(function* () {
      const [web, mail, backup, seal] = yield* Effect.all([plan(), plan(), plan(), plan()]);
      yield* recommending(web, plainly(mail, backup));
      yield* recommending(mail, plainly(seal, backup));
      assert.deepStrictEqual(yield* shown([web, mail]), [seal, backup]);
      assert.deepStrictEqual(yield* shown([mail]), [seal, backup]);
      assert.deepStrictEqual(yield* shown([web]), [mail, backup]);
    }),
  );

  test.effect("leaves out what nobody can order, and what the customer has", () =>
    Effect.gen(function* () {
      const [main, other, empty, hidden] = yield* Effect.all([
        plan(),
        plan(),
        plan({ stock: 0 }),
        plan({ status: ProductStatus.make("draft") }),
      ]);
      yield* recommending(main, plainly(empty, hidden, other));
      assert.deepStrictEqual(yield* shown([main]), [other]);
      const { id: customerId } = yield* World.addCustomer("Ada");
      assert.deepStrictEqual(yield* shown([main], customerId), [other]);
      yield* World.order(customerId, { products: [World.cartProduct(other)] });
      assert.deepStrictEqual(yield* shown([main], customerId), []);
    }),
  );
});
