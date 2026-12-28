import { assert, it } from "@effect/vitest";
import { Array, DateTime, Struct } from "effect";

import * as Format from "#localization/Format";
import { timeZones } from "#localization/Names";

const format = Format.make({ language: "en", region: null, timeZone: DateTime.zoneMakeNamedUnsafe("UTC") });
const labels = (at: string) =>
  Array.map(
    timeZones(format, ["Europe/Kyiv", "Europe/Riga", "Europe/Lisbon"], DateTime.makeUnsafe(at)),
    Struct.get("label"),
  );

it("tells what the time in a zone is called today, and not in 1970", () => {
  assert.deepStrictEqual(labels("2026-12-27T00:00:00Z"), [
    "Europe/Kyiv (Eastern European Time, GMT+02:00)",
    "Europe/Riga (Eastern European Time, GMT+02:00)",
    "Europe/Lisbon (Western European Time, GMT+00:00)",
  ]);
  // The clocks go forward in spring.
  assert.include(labels("2027-07-01T00:00:00Z")[0], "GMT+03:00");
});

it("calls a zone by its technical name if the browser is older than it", () => {
  assert.deepStrictEqual(timeZones(format, ["America/Nowhere"], DateTime.makeUnsafe("2026-12-27T00:00:00Z")), [
    { value: "America/Nowhere", label: "America/Nowhere" },
  ]);
});
