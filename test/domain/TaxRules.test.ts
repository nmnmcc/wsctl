import { assert, describe, it } from "@effect/vitest";
import { Array, Option, Schema, Struct } from "effect";

import type { Address } from "#domain/Address";
import { Amount } from "#domain/Amount";
import { charged } from "#domain/Discount";
import { TaxClassId } from "#domain/Ids";
import { supplyOf } from "#domain/IndianTax";
import * as Rate from "#domain/Rate";
import { isSaid, levelsOf, type Policy } from "#domain/Tax";
import { taxation, type Taxed, type TaxRule, TaxRuleInput } from "#domain/TaxRules";
import { CountryCode } from "#domain/Text";

const rule = (
  name: string,
  percent: number,
  country: string | null,
  area: string | null = null,
  level: 1 | 2 = 1,
): TaxRule => ({
  divided: false,
  asked: false,
  follows: null,
  taxClassId: null,
  level,
  name: { en: name },
  country: country === null ? null : CountryCode.make(country),
  area,
  rate: Rate.Rate.make(percent * 1000),
});

const rules = [
  rule("Anywhere", 5, null),
  rule("USt.", 19, "DE"),
  rule("GST", 5, "CA"),
  rule("QST", 10, "CA", "QC", 2),
  rule("None of it", 0, "ES", "GC"),
  rule("IVA", 21, "ES"),
];

const region = (country: string, area = "") => ({ country: CountryCode.make(country), area });

const usual = {
  companyAddress: region("DE"),
  sellsInUnion: true,
  taxCompound: false,
  taxes: true,
  taxInclusive: true,
  taxPerLine: false,
};
const reverseCharge = { en: "Reverse charge" };

const at = (country: string, area = ""): Taxed => ({
  address: region(country, area),
  taxExempt: false,
  taxId: "",
  confirmedTaxId: null,
});

const namesFor = (who: Taxed, settings = usual) => {
  const { tax1, tax2 } = taxation(rules, settings, reverseCharge, []).policyFor(who);
  return [tax1.name.en, tax2.name.en];
};

describe("The taxes someone pays", () => {
  it("are on each level those of the rule that says most about their place", () => {
    assert.deepStrictEqual(namesFor(at("JP")), ["Anywhere", undefined]);
    assert.deepStrictEqual(namesFor(at("CA", "ON")), ["GST", undefined]);
    assert.deepStrictEqual(namesFor(at("CA", "qc")), ["GST", "QST"]);
    assert.deepStrictEqual(namesFor(at("ES", "GC")), ["None of it", undefined]);
    assert.deepStrictEqual(namesFor({ ...at("DE"), taxExempt: true }), [undefined, undefined]);
  });

  it("are those at the address of the operator as long as their place is not known", () => {
    const nowhere = { ...at("DE"), address: null };
    assert.deepStrictEqual(namesFor(nowhere), ["USt.", undefined]);
    assert.deepStrictEqual(namesFor(nowhere, { ...usual, companyAddress: region("FR") }), ["Anywhere", undefined]);
    assert.deepStrictEqual(namesFor(nowhere, { ...usual, companyAddress: region("CA", "QC") }), ["GST", "QST"]);
  });
});

const company = (country: string, taxId: string): Taxed => ({ ...at(country), taxId, confirmedTaxId: taxId });
const policyOf = (who: Taxed, settings = usual) => taxation(rules, settings, reverseCharge, []).policyFor(who);
const abroad = (settings = usual) => taxation(rules, settings, reverseCharge, []).ofCompanyAbroad;

const taxedIn = (who: Taxed, settings = usual) =>
  taxation(
    [...rules, { ...rule("USt.", 19, "AT"), follows: CountryCode.make("DE") }, rule("Nothing", 0, "CH")],
    settings,
    reverseCharge,
    [],
  ).policyFor(who).taxedIn;

describe("The country whose tax is charged", () => {
  it("is that of the rule, or the one whose rate the rule follows, or else that of the operator", () => {
    assert.strictEqual(taxedIn(at("CA", "QC")), "CA");
    assert.strictEqual(taxedIn(at("AT")), "DE");
    assert.strictEqual(taxedIn(at("JP")), "DE");
    assert.strictEqual(taxedIn(at("JP"), { ...usual, companyAddress: region("FR") }), "FR");
  });

  it("is none where nothing is charged", () => {
    assert.isNull(taxedIn(at("CH")));
    assert.isNull(taxedIn({ ...at("CA"), taxExempt: true }));
    assert.isNull(taxedIn(company("ES", "ESB12345678")));
  });
});

describe("Whoever is a company in another country", () => {
  it("owes the tax there, which the invoice says", () => {
    assert.deepStrictEqual(policyOf(company("ES", "ESB12345678")), {
      tax1: { name: reverseCharge, rate: Rate.zero },
      tax2: { name: {}, rate: Rate.zero },
      isAsked: false,
      classes: [],
      place: null,
      taxedIn: null,
      compound: false,
      perLine: false,
      inclusive: false,
      reverseCharge: true,
    });
    assert.isTrue(policyOf({ ...company("ES", "ESB12345678"), taxExempt: true }).reverseCharge);
  });

  it("is any company of which that is confirmed, wherever it is", () => {
    const untaxed = { ...usual, taxes: false };
    const spanish = company("ES", "ESB12345678");
    assert.deepStrictEqual(abroad(), policyOf(spanish));
    assert.deepStrictEqual(abroad(untaxed), policyOf(spanish, untaxed));
  });

  it("pays what people do there if its number is from a third country, which anybody can read on an invoice", () => {
    const places = [company("FR", "ESB12345678"), company("NO", "ESB12345678"), company("NZ", "AU51824753556")];
    const { awaits, isServed, policyFor } = taxation(rules, { ...usual, sellsInUnion: false }, reverseCharge, []);
    assert.deepStrictEqual(
      Array.map(places, (who) => [policyFor(who).reverseCharge, policyFor(who).tax1.name.en]),
      Array.makeBy(3, () => [false, "Anywhere"]),
    );
    assert.deepStrictEqual(Array.map(places, isServed), [false, true, true]);
    assert.isFalse(Array.some(places, (who) => awaits({ ...who, confirmedTaxId: null })));
    // Greece and Northern Ireland begin their numbers otherwise than their countries are called.
    assert.isTrue(policyFor(company("GR", "EL094259216")).reverseCharge);
    assert.isTrue(policyFor(company("GB", "XI123456789")).reverseCharge);
    assert.isTrue(policyFor(company("NZ", "NZ49091850")).reverseCharge);
  });

  it("pays it here if the company or its number is from here, or if its number is not confirmed", () => {
    const spanish = company("ES", "ESB12345678");
    assert.deepStrictEqual(
      Array.map(
        [
          company("DE", "DE123456789"),
          company("DE", "ESB12345678"),
          company("ES", "DE123456789"),
          { ...spanish, taxId: "ESB12345679" },
          { ...spanish, confirmedTaxId: null },
          { ...spanish, address: null },
        ],
        (who) => policyOf(who).reverseCharge,
      ),
      Array.makeBy(6, () => false),
    );
    assert.isFalse(policyOf(spanish, { ...usual, taxes: false }).reverseCharge);
  });

  it("awaits that only as long as it pays taxes because of it", () => {
    const { awaits } = taxation(rules, usual, reverseCharge, []);
    const spanish = { ...at("ES"), taxId: "ESB12345678" };
    assert.deepStrictEqual(
      Array.map(
        [
          spanish,
          { ...spanish, confirmedTaxId: "ESB12345678" },
          { ...spanish, taxExempt: true },
          { ...at("DE"), taxId: "DE123456789" },
        ],
        awaits,
      ),
      [true, false, false, false],
    );
  });
});

/** What someone pays of 11.90, and whether that contains taxes. */
const chargedTo = (who: Taxed, settings = usual, what = { taxable: true, taxClassId: null }) => {
  const { policyFor, reliefFor } = taxation(rules, settings, reverseCharge, []);
  const policy = policyFor(who);
  const terms = { discount: Rate.zero, relief: reliefFor(policy) };
  return [charged(Amount.make(1190), terms, what), policy.inclusive];
};

describe("A price that contains the tax of the operator's country", () => {
  it("is charged without it to whoever pays none, and as it is to all others", () => {
    assert.deepStrictEqual(chargedTo(at("DE")), [1190, true]);
    assert.deepStrictEqual(chargedTo(at("ES")), [1190, true]);
    assert.deepStrictEqual(chargedTo(at("ES", "GC")), [1000, false]);
    assert.deepStrictEqual(chargedTo({ ...at("DE"), taxExempt: true }), [1000, false]);
  });

  it("contains none if taxes are added to it, or if the thing is not taxed", () => {
    const exempt = { ...at("DE"), taxExempt: true };
    assert.deepStrictEqual(chargedTo(exempt, { ...usual, taxInclusive: false }), [1190, false]);
    assert.deepStrictEqual(chargedTo(exempt, usual, { taxable: false, taxClassId: null }), [1190, false]);
  });

  it("loses both taxes, the second of which may be charged on the first", () => {
    const both = [rule("GST", 5, "CA"), rule("QST", 10, "CA", null, 2)];
    const net = (taxCompound: boolean) => {
      const settings = { ...usual, companyAddress: region("CA"), taxCompound };
      const { policyFor, reliefFor } = taxation(both, settings, reverseCharge, []);
      const relief = reliefFor(policyFor({ ...at("CA"), taxExempt: true }));
      return charged(Amount.make(11_550), { discount: Rate.zero, relief }, { taxable: true, taxClassId: null });
    };
    assert.deepStrictEqual(Array.map([true, false], net), [10_000, 10_043]);
  });
});

const isTaken = (rate: number) =>
  Option.isSome(
    Schema.decodeOption(TaxRuleInput)({
      level: 1,
      name: { en: "VAT" },
      taxClassId: null,
      country: "ES",
      area: null,
      source: { _tag: "Fixed", rate },
    }),
  );

describe("The rate of a rule", () => {
  it("is never more than all of the price", () => {
    assert.deepStrictEqual(Array.map([0, 21_000, 100_000, 190_000], isTaken), [true, true, true, false]);
  });
});

const isAccepted = (place: Pick<TaxRuleInput, "area" | "country">, state = "ES") =>
  Option.isSome(
    Schema.decodeOption(TaxRuleInput)({
      level: 1,
      name: { en: "VAT" },
      taxClassId: null,
      source: { _tag: "Published", country: state },
      ...place,
    }),
  );

describe("A rule that follows a published rate", () => {
  it("is for everything but a part of a country, with the rate of any member state of the European Union", () => {
    const spain = CountryCode.make("ES");
    const whole = { country: spain, area: null };
    assert.isTrue(isAccepted(whole));
    assert.isTrue(isAccepted(whole, "DE"));
    assert.isTrue(isAccepted({ country: null, area: null }));
    assert.isFalse(isAccepted({ country: spain, area: "GC" }));
    assert.isFalse(isAccepted(whole, "JP"));
  });
});

const [books, foods] = [
  TaxClassId.make("01942c3c-5a00-7000-8000-000000000001"),
  TaxClassId.make("01942c3c-5a00-7000-8000-000000000002"),
];

describe("What is of a tax class", () => {
  const classed = [
    ...rules,
    { ...rule("Books", 7, "DE"), taxClassId: books },
    { ...rule("Books anywhere", 3, null), taxClassId: books },
    { ...rule("Books in Quebec", 0, "CA", "QC", 2), taxClassId: books },
    { ...rule("Food", 19, "DE"), name: { en: "USt." }, taxClassId: foods },
  ];
  const ratesOf = (who: Taxed, taxClassId: TaxClassId | null) => {
    const { tax1, tax2 } = levelsOf(taxation(classed, usual, reverseCharge, []).policyFor(who), taxClassId);
    return [tax1.rate / 1000, tax2.rate / 1000];
  };

  it("has the rule for the class before any other, by its place, on each level by itself", () => {
    assert.deepStrictEqual(ratesOf(at("DE"), books), [7, 0]);
    assert.deepStrictEqual(ratesOf(at("ES"), books), [3, 0]);
    assert.deepStrictEqual(ratesOf(at("CA", "QC"), books), [3, 0]);
    assert.deepStrictEqual(ratesOf(at("CA", "QC"), null), [5, 10]);
    assert.deepStrictEqual(ratesOf(at("ES"), foods), [21, 0]);
  });

  it("is named in the taxes that somebody pays only if these are others for it", () => {
    const { classes } = taxation(classed, usual, reverseCharge, []).policyFor(at("DE"));
    assert.deepStrictEqual(Array.map(classes, Struct.get("id")), [books]);
  });

  it("costs whoever pays no taxes on it what is left without those in its price", () => {
    const { policyFor, reliefFor } = taxation(classed, usual, reverseCharge, []);
    const terms = { discount: Rate.zero, relief: reliefFor(policyFor({ ...at("DE"), taxExempt: true })) };
    const cost = (taxClassId: TaxClassId | null) => charged(Amount.make(11_900), terms, { taxable: true, taxClassId });
    assert.deepStrictEqual(Array.map([null, books, foods], cost), [10_000, 11_121, 10_000]);
  });
});

describe("The tax of India", () => {
  const indian = { ...rule("GST", 18, "IN"), divided: true };
  const paidBy = (seller: Taxed["address"], buyer: Taxed["address"]) => {
    const settings = { ...usual, companyAddress: seller, taxInclusive: false };
    const { tax1, tax2 } = taxation([indian], settings, reverseCharge, []).policyFor({ ...at("IN"), address: buyer });
    return Array.map(Array.filter([tax1, tax2], isSaid), ({ name, rate }) => `${name.en} ${rate / 1000}`);
  };

  it("goes to the union and the state within one, and to the union alone from one to another", () => {
    const karnataka = region("IN", "KA");
    assert.deepStrictEqual(paidBy(karnataka, karnataka), ["CGST 9", "SGST 9"]);
    assert.deepStrictEqual(paidBy(karnataka, region("IN", "MH")), ["IGST 18"]);
    assert.deepStrictEqual(paidBy(region("IN", "LA"), region("IN", "LA")), ["CGST 9", "UTGST 9"]);
    assert.deepStrictEqual(paidBy(region("SG"), karnataka), ["IGST 18"]);
  });

  it("is that within the state of the seller as long as nobody knows where the buyer is, and none abroad", () => {
    const delhi = region("IN", "DL");
    assert.deepStrictEqual(paidBy(delhi, null), ["CGST 9", "SGST 9"]);
    assert.deepStrictEqual(paidBy(delhi, region("IN")), ["CGST 9", "SGST 9"]);
    assert.deepStrictEqual(paidBy(delhi, region("DE")), []);
  });

  it("is supplied in the state of the buyer, or else in that of the seller, if that one is registered", () => {
    const seller = { ...region("IN", "KA"), taxId: "29AAGCB7383J1Z4" };
    const numberIn = (buyer: Parameters<typeof supplyOf>[1], from = seller) =>
      Option.getOrNull(Option.map(supplyOf(from, buyer), Struct.get("number")));
    assert.strictEqual(numberIn(region("IN", "MH")), "27");
    assert.strictEqual(numberIn({ country: null, area: "" }), "29");
    assert.isNull(numberIn(region("US", "MH")));
    assert.isNull(numberIn(region("IN", "MH"), { ...seller, taxId: "" }));
  });
});

const ratesOf = ({ classes, isAsked, place, tax1 }: Policy) => [
  place,
  [isAsked, tax1.rate],
  ...Array.map(classes, (one) => [one.isAsked, one.tax1.rate]),
];

const sold = (address: Address, isExempt = false) => ({ address, isExempt });

describe("Taxes that a service computes", () => {
  const seattle = {
    ...region("US", "WA"),
    locality: "Seattle",
    district: "",
    postcode: "98104",
    sortingCode: "",
    lines: ["920 5th Ave"],
  };
  const there: Taxed = { ...at("US"), address: seattle };
  const byAddress = { ...rule("Sales tax", 6, "US"), asked: true };
  const served = [CountryCode.make("US")];
  const { policyFor } = taxation([...rules, byAddress], { ...usual, taxInclusive: false }, reverseCharge, served);

  it("are asked for at an exact address, and the rate of the rule is there for when nobody answers", () => {
    assert.deepStrictEqual<unknown>(ratesOf(policyFor(there)), [sold(seattle), [true, 6000]]);
  });

  it("are not known where only the state is", () => {
    assert.deepStrictEqual<unknown>(ratesOf(policyFor(at("US", "WA"))), [null, [true, 6000]]);
  });

  it("are not asked for where another rule counts, for a place or for a class", () => {
    const more = [...rules, byAddress, rule("None in Oregon", 0, "US", "OR")];
    const withOregon = taxation(more, usual, reverseCharge, served);
    assert.deepStrictEqual<unknown>(ratesOf(withOregon.policyFor({ ...there, address: { ...seattle, area: "OR" } })), [
      null,
      [false, 0],
    ]);
    const ofBooks = { ...rule("None on books", 0, "US"), taxClassId: books };
    const withBooks = taxation([...rules, byAddress, ofBooks], usual, reverseCharge, served);
    assert.deepStrictEqual<unknown>(ratesOf(withBooks.policyFor(there)), [sold(seattle), [true, 6000], [false, 0]]);
    assert.isNull(policyFor(at("DE")).place);
  });

  it("are those of the rule if no service is in use that computes them for the country", () => {
    const alone = taxation([...rules, byAddress], usual, reverseCharge, []);
    assert.deepStrictEqual<unknown>(ratesOf(alone.policyFor(there)), [null, [false, 6000]]);
    assert.isFalse(alone.isAsked(there));
  });

  it("are not charged to whoever is exempt, of whom the service is told as well", () => {
    const exempt = policyFor({ ...there, taxExempt: true });
    assert.deepStrictEqual<unknown>(ratesOf(exempt), [sold(seattle, true), [false, 0]]);
  });
});
