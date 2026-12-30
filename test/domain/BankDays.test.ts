import { assert, it } from "@effect/vitest";
import { Array } from "effect";

import { bankDay, bankDayBefore } from "#domain/BankDays";
import { addDays, CalendarDate, daysUntil } from "#domain/CalendarDate";

const day = (text: string) => CalendarDate.make(text);

it("are all but weekends and the six holidays of the banks", () => {
  for (const closed of [
    "2025-01-01",
    "2025-04-18",
    "2025-04-21",
    "2025-05-01",
    "2025-12-25",
    "2025-12-26",
    "2024-03-29",
    "2024-04-01",
    "2038-04-23",
    "2038-04-26",
  ]) {
    assert.notStrictEqual(bankDay(day(closed), 0), closed);
  }
  for (const open of ["2025-04-17", "2025-04-22", "2025-05-29", "2025-10-03", "2025-12-24", "2025-12-31"]) {
    assert.strictEqual(bankDay(day(open), 0), open);
  }
});

it("are counted forth and back alike", () => {
  const days = Array.makeBy(800, (index) => addDays(day("2025-01-01"), index));
  for (const from of days) {
    const next = bankDay(from, 1);
    assert.isAbove(daysUntil(from, next), 0);
    assert.strictEqual(bankDayBefore(next), bankDay(from, 0));
  }
});
