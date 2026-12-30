import { assert, describe, it } from "@effect/vitest";
import { Array, Option, Result, Schema, Struct } from "effect";

import { ContactInput, NewCustomer, Profile } from "#domain/Accounts";
import * as Problem from "#domain/Problem";
import { confirmed, isWhole, read } from "#domain/TaxId";

import { hanako } from "../support/people.ts";

const parts = (text: string) => Option.getOrNull(Option.map(read(text), Struct.pick(["prefix", "digits", "country"])));

const isConfirmed = (taxId: string) => Option.isSome(confirmed({ taxId, confirmedTaxId: "DE123456789" }));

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
        Option.isSome(read(text)),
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
      Array.filter([...wrong, ...right], (text) => !isWhole(text)),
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
  });

  it("is not confirmed any more as soon as it is another one", () => {
    assert.deepStrictEqual(Array.map(["DE 123 456 789", "DE123456788", ""], isConfirmed), [true, false, false]);
  });
});
