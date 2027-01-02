import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { placesIn } from "#customer/pages/support/Offered";
import { CustomerRoute } from "#customer/routes";

describe("What an answer offers", () => {
  it("is what its links lead to in the store, by the whole address or by the path, and nothing of other sites", () => {
    const text = [
      "[A](https://host.example/my/store/web/large)",
      "[B](/store/web/small)",
      "[C](https://other.example/my/store/web/odd)",
      "[D](/help)",
    ];
    CustomerRoute.setBase("/my/");
    const places = placesIn({ url: "https://host.example/my/" }, Array.join(text, " "));
    CustomerRoute.setBase("");
    assert.deepStrictEqual(
      Array.map(places, (place): string => (place._tag === "Product" ? place.params.product : place._tag)),
      ["large", "small"],
    );
  });
});
