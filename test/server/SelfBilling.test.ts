import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, flow, Layer, pipe, Record, Schema, Stream, String, Struct } from "effect";

import { PayoutToCredit, SelfBilling as Agreement } from "#domain/Affiliates";
import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Receiving } from "#domain/Electronic";
import type { CustomerId } from "#domain/Ids";
import { type Language } from "#domain/Language";
import { PayoutAccount } from "#domain/Payouts";
import { CountryCode, CurrencyCode } from "#domain/Text";
import * as InvoiceSystem from "#plugin/InvoiceSystem";
import * as Plugin from "#plugin/Plugin";
import * as Affiliates from "#server/Affiliates";
import * as Currencies from "#server/Currencies";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { enclosures, ownSelfBillingPdf, selfBillingPdf } from "#server/documents/Documents";
import * as Erasure from "#server/Erasure";
import * as Journal from "#server/Journal";
import { Enclosures } from "#server/mail/Enclosures";
import * as Modules from "#server/Modules";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as OwnAffiliate from "#server/OwnAffiliate";
import * as PayoutRequests from "#server/PayoutRequests";
import * as SelfBilling from "#server/SelfBilling";
import * as Transfers from "#server/Transfers";

import { answerOf } from "../support/desk.ts";
import { postcodeIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const euro = CurrencyCode.make("EUR");
const january = { from: CalendarDate.make("2025-01-01"), until: CalendarDate.make("2025-01-31") };

const accounts = {
  receivable: "1400",
  credit: "1718",
  revenue: [{ rate: 19_000, account: "8400" }],
  untaxed: "8200",
  reverseCharge: "8338",
  tax: "1776",
  money: {},
  elsewhere: "1360",
  noted: "1590",
  fees: "4970",
  grants: "4900",
  commission: "4760",
  commissionAbroad: "3123",
  inputTax: "1576",
  expenses: "4900",
};

const rules = {
  affiliates: true,
  affiliatesBilled: true,
  minimumPayout: 0,
  commissionToBank: true,
  taxes: true,
  companyName: "Beispiel GmbH",
  companyTaxId: "DE123456789",
  companyAddress: {
    country: "DE",
    area: "",
    locality: "Berlin",
    district: "",
    postcode: "10115",
    sortingCode: "",
    lines: ["Weg 1"],
  },
  timeZone: "Europe/Berlin",
  bookAccounts: accounts,
  datev: { consultant: 29_098, client: 55_003, yearBegins: 1 },
} satisfies Parameters<typeof World.setRules>[0];

/** An operator in Germany, who adds 19 % and writes invoices for affiliates who agree to that. */
const office = Effect.gen(function* () {
  yield* World.setRules(rules);
  yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 1 }));
  yield* World.addTax("DE", 19_000, { en: "VAT", de: "USt." });
});

interface Supplier {
  readonly country?: string | null;
  readonly billing?: typeof Agreement.Encoded | null;
  readonly language?: Language;
  readonly receiving?: Receiving;
}

/** A customer who has earned 100.05 as an affiliate, and what they have said to get invoices about it. */
const earner = Effect.fnUntraced(function* (
  name: string,
  { billing = { taxNumber: "DE987654321", isTaxed: true }, country = "DE", language = "en", receiving }: Supplier = {},
) {
  const { id } = yield* World.addCustomer(name, {
    company: `${name} & Co.`,
    currency: euro,
    language,
    ...(receiving === undefined ? {} : { receiving }),
    address:
      country === null
        ? null
        : {
            country: CountryCode.make(country),
            area: "",
            locality: "Town",
            district: "",
            postcode: postcodeIn(country),
            sortingCode: "",
            lines: ["1 Street"],
          },
  });
  const affiliateId = yield* World.onAccount(id, Affiliates.join());
  yield* operation(
    Writer.use((writer) =>
      writer
        .update(tables.affiliates)
        .set({ gift: Amount.Amount.make(5) })
        .where(eq(tables.affiliates.id, affiliateId)),
    ),
  );
  const { read } = yield* Database;
  const { code } = yield* known(read.query.affiliates.findFirst({ where: { id: affiliateId } }));
  const buyer = yield* World.addCustomer(`Buyer from ${name}`);
  const plan = yield* World.addProduct({ prices: { monthly: 100_000 } });
  const { invoice } = yield* World.order(buyer.id, { products: [World.cartProduct(plan)] }, code);
  yield* World.pay(invoice, `payment for ${name}`);
  yield* operation(
    Writer.use((writer) =>
      writer
        .update(tables.commissions)
        .set({ maturesOn: World.begin })
        .where(eq(tables.commissions.affiliateId, affiliateId)),
    ),
  );
  if (billing !== null) yield* World.onAccount(id, SelfBilling.choose({ billing: yield* agreement(billing) }));
  return { id, affiliateId };
});

const agreement = (billing: typeof Agreement.Encoded) => Effect.orDie(Schema.decodeEffect(Agreement)(billing));

const part = (amount: number) => PayoutToCredit.make({ amount: Amount.Positive.make(amount) });

const payouts = (id: CustomerId) =>
  Effect.map(inquiry(ofAccount(id)(Affiliates.payoutList({}))), Struct.get("entries"));

/** What an affiliate got each time, with the number and the total of the invoice about it, the latest first. */
type Bills = ReadonlyArray<readonly [amount: number, bill: readonly [number: string, total: number] | null]>;

const billsOf = (id: CustomerId) =>
  Effect.map(payouts(id), (entries): Bills =>
    Array.map(entries, ({ amount, bill }) => [amount.amount, bill && [bill.number, bill.total.amount]]),
  );

const sheetOf = <E, R>(pdf: Effect.Effect<{ readonly content: Uint8Array }, E, R>) =>
  Effect.flatMap(inquiry(pdf), ({ content }) =>
    Effect.map(
      Effect.orDie(Schema.decodeEffect(World.Printed)(new TextDecoder().decode(content))),
      ({ sheets }) => sheets[0],
    ),
  );

const latest = (id: CustomerId) => Effect.flatMap(payouts(id), ([first]) => known(Effect.succeed(first)));

const written = ({ content }: { readonly content: Stream.Stream<Uint8Array> }) =>
  Stream.mkString(Stream.decodeText(content));

const reader = { language: "en", timeZone: null } as const;

/** What the journal books on the accounts for commission and for its tax: from where, to where, and how much. */
const booked = Effect.map(Effect.flatMap(inquiry(Journal.journal(january, reader)), written), (text) =>
  pipe(
    String.split(text, "\r\n"),
    Array.map(String.split(";")),
    Array.filter(([, , , debit = ""]) => ["4760", "3123", "1576", "4900"].includes(debit)),
    Array.map(([, document, , debit, credit, amount]) => [document, debit, credit, amount]),
  ),
);

const ada = PayoutAccount.make({
  holder: "Ada Lovelace",
  number: "DE89370400440532013000",
  bank: "Commerzbank",
  bic: "COBADEFFXXX",
});

/** A country that wants to know of each invoice before anybody has it. */
const state = Plugin.make({
  name: "state",
  texts: {
    en: {
      about: "A state.",
      invoiceSystems: { office: { label: "Office", about: "It gives numbers.", settings: {} } },
    },
  },
  provides: {
    invoiceSystems: {
      office: InvoiceSystem.make({
        country: CountryCode.make("DE"),
        currency: euro,
        isAwaited: true,
        isChained: false,
        isAddressed: false,
        most: 1,
        settings: Schema.Struct({}),
        open: () =>
          Effect.succeed({
            inbox: null,
            trial: Effect.void,
            write: () => Effect.succeed(null),
            submit: () => Effect.succeed({ outcomes: [], rest: null }),
            progress: () => Effect.succeed([]),
          }),
      }),
    },
  },
});

const connected = (enabled: boolean) => Modules.save("invoiceSystem", { name: "office", enabled, settings: {} });

const world = Layer.provideMerge(enclosures, World.layer).pipe(Layer.provide(Layer.succeed(World.Others, [state])));
layer(world, { buildPerTest: true })("An affiliate who has a business", (test) => {
  test.effect("gets an invoice about each payout with the taxes on top, and as much credit", () =>
    Effect.gen(function* () {
      yield* office;
      const { id } = yield* earner("Ada", { language: "de" });
      yield* World.onAccount(id, Affiliates.payOut(part(3333)));
      yield* World.setDay("2025-01-20");
      yield* World.onAccount(id, Affiliates.payOut());
      // 19 % of 33.33 are 6.33, and those of 66.72 are 12.68.
      assert.deepStrictEqual(yield* billsOf(id), [
        [6672, ["SB-2", 7940]],
        [3333, ["SB-1", 3966]],
      ]);
      assert.strictEqual(yield* World.creditOf(id), 7940 + 3966);
      World.isWith((yield* inquiry(ofAccount(id)(OwnAffiliate.view))) ?? undefined, {
        payable: { amount: 0, currency: { code: "EUR", decimals: 2 } },
        paidOut: { amount: 10_005, currency: { code: "EUR", decimals: 2 } },
      });

      const { id: payoutId } = yield* latest(id);
      const sheet = yield* sheetOf(selfBillingPdf(payoutId));
      World.isWith(sheet, { title: "Gutschrift", number: "SB-2", day: "2025-01-20", notes: null, language: "de" });
      assert.include(sheet.buyer, "Ada & Co.");
      assert.include(sheet.foot[1], "DE123456789");
      World.isWith(Record.fromEntries(Array.map(sheet.facts, ({ label, value }) => [label, value] as const)), {
        "USt-IdNr.": "DE987654321",
        Leistungszeitraum: "16.–20.01.2025",
      });
      assert.deepStrictEqual(
        Array.map(sheet.sums, ({ label, value }) => String.replaceAll(`${label}: ${value}`, "\u00A0", " ")),
        ["Nettobetrag: 66,72 €", "USt. (19 % auf 66,72 €): 12,68 €", "Bruttobetrag: 79,40 €"],
      );
    }),
  );

  test.effect("is told of it with the document, however it was paid", () =>
    Effect.gen(function* () {
      yield* office;
      const { affiliateId, id } = yield* earner("Ada");
      const other = yield* earner("Grace", { billing: null });
      const paid = yield* Affiliates.paySeveral({
        payouts: [
          { id: affiliateId, way: "elsewhere", amount: Amount.Positive.make(10_005) },
          { id: other.affiliateId, way: "elsewhere", amount: Amount.Positive.make(10_005) },
        ],
        reference: "AB-1223",
        paidOn: World.begin,
      });
      assert.isEmpty(paid);
      assert.deepStrictEqual(yield* billsOf(id), [[10_005, ["SB-1", 11_906]]]);
      assert.deepStrictEqual(yield* billsOf(other.id), [[10_005, null]]);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("PayoutSent"), 1);

      const enclosed = flow(yield* Enclosures, Effect.flatMap(Struct.get("make")));
      const sent = (payoutId: Effect.Success<ReturnType<typeof latest>>["id"]) =>
        Effect.map(
          enclosed({ _tag: "PayoutSent", amount: World.dollars(1), account: null, reference: "", payoutId }),
          Array.map(Struct.get("name")),
        );
      assert.deepStrictEqual(yield* sent((yield* latest(id)).id), ["Self-billing-invoice-SB-1.pdf"]);
      assert.isEmpty(yield* sent((yield* latest(other.id)).id));
    }),
  );

  test.effect("has the taxes sent to the bank as well, by a file for it and on request", () =>
    Effect.gen(function* () {
      yield* office;
      const { affiliateId, id } = yield* earner("Ada");
      yield* operation(
        Writer.use((writer) =>
          writer.update(tables.customers).set({ payoutAccount: ada }).where(eq(tables.customers.id, id)),
        ),
      );
      const amount = Amount.Positive.make(5000);
      const table = yield* inquiry(
        Transfers.table(
          { affiliates: [affiliateId], amounts: [amount], reference: "AB-1", paidOn: World.begin },
          reader,
        ),
      );
      assert.include(yield* written(table), "DE89370400440532013000;COBADEFFXXX;59,50;EUR");

      yield* World.onAccount(id, PayoutRequests.request("commission", { amount, account: null }));
      const { entries } = yield* inquiry(PayoutRequests.list({}));
      const [request] = entries;
      World.isWith(request, {
        amount: { amount: 5000, currency: { code: "EUR", decimals: 2 } },
        due: { amount: 5950, currency: { code: "EUR", decimals: 2 } },
      });
      const { id: requestId } = yield* known(Effect.succeed(request));
      yield* operation(
        PayoutRequests.withOwnerOf(requestId)(
          PayoutRequests.pay(requestId, { reference: "AB-1", paidOn: World.begin }),
        ),
      );
      assert.deepStrictEqual(yield* billsOf(id), [[5000, ["SB-1", 5950]]]);
    }),
  );

  test.effect("owes no tax here from abroad, and one who charges none says so", () =>
    Effect.gen(function* () {
      yield* office;
      const abroad = yield* earner("Marie", {
        country: "FR",
        billing: { taxNumber: "FR12345678901", isTaxed: true },
      });
      const small = yield* earner("Emmy", { billing: { taxNumber: "12/345/67890", isTaxed: false } });
      yield* World.onAccount(abroad.id, Affiliates.payOut());
      yield* World.onAccount(small.id, Affiliates.payOut());
      const { bill, id } = yield* latest(abroad.id);
      World.isWith(bill ?? undefined, { total: { amount: 10_005, currency: { code: "EUR", decimals: 2 } } });
      const reversed = yield* sheetOf(selfBillingPdf(id));
      assert.isTrue(Array.some(reversed.sums, ({ label }) => String.includes(label, "Reverse charge")));
      assert.isNull(reversed.notes);
      const untaxed = yield* sheetOf(selfBillingPdf((yield* latest(small.id)).id));
      World.isWith(untaxed.notes ?? undefined, { text: "The supplier charges no tax" });
      World.isWith(untaxed.sums.at(-1), { value: "€100.05" });
    }),
  );

  test.effect("only gets them once they have agreed, and as long as the operator writes any", () =>
    Effect.gen(function* () {
      yield* office;
      const { id } = yield* earner("Ada", { billing: null });
      yield* World.onAccount(id, Affiliates.payOut(part(1000)));
      const billing = yield* agreement({ taxNumber: "DE987654321", isTaxed: true });
      yield* World.onAccount(id, SelfBilling.choose({ billing }));
      yield* World.onAccount(id, Affiliates.payOut(part(1000)));
      yield* World.onAccount(id, SelfBilling.choose({ billing: null }));
      yield* World.onAccount(id, Affiliates.payOut(part(1000)));
      yield* World.onAccount(id, SelfBilling.choose({ billing }));
      yield* World.setRules({ ...rules, affiliatesBilled: false });
      yield* World.onAccount(id, Affiliates.payOut(part(1000)));
      assert.deepStrictEqual(yield* billsOf(id), [
        [1000, null],
        [1000, null],
        [1000, ["SB-1", 1190]],
        [1000, null],
      ]);
      assert.strictEqual(
        yield* answerOf(World.onAccount(id, SelfBilling.choose({ billing }))),
        "self_billing_disabled",
      );
    }),
  );

  test.effect("gets none while the country wants to know of each invoice, as nothing tells it of these", () =>
    Effect.gen(function* () {
      yield* office;
      const { id } = yield* earner("Ada");
      const isOffered = Effect.map(inquiry(ofAccount(id)(OwnAffiliate.program)), Struct.get("isBilled"));
      yield* connected(true);
      yield* World.onAccount(id, Affiliates.payOut(part(1000)));
      assert.isFalse(yield* isOffered);
      const billing = yield* agreement({ taxNumber: "DE987654321", isTaxed: true });
      assert.strictEqual(
        yield* answerOf(World.onAccount(id, SelfBilling.choose({ billing }))),
        "self_billing_disabled",
      );
      // What was agreed holds again once the system is off.
      yield* connected(false);
      yield* World.onAccount(id, Affiliates.payOut(part(1000)));
      assert.isTrue(yield* isOffered);
      assert.deepStrictEqual(yield* billsOf(id), [
        [1000, ["SB-1", 1190]],
        [1000, null],
      ]);
      assert.strictEqual(yield* World.creditOf(id), 1000 + 1190);
    }),
  );

  test.effect("needs an address, without which nothing is paid out and no number is used up", () =>
    Effect.gen(function* () {
      yield* office;
      const billing = yield* agreement({ taxNumber: "DE987654321", isTaxed: true });
      const nowhere = yield* earner("Grace", { country: null, billing: null });
      assert.strictEqual(
        yield* answerOf(World.onAccount(nowhere.id, SelfBilling.choose({ billing }))),
        "supplier_without_address",
      );
      const { id } = yield* earner("Ada");
      const placed = (address: null) =>
        operation(
          Writer.use((writer) => writer.update(tables.customers).set({ address }).where(eq(tables.customers.id, id))),
        );
      yield* placed(null);
      assert.strictEqual(yield* answerOf(World.onAccount(id, Affiliates.payOut())), "supplier_without_address");
      assert.isEmpty(yield* payouts(id));
      assert.strictEqual(yield* World.creditOf(id), 0);
      const { read } = yield* Database;
      World.isWith(yield* read.query.counters.findFirst({ where: { name: "self_billing" } }), { last: 0 });
    }),
  );

  test.effect("sees only their own, which nobody can change", () =>
    Effect.gen(function* () {
      yield* office;
      const { id } = yield* earner("Ada");
      const other = yield* earner("Grace");
      yield* World.onAccount(id, Affiliates.payOut());
      const { id: payoutId } = yield* latest(id);
      yield* sheetOf(ofAccount(id)(ownSelfBillingPdf(payoutId)));
      World.isWith(yield* Effect.flip(inquiry(ofAccount(other.id)(ownSelfBillingPdf(payoutId)))), {
        _tag: "NotFound",
      });
      const { payouts: paid, selfBillings } = tables;
      const changes = [
        Writer.use((writer) => writer.update(selfBillings).set({ number: "SB-9" })),
        Writer.use((writer) => writer.delete(selfBillings)),
        Writer.use((writer) => writer.update(paid).set({ amount: Amount.Amount.make(1) })),
        Writer.use((writer) => writer.delete(paid)),
      ];
      for (const change of changes) assert.isTrue((yield* Effect.exit(operation(change)))._tag === "Failure");
      assert.deepStrictEqual(yield* billsOf(id), [[10_005, ["SB-1", 11_906]]]);
    }),
  );

  test.effect("leaves the documents in the books when the account is erased, and nothing else", () =>
    Effect.gen(function* () {
      yield* office;
      const { affiliateId, id } = yield* earner("Ada");
      const amount = Amount.Positive.make(10_005);
      const paid = [{ id: affiliateId, way: "elsewhere", amount }] as const;
      yield* Affiliates.paySeveral({ payouts: paid, reference: "AB-1", paidOn: World.begin });
      const { id: payoutId } = yield* latest(id);
      const before = yield* sheetOf(selfBillingPdf(payoutId));
      yield* World.onAccount(id, Erasure.erase(true));
      assert.deepStrictEqual(yield* sheetOf(selfBillingPdf(payoutId)), before);
      const { read } = yield* Database;
      World.isWith(yield* read.query.affiliates.findFirst({ where: { id: affiliateId } }), { billing: null });
    }),
  );

  test.effect("counts with the invoices if there are no numbers for these, and two at once get two", () =>
    Effect.gen(function* () {
      yield* office;
      yield* World.setRules({ ...rules, selfBillingNumbers: null });
      const { id } = yield* earner("Ada");
      const other = yield* earner("Grace");
      yield* Effect.all([World.onAccount(id, Affiliates.payOut()), World.onAccount(other.id, Affiliates.payOut())], {
        concurrency: "unbounded",
      });
      const numbers = Array.map([yield* latest(id), yield* latest(other.id)], ({ bill }) => bill?.number);
      // Those who were brought have got the first two invoices.
      assert.sameMembers(numbers, ["INV-3", "INV-4"]);
    }),
  );

  test.effect("is an expense in the books, with the tax that comes back, and once", () =>
    Effect.gen(function* () {
      yield* office;
      const { affiliateId, id } = yield* earner("Ada");
      const abroad = yield* earner("Marie", {
        country: "FR",
        billing: { taxNumber: "FR12345678901", isTaxed: true },
      });
      const person = yield* earner("Grace", { billing: null });
      yield* World.onAccount(id, Affiliates.payOut(part(5000)));
      yield* Affiliates.paySeveral({
        payouts: [{ id: affiliateId, way: "elsewhere", amount: Amount.Positive.make(5005) }],
        reference: "AB-1",
        paidOn: World.begin,
      });
      yield* World.onAccount(abroad.id, Affiliates.payOut());
      yield* World.onAccount(person.id, Affiliates.payOut());
      yield* Affiliates.paySeveral({
        payouts: [{ id: person.affiliateId, way: "elsewhere", amount: Amount.Positive.make(1) }],
        reference: "AB-2",
        paidOn: World.begin,
      });
      assert.deepStrictEqual(yield* booked, [
        ["SB-1", "4760", "1718", "50,00"],
        ["SB-1", "1576", "1718", "9,50"],
        ["SB-2", "4760", "1360", "50,05"],
        ["SB-2", "1576", "1360", "9,51"],
        ["SB-3", "3123", "1718", "100,05"],
        ["", "4760", "1718", "100,05"],
      ]);
    }),
  );

  test.effect("gets it as an e-invoice within the document, if the account receives such", () =>
    Effect.gen(function* () {
      yield* office;
      const receiving = {
        format: "facturx",
        leitwegId: null,
        reference: "",
        peppolId: null,
        systemAddress: "",
      } as const;
      const { id } = yield* earner("Ada", { receiving });
      const small = yield* earner("Emmy", { receiving, billing: { taxNumber: "12/345/67890", isTaxed: false } });
      const other = yield* earner("Grace");
      yield* Effect.forEach([id, small.id, other.id], (each) => World.onAccount(each, Affiliates.payOut()));
      const { read } = yield* Database;
      const found = yield* read.query.selfBillings.findMany({ orderBy: { number: "asc" } });
      World.isWith(found[0]?.electronic ?? undefined, {
        type: "389",
        format: "facturx",
        paid: 11_906,
        subtotals: [{ category: "S", rate: 19_000, taxable: 10_005, tax: 1901, reason: "", reasonCode: "" }],
      });
      World.isWith(found[0]?.electronic?.seller, { name: "Ada & Co.", vatId: "DE987654321" });
      World.isWith(found[0]?.electronic?.buyer, { name: "Beispiel GmbH", vatId: "DE123456789" });
      // The standard wants more of a seller than the number of a German tax office.
      assert.deepStrictEqual([found[1]?.electronic, found[2]?.electronic], [null, null]);
    }),
  );
});
