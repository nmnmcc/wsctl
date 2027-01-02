/** Which tax number a document names, and when it says that the tax goes to its country by way of the one-stop shop. */
import { assert, describe, it } from "@effect/vitest";
import { Schema } from "effect";

import { isThroughShop, taxNumberFor, TaxNumbers } from "#domain/TaxNumbers";
import { CountryCode } from "#domain/Text";

const code = (country: string) => CountryCode.make(country);
const place = { area: "", locality: "", district: "", postcode: "", sortingCode: "", lines: [] };
const number = (country: string, taxId: string) => ({ country: code(country), number: taxId });

const german = {
  companyAddress: { ...place, country: code("DE") },
  companyTaxId: "DE136695976",
  taxNumbers: [number("FR", "FR40303265045"), number("CH", "CHE-123.456.788 MWST")],
};
const swiss = {
  companyAddress: { ...place, country: code("CH") },
  companyTaxId: "CHE-123.456.788 MWST",
  taxNumbers: [number("EU", "EU372000041"), number("FR", "FR40303265045")],
};

describe("The tax number on a document", () => {
  it("is that of the country whose tax is charged, if the company is registered there", () => {
    assert.strictEqual(taxNumberFor(german, code("FR")), "FR40303265045");
    assert.strictEqual(taxNumberFor(german, code("CH")), "CHE-123.456.788 MWST");
    assert.strictEqual(taxNumberFor(german, code("DE")), "DE136695976");
    assert.strictEqual(taxNumberFor(german, null), "DE136695976");
    assert.strictEqual(taxNumberFor(german, code("ES")), "DE136695976");
  });

  it("is that of the one-stop shop for a company from outside the European Union", () => {
    assert.strictEqual(taxNumberFor(swiss, code("ES")), "EU372000041");
    assert.strictEqual(taxNumberFor(swiss, code("FR")), "FR40303265045");
    assert.strictEqual(taxNumberFor(swiss, code("NO")), "CHE-123.456.788 MWST");
  });

  it("is kept once for each country", () => {
    const isValid = Schema.is(TaxNumbers);
    assert.isTrue(isValid(german.taxNumbers));
    assert.isFalse(isValid([...german.taxNumbers, number("FR", "FR40303265045")]));
    assert.isFalse(isValid([number("FR", "FR12")]));
    assert.isFalse(isValid([number("FR", "")]));
  });
});

const shop = (country: string, taxId: string, taxedIn: string | null) =>
  isThroughShop({ country: code(country), taxId }, taxedIn === null ? null : code(taxedIn));

describe("The one-stop shop", () => {
  it("takes the tax of other member states in which the company has no number", () => {
    assert.isTrue(shop("DE", "DE136695976", "ES"));
    assert.isTrue(shop("CH", "EU372000041", "ES"));
    assert.isTrue(shop("DE", "DE136695976", "GR"));
  });

  it("takes no other", () => {
    assert.isFalse(shop("DE", "DE136695976", "DE"));
    assert.isFalse(shop("DE", "FR40303265045", "FR"));
    assert.isFalse(shop("DE", "EL123456789", "GR"));
    assert.isFalse(shop("DE", "DE136695976", "CH"));
    assert.isFalse(shop("DE", "DE136695976", null));
    assert.isFalse(shop("CH", "CHE-123.456.788 MWST", "ES"));
  });
});
