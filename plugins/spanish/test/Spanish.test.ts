import { assert, it } from "@effect/vitest";
import { problemsOf } from "@nmnmcc/wsctl/plugin/testing";

import { messages } from "../src/catalog/index.ts";
import plugin from "../src/index.ts";

const days = (value: number, text: string) =>
  messages.document.withdrawal.instructions({ value, text }, "Aoi", "https://example.com");

it("loads, with a name in every language of wsctl", () => {
  assert.deepStrictEqual(problemsOf(plugin), []);
});

it("counts as Spanish does, where a million days are a million of them", () => {
  assert.include(days(1, "1"), "1 día");
  assert.include(days(14, "14"), "14 días");
  assert.include(days(1_000_000, "1.000.000"), "1.000.000 de días");
});
