import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Schema, Struct } from "effect";

import { Amount, scale, sumAll } from "#domain/Amount";
import { TaxClassId } from "#domain/Ids";
import { Rate, zero } from "#domain/Rate";
import * as Tax from "#domain/Tax";
import { CountryCode } from "#domain/Text";

const books = TaxClassId.make("0197d0a2-0000-7000-8000-000000000001");
const free = TaxClassId.make("0197d0a2-0000-7000-8000-000000000002");

/** Somebody in Seattle, where a service computes the tax on everything but one class. The rate is only a guess. */
const policy: Tax.Policy = {
  tax1: { name: { en: "Sales tax" }, rate: Rate.make(6000) },
  tax2: Tax.none,
  isAsked: true,
  classes: [{ id: free, tax1: { name: { en: "Our tax" }, rate: Rate.make(1000) }, tax2: Tax.none, isAsked: false }],
  place: {
    address: {
      country: CountryCode.make("US"),
      area: "WA",
      locality: "Seattle",
      district: "",
      postcode: "98104",
      sortingCode: "",
      lines: ["920 5th Ave"],
    },
    isExempt: false,
  },
  taxedIn: null,
  compound: false,
  inclusive: false,
  perLine: false,
  reverseCharge: false,
};
const inclusive = { ...policy, inclusive: true };

const line = (amount: number, taxClassId: TaxClassId | null = null, taxable = true): Tax.Line => ({
  amount: Amount.make(amount),
  taxable,
  taxClassId,
});

const say = (...taxes: ReadonlyArray<readonly [TaxClassId | null, number]>) =>
  Array.map(taxes, ([taxClassId, tax]) => ({ taxClassId, tax: Amount.make(tax) }));

const between = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }));
const Amounts = Schema.Array(between(1, 10_000_000)).check(Schema.isMinLength(1), Schema.isMaxLength(6));

describe("The taxes that a service computes", () => {
  it("are asked for by tax class, without what it does not compute and what is left of nothing", () => {
    const lines = [line(1000), line(-200), line(300, books), line(400, free), line(500, null, false)];
    assert.deepStrictEqual<unknown>(Tax.askedOf(policy, lines), [
      { taxClassId: null, amount: 800 },
      { taxClassId: books, amount: 300 },
    ]);
    assert.deepStrictEqual(Tax.askedOf(policy, [line(100), line(-100)]), []);
    assert.deepStrictEqual(Tax.askedOf({ ...policy, place: null }, lines), []);
  });

  it("are charged as they are, without a rate, beside those at the rates of the rules", () => {
    const lines = Tax.settle(policy, [line(1000), line(300, books), line(400, free)], say([null, 104], [books, 0]));
    const { charges, subtotal, total } = Tax.compute(policy, lines);
    assert.deepStrictEqual<unknown>(charges, [
      { level: 1, name: { en: "Sales tax" }, rate: null, base: 1300, amount: 104 },
      { level: 1, name: { en: "Our tax" }, rate: 1000, base: 400, amount: 4 },
    ]);
    assert.deepStrictEqual<unknown>([subtotal, total], [1700, 1808]);
    assert.deepStrictEqual<unknown>(Tax.byLine(policy, lines), [104, 0, 4]);
    assert.deepStrictEqual<unknown>(Tax.ratesByLine(policy, lines), [null, null, 1000]);
  });

  it("fall on the lines of a document with the rate that they come to, as those of the rules do", () => {
    const lines = [line(1000), line(300, books), line(400, free), line(500, null, false)];
    const totals = Tax.compute(policy, Tax.settle(policy, lines, say([null, 130], [books, 0])));
    assert.deepStrictEqual<unknown>(Tax.chargesByLine(policy, lines, totals), [
      [{ name: { en: "Sales tax" }, rate: 10_000, amount: 100 }],
      [{ name: { en: "Sales tax" }, rate: 10_000, amount: 30 }],
      [{ name: { en: "Our tax" }, rate: 1000, amount: 4 }],
      [],
    ]);
    // A second tax comes first where the first one takes nothing.
    const second = { ...policy, isAsked: false, tax1: Tax.none, tax2: { name: { en: "Levy" }, rate: Rate.make(5000) } };
    const levied = [line(1000)];
    const charged = Tax.compute(second, Tax.settle(second, levied, null));
    assert.deepStrictEqual<unknown>(Tax.chargesByLine(second, levied, charged), [
      [{ name: { en: "Levy" }, rate: 5000, amount: 50 }],
    ]);
  });

  it("come off the prices that contain them", () => {
    const lines = Tax.settle(inclusive, [line(1104)], say([null, 104]));
    const { charges, subtotal, total } = Tax.compute(inclusive, lines);
    assert.deepStrictEqual<unknown>(Array.map(charges, Struct.pick(["base", "amount"])), [{ base: 1000, amount: 104 }]);
    assert.deepStrictEqual<unknown>([subtotal, total], [1000, 1104]);
  });

  it("follow from the rates of the rule if it has not answered", () => {
    const { charges, total } = Tax.compute(policy, Tax.settle(policy, [line(1000)], null));
    assert.deepStrictEqual<unknown>(Array.map(charges, Struct.pick(["rate", "amount"])), [{ rate: 6000, amount: 60 }]);
    assert.strictEqual(total, 1060);
  });

  it("are nothing on what is left of nothing", () => {
    const lines = Tax.settle(policy, [line(1000), line(100, books), line(-100, books)], say([null, 104]));
    assert.deepStrictEqual<unknown>(Array.map(lines, Struct.get("tax")), [104, 0, 0]);
  });

  it.effect.prop(
    "are shared among the lines without a rest, however many there are",
    [Amounts, between(0, 9999)],
    ([amounts, tax]) =>
      Effect.sync(() => {
        const lines = Tax.settle(
          policy,
          Array.map(amounts, (amount) => line(amount)),
          say([null, tax]),
        );
        assert.strictEqual(sumAll(Tax.byLine(policy, lines)), tax);
        assert.strictEqual(Tax.taxesOf(Tax.compute(policy, lines)), tax);
      }),
  );

  it("go back with a part of a line in the same part", () => {
    const [whole] = Tax.settle(policy, [line(1000)], say([null, 104]));
    assert(whole !== undefined);
    assert.deepStrictEqual<unknown>(Tax.partOf(whole, Amount.make(500)), { ...whole, amount: 500, tax: 52 });
    assert.deepStrictEqual<unknown>(Tax.partOf({ ...whole, tax: null }, Amount.make(500)).tax, null);
  });

  it("have a rate only for those who need one", () => {
    const charge = { base: Amount.make(10_000), amount: Amount.make(1035) };
    assert.strictEqual(Tax.rateOf({ ...charge, rate: null }), 10_350);
    assert.strictEqual(Tax.rateOf({ ...charge, rate: Rate.make(10_400) }), 10_400);
    assert.strictEqual(Tax.rateOf({ base: Amount.make(0), amount: scale(charge.amount, 0, 1), rate: null }), zero);
  });
});

const isEstimate = (by: Tax.Policy, ...lines: ReadonlyArray<Tax.Line>) => Tax.estimate(by, lines).isEstimate;

describe("An estimate", () => {
  it("is what a price comes to where a service computes the tax, also if only the state is known", () => {
    assert.isTrue(isEstimate(policy, line(1000)));
    assert.isTrue(isEstimate({ ...policy, place: null }, line(1000)));
    assert.strictEqual(Tax.estimate(policy, [line(1000)]).total, 1060);
  });

  it("is none of what nobody has to be asked about, and of what stays the same whatever the tax is", () => {
    assert.isFalse(isEstimate(policy, line(1000, free), line(1000, null, false), line(0)));
    assert.isFalse(isEstimate(inclusive, line(1000)));
  });
});
