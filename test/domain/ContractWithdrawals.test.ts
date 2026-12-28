import { assert, describe, it } from "@effect/vitest";
import { Array, Schema } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { isOver, lastDayOf, returnedOf, ruleFor, WithdrawalRules } from "#domain/ContractWithdrawals";
import { CountryCode } from "#domain/Text";

const day = (text: string) => CalendarDate.make(text);
const country = (code: string) => CountryCode.make(code);

const europe = { countries: [country("DE"), country("FR")] as const, days: 14, text: {} };
const brazil = { countries: [country("BR")] as const, days: 7, text: {} };

const person = { country: country("DE"), company: "", taxId: "" };

const found = (who: Partial<typeof person>) => ruleFor([europe, brazil], { ...person, ...who })?.days ?? null;

describe("The rules on who can withdraw from a contract", () => {
  it("are those of the country in which somebody lives", () => {
    assert.strictEqual(found({}), 14);
    assert.strictEqual(found({ country: country("BR") }), 7);
    assert.strictEqual(found({ country: country("US") }), null);
  });

  it("can be for all of the European Union, before which one for a member comes", () => {
    const union = { ...europe, countries: [country("EU")] };
    const finland = { ...europe, countries: [country("FI")], days: 30 };
    const daysIn = (code: string) => ruleFor([union, finland], { ...person, country: country(code) })?.days ?? null;
    assert.deepStrictEqual(Array.map(["DE", "FI", "GB"], daysIn), [14, 30, null]);
  });

  it("are for private customers alone", () => {
    assert.strictEqual(found({ company: "Moreau SARL" }), null);
    assert.strictEqual(found({ taxId: "DE123456789" }), null);
  });

  it("say one thing for each country", () => {
    const isRule = Schema.is(WithdrawalRules);
    assert.isTrue(isRule([europe, brazil]));
    assert.isFalse(isRule([europe, { ...brazil, countries: [country("BR"), country("FR")] }]));
    assert.isFalse(isRule([{ ...europe, countries: [] }]));
    assert.isFalse(isRule([{ ...europe, days: 0 }]));
  });
});

describe("The time to withdraw from a contract", () => {
  it("is counted from the day after the contract was made, and never ends on a weekend", () => {
    // A Monday, and two weeks later it is one again.
    assert.strictEqual(lastDayOf(day("2026-12-28"), 14), "2027-01-11");
    assert.strictEqual(lastDayOf(day("2026-12-26"), 14), "2027-01-11");
    assert.strictEqual(lastDayOf(day("2026-12-27"), 14), "2027-01-11");
    assert.strictEqual(lastDayOf(day("2026-12-25"), 14), "2027-01-08");
  });

  it("lasts until its last day is over, and does not run before there is a contract", () => {
    const right = { days: 14, begins: "asked", waited: 0, domains: "until_done" } as const;
    const isOverOn = (on: string, acceptedOn: string | null = "2026-12-28") =>
      isOver(right, acceptedOn === null ? null : day(acceptedOn), day(on));
    assert.isFalse(isOverOn("2027-01-11"));
    assert.isTrue(isOverOn("2027-01-12"));
    assert.isFalse(isOverOn("2027-06-01", null));
  });
});

describe("What goes back of a line", () => {
  const month = { start: day("2026-06-01"), end: day("2026-07-01") };
  const line = { kind: "service", amount: Amount.make(3000), period: month } as const;
  const used = { begunOn: day("2026-06-01"), day: day("2026-06-11"), isPaidFor: true };

  it("is what nobody has used yet of the time that it is for, to the day", () => {
    assert.strictEqual(returnedOf(line, used), 2000);
    assert.strictEqual(returnedOf(line, { ...used, day: day("2026-06-01") }), 3000);
    assert.strictEqual(returnedOf(line, { ...used, day: day("2026-08-01") }), 0);
  });

  it("is all of it as long as nothing has begun, or if nobody has asked for that", () => {
    assert.strictEqual(returnedOf(line, { ...used, begunOn: null }), 3000);
    assert.strictEqual(returnedOf(line, { ...used, isPaidFor: false }), 3000);
    assert.strictEqual(returnedOf({ ...line, kind: "setup", period: null }, { ...used, isPaidFor: false }), 3000);
  });

  it("leaves out the days before it was set up, on which there was nothing to use", () => {
    assert.strictEqual(returnedOf(line, { ...used, begunOn: day("2026-06-06") }), 2500);
  });

  it("is nothing of what was done once and has a price of its own, or was used", () => {
    assert.strictEqual(returnedOf({ ...line, kind: "setup", period: null }, used), 0);
    assert.strictEqual(returnedOf({ ...line, kind: "usage" }, used), 0);
    assert.strictEqual(returnedOf({ ...line, kind: "service", period: null }, used), 3000);
  });

  it("adds up with what is kept, whatever does not divide, also of what a promotion took off", () => {
    const amounts = [999, 1, 100, -333, 7];
    const kept = Array.map(amounts, (amount) => {
      const back = returnedOf({ ...line, amount: Amount.make(amount) }, { ...used, day: day("2026-06-08") });
      return amount - back;
    });
    // Seven of thirty days.
    assert.deepStrictEqual(kept, [233, 0, 23, -78, 2]);
  });
});
