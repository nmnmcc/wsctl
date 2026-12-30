import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";

import type { Address } from "#domain/Address";
import { CalendarDate } from "#domain/CalendarDate";
import { TaxClassId } from "#domain/Ids";
import { isOpen, type LocalRates, placeOf, rateAt } from "#domain/LocalRates";
import { Rate } from "#domain/Rate";
import { CountryCode } from "#domain/Text";

const seattle: Address = {
  country: CountryCode.make("US"),
  area: "WA",
  locality: "Seattle",
  district: "",
  postcode: "98104",
  sortingCode: "",
  lines: ["920 5th Ave"],
};
const books = TaxClassId.make("0194f1b0-0000-7000-8000-000000000001");
const setups = TaxClassId.make("0194f1b0-0000-7000-8000-000000000002");
const known: LocalRates = {
  service: "taxjar",
  place: placeOf(seattle) ?? "",
  askedOn: CalendarDate.make("2027-01-20"),
  rates: [
    { taxClassId: null, code: "30070", rate: Rate.make(10_350) },
    { taxClassId: books, code: "", rate: Rate.make(0) },
  ],
};
const codes = [
  { taxClassId: null, code: "30070" },
  { taxClassId: books, code: "" },
];
const question = { service: "taxjar", where: seattle, codes };
const today = CalendarDate.make("2027-01-31");

describe("The rates of an address", () => {
  it("count for that address, however it is written, and for no other", () => {
    const again = { ...seattle, locality: "SEATTLE ", lines: ["920  5th ave"] };
    assert.deepStrictEqual(rateAt(known, again, null), Option.some(Rate.make(10_350)));
    assert.isFalse(isOpen(known, { ...question, where: again }, today));
    const moved = { ...seattle, lines: ["1 Pike St"] };
    assert.isTrue(Option.isNone(rateAt(known, moved, null)));
    assert.isTrue(isOpen(known, { ...question, where: moved }, today));
  });

  it("tell a rate of nothing from one that nobody has told, which is that of what has no class", () => {
    assert.deepStrictEqual(rateAt(known, seattle, books), Option.some(Rate.make(0)));
    assert.deepStrictEqual(rateAt(known, seattle, setups), Option.some(Rate.make(10_350)));
  });

  it("are asked for again in the next month, for another code and from another service, and count until then", () => {
    assert.isFalse(isOpen(known, question, today));
    assert.isTrue(isOpen(known, question, CalendarDate.make("2027-02-01")));
    assert.isTrue(isOpen(known, { ...question, service: "avalara" }, today));
    assert.isTrue(isOpen(known, { ...question, codes: [...codes, { taxClassId: setups, code: "19000" }] }, today));
    assert.isTrue(isOpen(known, { ...question, codes: [{ taxClassId: null, code: "19000" }] }, today));
    assert.isTrue(isOpen(null, question, today));
  });

  it("are never asked for without a whole address", () => {
    const where = { country: seattle.country, area: "WA" };
    assert.isNull(placeOf(where));
    assert.isFalse(isOpen(null, { ...question, where }, today));
  });
});
