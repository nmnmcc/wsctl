import { assert, describe as group, it } from "@effect/vitest";
import { Array, Result, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { describe, dueOf, grossOf, listOf, netOf, type Source, untaxedOf } from "#domain/Electronic";
import { LeitwegId } from "#domain/LeitwegId";
import { ParticipantId } from "#domain/Peppol";
import * as Rate from "#domain/Rate";

import { sample, taxedAt, totalsOf } from "../support/einvoice.ts";
import { australian, charged, japanese, singaporean, sold } from "../support/variants.ts";

const money = (amount: number) => Amount.Amount.make(amount);
const day = (text: string) => CalendarDate.make(text);

const refusal = (source: Source) => Result.match(describe(source), { onFailure: String, onSuccess: () => "" });
/** The variant of Peppol that a document follows, or the rule that it would break. */
const variantFor = (source: Source) =>
  Result.match(describe(source), { onFailure: String, onSuccess: ({ variant }) => variant });

group("Leitweg-IDs", () => {
  it("have check digits after ISO/IEC 7064 MOD 97-10", () => {
    const isRight = Schema.is(LeitwegId);
    assert.deepStrictEqual(
      Array.map(
        ["04011000-1234512345-06", "04000000-FHBXLAND-82", "04011000-1234512345-07", "04011000-1234512345", "04-1-06"],
        isRight,
      ),
      [true, true, false, false, false],
    );
  });

  it("are written in capitals", () => {
    assert.deepStrictEqual(
      Schema.decodeResult(LeitwegId)("04000000-fhbxland-82"),
      Result.succeed(LeitwegId.make("04000000-FHBXLAND-82")),
    );
  });

  it("are checked where they name a participant of Peppol", () => {
    const isRight = Schema.is(ParticipantId);
    assert.isTrue(isRight({ scheme: "0204", value: "04011000-1234512345-06" }));
    assert.isFalse(isRight({ scheme: "0204", value: "04011000-1234512345-07" }));
    assert.isTrue(isRight({ scheme: "9930", value: "DE123456789" }));
    assert.isFalse(isRight({ scheme: "EM", value: "billing@example.com" }));
  });
});

group("A description", () => {
  const invoice = sample("xrechnung", "invoice");

  it("is refused where the standard has no words for what wsctl charged", () => {
    assert.strictEqual(refusal({ ...invoice, currency: { ...invoice.currency, decimals: 3 } }), "einvoice_currency");
    assert.strictEqual(refusal({ ...invoice, untaxed: { category: null, reason: "" } }), "einvoice_untaxed_category");
  });

  it("is refused where it would break a rule of EN 16931", () => {
    assert.strictEqual(
      refusal({ ...invoice, seller: { ...invoice.seller, address: null } }),
      "einvoice_seller_address",
    );
    // That the operator is in the trade register does not help.
    assert.strictEqual(
      refusal({
        ...invoice,
        seller: { ...invoice.seller, registration: "HRB 12345" },
        untaxed: { category: "O", reason: "Not taxable here" },
      }),
      "einvoice_untaxed_mixed",
    );
    const outside: Source = {
      ...invoice,
      format: "facturx",
      policy: taxedAt(0),
      untaxed: { category: "O", reason: "Not taxable here" },
    };
    assert.strictEqual(refusal(outside), "einvoice_seller_identity");
    assert.strictEqual(refusal({ ...outside, seller: { ...outside.seller, registration: "HRB 12345" } }), "");
  });

  it("is refused where it would break a rule of XRechnung or of Peppol", () => {
    assert.strictEqual(
      refusal({ ...invoice, buyer: { ...invoice.buyer, leitwegId: null } }),
      "einvoice_buyer_reference",
    );
    assert.strictEqual(
      refusal({ ...invoice, seller: { ...invoice.seller, contact: { ...invoice.seller.contact, phone: "" } } }),
      "einvoice_seller_contact",
    );
    assert.strictEqual(refusal({ ...invoice, payment: { means: "transfer", account: null } }), "einvoice_payment");
    const peppol = sample("peppol", "invoice");
    assert.strictEqual(refusal({ ...peppol, buyer: { ...peppol.buyer, peppolId: null } }), "einvoice_buyer_peppol");
    assert.strictEqual(refusal({ ...peppol, seller: { ...peppol.seller, peppolId: null } }), "einvoice_seller_peppol");
    // Factur-X asks for nothing beyond the standard.
    assert.strictEqual(refusal({ ...invoice, format: "facturx", buyer: { ...invoice.buyer, leitwegId: null } }), "");
  });

  it("has the net amounts of prices that contain the tax, which add up", () => {
    const description = Result.getOrThrow(
      describe({
        ...invoice,
        policy: taxedAt(19, { inclusive: true }),
        lines: [
          {
            description: "A",
            amount: money(1000),
            taxable: true,
            taxClassId: null,
            code: "",
            attributes: [],
            period: null,
          },
          {
            description: "B",
            amount: money(500),
            taxable: true,
            taxClassId: null,
            code: "",
            attributes: [],
            period: null,
          },
          {
            description: "C",
            amount: money(300),
            taxable: false,
            taxClassId: null,
            code: "",
            attributes: [],
            period: null,
          },
        ],
        totals: totalsOf(1561, { percent: 19, base: 1261, amount: 239 }, 1800),
      }),
    );
    assert.deepStrictEqual(Array.map(description.lines, Struct.get("net")), [841, 420, 300]);
    assert.strictEqual(netOf(description), 1561);
  });

  it("names the last day that a line pays for, and no period that has no day", () => {
    const description = Result.getOrThrow(
      describe({
        ...invoice,
        lines: [
          {
            description: "Hosting",
            amount: money(1000),
            taxable: true,
            taxClassId: null,
            code: "",
            attributes: [],
            period: { start: day("2026-12-01"), end: day("2027-01-01") },
          },
          {
            description: "Setup",
            amount: money(1200),
            taxable: false,
            taxClassId: null,
            code: "",
            attributes: [],
            period: { start: day("2026-12-01"), end: day("2026-12-01") },
          },
        ],
        totals: totalsOf(2200, { percent: 19, base: 1000, amount: 190 }, 2390),
      }),
    );
    assert.deepStrictEqual(Array.map(description.lines, Struct.get("period")), [
      { start: "2026-12-01", end: "2026-12-31" },
      null,
    ]);
  });

  it("says from which list the code of a line is", () => {
    assert.deepStrictEqual(Array.map(["84713000", "8471", "490199", "998315", "63.11.12", "HOST-1"], listOf), [
      "TSP",
      "HS",
      "HS",
      "CG",
      "CG",
      "CG",
    ]);
  });

  it("has a second tax as a charge on the whole document, which its sums have in them", () => {
    const description = Result.getOrThrow(
      describe(
        charged({
          ...invoice,
          policy: { ...taxedAt(5), tax2: { name: { en: "PST" }, rate: Rate.Rate.make(7000) } },
          lines: [sold("Hosting", 10_000), sold("Advice", 500, { taxable: false })],
        }),
      ),
    );
    assert.deepStrictEqual(description.charges, [
      {
        name: "PST",
        amount: money(700),
        share: { base: money(10_000), rate: Rate.Rate.make(7000) },
        category: "E",
      },
    ]);
    assert.deepStrictEqual(Array.map(description.subtotals, Struct.pick(["category", "taxable", "tax", "reason"])), [
      { category: "S", taxable: money(10_000), tax: money(500), reason: "" },
      { category: "E", taxable: money(1200), tax: money(0), reason: "Exempt under § 4 UStG" },
    ]);
    assert.deepStrictEqual(
      [netOf(description), untaxedOf(description), grossOf(description), dueOf(description)],
      [10_500, 11_200, 11_700, 11_700],
    );
  });

  it("follows the variant of a country only if both sides are where it is known", () => {
    const bill = australian("invoice");
    assert.strictEqual(variantFor(bill), "aunz");
    assert.strictEqual(variantFor(japanese("invoice")), "jp");
    assert.isNull(variantFor({ ...bill, format: "facturx" }));
    assert.isNull(variantFor({ ...bill, buyer: japanese("invoice").buyer }));
    assert.isNull(variantFor(sample("peppol", "invoice")));
  });

  it("is refused where it would break a rule of a variant", () => {
    const [australia, japan, singapore] = [australian("invoice"), japanese("invoice"), singaporean("invoice")];
    const register = { scheme: "0060", value: "150483782" } as const;
    assert.strictEqual(
      refusal({ ...australia, seller: { ...australia.seller, peppolId: register } }),
      "einvoice_seller_register",
    );
    assert.strictEqual(
      refusal({ ...australia, buyer: { ...australia.buyer, peppolId: register } }),
      "einvoice_buyer_register",
    );
    assert.strictEqual(
      refusal({ ...australia, policy: { ...australia.policy, reverseCharge: true } }),
      "einvoice_untaxed_variant",
    );
    assert.strictEqual(
      refusal({ ...australia, seller: { ...australia.seller, taxId: "47 555 222 001" } }),
      "einvoice_seller_tax_id",
    );
    assert.strictEqual(
      refusal(
        charged({
          ...australia,
          policy: { ...australia.policy, tax2: { name: { en: "Levy" }, rate: Rate.Rate.make(1000) } },
        }),
      ),
      "einvoice_second_tax",
    );
    assert.strictEqual(
      refusal({ ...japan, seller: { ...japan.seller, taxId: "1234567890123" } }),
      "einvoice_qualified_number",
    );
    assert.strictEqual(refusal({ ...japan, untaxed: { category: "Z", reason: "" } }), "einvoice_untaxed_variant");
    assert.strictEqual(
      refusal({ ...singapore, seller: { ...singapore.seller, peppolId: register } }),
      "einvoice_seller_register",
    );
    assert.strictEqual(refusal({ ...singapore, seller: { ...singapore.seller, taxId: "" } }), "einvoice_seller_tax_id");
    assert.strictEqual(
      refusal({ ...singapore, buyer: { ...singapore.buyer, reference: "" }, purchaseOrder: "" }),
      "einvoice_buyer_reference",
    );
  });

  it("keeps the tax of Japan between the two whole units of the currency around what the rate says", () => {
    const bill = japanese("invoice");
    const taxedWith = (amount: number) => ({
      ...bill,
      currency: { ...bill.currency, decimals: 2 },
      lines: [sold("A", 250_350)],
      totals: totalsOf(250_350, { percent: 10, base: 250_350, amount }, 250_350 + amount),
    });
    assert.deepStrictEqual(
      Array.map([25_035, 25_000, 25_100, 24_999, 25_101], (tax) => refusal(taxedWith(tax))),
      ["", "", "", "einvoice_tax_mismatch", "einvoice_tax_mismatch"],
    );
  });

  it("of a credit note in Japan is an invoice on which everything counts less", () => {
    const [invoiced, credited] = Array.map(["invoice", "credit_note"] as const, (kind) =>
      Result.getOrThrow(describe(japanese(kind))),
    );
    assert.strictEqual(credited?.type, "380");
    assert.deepStrictEqual(Array.map(credited?.lines ?? [], Struct.get("quantity")), [-1, -1, 1, -1]);
    assert.strictEqual(grossOf(credited ?? invoiced ?? { charges: [], lines: [], subtotals: [] }), -3269);
    assert.deepStrictEqual(Array.map(credited?.subtotals ?? [], Struct.pick(["category", "taxable", "tax"])), [
      { category: "S", taxable: money(-900), tax: money(-90) },
      { category: "E", taxable: money(-1200), tax: money(0) },
      { category: "AA", taxable: money(-999), tax: money(-80) },
    ]);
  });

  it("of a credit note has nothing to pay by a day, and refers to its invoice", () => {
    const description = Result.getOrThrow(describe(sample("peppol", "credit_note")));
    assert.strictEqual(description.type, "381");
    assert.isNull(description.dueOn);
    assert.strictEqual(description.payment?.means, "1");
    assert.deepStrictEqual(description.preceding?.number, "RE-2026-0001");
  });
});
