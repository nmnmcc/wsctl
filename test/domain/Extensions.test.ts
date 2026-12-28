import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Option, Schema } from "effect";

import { Amount } from "#domain/Amount";
import { following, type LateTerm, NameLetters, overYears, stageAfter, takes, usualPeriods } from "#domain/Extensions";
import { HostName } from "#domain/Text";

const stage = (terms: ReadonlyArray<LateTerm>, days: number) =>
  Option.getOrNull(Option.map(stageAfter(terms, days), (term) => term.stage));

const amounts = (register: number, transfer: number | null, renew: number) => ({
  register: Amount.make(register),
  transfer: transfer === null ? null : Amount.make(transfer),
  renew: Amount.make(renew),
});

describe("Prices for several years", () => {
  it("follow those of one year, except for what somebody has set", () => {
    const [from, to] = [amounts(1000, 1000, 1000), amounts(1200, 1200, 1200)];
    const before = Array.map(overYears(from, 3), (price) =>
      price.years === 2 ? { years: 2, ...amounts(2000, null, 1900) } : price,
    );
    assert.deepStrictEqual(following(before, { from, to }, 4), [
      { years: 1, ...amounts(1200, 1200, 1200) },
      { years: 2, ...amounts(2400, null, 1900) },
      { years: 3, ...amounts(3600, null, 3600) },
      // A time that was not offered is not offered by this.
      { years: 4, register: null, transfer: null, renew: null },
    ]);
  });
});

describe("The periods after the expiry of a domain", () => {
  const late: ReadonlyArray<LateTerm> = [
    { stage: "grace", days: 30, fee: Amount.make(0) },
    { stage: "redemption", days: 5, fee: Amount.make(8000) },
  ];

  it("follow each other, each up to and with its last day", () => {
    assert.strictEqual(stage(late, 1), "grace");
    assert.strictEqual(stage(late, 30), "grace");
    assert.strictEqual(stage(late, 31), "redemption");
    assert.strictEqual(stage(late, 35), "redemption");
    assert.isNull(stage(late, 36));
    assert.isNull(stage([], 1));
  });

  it("are those of the country, and otherwise those of generic extensions", () => {
    assert.deepStrictEqual(usualPeriods(".com"), { graceDays: 30, redemptionDays: 30 });
    assert.deepStrictEqual(usualPeriods(".de"), { graceDays: 0, redemptionDays: 30 });
    assert.deepStrictEqual(usualPeriods(".co.uk"), {
      graceDays: 90,
      redemptionDays: 0,
      renewDaysBefore: 180,
    });
  });
});

const read = Schema.decodeEffect(NameLetters);

/** Those of some names that an extension takes with these letters. */
const taken = (letters: NameLetters | null, names: ReadonlyArray<string>) =>
  Effect.filter(names, (name) => Effect.map(Schema.decodeEffect(HostName)(name), (host) => takes(host, letters)));

describe("The letters of names", () => {
  it.effect("are written in any way, and each is kept once", () =>
    Effect.gen(function* () {
      // The second one is an a with a mark of its own.
      const { single } = yield* read({ single: "Ä, a\u0308 ö; ü ß a-z 0", scripts: [] });
      assert.strictEqual(single, "äöüß");
    }),
  );

  it.effect("are a to z, digits and hyphens everywhere, and beside them only those that an extension takes", () =>
    Effect.gen(function* () {
      const plain = "example-1.example";
      const names = [plain, "bücher.example", "日本語.example", "スター.example", "пример.example"];
      assert.deepStrictEqual(yield* taken(null, names), names);
      assert.deepStrictEqual(yield* taken(yield* read({ single: "", scripts: [] }), names), [plain]);
      const german = yield* read({ single: "äöüß", scripts: [] });
      assert.deepStrictEqual(yield* taken(german, names), [plain, "bücher.example"]);
      const japanese = yield* read({ single: "", scripts: ["Hani", "Hira", "Kana"] });
      assert.deepStrictEqual(yield* taken(japanese, names), [plain, "日本語.example", "スター.example"]);
    }),
  );
});
