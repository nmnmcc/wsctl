/** What happens to a renewal that nobody pays, along the days around the one on which it is due. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Schema } from "effect";

import { addDays, CalendarDate } from "#domain/CalendarDate";
import { chargedAlong, chargedFirst, chargeDays, chosenFor, flowOf, type FlowRules } from "#domain/Pursuit";

const rules: FlowRules = {
  invoiceDaysBefore: { months: 7, years: 30, domains: 21 },
  remindDaysBefore: 3,
  chargeDaysBefore: 1,
  chargeAgain: { every: 2, times: 2 },
  overdueNoticeDays: [5, 1],
  lateFee: null,
  suspendAfter: 5,
  terminateAfter: 30,
  deletionNoticeBefore: 7,
  domainsDueBefore: 4,
};
const told = (...given: Parameters<typeof flowOf>) => Array.map(flowOf(...given), ({ day, step }) => `${day} ${step}`);

describe("The flow of a renewal", () => {
  it("goes from its invoice to the end of the service, in the order of the days", () => {
    assert.deepStrictEqual(told(rules, "months"), [
      "-7 invoice",
      "-3 reminder",
      "-1 charge",
      "1 charge",
      "1 notice",
      "3 charge",
      "5 notice",
      "5 suspension",
      "23 deletion_notice",
      "30 termination",
    ]);
    assert.strictEqual(told(rules, "years")[0], "-30 invoice");
  });

  it("deletes nothing before its customer has known of the day for as long as the operator says", () => {
    assert.deepStrictEqual(Array.takeRight(told({ ...rules, terminateAfter: 10 }, "months"), 3), [
      "5 suspension",
      "6 deletion_notice",
      "13 termination",
    ]);
    const unsaid = { ...rules, terminateAfter: 10, deletionNoticeBefore: null };
    assert.deepStrictEqual(Array.takeRight(told(unsaid, "months"), 2), ["5 suspension", "10 termination"]);
  });

  it("ends for a domain when it expires, as nobody suspends one", () => {
    assert.deepStrictEqual(Array.takeRight(told(rules, "domains"), 2), ["4 expiry", "5 notice"]);
  });

  it("does nothing that is off, and has nothing late on the day on which it is due", () => {
    const quiet = {
      ...rules,
      remindDaysBefore: null,
      chargeAgain: null,
      overdueNoticeDays: [],
      suspendAfter: 0,
      terminateAfter: null,
    };
    assert.deepStrictEqual(told(quiet, "months"), ["-7 invoice", "-1 charge", "1 suspension"]);
  });
});

const day = (text: string) => CalendarDate.make(text);
const charged = (chargeDay: number | null, chargeExempt = false) => ({ chargeDay, chargeExempt });
const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }));

const chosen = (dueOn: string, chargeDay: number): string | null =>
  chosenFor(day(dueOn), { chargeDaysBefore: 1 }, charged(chargeDay));

const first = (issuedOn: string, customer = charged(15)) =>
  chargedFirst({ dueOn: day("2025-01-29"), issuedOn: day(issuedOn) }, rules, customer);

describe("A day of the month on which a customer is charged", () => {
  it("is the last one before others are charged, or the last day of a month that has no such day", () => {
    assert.strictEqual(chosen("2025-02-16", 15), "2025-02-15");
    assert.strictEqual(chosen("2025-02-15", 15), "2025-01-15");
    assert.strictEqual(chosen("2025-03-15", 31), "2025-02-28");
    assert.strictEqual(chosen("2025-03-01", 31), "2025-02-28");
    assert.strictEqual(chosen("2025-01-03", 5), "2024-12-05");
  });

  it.prop(
    "has all charged that is due up to the next one, and nothing that is due later",
    [between(0, 800), between(1, 31), between(0, 5)],
    ([ahead, chargeDay, chargeDaysBefore]) => {
      const dueOn = addDays(day("2024-01-01"), ahead);
      const customer = charged(chargeDay);
      const on = (due: CalendarDate) => chosenFor(due, { chargeDaysBefore }, customer);
      const last = chargedAlong(dueOn, { chargeDaysBefore }, customer);
      assert.isTrue((on(dueOn) ?? dueOn) <= addDays(dueOn, -chargeDaysBefore));
      assert.strictEqual(on(last), on(dueOn));
      assert.notStrictEqual(on(addDays(last, 1)), on(dueOn));
    },
  );

  it("counts for an invoice that is there by then, and for nobody who pays by hand", () => {
    assert.strictEqual(first("2025-01-15"), "2025-01-15");
    assert.isNull(first("2025-01-16"));
    assert.isNull(first("2025-01-01", charged(null)));
    assert.isNull(first("2025-01-01", charged(15, true)));
    const days: ReadonlyArray<string> = chargeDays({ dueOn: day("2025-01-29"), chargeOn: first("2025-01-15") }, rules);
    assert.deepStrictEqual(days, ["2025-01-15", "2025-01-17", "2025-01-19"]);
  });
});
