/** What the browser keeps, where there is none, as in one that must not keep anything. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";
import { KeyValueStore } from "effect/persistence";

import { storage } from "#components/Storage";

layer(storage)("A browser that keeps nothing", ({ effect }) => {
  effect("does not claim to, as what it took would be gone with the window", () =>
    Effect.gen(function* () {
      const { get, set } = yield* KeyValueStore.KeyValueStore;
      assert.isFalse(yield* Effect.isSuccess(set("text", "Dear Mary")));
      assert.isFalse(yield* Effect.isSuccess(get("text")));
    }),
  );
});
