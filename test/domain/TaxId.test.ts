import { assert, describe, it } from "@effect/vitest";
import { Array, Option, Struct } from "effect";

import { confirmed, isWhole, read } from "#domain/TaxId";

const parts = (text: string) => Option.getOrNull(Option.map(read(text), Struct.pick(["prefix", "digits", "country"])));

const isConfirmed = (taxId: string) => Option.isSome(confirmed({ taxId, confirmedTaxId: "DE123456789" }));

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

  it("is not confirmed any more as soon as it is another one", () => {
    assert.deepStrictEqual(Array.map(["DE 123 456 789", "DE123456788", ""], isConfirmed), [true, false, false]);
  });
});
