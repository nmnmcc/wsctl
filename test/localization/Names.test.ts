import { assert, it } from "@effect/vitest";
import { Array, DateTime, Effect, Struct } from "effect";

import * as Format from "#localization/Format";
import { timeZone, timeZones } from "#localization/Names";

import { stillThere } from "../support/held.ts";

const format = Format.make({ language: "en", region: null, timeZone: DateTime.zoneMakeNamedUnsafe("UTC") });
const labels = (at: string) =>
  Array.map(
    timeZones(format, ["Europe/Kyiv", "Europe/Riga", "Europe/Lisbon"], DateTime.makeUnsafe(at)),
    Struct.get("label"),
  );

it("tells what the time in a zone is called today, and not in 1970", () => {
  assert.deepStrictEqual(labels("2026-12-27T00:00:00Z"), [
    "Europe/Kyiv · Eastern European Time · GMT+02:00",
    "Europe/Riga · Eastern European Time · GMT+02:00",
    "Europe/Lisbon · Western European Time · GMT+00:00",
  ]);
  // The clocks go forward in spring.
  assert.include(labels("2027-07-01T00:00:00Z")[0], "GMT+03:00");
});

it("calls a zone by its technical name if the browser is older than it", () => {
  assert.deepStrictEqual(timeZones(format, ["America/Nowhere"], DateTime.makeUnsafe("2026-12-27T00:00:00Z")), [
    { value: "America/Nowhere", label: "America/Nowhere" },
  ]);
});

it("tells whoever reads elsewhere on whose clocks a time is", () => {
  const now = DateTime.makeUnsafe("2026-12-27T00:00:00Z");
  const french = Format.make({ language: "fr", region: null, timeZone: null });
  assert.strictEqual(timeZone(french, "Asia/Tokyo", now), "heure normale du Japon · UTC+09:00");
  assert.strictEqual(timeZone(format, "America/Nowhere", now), "America/Nowhere");
});

it.effect("keeps the lists that were asked for last, and not each that ever was", () =>
  Effect.gen(function* () {
    const now = yield* DateTime.now;
    const lists = Array.makeBy(1000, (index) => new WeakRef(timeZones(format, [`Zone/${index}`], now)));
    assert.isAtMost(yield* stillThere(lists), 200);
  }),
);
