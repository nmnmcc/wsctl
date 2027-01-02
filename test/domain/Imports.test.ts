/** How the files of another system write amounts, days and times, and what is no value in them. */
import { assert, describe, it } from "@effect/vitest";
import { Array, DateTime, Option, pipe, Result, Schema } from "effect";

import { columnsFor, type DayOrder, type DecimalMark } from "#domain/Imports";
import { ofIssue } from "#domain/Problem";

const berlin = DateTime.zoneMakeNamedUnsafe("Europe/Berlin");
const columnsWith = (changes: { readonly days?: DayOrder; readonly decimal?: DecimalMark }) =>
  columnsFor({ days: "ymd", decimal: ".", zone: berlin, ...changes });

/** An amount as it is understood, or nothing if it is refused. */
const amount = (text: string, decimal: DecimalMark) =>
  Option.getOrNull(Schema.decodeOption(columnsWith({ decimal }).services.fields.recurringAmount.schema)(text));

/** A moment as it is understood, in UTC. */
const moment = (text: string, days: DayOrder) =>
  Option.getOrNull(
    Option.map(Schema.decodeOption(columnsWith({ days }).messages.fields.writtenAt)(text), DateTime.formatIso),
  );

/** A day as it is understood. */
const day = (text: string, days: DayOrder) =>
  Option.getOrNull(Schema.decodeOption(columnsWith({ days }).payments.fields.paidOn)(text));

/** What is wrong with a day. */
const problemOf = (text: string, days: DayOrder) =>
  pipe(
    Schema.decodeResult(columnsWith({ days }).payments.fields.paidOn, { reportInput: true })(text),
    Result.getFailure,
    Option.flatMap(({ issue }) => Option.fromNullishOr(ofIssue(issue).get(""))),
    Option.getOrNull,
  );

describe("An amount in the files of another system", () => {
  it("has its decimals behind the mark that the plan names", () => {
    assert.strictEqual(amount("4,99", ","), "4.99");
    assert.strictEqual(amount("4.99", "."), "4.99");
    assert.strictEqual(amount("-12,50", ","), "-12.5");
    assert.strictEqual(amount("1200", ","), "1200");
  });

  it("can separate its thousands, as other countries do", () => {
    const written = ["1.234,50", "1 234,50", "1'234,50", "1’234,50", "1\u202F234,50"];
    for (const text of written) assert.strictEqual(amount(text, ","), "1234.5", text);
    assert.strictEqual(amount("1.234.567", ","), "1234567");
    assert.strictEqual(amount("1,234,567.89", "."), "1234567.89");
    // As in India.
    assert.strictEqual(amount("12,34,567.89", "."), "1234567.89");
  });

  it("is refused if the other mark stands where decimals would be, as it would be a hundred times as much", () => {
    for (const text of ["4.99", "150.5", "1.23", "1.2345", "12.34,50", "1,234.50"])
      assert.isNull(amount(text, ","), text);
    for (const text of ["1,50", "4,9", "1,2345", "12,34.50", "1.234,50"]) assert.isNull(amount(text, "."), text);
    for (const text of ["", "free", "1,2,3", "1..2"]) assert.isNull(amount(text, ","), text);
  });
});

describe("A day in the files of another system", () => {
  it("may have a time behind it, which changes nothing about it", () => {
    for (const text of ["2026-12-14", "2026-12-14 09:12:00", "2026-12-14 00:00:00", "2026-12-14T23:59"])
      assert.strictEqual(day(text, "ymd"), "2026-12-14", text);
    assert.strictEqual(day("14.12.2026 09:12", "dmy"), "2026-12-14");
    assert.strictEqual(day("12/14/2026 9:12", "mdy"), "2026-12-14");
  });

  it("is that of the clock there, if the time says how far another clock is from UTC", () => {
    assert.strictEqual(day("2026-12-14T23:30:00Z", "ymd"), "2026-12-15");
    assert.strictEqual(day("2026-12-14T23:30:00+01:00", "ymd"), "2026-12-14");
  });

  it("is refused in other words if it is written like one, but the calendar does not have it", () => {
    for (const text of ["2026-02-30", "30.02.2026", "2026-02-30 09:00"])
      assert.deepStrictEqual(problemOf(text, "dmy"), { _tag: "Misshapen", shape: "no_such_day" }, text);
    for (const text of ["02/30/2026", "2026-12-14 25:00", "soon"])
      assert.deepStrictEqual(problemOf(text, "dmy"), { _tag: "NotLike", like: "31.12.2026" }, text);
  });

  it("is refused if it is none, or in another order", () => {
    const wrong = ["2026-02-30", "2026-02-30 09:00", "2026-12-14 25:00", "14.12.2026 09:12", "soon", ""];
    assert.deepStrictEqual(
      Array.map(wrong, (text) => day(text, "mdy")),
      Array.map(wrong, () => null),
    );
  });
});

describe("A time in the files of another system", () => {
  it("has its day in the order of the plan, and is of the clock there", () => {
    const winter = "2026-12-05T08:00:00.000Z";
    assert.strictEqual(moment("05.12.2026 09:00", "dmy"), winter);
    assert.strictEqual(moment("05.12.2026 09:00:00", "dmy"), winter);
    assert.strictEqual(moment("12/05/2026 09:00", "mdy"), winter);
    assert.strictEqual(moment("2026-12-05 09:00", "ymd"), winter);
    assert.strictEqual(moment("2026-12-05 9:00", "ymd"), winter);
    assert.strictEqual(moment("2026-12-05T09:00", "ymd"), winter);
    assert.strictEqual(moment("13.12.2026 09:00", "dmy"), "2026-12-13T08:00:00.000Z");
    assert.strictEqual(moment("05.07.2026 09:00", "dmy"), "2026-07-05T07:00:00.000Z");
    assert.strictEqual(moment("05.12.2026", "dmy"), "2026-12-04T23:00:00.000Z");
  });

  it("says by itself which clock it is of, if it has an offset", () => {
    assert.strictEqual(moment("2026-12-05T09:00:00Z", "ymd"), "2026-12-05T09:00:00.000Z");
    assert.strictEqual(moment("2026-12-05T09:00:00+02:00", "ymd"), "2026-12-05T07:00:00.000Z");
  });

  it("is refused rather than read in another order", () => {
    const wrong = [
      "13/12/2026 09:00",
      "2026-02-30 09:00",
      "5 December 2026",
      "Dec 5, 2026 9:00",
      "05.12.2026 25:00",
      "",
    ];
    assert.deepStrictEqual(
      Array.map(wrong, (text) => moment(text, "mdy")),
      Array.map(wrong, () => null),
    );
  });
});
