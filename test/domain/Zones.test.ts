import { assert, it } from "@effect/vitest";
import { Array, DateTime, Effect, String } from "effect";

import { ofInstant } from "#domain/CalendarDate";
import { clocksOf, orUtc } from "#domain/Zones";

import { objectsOf } from "../support/held.ts";

it("The clocks of a zone that is newer than what looks for it are not known, and those of Greenwich stand in for them", () => {
  assert.isNull(clocksOf("America/Nowhere"));
  assert.strictEqual(DateTime.zoneToString(orUtc(clocksOf("America/Nowhere"))), "UTC");
  assert.strictEqual(DateTime.zoneToString(orUtc(clocksOf("Asia/Tokyo"))), "Asia/Tokyo");
});

/** A zone in one of the thousands of ways to write it in large and small letters. */
const spelled = (name: string, way: number): string =>
  Array.join(
    Array.map(String.split("")(name), (letter, index) =>
      ((way >> index) & 1) === 1 ? String.toUpperCase(letter) : String.toLowerCase(letter),
    ),
    "",
  );

it.effect("A zone takes room once, however many ways of writing it strangers send", () =>
  Effect.gen(function* () {
    const formats = objectsOf(Intl.DateTimeFormat);
    const now = yield* DateTime.now;
    const before = yield* formats;
    for (const way of Array.range(1, 8000)) {
      // It has another name today, under which the clocks are known.
      ofInstant(DateTime.setZone(now, orUtc(clocksOf(spelled("america/argentina/comodrivadavia", way)))));
    }
    assert.isAtMost((yield* formats) - before, 1000);
  }),
);
