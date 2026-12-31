/**
 * The files in `files` were compared with a schema that was written from what NIC says of each field of the form, as the
 * published one could not be had. Compare them anew whenever one changes.
 */
import { assert, expect, layer } from "@effect/vitest";
import { Domain, type InvoiceSystem } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, first } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Record, Schema, String } from "effect";

import { financialYearOf } from "../src/Form.ts";
import {
  after,
  between,
  day,
  elsewhere,
  german,
  having,
  invoice,
  line,
  note,
  person,
  place,
  within,
} from "./documents.ts";
import { portal, type settings } from "./portal.ts";

type Document = InvoiceSystem.Document;

const write = (document: Document, before = first, others: Partial<typeof settings> = {}) =>
  Effect.flatMap(portal({}, others), ({ system }) => system.write(document, before));

const Written = Schema.Struct({
  TranDtls: Schema.Struct({ SupTyp: Schema.String }),
  BuyerDtls: Schema.Struct({ Gstin: Schema.String, LglNm: Schema.String, Addr1: Schema.String, Pos: Schema.String }),
  ItemList: Schema.Array(
    Schema.Struct({
      PrdDesc: Schema.String,
      Discount: Schema.Finite,
      AssAmt: Schema.Finite,
      GstRt: Schema.Finite,
      CgstAmt: Schema.Finite,
      SgstAmt: Schema.Finite,
      IgstAmt: Schema.Finite,
      TotItemVal: Schema.Finite,
    }),
  ),
  ValDtls: Schema.Struct({
    AssVal: Schema.Finite,
    CgstVal: Schema.Finite,
    SgstVal: Schema.Finite,
    IgstVal: Schema.Finite,
    Discount: Schema.Finite,
    RndOffAmt: Schema.Finite,
    TotInvVal: Schema.Finite,
    TotInvValFc: Schema.optionalKey(Schema.Finite),
  }),
  RefDtls: Schema.optionalKey(
    Schema.Struct({ PrecDocDtls: Schema.Array(Schema.Struct({ InvNo: Schema.String, InvDt: Schema.String })) }),
  ),
});
const formOf = Effect.fnUntraced(function* (...asked: Parameters<typeof write>) {
  const { content } = yield* Effect.orDie(Effect.fromNullishOr(yield* write(...asked)));
  return yield* Effect.orDie(Schema.decodeEffect(Schema.fromJsonString(Written))(content));
});

const dollar = { code: Domain.CurrencyCode.make("USD"), decimals: 2 };
const inDollars = { currency: dollar, exchange: { rate: 91.3254, on: day("2026-03-03") } };

const reduced = having([
  within(1000_00, [90_00, 90_00]),
  within(200_00, [5_00, 5_00], 5, { description: "Printed manual", code: "4901 10 20" }),
  within(500_00, [45_00, 45_00], 18, { description: "Backup" }),
  within(-150_00, [-13_50, -13_50], 18, { description: "Discount" }),
]);

const examples: Readonly<Record<string, Parameters<typeof write>>> = {
  invoice: [invoice],
  "between-two-states": [{ ...invoice, buyer: elsewhere, ...having([between(1000_00, 180_00)]) }],
  "two-rates-and-discount": [{ ...invoice, ...reduced }],
  "partly-exempt": [{ ...invoice, ...having([within(1000_00, [90_00, 90_00]), line(50_00, { category: "E" })]) }],
  "zone-without-tax": [{ ...invoice, buyer: elsewhere, ...having([line(1000_00, { category: "Z" })]) }],
  "export-with-tax": [{ ...invoice, buyer: german, ...having([between(1000_00, 180_00)]) }],
  "export-in-dollars": [
    { ...invoice, ...inDollars, buyer: german, reverseCharge: true, ...having([line(99_99, { category: "AE" })]) },
  ],
  "credit-note": [note("credit_note", "CN/7", [within(250_00, [22_50, 22_50])]), after(invoice)],
  "debit-note": [note("debit_note", "DN/3", [within(80_00, [7_20, 7_20])]), after(invoice)],
  "whatever-people-type": [
    {
      ...invoice,
      number: "inv/2026/43",
      buyer: {
        ...invoice.buyer,
        taxId: " 29 aagcb 7383 j1z4 ",
        name: `  "A\u0000B"\u0007 \\ \u0085\uFFFE\uFDD0\u{1FFFE}\uD800 ${String.repeat(100)("ಅ𝄞")}`,
        address: { ...place("IN", "\u000B", "570001", String.repeat(100)("ರಸ್ತೆ "), "\u001B", "x"), area: "KA" },
      },
      lines: [within(1000_00, [90_00, 90_00], 18, { description: String.repeat(200)('"\\ ') })],
    },
  ],
};

/** The form, with a line for each field. */
const Json = Schema.fromJsonString(Schema.Json, { space: 2 });

/** What the portals call a sale, or nothing if they are not told of it. */
const kindOf = (document: Document, before = first) =>
  Effect.map(write(document, before), (written) => /"SupTyp":"(\w+)"/u.exec(written?.content ?? "")?.[1] ?? null);

layer(database())("The form of the portals", (it) => {
  for (const [name, asked] of Record.toEntries(examples)) {
    it.effect(`is filled in as in ${name}.json`, () =>
      Effect.gen(function* () {
        const written = yield* Effect.orDie(Effect.fromNullishOr(yield* write(...asked)));
        const readable = yield* Effect.orDie(
          Effect.flatMap(Schema.decodeEffect(Json)(written.content), Schema.encodeEffect(Json)),
        );
        yield* Effect.promise(() => expect(`${readable}\n`).toMatchFileSnapshot(`files/${name}.json`));
      }),
    );
  }

  it.effect("has the sums of the document, whatever is taken off", () =>
    Effect.gen(function* () {
      const { ItemList, ValDtls } = yield* formOf({ ...invoice, ...reduced });
      // The discount is taken off what is taxed alike, and in proportion.
      assert.deepStrictEqual(
        Array.map(ItemList, ({ AssAmt, CgstAmt, Discount, GstRt, SgstAmt }) => [
          Discount,
          AssAmt,
          GstRt,
          CgstAmt,
          SgstAmt,
        ]),
        [
          [100, 900, 18, 81, 81],
          [0, 200, 5, 5, 5],
          [50, 450, 18, 40.5, 40.5],
        ],
      );
      assert.deepStrictEqual([ValDtls.AssVal, ValDtls.CgstVal, ValDtls.TotInvVal], [1550, 126.5, reduced.total / 100]);

      // More is taken off than there is of the kind, so that the rest comes off the whole.
      const lines = [
        within(1000_00, [90_00, 90_00]),
        line(100_00, { category: "E" }),
        line(-130_00, { category: "E" }),
      ];
      const over = yield* formOf({ ...invoice, ...having(lines) });
      assert.deepStrictEqual([over.ValDtls.AssVal, over.ValDtls.Discount, over.ValDtls.TotInvVal], [1000, 30, 1150]);
    }),
  );

  it.effect("has both halves of the tax alike, and says what was rounded", () =>
    Effect.gen(function* () {
      const uneven = yield* formOf({
        ...invoice,
        ...having([within(100_00, [9_01, 9_00]), within(50_00, [4_50, 4_50])]),
      });
      assert.deepStrictEqual(
        Array.map(uneven.ItemList, ({ CgstAmt, SgstAmt }) => [CgstAmt, SgstAmt]),
        [
          [9, 9],
          [4.5, 4.5],
        ],
      );
      assert.deepStrictEqual([uneven.ValDtls.RndOffAmt, uneven.ValDtls.TotInvVal], [0.01, 177.01]);
    }),
  );

  it.effect("is in rupees, and a note is worth what its invoice was", () =>
    Effect.gen(function* () {
      const sold = { ...invoice, ...inDollars, buyer: german, ...having([between(10_00, 1_80)]) };
      const { ValDtls } = yield* formOf(sold);
      assert.deepStrictEqual(
        [ValDtls.AssVal, ValDtls.IgstVal, ValDtls.TotInvVal, ValDtls.TotInvValFc],
        [913.25, 164.39, 1077.64, 11.8],
      );
      const credit = {
        ...note("credit_note", "CN/8", sold.lines),
        currency: dollar,
        exchange: { rate: 95, on: day("2026-03-19") },
        buyer: german,
      };
      assert.strictEqual((yield* formOf(credit, after(sold))).ValDtls.TotInvVal, 1077.64);
      assert.strictEqual((yield* formOf(credit)).ValDtls.TotInvVal, 1121);
      // A currency without decimals, and one with three.
      const yen = { code: Domain.CurrencyCode.make("JPY"), decimals: 0 };
      const dinar = { code: Domain.CurrencyCode.make("KWD"), decimals: 3 };
      const inYen = yield* formOf({ ...sold, currency: yen, exchange: { rate: 0.5853, on: day("2026-03-03") } });
      assert.deepStrictEqual([inYen.ValDtls.TotInvVal, inYen.ValDtls.TotInvValFc], [690.65, 1180]);
      const inDinar = yield* formOf({ ...sold, currency: dinar, exchange: { rate: 297.5, on: day("2026-03-03") } });
      assert.deepStrictEqual([inDinar.ValDtls.TotInvVal, inDinar.ValDtls.TotInvValFc], [351.05, 1.18]);
    }),
  );

  it.effect("is wanted for businesses that are registered, for zones and for exports, and for nobody else", () =>
    Effect.gen(function* () {
      const unregistered = { ...invoice.buyer, taxId: "AAGCB7383J" };
      const exempt = having([line(1000_00, { category: "E" })]);
      const free = having([line(1000_00, { category: "Z" })]);
      const abroad = { ...person, address: german.address };
      assert.deepStrictEqual(
        yield* Effect.forEach(
          [
            invoice,
            { ...invoice, buyer: person },
            { ...invoice, buyer: unregistered },
            { ...invoice, ...exempt },
            { ...invoice, buyer: elsewhere, ...free },
            { ...invoice, buyer: abroad, ...having([between(1000_00, 180_00)]) },
            { ...invoice, buyer: abroad, ...free },
            { ...invoice, buyer: abroad, ...having([line(1000_00, { category: "O" })]) },
          ],
          (document) => kindOf(document),
        ),
        ["B2B", null, null, null, "SEZWOP", "EXPWP", "EXPWOP", "EXPWOP"],
      );
      // What costs nothing needs no code, and an invoice of nothing no number.
      const gift = line(0, { description: "Domain", code: "" });
      assert.isNull(yield* kindOf({ ...invoice, ...having([gift]) }));
      assert.lengthOf((yield* formOf({ ...invoice, ...having([gift, ...invoice.lines]) })).ItemList, 1);
      // A note goes where its invoice went, also if it takes back only what is exempt.
      const mixed = { ...invoice, ...having([within(1000_00, [90_00, 90_00]), line(50_00, { category: "E" })]) };
      const back = note("credit_note", "CN/9", [line(50_00, { category: "E" })]);
      assert.isNull(yield* kindOf(back));
      assert.strictEqual(yield* kindOf(back, after(mixed)), "B2B");
    }),
  );

  it.effect("names the invoice that a note corrects, if its number is one for the portals", () =>
    Effect.gen(function* () {
      const credit = note("credit_note", "CN/7", [within(250_00, [22_50, 22_50])]);
      assert.deepStrictEqual((yield* formOf(credit)).RefDtls, {
        PrecDocDtls: [{ InvNo: "INV/2026/42", InvDt: "04/03/2026" }],
      });
      for (const number of ["000042", "7"]) {
        const old = { ...credit, corrects: { number, issuedOn: day("2025-01-02") } };
        assert.isUndefined((yield* formOf(old)).RefDtls);
      }
    }),
  );

  it.effect("says what lacks in words for the staff", () =>
    Effect.gen(function* () {
      const cases: ReadonlyArray<readonly [Document, string]> = [
        [{ ...invoice, number: "0042" }, "The number 0042 is none"],
        [{ ...invoice, number: "INV/2026/00000042" }, "Settings → Document numbers"],
        [
          { ...invoice, buyer: { ...invoice.buyer, taxId: "29AAGCB7383J1Z" } },
          "29AAGCB7383J1Z of the customer is no GSTIN",
        ],
        [{ ...invoice, seller: { ...invoice.seller, taxId: "27AAPFU0939F1ZV" } }, "is not the GSTIN 29AABCU9603R1ZJ"],
        [{ ...invoice, ...having([within(1_00, [9, 9], 18, { code: "" })]) }, "“Web hosting” has no HSN/SAC"],
        [{ ...invoice, ...having([within(1_00, [9, 9], 18, { code: "63.11" })]) }, ""],
        [{ ...invoice, ...having([within(1_00, [9, 9], 18, { code: "HOST-1" })]) }, "has the HSN/SAC HOST-1"],
        [{ ...invoice, buyer: elsewhere }, "is of another state than that of the company, and the document has CGST"],
        [{ ...invoice, ...having([between(1000_00, 180_00)]) }, "is of the same state as that of the company"],
        [{ ...invoice, buyer: german }, "taxed with IGST or not at all"],
        [
          {
            ...invoice,
            buyer: { ...german, address: { country: german.address.country, area: "" } },
            ...having([between(1_00, 18)]),
          },
          "Only the country",
        ],
        [{ ...invoice, buyer: { ...invoice.buyer, address: { ...elsewhere.address, postcode: "" } } }, "no PIN code"],
        [
          { ...invoice, lines: Array.map(invoice.lines, (one) => ({ ...one, taxes: Array.take(one.taxes, 1) })) },
          "and not 9 % and 0 %",
        ],
        [
          {
            ...invoice,
            lines: Array.map(between(1_00, 18).taxes, (tax) => line(1_00, { taxes: [{ ...tax, name: "VAT" }] })),
          },
          "not the tax “VAT”",
        ],
        [{ ...invoice, reverseCharge: true, ...having([line(1_00, { category: "AE" })]) }, "owes the tax"],
      ];
      for (const [document, words] of cases) {
        if (words === "") {
          assert.isNotNull(yield* write(document));
        } else {
          const { detail, reason } = yield* failureOf(write(document));
          assert.strictEqual(reason, "Refused");
          assert.include(detail, words);
        }
      }
      // An invoice can be taken back. What a note says of it cannot be mended so.
      const { detail } = yield* failureOf(write({ ...note("credit_note", "-1", invoice.lines) }));
      assert.notInclude(detail, "Take the invoice back");
    }),
  );

  it.effect("knows the number of a document as NIC makes it", () =>
    Effect.gen(function* () {
      // Two that NIC has published, one with an answer of the portal and one with how a code is checked.
      const examplesOfNic = [
        ["CTDN23456", "2020-08-05", "afdcc32a0eaa3a054cffcd251884d3e3f4f726b75c8943e7d35fbabc82f05d8a"],
        ["QWE1-454565", "2020-09-05", "301a722ec1dd15c9b45c4dfeb56b959b723a7f2557f4933df9ad6e0aa34c2e08"],
      ] as const;
      const gstin = "37BZNPM9430M1KL";
      for (const [number, issuedOn, irn] of examplesOfNic) {
        const written = yield* write(
          {
            ...invoice,
            number,
            issuedOn: day(issuedOn),
            seller: { ...invoice.seller, taxId: gstin },
            ...having([between(1000_00, 180_00)]),
          },
          first,
          { gstin },
        );
        assert.deepStrictEqual(written?.memory, { irn });
      }
      assert.deepStrictEqual(
        Array.map(["2026-03-31", "2026-04-01", "2026-12-31", "2100-03-31", "2099-04-01"], (text) =>
          financialYearOf(day(text)),
        ),
        ["2025-26", "2026-27", "2026-27", "2099-00", "2099-00"],
      );
    }),
  );

  it.effect("may be told for thirty days if the company is large", () =>
    Effect.gen(function* () {
      assert.isNull((yield* write(invoice))?.until);
      assert.strictEqual((yield* write(invoice, first, { isLarge: true }))?.until, day("2026-04-02"));
    }),
  );
});
