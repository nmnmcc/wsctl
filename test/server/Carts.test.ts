import { assert, layer } from "@effect/vitest";
import { Effect, Struct } from "effect";

import type { CustomerId, ProductId } from "#domain/Ids";
import { type Item, nothing, type OwnCart } from "#domain/OwnCart";
import { HostName, Line, Slug } from "#domain/Text";
import * as Carts from "#server/Carts";
import { Database } from "#server/database/Database";
import * as Merging from "#server/Merging";
import { inquiry, operation } from "#server/Operation";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const item = (id: string, productId: ProductId, domain: string | null = null): Item => ({
  id,
  product: {
    ...World.cartProduct(productId),
    domain: domain === null ? null : HostName.make(domain),
  },
  shelf: { group: Slug.make("hosting"), product: Slug.make("starter") },
  name: { text: Line.make("Starter"), language: "en" },
});

const domain = (name: string) => Struct.omit(World.cartDomain(name), ["authCode"]);

/** What the owner of an account has in the cart. */
const inCart = (id: CustomerId) => Effect.flatMap(World.ownerOf(id), (owner) => inquiry(Carts.own(owner.id)));
const fill = (id: CustomerId, contents: Partial<OwnCart>) =>
  Effect.flatMap(World.ownerOf(id), (owner) => World.onAccount(id, Carts.keep(owner.id, { ...nothing, ...contents })));

layer(Post.layer, { buildPerTest: true })("The cart of a person", (test) => {
  test.effect("is there until it is empty, and is the same in each of their accounts", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.addCustomer("Grace");
      const { id: ownerId } = yield* World.ownerOf(id);
      const { id: second } = yield* World.addCustomer("Grace's club", { ownerId });
      const { id: other } = yield* World.addCustomer("Alan");
      assert.deepStrictEqual(yield* inCart(id), nothing);

      const filled = { ...nothing, items: [item("one", plan)], domains: [domain("grace.com")] };
      yield* fill(id, filled);
      assert.deepStrictEqual(yield* inCart(id), filled);
      assert.deepStrictEqual(yield* inCart(second), filled);
      assert.deepStrictEqual(yield* inCart(other), nothing);

      yield* fill(second, { promotion: null });
      assert.deepStrictEqual(yield* inCart(id), nothing);
    }),
  );

  test.effect("loses what is ordered, and nothing else", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.addCustomer("Grace");
      const [first, second] = [item("one", plan, "example.com"), item("two", plan, "grace.com")];
      yield* fill(id, { items: [first, second], domains: [domain("grace.com")] });

      yield* World.asCustomer(id)(World.order(id, { products: [first.product] }));
      assert.deepStrictEqual(yield* inCart(id), { ...nothing, items: [second], domains: [domain("grace.com")] });
      // What staff order for a customer has nothing to do with what that one has in the cart.
      yield* World.order(id, { products: [second.product] });
      assert.lengthOf((yield* inCart(id)).items, 1);

      yield* World.asCustomer(id)(
        World.order(id, { products: [second.product], domains: [World.cartDomain("grace.com")] }),
      );
      assert.deepStrictEqual(yield* inCart(id), nothing);
    }),
  );

  test.effect("stays when one of their accounts becomes part of another", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.addCustomer("Grace");
      const { id: ownerId } = yield* World.ownerOf(id);
      const { id: second } = yield* World.addCustomer("Grace's club", { ownerId });
      const contents = { items: [item("one", plan)] };
      yield* fill(second, contents);
      yield* operation(Merging.mergeAs(id, { otherId: second, remains: "this", facts: {}, answers: {} }));
      const { read } = yield* Database;
      const left = yield* read.query.carts.findFirst({ where: { userId: ownerId } });
      World.isWith(left, { customerId: id, contents: { ...nothing, ...contents } });
    }),
  );

  test.effect("is forgotten some months after its last change", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.addCustomer("Grace");
      const contents = { items: [item("one", plan)] };
      yield* fill(id, contents);
      yield* World.liveThrough("2025-03-01");
      // To look at it is no change.
      yield* fill(id, contents);
      yield* World.liveThrough("2025-04-14");
      assert.lengthOf((yield* inCart(id)).items, 1);
      yield* World.liveThrough("2025-04-17");
      assert.deepStrictEqual(yield* inCart(id), nothing);
    }),
  );
});
