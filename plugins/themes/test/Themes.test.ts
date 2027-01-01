import { assert, it } from "@effect/vitest";
import { problemsOf } from "@nmnmcc/wsctl/plugin/testing";

import plugin from "../src/index.ts";

it("loads, with colours that everyone can read and its words in every language", () => {
  assert.deepStrictEqual(problemsOf(plugin), []);
});
