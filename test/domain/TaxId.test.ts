import { assert, describe, it } from "@effect/vitest";
import { Array, Option, Result, Schema, Struct } from "effect";

import { ContactInput, NewCustomer, Profile } from "#domain/Accounts";
import * as Problem from "#domain/Problem";
import { confirmed, isWhole, read } from "#domain/TaxId";

import { hanako } from "../support/people.ts";

const parts = (text: string) =>
  Option.getOrNull(Option.map(read(text, null), Struct.pick(["prefix", "digits", "country"])));

const textOf = (entered: string, home: string | null) =>
  Option.getOrNull(Option.map(read(entered, home), Struct.get("text")));

const isConfirmed = (taxId: string) =>
  Option.isSome(confirmed({ address: null, taxId, confirmedTaxId: "DE123456789" }));

/** What is wrong with the number of somebody in a country, by what is asked of them. */
const problemWith = <A, Written>(record: Schema.Codec<A, Written>, written: Written) =>
  Result.match(Schema.decodeResult(record, { errors: "all", reportInput: true })(written), {
    onFailure: ({ issue }) => Problem.ofIssue(issue).get("taxId") ?? null,
    onSuccess: () => null,
  });

/** What is wrong with a number for a customer, for one whom staff add, and for whoever invoices are written to. */
const problemsIn = (country: string, taxId: string) => {
  const person = { ...hanako, phone: null, taxId, address: { ...hanako.address, country, area: "" } };
  return Array.dedupe([
    problemWith(Profile, person),
    problemWith(NewCustomer, person),
    problemWith(ContactInput, { ...person, rights: null, copies: [] }),
  ]);
};

describe("A tax number", () => {
  it("is read however it is written, and tells where it belongs", () => {
    assert.deepStrictEqual<unknown>(
      Array.map(["de 123.456-789", "EL123456789", "GB 999 9999 73", "xi123456789"], parts),
      [
        { prefix: "DE", digits: "123456789", country: "DE" },
        { prefix: "EL", digits: "123456789", country: "GR" },
        { prefix: "GB", digits: "999999973", country: "GB" },
        { prefix: "XI", digits: "123456789", country: "GB" },
      ],
    );
  });

  it("that no authority can be asked about is none of them", () => {
    assert.deepStrictEqual(
      Array.filter(["", "123456789", "12.345.678/0001-90", "US12-3456789", "DE", "DE1234567890123"], (text) =>
        Option.isSome(read(text, null)),
      ),
      [],
    );
  });

  it("is refused where it is known to be cut off, and nowhere else", () => {
    const wrong = ["DE12", "DE1234567890", "ATU1234567", "FR123456789", "EL12345678"];
    const right = [
      "",
      "DE 123.456.789",
      "ATU12345678",
      "FRXX123456789",
      "IE1234567FA",
      "NL123456789B01",
      "ESX1234567R",
      "XI123456789",
      "12/345/67890",
      "T1234567890123",
      "12.345.678/0001-90",
    ];
    assert.deepStrictEqual(
      Array.filter([...wrong, ...right], (text) => !isWhole(text, null)),
      wrong,
    );
  });

  it("of a customer is one of their country, if companies there have such numbers", () => {
    const misshapen: Problem.Problem = { _tag: "Misshapen", shape: "vat_number" };
    assert.deepStrictEqual(problemsIn("FR", "FR123"), [misshapen]);
    assert.deepStrictEqual(problemsIn("DE", "FR12"), [misshapen]);
    assert.deepStrictEqual(problemsIn("FR", "FR 40 303 265 045"), [null]);
    assert.deepStrictEqual(problemsIn("FR", "303 265 045 00015"), [null]);
    // The number of a company in India may begin with any letters.
    assert.deepStrictEqual(problemsIn("IN", "ESCPA1234F"), [null]);
    assert.deepStrictEqual(problemsIn("AU", "51 824 753 557"), [misshapen]);
    assert.deepStrictEqual(problemsIn("AU", "51 824 753 556"), [null]);
    assert.deepStrictEqual(problemsIn("AU", ""), [null]);
  });

  it("outside of Europe is read as people write it at home, and says by itself from where it is", () => {
    const numbers: ReadonlyArray<readonly [home: string, written: string, text: string]> = [
      ["CH", "CHE-123.456.788 MWST", "CHE123456788"],
      ["CH", "CHE-123.456.788", "CHE123456788"],
      ["NO", "123 456 785", "NO123456785MVA"],
      ["NO", "NO 123 456 785 MVA", "NO123456785MVA"],
      ["AU", "51 824 753 556", "AU51824753556"],
      ["AU", "ABN 51 824 753 556", "AU51824753556"],
      ["NZ", "49-091-850", "NZ49091850"],
      ["NZ", "35-901-981", "NZ35901981"],
      // The first weights leave 10 for it, so the second ones count.
      ["NZ", "49-098-576", "NZ49098576"],
      ["NZ", "136-410-132", "NZ136410132"],
      ["IN", "27AAPFU0939F1ZV", "IN27AAPFU0939F1ZV"],
      ["BR", "111.444.777-35", "BR11144477735"],
      ["BR", "11.222.333/0001-81", "BR11222333000181"],
      ["BR", "12.ABC.345/01DE-35", "BR12ABC34501DE35"],
    ];
    for (const [home, written, text] of numbers) {
      assert.strictEqual(textOf(written, home), text);
      assert.strictEqual(textOf(text, null), text);
      assert.strictEqual(textOf(text, home), text);
    }
  });

  it("outside of Europe is refused at home if a digit is wrong, and if it is none of the country", () => {
    const wrong: ReadonlyArray<readonly [home: string, written: string]> = [
      ["CH", "CHE-123.456.789"],
      ["CH", "123.456.788"],
      ["NO", "123 456 786 MVA"],
      ["AU", "51 824 753 55"],
      ["AU", "123 456 782"],
      ["NZ", "136-410-133"],
      ["NZ", "9-125-568"],
      ["IN", "27AAPFU0939F1ZW"],
      ["BR", "111.444.777-36"],
      ["BR", "111.111.111-11"],
      ["BR", "11.222.333/0001-82"],
    ];
    assert.deepStrictEqual(
      Array.filter(wrong, ([home, written]) => isWhole(written, home)),
      [],
    );
    // A company there can be registered in Europe as well, and have another number that says nothing of this tax.
    assert.isTrue(isWhole("DE 123 456 789", "CH"));
    assert.isTrue(isWhole("94 29000 10607 8", "NZ"));
  });

  it("is not confirmed any more as soon as it is another one", () => {
    assert.deepStrictEqual(Array.map(["DE 123 456 789", "DE123456788", ""], isConfirmed), [true, false, false]);
  });
});
