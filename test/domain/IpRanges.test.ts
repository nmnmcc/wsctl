import { assert, describe, it } from "@effect/vitest";
import { Array, Result, Schema } from "effect";

import { IpRangeInput, sizeOf } from "#domain/IpRanges";
import * as Problem from "#domain/Problem";

type Values = typeof IpRangeInput.Encoded;

const office: Values = {
  name: "Rack 4",
  network: "203.0.113.0/29",
  gateway: "203.0.113.1",
  first: null,
  last: null,
  kept: [],
  servers: [],
};

const read = Schema.decodeResult(IpRangeInput, { errors: "all" });

const sizeWith = (edit: Partial<Values>) => Result.getOrThrow(Result.map(read({ ...office, ...edit }), sizeOf));

const problemsOf = (edit: Partial<Values>) =>
  Result.match(read({ ...office, ...edit }), {
    onSuccess: () => [],
    onFailure: ({ issue }) => Array.fromIterable(Problem.ofIssue(issue)),
  });

const misshapen = (field: keyof Values, shape: Problem.Shape): ReturnType<typeof problemsOf> => [
  [field, { _tag: "Misshapen", shape }],
];

describe("A range of IP addresses", () => {
  it("has all addresses that a machine can have but those that something else has", () => {
    // Of eight addresses, the first and the last are for the network itself, and the gateway has one.
    assert.strictEqual(sizeWith({}), 5);
    assert.strictEqual(sizeWith({ kept: ["203.0.113.2", "203.0.113.1"] }), 4);
    assert.strictEqual(sizeWith({ first: "203.0.113.4", last: "203.0.113.5" }), 2);
    assert.strictEqual(sizeWith({ gateway: "198.51.100.1" }), 6);
    assert.strictEqual(sizeWith({ network: "203.0.113.4/32", gateway: "198.51.100.1" }), 1);
    assert.strictEqual(sizeWith({ network: "2001:db8::/120", gateway: "fe80::1" }), 255);
  });

  it("is not counted where nobody would", () => {
    assert.isNull(sizeWith({ network: "2001:db8::/64", gateway: "fe80::1" }));
  });

  it("has nothing of another network in it", () => {
    assert.deepStrictEqual(problemsOf({}), []);
    assert.deepStrictEqual(problemsOf({ gateway: "2001:db8::1" }), misshapen("gateway", "ip_of_version"));
    assert.deepStrictEqual(problemsOf({ first: "203.0.113.9" }), misshapen("first", "ip_in_network"));
    assert.deepStrictEqual(problemsOf({ last: "2001:db8::1" }), misshapen("last", "ip_in_network"));
    assert.deepStrictEqual(problemsOf({ kept: ["192.0.2.1"] }), misshapen("kept", "ip_in_network"));
    assert.deepStrictEqual(
      problemsOf({ first: "203.0.113.4", last: "203.0.113.3" }),
      misshapen("last", "ip_not_before_first"),
    );
  });
});
