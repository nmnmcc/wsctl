import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Option, Schema, Struct } from "effect";

import { Amount, Positive } from "#domain/Amount";
import type { InvoiceId, TaxClassId } from "#domain/Ids";
import { numberOf } from "#domain/IndianTax";
import * as Rate from "#domain/Rate";
import type { CustomItem } from "#domain/Services";
import { rateOf } from "#domain/Tax";
import type { TaxRuleInput } from "#domain/TaxRules";
import { CountryCode, Extension, Slug } from "#domain/Text";
import * as Billing from "#server/Billing";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { correctionPdf, invoicePdf } from "#server/documents/Documents";
import * as Extensions from "#server/Extensions";
import * as Logs from "#server/Logs";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnDomains from "#server/OwnDomains";
import { placeOf } from "#server/Places";
import * as Reports from "#server/Reports";
import * as Store from "#server/Store";
import * as TaxClasses from "#server/TaxClasses";
import * as TaxRules from "#server/TaxRules";
import * as Upgrades from "#server/Upgrades";

import { addressIn, placed } from "../support/places.ts";
import * as World from "../support/world.ts";

const added = (name: string, code = "") => operation(TaxClasses.add({ name, code, serviceCode: "" }));

const rule = (rate: number, name: string, values: Partial<TaxRuleInput> = {}) =>
  TaxRules.add({
    level: 1,
    name: { en: name },
    taxClassId: null,
    country: null,
    area: null,
    source: { _tag: "Fixed", rate: Rate.Rate.make(rate) },
    ...values,
  });

const ofClass = (rate: number, taxClassId: TaxClassId, country: string | null = null) =>
  rule(rate, "Reduced VAT", { taxClassId, country: country === null ? null : CountryCode.make(country) });

const sheetOf = <E, R>(pdf: Effect.Effect<{ readonly content: Uint8Array }, E, R>) =>
  Effect.flatMap(inquiry(pdf), ({ content }) =>
    Effect.map(
      Effect.orDie(Schema.decodeEffect(World.Printed)(new TextDecoder().decode(content))),
      ({ sheets: [sheet] }) => sheet,
    ),
  );

const taxed = (id: InvoiceId) =>
  Effect.map(World.invoiceNow(id), ({ charges }) =>
    Array.map(charges, (charge) => [rateOf(charge) / 1000, charge.base, charge.amount]),
  );

/** 19 % on everything, but 7 % on what is of a class, on top of the prices unless it says otherwise. */
const shop = Effect.fnUntraced(function* (rules: Parameters<typeof World.setRules>[0] = {}) {
  yield* World.setRules({ companyAddress: addressIn("DE"), taxes: true, ...rules });
  yield* rule(19_000, "VAT", { country: CountryCode.make("DE") });
  const reduced = yield* added("Books", "490199");
  yield* ofClass(7000, reduced, "DE");
  const usual = yield* World.addProduct({ prices: { monthly: 1000 } });
  const book = yield* World.addProduct({ prices: { monthly: 1070 }, values: { taxClassId: reduced } });
  return { reduced, usual, book };
});

layer(World.layer, { buildPerTest: true })("Something of a tax class", (test) => {
  test.effect("has the rate of the rule for it, beside others on the same invoice", () =>
    Effect.gen(function* () {
      const { book, usual } = yield* shop();
      const { id } = yield* World.addCustomer("Ada", { address: addressIn("DE") });
      const { invoice } = yield* World.order(id, {
        products: [World.cartProduct(usual), World.cartProduct(book), World.cartProduct(book)],
      });
      World.isTaxed(yield* World.invoiceNow(invoice.id), 190 + 150, { subtotal: 3140, total: 3480 });
      assert.sameDeepMembers(yield* taxed(invoice.id), [
        [19, 1000, 190],
        [7, 2140, 150],
      ]);
      const { lines } = yield* inquiry(ofAccount(id)(Billing.view(invoice.id)));
      assert.sameDeepMembers<ReadonlyArray<number | string | null>>(
        Array.map(lines, ({ amount, code, taxRate }) => [amount, taxRate, code]),
        [
          [1000, 19_000, ""],
          [2140, 7000, "490199"],
        ],
      );
      const sheet = yield* sheetOf(invoicePdf(invoice.id));
      assert.include(Array.map(sheet.items?.columns ?? [], Struct.get("title")), "Tax");
      assert.include(sheet.items?.rows[1]?.[0], "Code: 490199");
    }),
  );

  test.effect("keeps the code that its invoice was issued with", () =>
    Effect.gen(function* () {
      const { book, reduced } = yield* shop();
      const { id } = yield* World.addCustomer("Ada", { address: addressIn("DE") });
      const { invoice } = yield* World.order(id, { products: [World.cartProduct(book)] });
      yield* operation(TaxClasses.edit(reduced, { name: "Books", code: "490110", serviceCode: "" }));
      const codes = Effect.map(inquiry(ofAccount(id)(Billing.view(invoice.id))), ({ lines }) =>
        Array.map(lines, Struct.get("code")),
      );
      assert.deepStrictEqual(yield* codes, ["490199"]);
      const { items } = yield* World.invoiceNow(invoice.id);
      const note = yield* World.onAccount(
        id,
        Billing.debit(invoice.id, {
          lines: [{ description: "Shipping", amount: Positive.make(107), taxable: true, taxClassId: reduced }],
          reason: "",
          due: World.begin,
          notify: false,
        }),
      );
      assert.lengthOf(items, 1);
      assert.include((yield* sheetOf(correctionPdf(note))).items?.rows[0]?.[0], "Code: 490110");
    }),
  );

  test.effect("is taken back at its rate, and the others at theirs", () =>
    Effect.gen(function* () {
      const { book, usual } = yield* shop();
      const { id } = yield* World.addCustomer("Ada", { address: addressIn("DE") });
      const { invoice } = yield* World.order(id, {
        products: [World.cartProduct(usual), World.cartProduct(book)],
      });
      const { items } = yield* World.invoiceNow(invoice.id);
      const bookLine = yield* Effect.fromOption(Array.findFirst(items, ({ taxClassId }) => taxClassId !== null));
      yield* World.onAccount(
        id,
        Billing.credit(invoice.id, {
          reason: "Damaged",
          time: "rebilled",
          lines: [{ id: bookLine.id, amount: Amount.make(1070) }],
          notify: false,
        }),
      );
      const corrections = yield* Database.use(({ read }) => read.query.corrections.findMany());
      assert.deepStrictEqual<unknown>(
        Array.map(corrections, ({ charges, total }) => [
          Array.map(charges, ({ amount, rate }) => [rate, amount]),
          total,
        ]),
        [[[[7000, 75]], 1145]],
      );
    }),
  );

  test.effect("is shown without the taxes in its price to whoever pays none", () =>
    Effect.gen(function* () {
      yield* shop({ taxInclusive: true });
      const abroad = yield* World.addCustomer("Ada", { address: addressIn("CH") });
      const german = yield* World.addCustomer("Grete", { address: addressIn("DE") });
      const shown = Effect.fnUntraced(function* (customerId: typeof german.id) {
        const of = (slug: string) =>
          Effect.map(
            inquiry(Store.product(Slug.make(slug), { customerId, language: "en" })),
            ({ offers }) => offers[0].price,
          );
        return yield* Effect.all([of("plan-1"), of("plan-2")]);
      });
      assert.deepStrictEqual<ReadonlyArray<number>>(yield* shown(german.id), [1000, 1070]);
      assert.deepStrictEqual<ReadonlyArray<number>>(yield* shown(abroad.id), [840, 1000]);
      const { rows } = yield* inquiry(Reports.view("recurring", {}));
      assert.deepStrictEqual(rows, []);
    }),
  );

  test.effect("can be a domain, by its extension", () =>
    Effect.gen(function* () {
      const { reduced } = yield* shop({ taxDomains: true });
      const com = Extension.make(".com");
      yield* operation(Extensions.change({ extensions: [com], taxClassId: reduced }));
      const { id } = yield* World.addCustomer("Ada", { address: addressIn("DE") });
      const { invoice } = yield* World.order(id, { domains: [World.cartDomain("example.com")] });
      assert.deepStrictEqual(
        Array.map(yield* taxed(invoice.id), ([rate]) => rate),
        [7],
      );
    }),
  );

  test.effect("gives back the taxes at its rate if a cheaper plan takes its place", () =>
    Effect.gen(function* () {
      const { book, reduced } = yield* shop({ creditDowngrades: true });
      const leaflet = yield* World.addProduct({ prices: { monthly: 70 }, values: { taxClassId: reduced } });
      yield* World.makeExchangeable(leaflet, book);
      const { id } = yield* World.addCustomer("Ada", { address: addressIn("DE") });
      const service = yield* World.running(id, book);
      const held = yield* World.serviceNow(service.id);
      const change = { ...Struct.pick(held, ["choices", "cycle", "quantity"]), productId: leaflet };
      const { due, taxes } = yield* World.onAccount(id, Upgrades.quote(service.id, change));
      assert.deepStrictEqual(due, World.dollars(-1070));
      assert.deepStrictEqual<unknown>(
        Array.map(taxes, ({ amount, base, rate }) => [rate, base, amount]),
        [[7000, -1000, -70]],
      );
      yield* World.onAccount(id, Upgrades.order(service.id, change));
      assert.strictEqual(yield* World.creditOf(id), 1070);
    }),
  );

  test.effect("is renewed at its rate, which a quote says before", () =>
    Effect.gen(function* () {
      const { book, reduced } = yield* shop();
      const { id } = yield* World.addCustomer("Ada", { address: addressIn("DE") });
      const { renewals, total } = yield* inquiry(
        Billing.sumLines({
          payer: { _tag: "Customer", id },
          deposit: null,
          lines: [
            {
              amount: Amount.make(500),
              taxable: true,
              taxClassId: reduced,
              renewal: { productId: book, cycle: "monthly", amount: Amount.make(1000) },
            },
          ],
        }),
      );
      assert.strictEqual(total, 535);
      assert.deepStrictEqual(renewals, [{ cycle: "monthly", total: Amount.make(1070), isEstimate: false }]);
    }),
  );

  test.effect("says staff what the renewal of a domain comes to with the taxes of its extension", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true, taxDomains: true });
      yield* rule(19_000, "VAT");
      const names = yield* added("Names");
      yield* ofClass(7000, names);
      yield* operation(Extensions.change({ extensions: [Extension.make(".com")], taxClassId: names }));
      const { domain } = yield* World.holding();
      const { renewal } = yield* inquiry(OwnDomains.staffView(domain.id));
      World.isWith(renewal, { subtotal: World.dollars(1200), due: World.dollars(1284) });
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A tax class", (test) => {
  test.effect("stays as long as something is of it, and goes with its rules", () =>
    Effect.gen(function* () {
      const { book, reduced } = yield* shop();
      const { id } = yield* World.addCustomer("Ada", { address: addressIn("DE") });
      const { invoice } = yield* World.order(id, { products: [World.cartProduct(book)] });
      const removal = operation(TaxClasses.remove(reduced));
      assert.deepStrictEqual(
        Array.map(yield* inquiry(TaxClasses.list), Struct.pick(["name", "code", "products", "extensions"])),
        [{ name: "Books", code: "490199", products: 1, extensions: 0 }],
      );
      World.isWith(yield* Effect.flip(removal), { rule: "in_use" });

      const own = { name: { en: "Book by hand" }, taxable: true, taxClassId: reduced };
      yield* setClass(tables.products, null);
      const service = yield* World.running(id, book);
      const byHand = (custom: CustomItem) =>
        operation(
          Writer.use((writer) =>
            writer
              .update(tables.services)
              .set({ productId: null, serverId: null, custom })
              .where(eq(tables.services.id, service.id)),
          ),
        );
      yield* byHand(own);
      World.isWith(yield* Effect.flip(removal), { rule: "in_use" });
      yield* byHand({ ...own, taxClassId: null });

      yield* removal;
      assert.deepStrictEqual(yield* inquiry(TaxClasses.list), []);
      assert.lengthOf(yield* inquiry(TaxRules.list), 1);
      // The invoice knows its taxes without the class.
      assert.deepStrictEqual(yield* taxed(invoice.id), [[7, 1070, 75]]);
      const { entries } = yield* inquiry(Logs.activities({}));
      World.isWith(entries[0]?.activity, { _tag: "RecordDeleted", record: "taxClass", name: "Books" });
    }),
  );

  test.effect("has a name that no other has", () =>
    Effect.gen(function* () {
      yield* added("Books");
      World.isWith(yield* Effect.flip(added("books")), { rule: "tax_classes_name_taken" });
    }),
  );
});

/** A company in Karnataka that is registered for the tax of India, which is entered as a whole. */
const indian = Effect.gen(function* () {
  yield* World.setRules({ companyAddress: inState("KA"), companyTaxId: "29AAGCB7383J1Z4", taxes: true });
  yield* rule(18_000, "GST", {
    country: CountryCode.make("IN"),
    source: { _tag: "Divided", rate: Rate.Rate.make(18_000) },
  });
  const hosting = yield* added("Hosting", "998315");
  return yield* World.addProduct({ prices: { monthly: 100_050 }, values: { taxClassId: hosting } });
});

/** Whether all of something is of the class. */
const setClass = (table: typeof tables.products | typeof tables.tlds, taxClassId: TaxClassId | null) =>
  operation(Writer.use((writer) => writer.update(table).set({ taxClassId })));

const inState = (area: string) => placed({ ...addressIn("IN"), area, postcode: area === "KA" ? "560001" : "" });

layer(World.layer, { buildPerTest: true })("The tax of India", (test) => {
  test("has a number for each state of an address", () => {
    const states = placeOf(CountryCode.make("IN")).areas;
    assert.isNotEmpty(states);
    assert.deepStrictEqual(
      Array.filter(states, ({ code }) => Option.isNone(numberOf(code))),
      [],
    );
  });

  test.effect("is divided by where the buyer is, which the invoice names with the code of what is sold", () =>
    Effect.gen(function* () {
      const product = yield* indian;
      const bought = Effect.fnUntraced(function* (name: string, address: Parameters<typeof World.addCustomer>[1]) {
        const { id } = yield* World.addCustomer(name, address);
        const { invoice } = yield* World.order(id, { products: [World.cartProduct(product)] });
        const { charges } = yield* World.invoiceNow(invoice.id);
        const { buyer, facts, items } = yield* sheetOf(invoicePdf(invoice.id));
        assert.isNotEmpty(buyer);
        assert.include(items?.rows[0]?.[0], "HSN/SAC: 998315");
        return {
          taxes: Array.map(charges, (charge) => [charge.name.en, rateOf(charge) / 1000, charge.amount]),
          place: Array.map(
            Array.filter(facts, ({ label }) => label === "Place of supply" || label === "Reverse charge"),
            Struct.get("value"),
          ),
        };
      });
      assert.deepStrictEqual(yield* bought("Asha", { address: inState("KA") }), {
        taxes: [
          ["CGST", 9, 9005],
          ["SGST", 9, 9005],
        ],
        place: ["Karnataka (29)", "No"],
      });
      assert.deepStrictEqual(yield* bought("Ravi", { address: inState("MH") }), {
        taxes: [["IGST", 18, 18_009]],
        place: ["Maharashtra (27)", "No"],
      });
      assert.deepStrictEqual(yield* bought("Grete", { address: addressIn("DE") }), {
        taxes: [[undefined, 0, 0]],
        place: [],
      });
    }),
  );
});
