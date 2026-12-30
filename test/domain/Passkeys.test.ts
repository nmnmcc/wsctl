import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { arePossibleAt } from "#domain/Passkeys";

describe("Passkeys", () => {
  it("are possible at a name whose pages nobody else can read, and at no IP address", () => {
    const addresses = [
      "https://my.example.com/",
      "https://example.com/billing/",
      "http://localhost:18900/",
      "http://shop.localhost/",
      "http://my.example.com/",
      "http://127.0.0.1:18900/",
      "https://192.0.2.7/",
      "https://[2001:db8::7]/",
    ];
    assert.deepStrictEqual(Array.filter(addresses, arePossibleAt), Array.take(addresses, 4));
  });
});
