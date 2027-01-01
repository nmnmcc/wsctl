/**
 * The files in `files` were compared with the schemas of UBL 2.1 with xmllint, and with the rules of EN 16931 for UBL, both
 * in `test/support/einvoice`. Compare them anew whenever one changes. The rules of France are in `rules.ts`.
 */
import { assert, expect, layer } from "@effect/vitest";
import type { InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, open } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Record, String } from "effect";

import { facture } from "../src/Facture.ts";
import {
  american,
  amount,
  creditNote,
  currency,
  day,
  debitNote,
  free,
  german,
  invoice,
  known,
  line,
  person,
  place,
  settings,
  unknown,
  untaxed,
} from "./documents.ts";
import { brokenIn } from "./rules.ts";

type Document = InvoiceSystem.Document;

const write = (document: Document, before = unknown, others: Partial<typeof settings> = {}) =>
  Effect.flatMap(open(facture, { ...settings, ...others }), ({ opened }) => opened.write(document, before));

const contentOf = (...asked: Parameters<typeof write>) =>
  Effect.map(write(...asked), (written) => written?.content ?? "");

const toEach = (buyer: Partial<Document["buyer"]>): Document => ({
  ...invoice,
  buyer: { ...invoice.buyer, ...buyer },
});

/** For what kind of sale a buyer is written into the file, and where it goes. */
const party = (buyer: Partial<Document["buyer"]>) =>
  Effect.map(contentOf(toEach(buyer)), (content) => [
    /#BAR#([^<]*)/u.exec(content)?.[1],
    /<cac:AccountingCustomerParty>.*?<cbc:EndpointID schemeID="([^<]*)</u.exec(content)?.[1],
  ]);

const inDollars = { currency: currency("USD"), exchange: { rate: 0.8537, on: day("2026-03-03") } };

const examples: Readonly<Record<string, Parameters<typeof write>>> = {
  invoice: [invoice],
  "two-rates-and-discount": [
    {
      ...invoice,
      lines: [
        line(100_00, 20_00, 20, { code: "63.11.12" }),
        line(-10_00, -2_00, 20, { description: "Remise", period: null }),
        line(50_00, 2_75, 5.5, { description: "Livre numérique", code: "4901", period: null }),
      ],
      total: amount(160_75),
      paid: amount(60_75),
      means: "online",
      purchaseOrder: "BC-7",
      reference: "Service informatique",
      note: "Merci de votre confiance",
      buyer: { ...invoice.buyer, receivesAt: "0225:123456789_COMPTA" },
    },
  ],
  "paid-before": [{ ...invoice, paid: invoice.total, means: "card" }],
  "vat-on-debits": [invoice, unknown, { vat: "debits", address: "246813579_FACTURES" }],
  "franchise-without-a-vat-number": [
    free("E", {
      seller: { ...invoice.seller, taxId: "246 813 579" },
      reason: "TVA non applicable, art. 293 B du CGI",
    }),
    unknown,
    { vat: "franchise" },
  ],
  exempt: [free("E", { reason: "Exonération de TVA, art. 261 C du CGI" })],
  "reverse-charge": [free("AE", { reverseCharge: true })],
  "reverse-charge-in-the-union": [free("AE", { reverseCharge: true, buyer: german })],
  "company-outside-the-union": [free("O", { buyer: american })],
  "not-subject-to-vat": [free("O", { reason: "Hors du champ d’application de la TVA" })],
  "zero-rate": [{ ...invoice, lines: [untaxed(20_00, "Z"), line(100_00, 20_00, 20)], total: amount(140_00) }],
  dollars: [{ ...invoice, ...inDollars }],
  yen: [
    {
      ...invoice,
      currency: currency("JPY", 0),
      exchange: { rate: 0.006123, on: day("2026-03-03") },
      lines: [line(15_000, 3_000, 20)],
      total: amount(18_000),
    },
  ],
  "private-person": [{ ...invoice, buyer: person, means: "debit" }],
  "private-person-in-the-union": [
    {
      ...invoice,
      buyer: { ...person, address: { country: german.address.country, area: "" }, receivesAt: "anne@example.org" },
      lines: [line(100_00, 19_00, 19)],
      total: amount(119_00),
    },
  ],
  "credit-note": [creditNote, known],
  "credit-note-in-dollars": [
    { ...creditNote, ...inDollars, exchange: { rate: 0.9, on: day("2026-03-04") } },
    { ...known, taken: [{ document: { ...invoice, ...inDollars }, registered: "flow-1", memory: null }] },
  ],
  "debit-note": [debitNote, known],
  "whatever-people-type": [
    {
      ...invoice,
      buyer: {
        ...invoice.buyer,
        name: `  <b>A\u0000B</b>\u0007 & \u0085\uFFFE\uFDD0\u{1FFFE}\uD800 ${String.repeat(600)("é𝄞")}`,
        address: place("FR", "Nantes\n\n", "44000", String.repeat(600)("rue "), "\u001B", "", "Étage 3"),
      },
      seller: { ...invoice.seller, email: "none", phone: " \t ", registration: "" },
      lines: [
        line(100_00, 20_00, 20, { description: String.repeat(700)("]]>"), code: "\u000B" }),
        line(0, 0, 20, { description: "\u0001" }),
      ],
      account: { id: "not an account", bic: "", name: "" },
      note: `#PMD# ##AAB## #BAR#B2C ${String.repeat(1100)("n")}`,
      purchaseOrder: "\u0001",
    },
  ],
};

layer(database())("The form for the platforms of France", (it) => {
  for (const [name, asked] of Record.toEntries(examples)) {
    it.effect(`is filled in as in ${name}.xml, and keeps to every rule`, () =>
      Effect.gen(function* () {
        const content = yield* contentOf(...asked);
        yield* Effect.promise(() => expect(content).toMatchFileSnapshot(`files/${name}.xml`));
        assert.deepStrictEqual(yield* brokenIn(content), []);
      }),
    );
  }

  it.effect("is compared with rules that find what is wrong", () =>
    Effect.gen(function* () {
      const content = yield* contentOf(invoice);
      const wrong = [
        { was: "F-2026/0042<", is: "F 42<", rule: "BR-FR-01, 02" },
        { was: "<cbc:Note>#PMT#", is: "<cbc:Note>", rule: "BR-FR-05, 06" },
        { was: ">123456789</cbc:EndpointID>", is: ">987654321</cbc:EndpointID>", rule: "BR-FR-21" },
        { was: "<cbc:Percent>20<", is: "<cbc:Percent>19<", rule: "BR-FR-16" },
        {
          was: "120.00</cbc:TaxInclusiveAmount>",
          is: "120.01</cbc:TaxInclusiveAmount>",
          rule: "BR-CO-10, 13, 14, 15, 16",
        },
      ];
      for (const { is, rule, was } of wrong) {
        assert.include(content, was);
        assert.include(yield* brokenIn(String.replaceAll(was, is)(content)), rule);
      }
    }),
  );

  it.effect("has the VAT in euros beside that in another currency, and that of a note by the rate of its invoice", () =>
    Effect.gen(function* () {
      const euros = /<cbc:TaxAmount currencyID="EUR">([^<]*)</u;
      const of = (name: string) =>
        Effect.map(contentOf(...(examples[name] ?? [invoice])), (content) => euros.exec(content)?.[1]);
      assert.strictEqual(yield* of("dollars"), "17.07");
      assert.strictEqual(yield* of("yen"), "18.37");
      assert.strictEqual(yield* of("credit-note-in-dollars"), "6.83");
    }),
  );

  it.effect("is for a company in France whoever has a SIREN there, and goes to its address in the directory", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* party({ taxId: "123 456 789 00012" }), ["B2B", '0225">123456789']);
      assert.deepStrictEqual(yield* party({ taxId: "", receivesAt: " 0225:123456789_123 " }), [
        "B2B",
        '0225">123456789_123',
      ]);
      // Whoever has one does business, also under their own name.
      assert.deepStrictEqual(yield* party({ ...person, taxId: "123456789" }), ["B2B", '0225">123456789']);
      assert.deepStrictEqual(yield* party({ address: place("RE", "Saint-Denis", "97400", "1 rue de Paris") }), [
        "B2B",
        '0225">123456789',
      ]);
      // Mayotte and Saint-Barthélemy are places of export, whatever the country is called.
      for (const address of [
        place("FR", "Mamoudzou", "97600", "1 rue du Commerce"),
        place("GP", "Gustavia", "97133", "1 rue de la France"),
        place("NC", "Nouméa", "98800", "1 rue de l’Alma"),
      ])
        assert.deepStrictEqual(yield* party({ address }), ["B2BINT", 'EM">noreply@example.fr']);
      assert.deepStrictEqual(yield* party({ ...german, isCompany: false }), ["B2BINT", 'EM">noreply@example.fr']);
    }),
  );

  it.effect(
    "tells only of sales between companies in France, unless the platform makes the reports of the others",
    () =>
      Effect.gen(function* () {
        const without = { reported: false };
        assert.isNotNull(yield* write(invoice, unknown, without));
        for (const buyer of [person, german, american]) {
          const sold = free("O", { buyer });
          assert.isNull(yield* write(sold, unknown, without));
          assert.isNotNull(yield* write(sold));
          // What the platform knows is corrected there.
          const note = { ...creditNote, buyer };
          assert.isNull(yield* write(note, unknown, without));
          assert.isNotNull(yield* write(note, known, without));
        }
      }),
  );

  it.effect("says what lacks in words for the staff", () =>
    Effect.gen(function* () {
      const { taxes } = line(1, 1, 20);
      const all = [
        { document: toEach({ taxId: "" }), words: "no SIREN of it is known" },
        { document: toEach({ receivesAt: "987654321" }), words: "the address 987654321" },
        { document: toEach({ receivesAt: "compta@example.org" }), words: "the address compta@example.org" },
        { document: toEach({ receivesAt: "123456789/1" }), words: "the address 123456789/1" },
        { document: { ...invoice, seller: { ...invoice.seller, taxId: "DE136695976" } }, words: "has no SIREN in it" },
        { document: { ...invoice, number: "F 2026 42" }, words: "the number F 2026 42" },
        { document: { ...invoice, number: String.repeat(36)("1") }, words: "at most 35 letters" },
        {
          document: { ...creditNote, corrects: { number: "№ 1", issuedOn: invoice.issuedOn } },
          words: "the number № 1",
        },
        { document: { ...creditNote, corrects: null }, words: "which invoice it corrects" },
        { document: { ...invoice, lines: [line(100_00, 19_00, 19)] }, words: "19 % is none of them" },
        {
          document: { ...invoice, lines: [{ ...line(100_00, 1, 20), taxes: [...taxes, ...taxes] }] },
          words: "has two",
        },
        { document: free("E"), words: "by which law no VAT is charged" },
        { document: free("AE", { buyer: { ...german, taxId: "" } }), words: "their VAT number is not known" },
        {
          document: { ...invoice, lines: [untaxed(1_00, "O"), line(100_00, 20_00, 20)] },
          words: "outside of the scope of VAT",
        },
        { document: { ...invoice, currency: currency("KWD", 3) }, words: "KWD have 3" },
      ];
      for (const { document, words } of all) {
        const { detail, reason } = yield* failureOf(write(document));
        assert.strictEqual(reason, "Refused");
        assert.include(detail, words);
      }
    }),
  );
});
