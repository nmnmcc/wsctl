import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import * as DomainLookups from "#server/DomainLookups";

import * as World from "../support/world.ts";

layer(World.layer, { buildPerTest: true })("Staff who look for names", (test) => {
  test.effect("learn of several at once which are free, what they cost and what they are sold for", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      const { extensions, names, others } = yield* DomainLookups.lookUp({ names: "free, example.com, !?" });
      assert.deepStrictEqual(others, ["!?"]);
      assert.deepStrictEqual<ReadonlyArray<string>>(extensions, [".com"]);
      assert.lengthOf(names, 2);
      const [free, taken] = names;
      World.isWith(free, {
        name: "free.com",
        state: "available",
        isOffered: true,
        price: World.dollars(1200),
        domain: null,
      });
      World.isWith(taken, { name: "example.com", state: "taken", cost: null, price: null });
      assert.deepStrictEqual(taken?.domain, { id: domain.id, customer: { id: customer.id, name: "Ada Lovelace" } });
    }),
  );

  test.effect("are told by registries about extensions that are not on sale here", () =>
    Effect.gen(function* () {
      const { extensions, names } = yield* DomainLookups.lookUp({ names: "free", extensions: "com, .de" });
      assert.deepStrictEqual<ReadonlyArray<string>>(extensions, [".com", ".de"]);
      assert.deepStrictEqual(
        Array.map(names, ({ isOffered, name, price }) => ({ name, isOffered, isPriced: price !== null })),
        [
          { name: "free.com", isOffered: true, isPriced: true },
          { name: "free.de", isOffered: false, isPriced: false },
        ],
      );
    }),
  );
});
