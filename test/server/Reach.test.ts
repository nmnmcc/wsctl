import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Option, Record } from "effect";
import { IpNetwork } from "effect/net";

import { Reach } from "#server/security/Reach";

const inside = ["10.0.0.5", "172.16.1.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "127.0.0.1", "0.0.0.0"];
const insideOf6 = [
  "::1",
  "::",
  "fe80::1",
  "fec0::1",
  "fd00::1",
  "::ffff:10.0.0.5",
  "64:ff9b::a00:5",
  "2002:a00:5::",
  "ff02::1",
];
const outside = ["8.8.8.8", "93.184.215.14", "2606:2800:21f:cb07:6820:80da:af6b:8b2c"];

describe("Where wsctl goes", () => {
  it("is the internet, with encryption", () => {
    const { admits } = Reach.within([]);
    assert.deepStrictEqual(
      Array.filter([...inside, ...insideOf6, ...outside, "example.com"], (address) => admits(address, true)),
      outside,
    );
    assert.isFalse(Array.some(outside, (address) => admits(address, false)));
  });

  it("is also what the operator has opened", () => {
    const { admits } = Reach.within([IpNetwork.fromStringUnsafe("10.0.0.0/24")]);
    assert.isTrue(admits("10.0.0.5", false));
    assert.isTrue(admits("10.0.0.5", true));
    assert.isFalse(admits("10.0.1.5", true));
    assert.isTrue(admits("8.8.8.8", true));
  });

  it.effect("says at once why nothing would ever go to an address, or to a name without encryption", () =>
    Effect.gen(function* () {
      const names: Readonly<Record<string, string>> = { "example.com": "8.8.8.8", "crm.internal": "10.0.0.5" };
      const lookUp = (host: string) => Effect.succeed(Option.toArray(Record.get(names, host)));
      const sayingOf =
        (...networks: ReadonlyArray<string>) =>
        (address: string) =>
          Reach.within(Array.map(networks, IpNetwork.fromStringUnsafe), lookUp).hindranceOf(new URL(address));
      const addresses = [
        "https://example.com/",
        "https://8.8.8.8/",
        "https://10.0.0.5/",
        "https://localhost/",
        "http://example.com/",
        "http://8.8.8.8/",
        "http://10.0.0.5/",
        "http://10.0.1.5/",
        "http://crm.internal/",
        // Nobody knows for what it stands, which may change.
        "http://nowhere.internal/",
      ];
      const [one, other] = ["address_not_encrypted", "address_out_of_reach"] as const;
      assert.deepStrictEqual(
        yield* Effect.forEach(addresses, sayingOf()),
        // The first four are encrypted. That would not help those in a network that nobody has opened.
        [null, null, other, other, one, one, other, other, other, one],
      );
      assert.deepStrictEqual(yield* Effect.forEach(addresses, sayingOf("10.0.0.0/24")), [
        null,
        null,
        null,
        other,
        one,
        one,
        null,
        other,
        null,
        null,
      ]);
    }),
  );
});
