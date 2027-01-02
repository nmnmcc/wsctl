import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect } from "effect";

import type { CustomerId, ProductId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { operation } from "#server/Operation";
import * as Selling from "#server/Selling";

import * as World from "../support/world.ts";

const domain = HostName.make("camille.example");
const website = World.addProduct({ prices: { monthly: 1000 }, values: { requireDomain: true } });
const entry = (product: ProductId) => ({ ...World.cartProduct(product), domain });

/** Why a customer cannot order some products for the domain, if that is so. */
const refusal = (id: CustomerId, ...products: ReadonlyArray<ProductId>) =>
  World.order(id, { products: Array.map(products, entry) }).pipe(
    Effect.match({
      onFailure: (error) => (error._tag === "Refused" ? error.rule : error._tag),
      onSuccess: () => null,
    }),
  );

const end = (id: CustomerId) =>
  operation(
    Writer.use((writer) =>
      writer.update(tables.services).set({ status: "terminated" }).where(eq(tables.services.customerId, id)),
    ),
  );

layer(World.layer, { buildPerTest: true })("A domain that is hosted once", (test) => {
  test.effect("gets no second website as long as the first has not ended, whoever has it", () =>
    Effect.gen(function* () {
      yield* World.setRules({ hostDomainsOnce: true });
      const ada = yield* World.addCustomer("Ada");
      const grace = yield* World.addCustomer("Grace");
      const product = yield* website;
      yield* World.running(ada.id, product, { products: [entry(product)] });
      assert.strictEqual(yield* refusal(grace.id, product), "domain_hosted");
      assert.strictEqual(yield* refusal(ada.id, product), "domain_hosted_own");
      yield* end(ada.id);
      assert.isNull(yield* refusal(grace.id, product));
    }),
  );

  test.effect("is kept from nobody by an order of somebody else that is not paid", () =>
    Effect.gen(function* () {
      yield* World.setRules({ hostDomainsOnce: true });
      const ada = yield* World.addCustomer("Ada");
      const grace = yield* World.addCustomer("Grace");
      const product = yield* website;
      assert.isNull(yield* refusal(ada.id, product));
      // Whoever has ordered it reads that, and is not sent an invoice twice.
      assert.strictEqual(yield* refusal(ada.id, product), "domain_hosted_own");
      assert.isNull(yield* refusal(grace.id, product));
    }),
  );

  test.effect("is ordered once in an order, in whichever plan", () =>
    Effect.gen(function* () {
      yield* World.setRules({ hostDomainsOnce: true });
      const { id } = yield* World.addCustomer();
      const product = yield* website;
      assert.strictEqual(yield* refusal(id, product, yield* website), "domain_hosted_own");
      const server = yield* World.addProduct({ prices: { monthly: 1000 }, values: { kind: "server" } });
      assert.isNull(yield* refusal(id, product, server, server));
    }),
  );

  test.effect("is hosted as often as staff sell it, and as anybody orders where the operator does not mind", () =>
    Effect.gen(function* () {
      const ada = yield* World.addCustomer("Ada");
      const product = yield* website;
      assert.isNull(yield* refusal(ada.id, product, product));
      yield* World.setRules({ hostDomainsOnce: true });
      const quote = yield* World.onAccount(
        ada.id,
        Selling.quote(
          { products: [{ ...entry(product), fees: null, addons: [] }], domains: [], reduction: null },
          { language: "en" },
        ),
      );
      assert.isNull(quote.products[0]?.refusal ?? null);
    }),
  );
});
