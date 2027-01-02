import { assert, describe, it } from "@effect/vitest";
import { problemsOf } from "@nmnmcc/wsctl/plugin/testing";

import plugin from "../src/index.ts";

describe("Acme", () => {
  it("loads", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });
});
