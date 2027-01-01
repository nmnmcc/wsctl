import { assert, describe, it } from "@effect/vitest";
import { Array, Option, Order } from "effect";

import { identityOf, isCnp, isCui } from "../src/Numbers.ts";
import { codes, countyOf, sectorOf } from "../src/Places.ts";
import { afterWorkingDays, easterOf } from "../src/WorkingDays.ts";
import { day, invoice, place } from "./documents.ts";
import { counties } from "./rules.ts";

const county = (more: Parameters<typeof place>[0]) => Option.getOrNull(countyOf(place(more)));
const sector = (more: Parameters<typeof place>[0]) => Option.getOrNull(sectorOf(place(more)));
const five = (from: string) => afterWorkingDays(day(from), 5);

describe("An address in Romania", () => {
  it("knows all the counties that the rules have, and no others", () => {
    assert.deepStrictEqual(Array.sort(codes, Order.String), counties);
    for (const code of counties) assert.strictEqual(county({ area: `RO-${code}` }), code);
  });

  it("has a county by its code, its name or its postcode", () => {
    assert.strictEqual(county({ area: "cj" }), "CJ");
    assert.strictEqual(county({ area: "Județul Bistrița-Năsăud" }), "BN");
    // With a cedilla, as old keyboards write it.
    assert.strictEqual(county({ area: "jud. Timiş" }), "TM");
    assert.strictEqual(county({ area: "Somewhere", postcode: "707515" }), "IS");
    assert.strictEqual(county({ locality: "Bucharest", area: "" }), "B");
    assert.strictEqual(county({ area: "Somewhere", postcode: "70751" }), null);
  });

  it("has a sector from its words or its postcode", () => {
    assert.strictEqual(sector({ district: "Sectorul 4" }), "4");
    assert.strictEqual(sector({ lines: ["Str. Exemplului 7, sect. 2"] }), "2");
    assert.strictEqual(sector({ postcode: "061234" }), "6");
    // What was written counts for more than what follows from the postcode.
    assert.strictEqual(sector({ locality: "București Sector 1", postcode: "061234" }), "1");
    assert.strictEqual(sector({ district: "Sector 7", postcode: "077190" }), null);
  });
});

describe("The numbers of Romania", () => {
  it("are checked by their last digit", () => {
    assert.isTrue(isCui("14399840"));
    assert.isFalse(isCui("14399841"));
    assert.isFalse(isCui("4"));
    assert.isTrue(isCnp("1960807123458"));
    assert.isFalse(isCnp("1960807123450"));
  });

  it("say who buys", () => {
    const { address } = invoice.buyer;
    const of = (taxId: string, isCompany: boolean) => identityOf({ address, isCompany, taxId });
    assert.deepStrictEqual(of("ro 14399840", true), { _tag: "Company", cui: "14399840", isRegistered: true });
    assert.deepStrictEqual(of("14399840", true), { _tag: "Company", cui: "14399840", isRegistered: false });
    // Whoever gives the number of a company buys as one.
    assert.deepStrictEqual(of("14399840", false), { _tag: "Company", cui: "14399840", isRegistered: false });
    assert.deepStrictEqual(of("", true), { _tag: "Unnumbered" });
    assert.deepStrictEqual(of("RO1", false), { _tag: "Unnumbered" });
  });
});

describe("The working days of Romania", () => {
  it("know when Easter is", () => {
    assert.deepStrictEqual(Array.map([2024, 2025, 2026, 2027, 2028], easterOf), [
      day("2024-05-05"),
      day("2025-04-20"),
      day("2026-04-12"),
      day("2027-05-02"),
      day("2028-04-16"),
    ]);
  });

  it("leave out weekends and holidays, and the day of issue", () => {
    assert.strictEqual(five("2026-03-04"), "2026-03-11");
    // 10 and 13 April are Good Friday and Easter Monday.
    assert.strictEqual(five("2026-04-09"), "2026-04-20");
    // 25 December is a Friday, and so is 1 January.
    assert.strictEqual(five("2026-12-24"), "2027-01-04");
    // 1 June is Whit Monday as well as the day of the children.
    assert.strictEqual(five("2026-05-29"), "2026-06-08");
    assert.strictEqual(five("2026-03-07"), "2026-03-13");
  });
});
