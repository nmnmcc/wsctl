/**
 * The files in `files` were compared with the schemas of UBL 2.1 by OASIS and the rules of EN 16931, which are in
 * `test/support/einvoice` of wsctl, with xmllint and Saxon. Compare them anew whenever one changes.
 */
import { assert, expect, layer } from "@effect/vitest";
import { Domain, type InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, open } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Record, String } from "effect";

import { efactura } from "../src/EFactura.ts";
import {
  abroad,
  amount,
  cif,
  creditNote,
  day,
  debitNote,
  invoice,
  known,
  line,
  person,
  place,
  unknown,
  untaxed,
} from "./documents.ts";
import { broken } from "./rules.ts";

type Document = InvoiceSystem.Document;

const settings = { environment: "test", cif, clientId: "client", clientSecret: "secret", refreshToken: "token" };

const write = (document: Document, before = unknown) =>
  Effect.flatMap(open(efactura, settings), ({ opened }) => opened.write(document, before));

const contentOf = (...asked: Parameters<typeof write>) =>
  Effect.map(write(...asked), (written) => written?.content ?? "");

const partOf = (name: string) => (content: string) =>
  new RegExp(`<${name}>.*?</${name}>`, "su").exec(content)?.[0] ?? null;

/** The amounts of tax with their currencies. */
const taxOf = (content: string) =>
  Array.map(
    Array.fromIterable(String.matchAll(/<cbc:TaxAmount currencyID="(\w+)">([^<]*)</gu)(content)),
    ([, code, tax]) => `${tax} ${code}`,
  );

/** The number by which the law knows the buyer. */
const numberOf = (content: string) =>
  /<cac:AccountingCustomerParty>.*?<cbc:CompanyID>(\d+)<.*?<\/cac:AccountingCustomerParty>/su.exec(content)?.[1];

const euro = { code: Domain.CurrencyCode.make("EUR"), decimals: 2 };
const inEuro = { currency: euro, exchange: { rate: 5.0871, on: day("2026-03-03") } };
const invoiceInEuro = { ...invoice, ...inEuro };
/** With the rate of its own day, though it counts with that of the invoice. */
const creditInEuro: Parameters<typeof write> = [
  { ...creditNote, ...inEuro, exchange: { rate: 5.2, on: day("2026-03-05") } },
  { ...known, taken: [{ document: invoiceInEuro, registered: "5001131297", memory: null }] },
];
const small = { ...invoice.seller, taxId: cif };

/** What strangers type, longer than any rule allows. */
const typed = `<b>„Ț”\u0000\u0007\uFFFE\uD800 ]]> & \t\n${String.repeat(60)("lung 🎉 ")}`;

const examples: Readonly<Record<string, Parameters<typeof write>>> = {
  invoice: [invoice],
  "two-rates-and-discount": [
    {
      ...invoice,
      lines: [
        line(100_00, 21_00, 21, { code: "72415000-2" }),
        line(-10_00, -2_10, 21, { description: "Reducere", period: null }),
        line(50_00, 5_50, 11, { description: "Carte electronică", code: "EBOOK-1", period: null }),
      ],
      total: amount(164_40),
      paid: amount(64_40),
      means: "online",
      purchaseOrder: "PO-7",
      reference: "Departament IT",
      note: "Vă mulțumim",
    },
  ],
  "paid-before": [{ ...invoice, paid: amount(121_00), means: "card" }],
  "private-person": [{ ...invoice, buyer: person }],
  "private-person-with-a-code": [{ ...invoice, buyer: { ...person, taxId: "1960807123458" } }],
  "buyer-in-bucharest-not-registered": [
    {
      ...invoice,
      buyer: {
        ...invoice.buyer,
        taxId: "14399840",
        address: place({ locality: "București", district: "Sector 6", lines: ["Splaiul Independenței 319"] }),
      },
    },
  ],
  "buyer-abroad-registered-here": [{ ...invoice, buyer: abroad("DE", "RO14399840") }],
  "credit-note": [creditNote, known],
  "debit-note": [debitNote, known],
  euro: [invoiceInEuro],
  "credit-note-in-euro": creditInEuro,
  "reverse-charge": [{ ...invoice, lines: [untaxed(100_00, "AE")], total: amount(100_00), reverseCharge: true }],
  exempt: [
    {
      ...invoice,
      lines: [untaxed(100_00, "E"), line(10_00, 2_10, 21)],
      total: amount(112_10),
      reason: "art. 292 alin. (2) din Codul fiscal",
    },
  ],
  "seller-not-registered": [
    { ...invoice, seller: small, lines: [untaxed(100_00, "O")], total: amount(100_00), reason: "art. 310" },
  ],
  "zero-rate": [{ ...invoice, lines: [untaxed(100_00, "Z")], total: amount(100_00) }],
  "whatever-people-type": [
    {
      ...invoice,
      seller: {
        ...invoice.seller,
        registration: String.repeat(4)(typed),
        email: `${String.repeat(100)("a")}@example.ro`,
      },
      buyer: {
        ...invoice.buyer,
        name: typed,
        address: place({
          area: "jud. Timis",
          locality: typed,
          postcode: String.repeat(30)("3"),
          lines: [typed, typed, typed],
        }),
      },
      lines: [line(100_00, 21_00, 21, { description: typed, code: typed })],
      purchaseOrder: typed,
      reference: typed,
      note: String.repeat(20)(typed),
      account: { id: "RO49AAAA1B31007593840000", bic: "AAAAROBU", name: typed },
    },
  ],
};

const home = { area: "Cluj", locality: "Cluj-Napoca", postcode: "400001" };
const at = (address: Document["buyer"]["address"]): Document => ({ ...invoice, buyer: { ...invoice.buyer, address } });

/** What stops a file, with some of the words for it. */
const lacks: ReadonlyArray<readonly [what: string, document: Document, words: RegExp]> = [
  [
    "the number of a company in Romania",
    { ...invoice, buyer: { ...invoice.buyer, taxId: "" } },
    /^The buyer is a company in Romania and has no tax number\./u,
  ],
  [
    "a right number of a company in Romania",
    { ...invoice, buyer: { ...invoice.buyer, taxId: "RO14399841" } },
    /^The tax number RO14399841 of the buyer is no CUI\./u,
  ],
  [
    "the company that is connected",
    { ...invoice, seller: { ...invoice.seller, taxId: "RO14399840" } },
    /^The tax number RO14399840 of the company is not the CIF 12345674/u,
  ],
  ["a street", at(place({ ...home, lines: [" "] })), /street/u],
  ["a town", at(place({ ...home, locality: "" })), /town|city/u],
  ["a county", at(place({ ...home, area: "", postcode: "" })), /county/u],
  ["a sector of Bucharest", at(place({ area: "București", locality: "București" })), /sector/u],
  [
    "the reason why something is exempt",
    { ...invoice, lines: [untaxed(100_00, "E")], total: amount(100_00), reason: "" },
    /exempt/u,
  ],
  [
    "a seller that is not registered, for what is not subject to VAT",
    { ...invoice, lines: [untaxed(100_00, "O")], total: amount(100_00) },
    /not registered/u,
  ],
  [
    "one tax on each line",
    {
      ...invoice,
      lines: [{ ...line(100_00, 21_00, 21), taxes: [...line(1, 21_00, 21).taxes, ...line(1, 0, 1).taxes] }],
    },
    /one tax on each line/u,
  ],
  [
    "a rate of Romania",
    { ...invoice, lines: [line(100_00, 8_88, 8.875)], total: amount(108_88) },
    /a rate of 8\.875 % is none of it/u,
  ],
  [
    "a currency with two decimals",
    { ...invoice, ...inEuro, currency: { code: Domain.CurrencyCode.make("KWD"), decimals: 3 } },
    /two decimals/u,
  ],
];

layer(database(new URL("../drizzle", import.meta.url)))("The file for RO e-Factura", (it) => {
  it.effect.each(Array.map(Record.toEntries(examples), ([name, asked]) => ({ name, asked })))(
    "is right for $name, and keeps every rule of CIUS-RO",
    ({ name, asked }) =>
      Effect.gen(function* () {
        const content = yield* contentOf(...asked);
        yield* Effect.promise(() => expect(content).toMatchFileSnapshot(`files/${name}.xml`));
        assert.deepStrictEqual(broken(content), []);
      }),
  );

  it.effect("would be seen to break the rules", () =>
    Effect.gen(function* () {
      const content = yield* contentOf(invoice);
      const changes: ReadonlyArray<readonly [rule: string, from: string, to: string]> = [
        ["BR-RO-001", "CIUS-RO:1.0.1", "CIUS-RO:1.0.0"],
        ["BR-RO-010", "WS-2026-0042", "WS"],
        ["BR-RO-020", ">380<", ">383<"],
        ["BR-RO-030", "<cbc:DocumentCurrencyCode>RON", "<cbc:DocumentCurrencyCode>EUR"],
        ["BR-RO-081", "Str. Exemplului 5", " "],
        ["BR-RO-082", "Bd. Eroilor 12", " "],
        ["BR-RO-092", "Cluj-Napoca", " "],
        ["BR-RO-100", ">SECTOR3<", ">București<"],
        ["BR-RO-111", ">RO-CJ<", ">RO-XX<"],
        ["BR-RO-L050", "Cluj-Napoca", String.repeat(51)("a")],
        ["BR-RO-L100", "Găzduire web", String.repeat(101)("a")],
        ["BR-RO-DT", "2026-03-04<", "2026-03-04Z<"],
        ["BR-DEC", ">121.00<", ">121.001<"],
      ];
      for (const [rule, from, to] of changes) {
        assert.include(content, from);
        assert.include(broken(String.replaceAll(from, to)(content)), rule);
      }
    }),
  );

  it.effect("has positive amounts in a credit note, and the number of what it corrects", () =>
    Effect.gen(function* () {
      const credit = yield* contentOf(creditNote, known);
      assert.notMatch(credit, />-\d/u);
      const reference = partOf("cac:BillingReference");
      assert.include(reference(credit) ?? "", "<cbc:ID>WS-2026-0042</cbc:ID>");
      const debit = yield* contentOf(debitNote, known);
      assert.strictEqual(reference(debit), reference(credit));
      // Another type is not allowed for it.
      assert.include(debit, "<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>");
    }),
  );

  it.effect("says the tax also in lei for another currency, with the rate of the invoice", () =>
    Effect.gen(function* () {
      const invoiced = yield* contentOf(invoiceInEuro);
      // 21.00 EUR at 5.0871, rounded once.
      assert.include(taxOf(invoiced), "106.83 RON");
      const credited = yield* contentOf(...creditInEuro);
      // 8.40 EUR, at the same rate.
      assert.include(taxOf(credited), "42.73 RON");
      assert.notInclude(yield* contentOf(invoice), "TaxCurrencyCode");
    }),
  );

  it.effect("names a person by the CNP, or by zeros", () =>
    Effect.gen(function* () {
      assert.strictEqual(numberOf(yield* contentOf({ ...invoice, buyer: person })), "0000000000000");
      const coded = { ...person, taxId: "1960807123458" };
      assert.strictEqual(numberOf(yield* contentOf({ ...invoice, buyer: coded })), "1960807123458");
      // One that cannot be a CNP, with a digit that does not check, says as much as none.
      const wrong = { ...person, taxId: "1960807123450" };
      assert.strictEqual(numberOf(yield* contentOf({ ...invoice, buyer: wrong })), "0000000000000");
    }),
  );

  it.effect("is wanted five working days after the day of issue", () =>
    Effect.gen(function* () {
      const written = yield* write(invoice);
      assert.strictEqual(written?.until, day("2026-03-11"));
      assert.isNull(written?.mark ?? null);
    }),
  );

  it.effect.each(Array.map(lacks, ([what, document, words]) => ({ what, document, words })))(
    "is not written without $what, and staff are told what to do",
    ({ document, words }) =>
      Effect.gen(function* () {
        const { detail, reason } = yield* failureOf(write(document));
        assert.strictEqual(reason, "Refused");
        assert.match(detail, words);
      }),
  );
});
