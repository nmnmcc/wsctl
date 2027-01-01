/** What the browser keeps of an order that somebody new has begun, and what the store makes of it. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Record, String, Struct } from "effect";

import { blankAddress } from "#components/Address";
import { at, type Cell, withTexts } from "#components/Form";
import type { Known } from "#components/Unsent";
import { beginningOf, type OpeningWritten, writtenIn } from "#customer/pages/entrance/Opening";
import { keptFor, type OrderWay } from "#customer/pages/store/Ordering";
import { orderKept, strangerKnown } from "#customer/pages/store/Priced";
import type { CustomerVisit } from "#domain/Site";
import { CountryCode } from "#domain/Text";

import { reader } from "../support/reader.ts";

const visitFrom = (country: string | null): CustomerVisit => ({
  ...Struct.pick(reader, ["openedAt", "site"]),
  catalog: null,
  reading: { ...reader.reading, country: country === null ? null : CountryCode.make(country) },
  frame: { menu: [], header: null, footer: null, links: [], accounts: [], termsUrl: null, privacyUrl: null },
  words: {},
  person: null,
  session: null,
  others: { scripts: [] },
  closedIssues: [],
  closed: null,
  closingSoon: null,
});

interface Whole {
  readonly account: OpeningWritten;
}
const cellsOf = (whole: Cell<Whole, Whole>) => writtenIn(at(whole, "account"));
const textsOf = (account: OpeningWritten) =>
  Record.fromIterableWith(cellsOf({ path: "", value: { account }, set: (value) => value }), ({ path, value }) => [
    path,
    value,
  ]);
const keptWith = (texts: Readonly<Record<string, string>>): Known => ({
  owner: "stranger",
  forms: { "stranger /checkout": texts },
});

const company: OpeningWritten = {
  ...beginningOf(visitFrom("FR"), "Camille Moreau"),
  company: "Moulin SARL",
  taxId: "FR40303265045",
  phone: "+33 4 72 00 00 00",
  marketing: "all",
  address: {
    ...blankAddress(CountryCode.make("FR")),
    lines: ["12 rue de la République", "Bâtiment B"],
    postcode: "69002",
  },
};

describe("Whoever has begun an order", () => {
  it("finds all of it again, whichever comes back first", () => {
    const blank = { account: { ...beginningOf(visitFrom("FR"), ""), address: blankAddress(null) } };
    const texts = textsOf(company);
    assert.deepStrictEqual(withTexts(cellsOf, blank, texts).account, company);
    const backwards = Record.fromEntries(Array.reverse(Record.toEntries(texts)));
    assert.deepStrictEqual(withTexts(cellsOf, blank, backwards).account, company);
  });

  it("is asked for no address again where none is needed, and is given none", () => {
    const { account } = withTexts(cellsOf, { account: beginningOf(visitFrom("FR"), "") }, textsOf(company));
    assert.deepStrictEqual(account.address, { country: "FR", area: "" });
  });
});

describe("The cart of somebody new", () => {
  it("costs what the checkout says, by all that decides about the taxes there", () => {
    const kept = keptWith(textsOf(company));
    const known = { country: "FR", area: "", taxId: "FR40303265045" };
    assert.deepStrictEqual<unknown>(strangerKnown(visitFrom("FR"), kept), known);
    assert.deepStrictEqual<unknown>(strangerKnown(visitFrom("FR")), { country: "FR", area: "", taxId: "" });
    assert.strictEqual(strangerKnown(visitFrom(null)), null);
  });

  it("is for the country that was given last, and the address of another one is forgotten", () => {
    const kept = keptWith({ ...textsOf(company), "account.address.area": "ARA" });
    assert.deepStrictEqual<unknown>(strangerKnown(visitFrom("JP"), kept), {
      country: "JP",
      area: "",
      taxId: "FR40303265045",
    });
    const texts = orderKept(visitFrom("JP"), kept)?.texts ?? {};
    assert.strictEqual(texts["account.name"], "Camille Moreau");
    assert.isFalse(Array.some(Record.keys(texts), (path) => String.startsWith("account.address.")(path)));
  });
});

it("pays in the way that was chosen only as long as that is offered", () => {
  const card: OrderWay = {
    value: "stripe",
    label: "Card",
    gateway: "stripe",
    payMethodId: null,
    keeps: "nothing",
    about: [],
    fields: null,
  };
  const kept = { name: "stranger /checkout", texts: { "order.way": "stripe", "order.notes": "After ten" } };
  assert.deepStrictEqual(keptFor(kept, [card]), kept);
  assert.deepStrictEqual(keptFor(kept, []), { ...kept, texts: { "order.notes": "After ten" } });
});
