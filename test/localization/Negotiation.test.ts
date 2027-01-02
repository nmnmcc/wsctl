import { assert, describe, it } from "@effect/vitest";

import { CountryCode } from "#domain/Text";
import { languageIn } from "#localization/Negotiation";

describe("The language of a country", () => {
  const offered = ["en", "de", "fr", "pt-BR", "ja", "zh-Hans", "zh-Hant"] as const;
  const inCountry = (code: string) => languageIn(CountryCode.make(code), "en", offered);

  it("is what most people there read, if it is offered", () => {
    assert.strictEqual(inCountry("DE"), "de");
    assert.strictEqual(inCountry("AT"), "de");
    assert.strictEqual(inCountry("BR"), "pt-BR");
    assert.strictEqual(inCountry("JP"), "ja");
  });

  it("is told apart by how it is written", () => {
    assert.strictEqual(inCountry("CN"), "zh-Hans");
    assert.strictEqual(inCountry("TW"), "zh-Hant");
  });

  it("is the usual one of the operator where none is offered that is read there", () => {
    assert.strictEqual(inCountry("PL"), "en");
    assert.strictEqual(languageIn(CountryCode.make("PL"), "fr", offered), "fr");
  });
});
