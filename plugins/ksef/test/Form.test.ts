/**
 * The files in `files` were compared with the schema of the ministry, `schemat_FA(3)_v1-0E.xsd` of
 * https://github.com/CIRFMF/ksef-api, with xmllint. Compare them anew whenever one changes.
 */
import { assert, expect, layer } from "@effect/vitest";
import { Domain, type InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, open } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Record, String } from "effect";

import { ksef } from "../src/Ksef.ts";
import { easterOf } from "../src/WorkingDays.ts";
import {
  amount,
  creditNote,
  day,
  debitNote,
  german,
  invoice,
  known,
  line,
  person,
  place,
  unknown,
  untaxed,
} from "./documents.ts";
import { nip, token } from "./ministry.ts";

type Document = InvoiceSystem.Document;

const settings = { environment: "test", nip, token, persons: true, oss: false };

const write = (document: Document, before = unknown, others: Partial<typeof settings> = {}) =>
  Effect.flatMap(open(ksef, { ...settings, ...others }), ({ opened }) => opened.write(document, before));

const contentOf = (...asked: Parameters<typeof write>) =>
  Effect.map(write(...asked), (written) => written?.content ?? "");

const partOf = (name: string) => (content: string) =>
  new RegExp(`<${name}>.*?</${name}>`, "su").exec(content)?.[0] ?? null;

const euro = { code: Domain.CurrencyCode.make("EUR"), decimals: 2 };
const inEuro = { currency: euro, exchange: { rate: 4.2537, on: day("2026-03-03") } };

const examples: Readonly<Record<string, Parameters<typeof write>>> = {
  invoice: [invoice],
  "two-rates-and-discount": [
    {
      ...invoice,
      lines: [
        line(100_00, 23_00, 23, { code: "63.11.12.0" }),
        line(-10_00, -2_30, 23, { description: "Rabat", period: null }),
        line(50_00, 2_50, 5, { description: "E-book", code: "EBOOK-1", period: null }),
      ],
      total: amount(163_20),
      paid: amount(63_20),
      means: "online",
      purchaseOrder: "PO-7",
      reference: "Dział IT",
      note: "Dziękujemy za zaufanie",
    },
  ],
  "paid-before": [{ ...invoice, paid: invoice.total, means: "card" }],
  euro: [{ ...invoice, ...inEuro }],
  "reverse-charge": [
    {
      ...invoice,
      ...inEuro,
      buyer: german,
      reverseCharge: true,
      lines: [untaxed(100_00, "AE")],
      total: amount(100_00),
    },
  ],
  "reverse-charge-outside-the-union": [
    {
      ...invoice,
      buyer: {
        ...german,
        name: "Example Inc.",
        taxId: "12-3456789",
        address: { ...place("US", "Portland", "97204", "1000 SW Broadway"), area: "OR" },
      },
      reverseCharge: true,
      lines: [untaxed(100_00, "AE")],
      total: amount(100_00),
    },
  ],
  exempt: [
    {
      ...invoice,
      lines: [untaxed(100_00, "E")],
      total: amount(100_00),
      reason: "Zwolnienie na podstawie art. 113 ust. 1 ustawy o VAT",
    },
  ],
  "zero-and-not-taxed": [{ ...invoice, lines: [untaxed(100_00, "Z"), untaxed(20_00, "O")], total: amount(120_00) }],
  "private-person": [{ ...invoice, buyer: person, means: "debit" }],
  "private-person-in-the-union": [
    {
      ...invoice,
      buyer: { ...person, address: { country: Domain.CountryCode.make("DE"), area: "" } },
      lines: [line(100_00, 19_00, 19)],
      total: amount(119_00),
    },
    unknown,
    { oss: true },
  ],
  "credit-note": [creditNote, known],
  "credit-note-for-an-invoice-elsewhere": [creditNote],
  "credit-note-in-euro": [
    { ...creditNote, ...inEuro, exchange: { rate: 5, on: day("2026-03-04") } },
    {
      ...known,
      taken: [{ document: { ...invoice, ...inEuro }, registered: known.taken[0]?.registered ?? null, memory: null }],
    },
  ],
  "debit-note": [debitNote, known],
  "whatever-people-type": [
    {
      ...invoice,
      number: 'FV <1> & "2"',
      buyer: {
        ...invoice.buyer,
        name: `  <b>A\u0000B</b>\u0007 & \u0085\uFFFE\uFDD0\u{1FFFE}\uD800 ${String.repeat(600)("ż𝄞")}`,
        address: place("PL", "Kraków\n\n", "30-001", String.repeat(600)("ul. "), "\u001B"),
      },
      seller: { ...invoice.seller, email: "none", phone: "+48 22 123 45 67 ext. 8", registration: " \t " },
      lines: [line(100_00, 23_00, 23, { description: String.repeat(700)("]]>"), code: "\u000B" })],
      account: { id: "not an account", bic: "?", name: "" },
      note: "\u0001",
    },
  ],
};

/** How the form names a buyer. */
const numberOf = (buyer: Partial<Document["buyer"]>) =>
  Effect.map(
    contentOf({ ...invoice, buyer: { ...invoice.buyer, name: "X", ...buyer } }),
    (content) => /<Podmiot2><DaneIdentyfikacyjne>(.*?)<Nazwa>/u.exec(content)?.[1],
  );
const somewhereIn = (country: string) => place(country, "Town", "1", "Street 1");

/** The last day on which an invoice of a day may be sent. */
const untilOf = (issued: string) =>
  Effect.map(write({ ...invoice, issuedOn: day(issued) }), (written) => written?.until ?? null);

layer(database())("The form of KSeF", (it) => {
  for (const [name, asked] of Record.toEntries(examples)) {
    it.effect(`is filled in as in ${name}.xml`, () =>
      Effect.gen(function* () {
        const content = yield* contentOf(...asked);
        yield* Effect.promise(() => expect(content).toMatchFileSnapshot(`files/${name}.xml`));
      }),
    );
  }

  it.effect("has the sums of the document, and the tax in zloty beside those in another currency", () =>
    Effect.gen(function* () {
      const [several, foreign, corrected] = yield* Effect.all([
        contentOf(...(examples["two-rates-and-discount"] ?? [invoice])),
        contentOf(...(examples["euro"] ?? [invoice])),
        contentOf(...(examples["credit-note-in-euro"] ?? [invoice])),
      ]);
      assert.include(
        several,
        "<P_13_1>90.00</P_13_1><P_14_1>20.70</P_14_1><P_13_3>50.00</P_13_3><P_14_3>2.50</P_14_3><P_15>163.20</P_15>",
      );
      assert.include(
        foreign,
        "<P_13_1>100.00</P_13_1><P_14_1>23.00</P_14_1><P_14_1W>97.84</P_14_1W><P_15>123.00</P_15>",
      );
      // Its rate is that of the invoice, and not the one of its own day.
      assert.include(
        corrected,
        "<P_13_1>-40.00</P_13_1><P_14_1>-9.20</P_14_1><P_14_1W>-39.13</P_14_1W><P_15>-49.20</P_15>",
      );
    }),
  );

  it.effect("names the invoice that a note corrects by its number in KSeF, or says that it was never there", () =>
    Effect.gen(function* () {
      const part = partOf("DaneFaKorygowanej");
      const original =
        "<DataWystFaKorygowanej>2026-03-04</DataWystFaKorygowanej><NrFaKorygowanej>FV/2026/03/42</NrFaKorygowanej>";
      assert.strictEqual(
        part(yield* contentOf(creditNote, known)),
        `<DaneFaKorygowanej>${original}<NrKSeF>1</NrKSeF><NrKSeFFaKorygowanej>1234563218-20260304-0123456789AB-AF</NrKSeFFaKorygowanej></DaneFaKorygowanej>`,
      );
      assert.strictEqual(
        part(yield* contentOf(creditNote)),
        `<DaneFaKorygowanej>${original}<NrKSeFN>1</NrKSeFN></DaneFaKorygowanej>`,
      );
      const byHand = { ...known, taken: [{ document: invoice, registered: "the usual", memory: null }] };
      const { detail, reason } = yield* failureOf(write(creditNote, byHand));
      assert.strictEqual(reason, "Refused");
      assert.include(detail, "FV/2026/03/42 is said to be known as the usual");
    }),
  );

  it.effect("tells the VAT of another member state from that of Poland by whether the seller declares it", () =>
    Effect.gen(function* () {
      const lisbon = { ...person, address: place("PT", "Lisboa", "1100-001", "Rua Augusta 1") };
      const sold = { ...invoice, buyer: lisbon };
      assert.include(yield* contentOf(sold), "<P_12>23</P_12>");
      assert.include(
        yield* contentOf(sold, unknown, { oss: true }),
        "<P_12_XII>23</P_12_XII><Procedura>WSTO_EE</Procedura>",
      );
    }),
  );

  it.effect("tells of private persons only if the seller wants it, or KSeF knows the invoice", () =>
    Effect.gen(function* () {
      const without = { persons: false };
      const sold = { ...invoice, buyer: person };
      assert.isNull(yield* write(sold, unknown, without));
      assert.isNull(yield* write({ ...creditNote, buyer: person }, unknown, without));
      assert.isNotNull(yield* write({ ...creditNote, buyer: person }, known, without));
      // Whoever has a NIP does business, also under their own name.
      assert.include(
        yield* contentOf({ ...invoice, buyer: { ...person, taxId: "111-111-11-11" } }, unknown, without),
        "<NIP>1111111111</NIP><Nazwa>Anna Nowak</Nazwa>",
      );
      // The buyer has another number, which is none for taxes.
      assert.isNull(yield* write({ ...invoice, buyer: { ...person, taxId: "44051401359" } }, unknown, without));
    }),
  );

  it.effect("knows each buyer by the number that is theirs", () =>
    Effect.gen(function* () {
      assert.strictEqual(
        yield* numberOf({ taxId: "EL 123456789", address: somewhereIn("GR") }),
        "<KodUE>EL</KodUE><NrVatUE>123456789</NrVatUE>",
      );
      assert.strictEqual(
        yield* numberOf({ taxId: "123/456/78901", address: somewhereIn("DE") }),
        "<KodKraju>DE</KodKraju><NrID>123/456/78901</NrID>",
      );
      // It begins like a number of Austria, and is none.
      assert.strictEqual(
        yield* numberOf({ taxId: "ATF123456", address: somewhereIn("US") }),
        "<KodKraju>US</KodKraju><NrID>ATF123456</NrID>",
      );
      assert.strictEqual(yield* numberOf({ taxId: "", address: somewhereIn("PL") }), "<BrakID>1</BrakID>");
      const { detail, reason } = yield* failureOf(numberOf({ taxId: "1111111112" }));
      assert.strictEqual(reason, "Refused");
      assert.include(detail, "1111111112 of the buyer is no NIP");
    }),
  );

  it.effect("says what lacks in words for the staff", () =>
    Effect.gen(function* () {
      const all = yield* Effect.forEach(
        [
          { ...invoice, lines: [line(100_00, 19_00, 19)] },
          { ...invoice, lines: [untaxed(100_00, "E")] },
          { ...invoice, seller: { ...invoice.seller, taxId: "PL1111111111" } },
          { ...invoice, currency: { code: Domain.CurrencyCode.make("KWD"), decimals: 3 } },
          {
            ...invoice,
            lines: [{ ...line(100_00, 5_00, 5), taxes: [...line(1, 1, 5).taxes, ...line(1, 1, 8).taxes] }],
          },
        ],
        (document) => failureOf(write(document)),
      );
      assert.deepStrictEqual(new Set(Array.map(all, ({ reason }) => reason)), new Set(["Refused"]));
      const words = Array.join(
        Array.map(all, ({ detail }) => detail),
        "\n",
      );
      for (const part of ["19 %", "by which law", "is not the NIP 1234563218", "KWD have 3", "one tax on each line"])
        assert.include(words, part);
    }),
  );

  it("knows the Easter of each year", () => {
    assert.deepStrictEqual(Array.map([2000, 2025, 2026, 2027, 2038, 2049], easterOf), [
      day("2000-04-23"),
      day("2025-04-20"),
      day("2026-04-05"),
      day("2027-03-28"),
      day("2038-04-25"),
      day("2049-04-18"),
    ]);
  });

  it.effect("may be sent up to the next working day", () =>
    Effect.gen(function* () {
      // A Friday, the one before Easter, the days before Corpus Christi and Christmas Eve, and New Year's Eve.
      const days = ["2026-03-06", "2026-04-03", "2026-06-03", "2026-12-23", "2026-12-31"];
      assert.deepStrictEqual(yield* Effect.forEach(days, untilOf), [
        day("2026-03-09"),
        day("2026-04-07"),
        day("2026-06-05"),
        day("2026-12-28"),
        day("2027-01-04"),
      ]);
    }),
  );
});
