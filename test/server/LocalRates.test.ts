/** The rates of exact addresses, which a service tells, and what that is told of the documents in turn. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, String, Struct } from "effect";

import type { Address } from "#domain/Address";
import { Amount, negate, sumAll } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, InvoiceId, TaxClassId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import type { Placement } from "#domain/Orders";
import { Rate } from "#domain/Rate";
import { taxesOf } from "#domain/Tax";
import { CountryCode, Email } from "#domain/Text";
import * as Accounts from "#server/Accounts";
import { Actor } from "#server/Actor";
import * as Billing from "#server/Billing";
import * as Connections from "#server/Connections";
import { Database } from "#server/database/Database";
import * as Failures from "#server/Failures";
import * as FirstOrders from "#server/FirstOrders";
import * as Invoices from "#server/Invoices";
import * as LocalRates from "#server/LocalRates";
import * as Modules from "#server/Modules";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Store from "#server/Store";
import * as TaxClasses from "#server/TaxClasses";
import * as TaxIds from "#server/TaxIds";
import * as TaxRules from "#server/TaxRules";

import { addAdmin, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const here = Effect.provideService(Actor, { _tag: "Guest", ip: "198.51.100.7" } as const);
const silence = new ModuleError({ reason: "Unreachable", detail: "Nobody is there." });
const refusal = new ModuleError({ reason: "Refused", detail: "No such street." });

const inWashington = (values: Partial<Address> = {}): Address => ({
  country: CountryCode.make("US"),
  area: "WA",
  locality: "Seattle",
  district: "",
  postcode: "98104",
  sortingCode: "",
  lines: ["920 5th Ave"],
  ...values,
});
const seattle = inWashington();
/** Where the service knows nobody any more after a while. */
const renamed = inWashington({ locality: "Tacoma", postcode: "98402", lines: ["747 Market St"] });
const spokane = inWashington({ locality: "Spokane", postcode: "99201", lines: ["808 W Spokane Falls Blvd"] });

const salesTax = (rate: number, values: Partial<Parameters<typeof TaxRules.add>[0]> = {}) =>
  TaxRules.add({
    level: 1,
    name: { en: "Sales tax" },
    taxClassId: null,
    country: CountryCode.make("US"),
    area: null,
    source: { _tag: "Asked", rate: Rate.make(rate) },
    ...values,
  });

/** A company in Oregon that has a service tell the taxes of its customers, where domain names have a rate of their own. */
const shop = Effect.gen(function* () {
  yield* World.setRules({
    companyAddress: inWashington({ area: "OR", locality: "Portland", postcode: "97204", lines: ["1000 SW Broadway"] }),
    taxes: true,
  });
  yield* salesTax(6000);
  yield* Modules.save("taxService", {
    name: "taxjar",
    enabled: true,
    settings: { token: "one", taxCode: "", sandbox: false },
  });
  yield* World.Outside.use(({ salesTaxes }) =>
    Ref.set(salesTaxes, { "98104": 10_350, "98104 81100": 0, "98402": 10_000, "99201": 9100 }),
  );
  const books = yield* operation(TaxClasses.add({ name: "Books", code: "", serviceCode: "81100" }));
  return { books };
});

const calls = World.Outside.use((outside) => Ref.get(outside.calls));
const asked = Effect.map(calls, Array.filter(String.startsWith("sales tax ")));
const answers = (trouble: ModuleError | undefined) => World.Outside.use((outside) => Ref.set(outside.trouble, trouble));
const told = World.Outside.use(({ sales }) => Ref.get(sales));

/** What a visitor in a country is told of the taxes on what the shop has. */
const listed = (country: string) =>
  Effect.map(
    inquiry(Store.front({ customerId: null, language: "en", currency: World.usd, country: CountryCode.make(country) })),
    ({ taxes }) => taxes,
  );

const nothing = { products: [], domains: [], renewals: [], renewedServices: [], renewedNames: [], promotion: null };
const placement = (cart: Partial<Placement["cart"]>): Placement => ({
  cart: { ...nothing, ...cart },
  registrant: null,
  gateway: null,
  notes: "",
  referrer: null,
});

/** The taxes of a cart, as the page of the checkout asks for somebody who has no account yet. */
const quoted = (order: Placement, address: Address) =>
  Effect.gen(function* () {
    const vouch = yield* LocalRates.ofStranger(yield* TaxIds.vouch({ address, taxId: "" }));
    const visitor = { customerId: null, language: "en", currency: World.usd, ...vouch } as const;
    return (yield* inquiry(Store.quote(order.cart, visitor))).taxes;
  }).pipe(here);

const first = (order: Placement, address: Address) =>
  FirstOrders.place({
    account: {
      name: "Mia Journey",
      reading: "",
      company: "",
      address,
      phone: World.registrant.phone,
      taxId: "",
      language: "en",
      timeZone: null,
      marketing: "none",
      email: Email.make("mia@example.com"),
      currency: World.usd,
    },
    order,
  }).pipe(here);

interface Line {
  readonly amount: number;
  readonly taxClassId?: TaxClassId | null;
  readonly taxable?: boolean;
}

const invoice = (id: CustomerId, ...lines: ReadonlyArray<Line>) =>
  World.onAccount(
    id,
    Invoices.raise({
      lines: Array.map(lines, ({ amount, taxable = true, taxClassId = null }) => ({
        kind: "manual",
        description: "Work",
        taxable,
        taxClassId,
        amount: Amount.make(amount),
      })),
      due: CalendarDate.make("2025-01-29"),
      owed: true,
    }),
  );

const taxOf = (id: InvoiceId) => Effect.map(World.invoiceNow(id), taxesOf);
const staffView = (id: InvoiceId) => inquiry(Billing.staffView(id));

/** Takes back so much of each line of an invoice, from the first on. */
const creditNote = Effect.fnUntraced(function* (id: InvoiceId, ...amounts: ReadonlyArray<number>) {
  const { lines } = yield* staffView(id);
  return yield* operation(
    Billing.withOwnerOf(id)(
      Billing.credit(id, {
        lines: Array.zipWith(lines, amounts, (line, amount) => ({ id: line.id, amount: Amount.make(amount) })),
        reason: "Not delivered",
        time: null,
        notify: false,
      }),
    ),
  );
});

layer(World.layer, { buildPerTest: true })("The taxes of an exact address", (test) => {
  test.effect("are in the cart of a visitor and on the invoice of their order, and are asked for once", () =>
    Effect.gen(function* () {
      const { books } = yield* shop;
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const order = placement({ products: [World.cartProduct(plan)] });
      const taxes = yield* quoted(order, seattle);
      assert.deepStrictEqual(Array.map(taxes, Struct.pick(["rate", "amount"])), [{ rate: 10_350, amount: 10_35 }]);
      const { invoice: bill } = yield* first(order, seattle);
      World.isTaxed(bill, 10_35);
      yield* World.work;
      assert.deepStrictEqual(yield* asked, ["sales tax 98104 ,81100"]);
      // What is of a class has the rate of its code from then on.
      World.isTaxed(yield* invoice(bill.customerId, { amount: 10_00, taxClassId: books }), 0);
    }),
  );

  test.effect("are not known where only the country is, and a visitor is told so", () =>
    Effect.gen(function* () {
      yield* shop;
      yield* World.addProduct({ prices: { monthly: 100_00 } });
      World.isWith(yield* listed("US"), { followAddress: true });
      World.isWith(yield* listed("DE"), { followAddress: false });
      assert.deepStrictEqual(yield* asked, []);
    }),
  );

  test.effect("are those of the rule as long as the service does not answer, and nobody waits for it twice", () =>
    Effect.gen(function* () {
      yield* shop;
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const order = placement({ products: [World.cartProduct(plan)] });
      yield* answers(silence);
      assert.deepStrictEqual(Array.map(yield* quoted(order, seattle), Struct.get("rate")), [6000]);
      yield* quoted(order, seattle);
      const { invoice: bill } = yield* first(order, seattle);
      World.isTaxed(bill, 6_00);
      yield* answers(undefined);
      yield* World.work;
      World.isTaxed(yield* invoice(bill.customerId, { amount: 100_00 }), 10_35);
      assert.strictEqual(yield* taxOf(bill.id), 6_00);
    }),
  );

  test.effect("change when somebody moves, and follow whoever pays", () =>
    Effect.gen(function* () {
      yield* shop;
      const { id } = yield* World.addCustomer("Ada", { address: seattle });
      yield* LocalRates.ahead(id);
      World.isTaxed(yield* invoice(id, { amount: 100_00 }), 10_35);
      yield* World.onAccount(id, Accounts.edit({ address: spokane }));
      // Nobody has said yet what it is there, and the rates of the old address say nothing of it.
      World.isTaxed(yield* invoice(id, { amount: 100_00 }), 6_00);
      yield* World.work;
      World.isTaxed(yield* invoice(id, { amount: 100_00 }), 9_10);
      const standing = yield* inquiry(ofAccount(id)(TaxIds.standing));
      assert.deepStrictEqual(standing.told, { service: "taxjar", askedOn: World.begin });
    }),
  );

  test.effect("are asked for each month, before anything is billed, and one mistake is nobody else's", () =>
    Effect.gen(function* () {
      yield* shop;
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const customers = yield* Effect.forEach([seattle, renamed, spokane], (address) =>
        Effect.gen(function* () {
          const { id } = yield* World.addCustomer("Ada", { address });
          yield* LocalRates.ahead(id);
          const { invoice: bill } = yield* World.order(id, { products: [World.cartProduct(plan)] });
          yield* World.pay(bill, id);
          yield* World.work;
          return id;
        }),
      );
      // Whoever has nothing here costs no question.
      yield* World.addCustomer("Grace", { address: seattle });
      yield* World.setDay("2025-02-14");
      yield* World.Outside.use(({ salesTaxes }) => Ref.set(salesTaxes, { "98104": 10_400, "99201": 9200 }));
      const before = (yield* asked).length;
      assert.strictEqual(yield* World.dailyWork, 0);
      assert.sameMembers(Array.drop(yield* asked, before), [
        "sales tax 98104 ,81100",
        "sales tax 98402 ,81100",
        "sales tax 99201 ,81100",
      ]);
      const renewed = yield* Effect.forEach(customers, (customerId) =>
        Database.use(({ read }) =>
          Effect.map(known(read.query.invoices.findFirst({ where: { customerId }, orderBy: { id: "desc" } })), taxesOf),
        ),
      );
      assert.deepStrictEqual<ReadonlyArray<number>>(renewed, [10_40, 10_00, 9_20]);
    }),
  );

  test.effect("are nothing to ask about for whoever is exempt, elsewhere, or has not said where they are", () =>
    Effect.gen(function* () {
      yield* shop;
      const elsewhere = { ...seattle, country: CountryCode.make("CA"), area: "BC", postcode: "V6B 1A1" };
      const ids = [
        (yield* World.addCustomer("Exempt", { address: seattle, taxExempt: true })).id,
        (yield* World.addCustomer("Abroad", { address: elsewhere })).id,
        (yield* World.addCustomer("Unknown", { address: { country: CountryCode.make("US"), area: "WA" } })).id,
      ];
      yield* Effect.forEach(ids, LocalRates.ahead);
      assert.deepStrictEqual(yield* inquiry(LocalRates.open(ids)), []);
      assert.deepStrictEqual(yield* asked, []);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A service for sales taxes", (test) => {
  test.effect("is told of an invoice once it is paid, by what was sold, and of nothing that nobody pays", () =>
    Effect.gen(function* () {
      const { books } = yield* shop;
      const { id } = yield* World.addCustomer("Ada", { address: seattle });
      yield* LocalRates.ahead(id);
      const bill = yield* invoice(
        id,
        { amount: 100_00 },
        { amount: 20_00 },
        { amount: 30_00, taxClassId: books },
        { amount: 5_00, taxable: false },
      );
      const unpaid = yield* invoice(id, { amount: 10_00 });
      yield* operation(
        Billing.withOwnerOf(unpaid.id)(Billing.cancel(unpaid.id, { reason: "", notify: false, time: null })),
      );
      yield* World.work;
      assert.deepStrictEqual(yield* told, []);
      yield* World.setDay("2025-01-20");
      yield* World.pay(bill, "p1");
      yield* World.work;
      const [one, ...others] = yield* told;
      assert.deepStrictEqual(others, []);
      assert(one !== undefined);
      const { sold, ...sale } = one.sale;
      assert.deepStrictEqual(sale, {
        number: bill.number ?? "",
        from: inWashington({ area: "OR", locality: "Portland", postcode: "97204", lines: ["1000 SW Broadway"] }),
        to: seattle,
        on: World.begin,
        countsOn: CalendarDate.make("2025-01-20"),
        currency: { code: World.usd, decimals: 2 },
        customer: id,
        isExempt: false,
      });
      assert.sameDeepMembers<unknown>(
        [...sold],
        [
          { kind: "usual", code: "", amount: 120_00, tax: 12_42 },
          { kind: books, code: "81100", amount: 30_00, tax: 0 },
          { kind: "untaxed", code: null, amount: 5_00, tax: 0 },
        ],
      );
      const { taxRecords } = yield* staffView(bill.id);
      assert.deepStrictEqual<unknown>(Array.map(taxRecords, Struct.omit(["id"])), [
        {
          service: "taxjar",
          kind: "invoice",
          number: bill.number,
          state: "entered",
          countsOn: "2025-01-20",
          charged: 12_42,
          tax: 12_42,
        },
      ]);
    }),
  );

  test.effect(
    "is told of each credit note, of what comes before the payment with it, and of a debit note by itself",
    () =>
      Effect.gen(function* () {
        yield* shop;
        const { id } = yield* World.addCustomer("Ada", { address: seattle });
        yield* LocalRates.ahead(id);
        const bill = yield* invoice(id, { amount: 100_00 });
        yield* creditNote(bill.id, 20_00);
        yield* World.pay(bill, "p1");
        yield* World.work;
        const sums = Effect.map(
          told,
          Array.map(({ of, sale }) => [of, sumAll(Array.map(sale.sold, Struct.get("amount")))] as const),
        );
        const reference = `tax-${bill.number}`;
        assert.deepStrictEqual<unknown>(yield* sums, [
          [null, 100_00],
          [reference, 20_00],
        ]);
        const debit = yield* operation(
          Billing.withOwnerOf(bill.id)(
            Billing.debit(bill.id, {
              lines: [{ description: "More", amount: Amount.make(50_00), taxable: true, taxClassId: null }],
              reason: "Forgotten",
              due: CalendarDate.make("2025-01-29"),
              notify: false,
            }),
          ),
        );
        yield* World.work;
        // It is told of as soon as somebody has paid it, too.
        assert.strictEqual((yield* told).length, 2);
        yield* World.pay(bill, "p2");
        yield* creditNote(bill.id, 80_00, 50_00);
        yield* World.work;
        const [, , added, ...back] = yield* sums;
        assert.deepStrictEqual<unknown>(added, [null, 50_00]);
        const numbers = Array.map(Array.drop(yield* told, 2), ({ sale }) => sale.number);
        assert.deepStrictEqual<unknown>(back, [
          [reference, 80_00],
          [`tax-${numbers[0]}`, 50_00],
        ]);
        assert.strictEqual(numbers[2], `${numbers[1]}/${numbers[0]}`);
        assert.isDefined(debit);
        const { taxRecords } = yield* staffView(bill.id);
        const charged = Array.map(taxRecords, ({ charged: tax, kind }) => (kind === "credit_note" ? negate(tax) : tax));
        assert.strictEqual(sumAll(charged), 0);
      }),
  );

  test.effect("is told of whoever is exempt, with no tax", () =>
    Effect.gen(function* () {
      yield* shop;
      const { id } = yield* World.addCustomer("Ada", { address: seattle, taxExempt: true });
      const bill = yield* invoice(id, { amount: 100_00 });
      yield* World.pay(bill, "p1");
      yield* World.work;
      const [one] = yield* told;
      World.isWith(one?.sale, { isExempt: true });
      assert.deepStrictEqual<unknown>(one?.sale.sold, [{ kind: "usual", code: "", amount: 100_00, tax: 0 }]);
    }),
  );

  test.effect(
    "that refuses a document gets it again when staff say so, and what it lacks before a credit note of that",
    () =>
      Effect.gen(function* () {
        yield* shop;
        const { id } = yield* World.addCustomer("Ada", { address: seattle });
        yield* LocalRates.ahead(id);
        const bill = yield* invoice(id, { amount: 100_00 });
        yield* answers(refusal);
        yield* World.pay(bill, "p1");
        yield* World.work;
        const states = Effect.map(staffView(bill.id), ({ taxRecords }) => Array.map(taxRecords, Struct.get("state")));
        assert.deepStrictEqual(yield* states, ["failed"]);
        yield* answers(undefined);
        yield* creditNote(bill.id, 100_00);
        yield* World.work;
        assert.deepStrictEqual(yield* states, ["entered", "entered"]);
        const count = (yield* told).length;
        yield* operation(Failures.retryAll({}));
        yield* World.work;
        assert.strictEqual((yield* told).length, count);
        const { standing } = yield* inquiry(Connections.account("taxService", ModuleName.make("taxjar"))).pipe(
          asAdmin(yield* addAdmin("Zoe")),
        );
        World.isWith(standing?.submitted ?? {}, { waiting: 0, failed: 0, entered: 2 });
        assert.deepStrictEqual(Array.map(standing?.submitted?.latest ?? [], Struct.get("kind")), [
          "credit_note",
          "invoice",
        ]);
      }),
  );

  test.effect("is told of nothing where it was not asked for the rates", () =>
    Effect.gen(function* () {
      yield* shop;
      const { id } = yield* World.addCustomer("Ada", {
        address: { ...seattle, country: CountryCode.make("CA"), area: "BC", postcode: "V6B 1A1" },
      });
      const bill = yield* invoice(id, { amount: 100_00 });
      yield* World.pay(bill, "p1");
      yield* World.work;
      assert.deepStrictEqual(yield* told, []);
      assert.deepStrictEqual((yield* staffView(bill.id)).taxRecords, []);
    }),
  );
});
