import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Effect, Option, Struct } from "effect";

import { Profile } from "#domain/Accounts";
import type { Address } from "#domain/Address";
import { type Language, OwnLanguage } from "#domain/Language";
import { areaOf, formOf, inOneLine } from "#domain/Places";
import { onlyRegistrant } from "#domain/Registrant";
import { CountryCode } from "#domain/Text";
import * as Accounts from "#server/Accounts";
import { Database } from "#server/database/Database";
import * as Management from "#server/Management";
import { known, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import { companyLines, countries, linesOf, placeOf, readAddress, verifyChange, verifyPlace } from "#server/Places";
import * as Settings from "#server/Settings";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const japan = CountryCode.make("JP");

const tokyo = (area: string): Address => ({
  country: japan,
  area,
  locality: "千代田区",
  district: "",
  postcode: "100-0005",
  sortingCode: "",
  lines: ["丸の内1-1-1"],
});

describe("The area of an address", () => {
  it.effect("is one of those of its country by its code, where it has a list of them, or none", () =>
    Effect.gen(function* () {
      const places = [
        tokyo("13"),
        tokyo(""),
        { ...tokyo("Bayern"), country: CountryCode.make("DE"), postcode: "" },
        null,
        tokyo("JP-13"),
        tokyo("Tokyo"),
        { ...tokyo("ca"), country: CountryCode.make("US"), postcode: "" },
      ];
      assert.deepStrictEqual(yield* Effect.forEach(places, (place) => answerOf(verifyPlace(place))), [
        "done",
        "done",
        "done",
        "done",
        "address_area_unknown",
        "address_area_unknown",
        "address_area_unknown",
      ]);
    }),
  );

  it("is written by its name in the script of its address, unless the post of its country wants its code", () => {
    const latin = { ...tokyo("13"), locality: "Chiyoda-ku", lines: ["1-1-1 Marunouchi"] };
    const oakland = { ...latin, country: CountryCode.make("US"), area: "CA" };
    const areas = Array.map([tokyo("13"), latin, oakland, tokyo("")], (address) =>
      areaOf(address, placeOf(address.country)),
    );
    assert.deepStrictEqual(areas, ["東京都", "Tokyo", "CA", ""]);
  });
});

/** An address with a postcode. */
const at = (country: string, postcode: string) => ({
  ...tokyo(""),
  country: CountryCode.make(country),
  postcode,
});

describe("The postcode", () => {
  it.effect("of an address from another system stays until somebody writes another", () =>
    Effect.gen(function* () {
      const before = { ...(yield* verifyPlace(at("DE", ""))), postcode: "7910" };
      assert.deepStrictEqual(yield* verifyChange({ ...before }, before), before);
      const next = { ...before, locality: "Köln" };
      assert.strictEqual(yield* answerOf(verifyChange(next, before)), "address_postcode_unknown");
    }),
  );

  it.effect("looks like those of its country, if one is written", () =>
    Effect.gen(function* () {
      const places = [
        at("DE", "10115"),
        at("GB", "sw1a 1aa"),
        at("JP", "100-0005"),
        at("DE", ""),
        at("HK", "999077"),
        at("DE", "123"),
        at("DE", "7910"),
        at("JP", "100"),
      ];
      assert.deepStrictEqual(yield* Effect.forEach(places, (place) => answerOf(verifyPlace(place))), [
        ...Array.replicate("done", 5),
        ...Array.replicate("address_postcode_unknown", 3),
      ]);
    }),
  );

  it("has the name that people of a country have for it", () => {
    const names = Array.map(["BR", "US", "IN", "DE"], (code) => placeOf(CountryCode.make(code)).names.postcode);
    assert.deepStrictEqual(names, ["cep", "zip", "pin", "postal"]);
  });
});

describe("The form for an address", () => {
  it("asks for each part once, however often its country writes it", () => {
    for (const country of countries) {
      for (const language of OwnLanguage.literals) {
        const parts = Array.map(formOf(placeOf(country), language).parts, ({ part }) => part);
        assert.deepStrictEqual(parts, Array.dedupe(parts), country);
      }
    }
  });
});

describe("The address of the company", () => {
  it("is in Latin letters for readers of other languages than that of its place, if it was written so", () => {
    const abroad = { ...tokyo("13"), locality: "Chiyoda-ku", lines: ["1-1-1 Marunouchi"] };
    const linesFor = (language: Language, companyAddressAbroad: Address | null) =>
      inOneLine(companyLines({ companyAddress: tokyo("13"), companyAddressAbroad }, language));
    assert.strictEqual(linesFor("ja", abroad), "〒100-0005 東京都千代田区丸の内1-1-1");
    assert.strictEqual(linesFor("de", null), "〒100-0005 東京都千代田区丸の内1-1-1");
    assert.strictEqual(linesFor("de", abroad), "1-1-1 Marunouchi, Chiyoda-ku, Tokyo, 100-0005");
  });

  it("stands apart from the name of its country, in whatever script that is", () => {
    assert.strictEqual(
      inOneLine(["1-1-1 Marunouchi", "Tokyo 100-0005", "日本"]),
      "1-1-1 Marunouchi, Tokyo 100-0005, 日本",
    );
    assert.strictEqual(inOneLine(["〒100-0005", "東京都", "日本"]), "〒100-0005 東京都日本");
  });

  it("has the state of Brazil behind a stroke with room on both sides", () => {
    const paulista = { ...at("BR", "01310-100"), area: "SP", locality: "São Paulo", lines: ["Avenida Paulista 1000"] };
    assert.include(linesOf(paulista), "São Paulo - SP");
  });
});

layer(World.layer, { buildPerTest: true })("An address in an area that its country does not have", (test) => {
  test.effect("is refused where it would be kept or handed on", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      const address = tokyo("JP-13");
      const { customer, domain } = yield* World.holding();
      const profile = Struct.pick(customer, [...Struct.keys(Profile.to.fields), "receiving"]);
      yield* World.addPayMethod(customer.id);
      const method = yield* known(read.query.payMethods.findFirst({ where: { customerId: customer.id } }));
      const answers = [
        yield* answerOf(World.onAccount(customer.id, Accounts.changeProfile({ ...profile, address }))),
        yield* answerOf(Payments.edit(customer.id, method.id, { name: "", expires: null, address })),
        yield* answerOf(
          Management.setContacts(domain, {
            ...onlyRegistrant(World.registrant),
            tech: { ...World.registrant, address },
          }),
        ),
        yield* answerOf(operation(Settings.save({ companyAddress: address }))),
      ];
      assert.deepStrictEqual(answers, Array.replicate("address_area_unknown", answers.length));
    }),
  );
});

/** What is read of an address that others wrote. */
const read = (country: string, text: string) => {
  const found = Option.getOrNull(readAddress(CountryCode.make(country), text));
  return found === null ? null : [found.lines, found.postcode, found.locality, found.area];
};

describe("An address that others wrote", () => {
  it("is taken apart where its postcode stands", () => {
    assert.deepStrictEqual(read("FR", "12 RUE DE LA REPUBLIQUE\n69001 LYON"), [
      ["12 RUE DE LA REPUBLIQUE"],
      "69001",
      "LYON",
      "",
    ]);
    assert.deepStrictEqual(read("AT", "Ring 1\nAT-1010 Wien"), [["Ring 1"], "1010", "Wien", ""]);
    assert.deepStrictEqual(read("LU", "1, RUE DU FORT\nL-1234  LUXEMBOURG"), [
      ["1, RUE DU FORT"],
      "1234",
      "LUXEMBOURG",
      "",
    ]);
    assert.deepStrictEqual(read("NL", "\nSTRAAT 00012\n1234AB AMSTERDAM\n"), [
      ["STRAAT 00012"],
      "1234AB",
      "AMSTERDAM",
      "",
    ]);
    assert.deepStrictEqual(read("IT", "VIA ROMA 1 \n20121 MILANO MI\n"), [["VIA ROMA 1"], "20121", "MILANO", "MI"]);
  });

  it("may be in one line, with the town twice", () => {
    assert.deepStrictEqual(read("HR", "Ulica 1, Zagreb, 10000 Zagreb"), [["Ulica 1"], "10000", "Zagreb", ""]);
    assert.deepStrictEqual(read("PL", "UL. PROSTA 1, 00-001 WARSZAWA"), [["UL. PROSTA 1"], "00-001", "WARSZAWA", ""]);
  });

  it("is none if half of it cannot be read", () => {
    assert.isNull(read("RO", "MUNICIPIUL BUCURESTI, SECTOR 1\nSTR. LUNGA, NR. 1"));
    assert.isNull(read("FR", "69001 LYON"));
    assert.isNull(read("FR", ""));
  });
});
