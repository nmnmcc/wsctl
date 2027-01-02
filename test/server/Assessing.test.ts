/** The taxes that a service computes for each document, and what it is told of the documents in turn. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, type Layer, Ref, Stream, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import type { Address } from "#domain/Address";
import { Amount, negate, Price, subtract, sumAll } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, InvoiceId, TaxClassId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import type { Placement } from "#domain/Orders";
import type { QuoteInput } from "#domain/Quotes";
import { Rate, zero } from "#domain/Rate";
import { taxesOf } from "#domain/Tax";
import { CountryCode, Email, HostName, Slug } from "#domain/Text";
import { ContactPermission } from "#domain/Vocabulary";
import * as Accounts from "#server/Accounts";
import { Actor } from "#server/Actor";
import * as Billing from "#server/Billing";
import * as Bundles from "#server/Bundles";
import * as Connections from "#server/Connections";
import { Database } from "#server/database/Database";
import * as DomainExtras from "#server/DomainExtras";
import * as Failures from "#server/Failures";
import * as FirstOrders from "#server/FirstOrders";
import * as Invoices from "#server/Invoices";
import * as Modules from "#server/Modules";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as Outlook from "#server/Outlook";
import * as Pricing from "#server/Pricing";
import * as PromotionTrials from "#server/PromotionTrials";
import * as Quotes from "#server/Quotes";
import * as ServiceChanges from "#server/ServiceChanges";
import * as Store from "#server/Store";
import * as Support from "#server/Support";
import * as TaxClasses from "#server/TaxClasses";
import * as TaxIds from "#server/TaxIds";
import * as TaxRules from "#server/TaxRules";
import * as TicketBills from "#server/TicketBills";
import * as Upgrades from "#server/Upgrades";

import * as Desk from "../support/desk.ts";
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
/** What the service does not know any more after a while. */
const tacoma = inWashington({ locality: "Tacoma", postcode: "98402", lines: ["747 Market St"] });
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

/** A company in Oregon that has a service compute the taxes of its customers, to whom it sells books without any. */
const shop = Effect.fnUntraced(function* (rules: Parameters<typeof World.setRules>[0] = {}) {
  yield* World.setRules({
    companyAddress: inWashington({ area: "OR", locality: "Portland", postcode: "97204", lines: ["1000 SW Broadway"] }),
    taxes: true,
    ...rules,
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

/** A cart as the page of the checkout shows it to somebody who has no account yet. */
const quoted = (order: Placement, address: Address) =>
  Effect.gen(function* () {
    const vouch = yield* TaxIds.vouch({ address, taxId: "" });
    return yield* inquiry(Store.quote(order.cart, { customerId: null, language: "en", currency: World.usd, ...vouch }));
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

/** The tax on a hundred dollars in Seattle, as the service says it, and as the rule has it without that. */
const [said, byRule] = [10_35, 6_00];

layer(World.layer, { buildPerTest: true })("The taxes that a service computes", (test) => {
  test.effect("are in the cart of a visitor and on the invoice of their order, and are asked for with each", () =>
    Effect.gen(function* () {
      const { books } = yield* shop();
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const order = placement({ products: [World.cartProduct(plan)] });
      const { isEstimate, taxes, total } = yield* quoted(order, seattle);
      assert.deepStrictEqual<unknown>(Array.map(taxes, Struct.pick(["rate", "amount"])), [
        { rate: null, amount: said },
      ]);
      assert.deepStrictEqual<unknown>([total, isEstimate], [110_35, false]);
      const { invoice: bill } = yield* first({ ...order, total }, seattle);
      World.isTaxed(bill, said, { total, assessed: { service: "taxjar", reference: "" } });
      yield* World.work;
      assert.deepStrictEqual(yield* asked, ["sales tax 98104:  10000", "sales tax 98104:  10000"]);
      // Kinds of products are asked about by their codes.
      World.isTaxed(yield* invoice(bill.customerId, { amount: 10_00, taxClassId: books }, { amount: 1_00 }), 10);
      assert.include((yield* asked).at(-1), "81100 1000");
    }),
  );

  test.effect("are on what a bundle leaves of the prices of its parts, in its cart and on its invoices", () =>
    Effect.gen(function* () {
      const { books } = yield* shop();
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const guide = yield* World.addAddon(plan, 20_00, 0, "monthly", { taxClassId: books });
      const addons = [{ productId: guide, quantity: 1 }];
      const slug = Slug.make("start");
      const bundleId = yield* operation(
        Bundles.add({
          name: { en: "Good start" },
          slug,
          description: {},
          groupId: null,
          parts: [
            {
              content: { _tag: "Product", productId: plan, cycle: "monthly", quantity: 1, choices: [], addons },
              discount: null,
            },
            { content: { _tag: "Domain", extensions: [], kinds: [], years: 1, extras: [] }, discount: null },
          ],
          // Three quarters of the 132.00 that all of it costs by itself.
          sums: { [World.usd]: Amount.make(99_00) },
          recurring: true,
          startsOn: null,
          endsOn: null,
          maxUses: null,
        }),
      );
      const { id: customer } = yield* World.addCustomer("Ada", { address: seattle });
      const visitor = { customerId: customer, language: "en" } as const;
      // Nobody is asked as long as somebody only looks.
      const offered = yield* inquiry(Store.bundle(slug, { ...visitor, prices: "with_taxes" }));
      World.isWith(offered, { offer: { usual: Amount.make(132_00), price: Amount.make(99_00), isFrom: false } });
      World.isWith(offered.taxes, { areIncluded: false });
      assert.deepStrictEqual(yield* asked, []);

      const bundled = { bundleId, set: "one" };
      const { cart } = placement({
        products: [
          {
            ...World.cartProduct(plan),
            domain: HostName.make("example.com"),
            addons,
            bundled: { ...bundled, part: 0 },
          },
        ],
        domains: [World.cartDomain("example.com", { bundled: { ...bundled, part: 1 } })],
      });
      const quote = yield* inquiry(Store.quote(cart, visitor));
      // 10.35 % of 75.00 and 9.00, and nothing on the guide for 15.00.
      assert.deepStrictEqual<unknown>(Array.map(quote.taxes, Struct.pick(["rate", "amount"])), [
        { rate: null, amount: 8_69 },
      ]);
      World.isWith(quote, { isEstimate: false, total: 107_69 });
      assert.deepStrictEqual<unknown>(Array.map(quote.bundles, Struct.pick(["off", "refusal"])), [
        { off: 33_00, refusal: null },
      ]);
      const { invoice: bill } = yield* World.order(customer, cart, null, { total: quote.total });
      World.isTaxed(bill, 8_69, {
        subtotal: 99_00,
        total: quote.total,
        assessed: { service: "taxjar", reference: "" },
      });
      const question = "sales tax 98104: 81100 1500,  8400";
      assert.deepStrictEqual(yield* asked, [question, question]);

      yield* World.pay(bill, "first");
      yield* World.work;
      yield* World.liveThrough("2025-02-15");
      // Each month costs 90.00 from then on, a sixth of which is for the guide.
      const [renewal] = yield* World.unpaid(customer);
      World.isTaxed(renewal, 7_76, { subtotal: 90_00 });
    }),
  );

  test.effect("are an estimate where staff try a promotion, for which nobody is asked either", () =>
    Effect.gen(function* () {
      yield* shop();
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const { id: customerId } = yield* World.addCustomer("Ada", { address: seattle });
      const country = CountryCode.make("US");
      const tried = yield* Effect.forEach(
        [
          { _tag: "Newcomer", country, currency: World.usd } as const,
          { _tag: "Customer", customerId } as const,
          { _tag: "Newcomer", country: CountryCode.make("DE"), currency: World.usd } as const,
        ],
        (buyer) =>
          inquiry(
            PromotionTrials.tryOut({
              buyer,
              on: CalendarDate.make("2025-01-15"),
              products: [{ productId: plan, cycle: "monthly", addons: [] }],
              domains: [],
              promotion: {
                discount: { _tag: "Percent", rate: Rate.make(50_000) },
                products: [],
                groups: [],
                cycles: [],
                ...Pricing.unconditional,
                subject: { _tag: "Products" },
                startsOn: null,
                endsOn: null,
                presentCustomersOnly: false,
                recurring: false,
                renewals: null,
                newCustomersOnly: false,
              },
            }),
          ),
      );
      assert.deepStrictEqual<unknown>(Array.map(tried, Struct.pick(["isEstimate", "total"])), [
        { isEstimate: true, total: 53_00 },
        { isEstimate: true, total: 53_00 },
        { isEstimate: false, total: 50_00 },
      ]);
      assert.deepStrictEqual(yield* asked, []);
    }),
  );

  test.effect("are not known where only the country is, so that a total is marked as an estimate", () =>
    Effect.gen(function* () {
      yield* shop();
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      World.isWith(yield* listed("US"), { followAddress: true });
      World.isWith(yield* listed("DE"), { followAddress: false });
      const { cart } = placement({ products: [World.cartProduct(plan)] });
      const country = CountryCode.make("US");
      const visitor = { customerId: null, language: "en", currency: World.usd, country } as const;
      World.isWith(yield* inquiry(Store.quote(cart, visitor)), { isEstimate: true, total: 106_00 });
      const { id } = yield* World.addCustomer("Ada", { address: seattle });
      yield* World.running(id, plan);
      const before = (yield* asked).length;
      const outlook = yield* inquiry(ofAccount(id)(Outlook.view(World.contactOf(id, ContactPermission.literals), {})));
      assert.deepStrictEqual<unknown>(Array.map(outlook.entries, Struct.get("price")), [
        { ...World.dollars(106_00), isEstimate: true },
      ]);
      assert.strictEqual((yield* asked).length, before, "nobody is asked for a list");
      const { content } = yield* inquiry(ofAccount(id)(Outlook.file(World.contactOf(id, ContactPermission.literals))));
      const [titles, row = ""] = String.split(/\r?\n/)(yield* Stream.mkString(Stream.decodeText(content)));
      assert.isTrue(String.endsWith("Amount,Estimate")(titles), titles);
      assert.isTrue(String.endsWith("106.00,Yes")(row), row);
    }),
  );

  test.effect("are those of the rule as long as the service does not answer, for which nobody waits twice", () =>
    Effect.gen(function* () {
      yield* shop();
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const order = placement({ products: [World.cartProduct(plan)] });
      yield* answers(silence);
      assert.deepStrictEqual<unknown>(Array.map((yield* quoted(order, seattle)).taxes, Struct.get("rate")), [6000]);
      yield* answers(undefined);
      // It is left alone for a minute, whoever asks.
      const { invoice: bill } = yield* first(order, seattle);
      World.isTaxed(bill, byRule, { assessed: null });
      yield* TestClock.adjust("1 minute");
      World.isTaxed(yield* invoice(bill.customerId, { amount: 100_00 }), said);
      assert.strictEqual(yield* taxOf(bill.id), byRule);
    }),
  );

  test.effect(
    "are the rule's too for an address that the service does not know, which keeps nobody else from asking",
    () =>
      Effect.gen(function* () {
        yield* shop();
        const { id } = yield* World.addCustomer("Ada", { address: { ...seattle, postcode: "00000" } });
        World.isTaxed(yield* invoice(id, { amount: 100_00 }), byRule);
        const { id: other } = yield* World.addCustomer("Grace", { address: seattle });
        World.isTaxed(yield* invoice(other, { amount: 100_00 }), said);
      }),
  );

  test.effect("are a part of the prices where these contain them, and change no total", () =>
    Effect.gen(function* () {
      yield* shop({ taxInclusive: true });
      const { id } = yield* World.addCustomer("Ada", { address: seattle });
      World.isTaxed(yield* invoice(id, { amount: 110_35 }), said, { subtotal: 100_00, total: 110_35 });
    }),
  );

  test.effect("change when somebody moves, and follow whoever pays", () =>
    Effect.gen(function* () {
      yield* shop();
      const { id } = yield* World.addCustomer("Ada", { address: seattle });
      World.isTaxed(yield* invoice(id, { amount: 100_00 }), said);
      yield* World.onAccount(id, Accounts.edit({ address: spokane }));
      World.isTaxed(yield* invoice(id, { amount: 100_00 }), 9_10);
      World.isWith(yield* inquiry(ofAccount(id)(TaxIds.standing)), { service: "taxjar" });
    }),
  );

  test.effect("are asked for with each renewal, and what is unknown of one customer changes nothing for others", () =>
    Effect.gen(function* () {
      yield* shop();
      const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
      const customers = yield* Effect.forEach([seattle, tacoma, spokane], (address) =>
        Effect.gen(function* () {
          const { id } = yield* World.addCustomer("Ada", { address });
          yield* World.running(id, plan);
          return id;
        }),
      );
      yield* World.setDay("2025-02-14");
      yield* World.Outside.use(({ salesTaxes }) => Ref.set(salesTaxes, { "98104": 10_400, "99201": 9200 }));
      const before = (yield* asked).length;
      assert.strictEqual(yield* World.dailyWork, 0);
      assert.sameMembers(Array.drop(yield* asked, before), [
        "sales tax 98104:  10000",
        "sales tax 98402:  10000",
        "sales tax 99201:  10000",
      ]);
      const renewed = yield* Effect.forEach(customers, (customerId) =>
        Database.use(({ read }) =>
          Effect.map(known(read.query.invoices.findFirst({ where: { customerId }, orderBy: { id: "desc" } })), taxesOf),
        ),
      );
      assert.deepStrictEqual<ReadonlyArray<number>>(renewed, [10_40, byRule, 9_20]);
    }),
  );

  test.effect("are nothing to ask about for whoever is exempt, elsewhere, or has not said where they are", () =>
    Effect.gen(function* () {
      yield* shop();
      const elsewhere = { ...seattle, country: CountryCode.make("CA"), area: "BC", postcode: "V6B 1A1" };
      const taxes = yield* Effect.forEach(
        [
          World.addCustomer("Exempt", { address: seattle, taxExempt: true }),
          World.addCustomer("Abroad", { address: elsewhere }),
          World.addCustomer("Unknown", { address: { country: CountryCode.make("US"), area: "WA" } }),
        ],
        Effect.flatMap(({ id }) => Effect.map(invoice(id, { amount: 100_00 }), taxesOf)),
      );
      assert.deepStrictEqual<ReadonlyArray<number>>(taxes, [0, 0, byRule]);
      assert.deepStrictEqual(yield* asked, []);
    }),
  );
});

/** Something that customers order: what they are told that it costs, and how they confirm that. */
interface Way<E, R> {
  readonly shown: Effect.Effect<Amount, E, R>;
  readonly confirm: (total: Amount) => Effect.Effect<unknown, E, R>;
}

const billed = Database.use(({ read }) =>
  Effect.map(read.query.invoices.findMany({}), (all) => sumAll(Array.map(all, Struct.get("total")))),
);

/** Has somebody read what something costs, and confirm it when that is not true any more. */
const isShownFirst = <E extends object, R>(
  { confirm, shown }: Way<E, R>,
  happens: Effect.Effect<void, never, World.Outside>,
) =>
  Effect.gen(function* () {
    const before = yield* billed;
    const seen = yield* shown;
    yield* happens;
    World.isWith(yield* Effect.flip(Effect.asVoid(confirm(seen))), { _tag: "Refused", rule: "price_changed" });
    assert.strictEqual(yield* billed, before, "nothing is billed that nobody has seen");
    const now = yield* shown;
    assert.notStrictEqual(now, seen);
    yield* confirm(now);
    assert.strictEqual(subtract(yield* billed, before), now);
  });

/** A customer in Seattle with a service. */
const resident = Effect.gen(function* () {
  yield* shop({ renewAhead: true });
  const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
  const { id } = yield* World.addCustomer("Ada", { address: seattle });
  return { id, plan, service: yield* World.running(id, plan) };
});

/** A quote for work as its customer reads and accepts it. */
const quotedTo = (deposit: QuoteInput["deposit"]) =>
  Effect.gen(function* () {
    const { id: customerId } = yield* resident;
    const id = yield* operation(
      Effect.gen(function* () {
        const quote = yield* Quotes.create({
          recipient: { _tag: "Customer", id: customerId },
          subject: "A new shop",
          validUntil: CalendarDate.make("2025-02-14"),
          introduction: "",
          deposit,
          steps: [],
          notes: "",
          staffNotes: "",
          lines: [
            {
              description: "Design",
              details: "",
              quantity: 1,
              unitPrice: Amount.make(333_33),
              discount: zero,
              taxable: true,
              taxClassId: null,
            },
          ],
        });
        yield* Quotes.send(quote);
        return quote;
      }),
    );
    return {
      shown: Effect.map(inquiry(ofAccount(customerId)(Quotes.view(id))), Struct.get("total")),
      confirm: (total: Amount) =>
        World.onAccount(customerId, Quotes.accept(id, { version: 1, purchaseOrder: "", total }, Effect.void)),
    };
  });

layer(World.layer, { buildPerTest: true })(
  "Nobody is billed another total than the one that they confirmed",
  (test) => {
    type World = Layer.Success<typeof World.layer>;
    const tried = <E extends object, R extends World, E2 extends object, R2 extends World>(
      what: string,
      way: Effect.Effect<Way<E, R>, E2, R2>,
    ) => {
      test.effect(`${what}, if the service says something else by then`, () =>
        Effect.flatMap(way, (one) =>
          isShownFirst(
            one,
            World.Outside.use(({ salesTaxes }) => Ref.set(salesTaxes, { "98104": 12_000 })),
          ),
        ),
      );
      test.effect(`${what}, if it does not answer any more`, () =>
        Effect.flatMap(way, (one) => isShownFirst(one, answers(silence))),
      );
    };

    tried(
      "for an order with a new account",
      Effect.gen(function* () {
        yield* shop();
        const plan = yield* World.addProduct({ prices: { monthly: 100_00 } });
        const order = placement({ products: [World.cartProduct(plan)] });
        return {
          shown: Effect.map(quoted(order, seattle), Struct.get("total")),
          confirm: (total) => first({ ...order, total }, seattle),
        };
      }),
    );

    tried(
      "for a renewal",
      Effect.gen(function* () {
        const { id, service } = yield* resident;
        const renewedServices = [service.id];
        return {
          shown: Effect.map(
            inquiry(
              Store.quote({ ...nothing, renewedServices }, { customerId: id, language: "en", currency: World.usd }),
            ),
            Struct.get("total"),
          ),
          confirm: (total) => World.onAccount(id, Orders.renew({ renewals: [], renewedServices, total })),
        };
      }),
    );

    tried(
      "for another plan",
      Effect.gen(function* () {
        const { id, plan, service } = yield* resident;
        const productId = yield* World.addProduct({ prices: { monthly: 400_00 }, package: "business" });
        yield* World.makeExchangeable(plan, productId);
        const change = { productId, cycle: "monthly", quantity: 1, choices: [] } as const;
        return {
          shown: Effect.map(inquiry(ofAccount(id)(Upgrades.quote(service.id, change))), ({ due }) => due.amount),
          confirm: (total) => World.onAccount(id, ServiceChanges.order(service.id, { ...change, total })),
        };
      }),
    );

    tried(
      "for an extra of a domain",
      Effect.gen(function* () {
        yield* shop();
        yield* World.charge({ idProtection: Amount.make(365) });
        const { customer, domain } = yield* World.holding();
        yield* World.onAccount(customer.id, Accounts.edit({ address: seattle }));
        return {
          shown: Effect.flatMap(inquiry(ofAccount(customer.id)(DomainExtras.offers(domain.id))), (offers) =>
            known(Effect.succeed(offers[0]?.due.amount)),
          ),
          confirm: (total) =>
            World.onAccount(customer.id, DomainExtras.order(domain.id, { extra: "idProtection", total })),
        };
      }),
    );

    tried(
      "for paid work in a ticket",
      Effect.gen(function* () {
        const { id } = yield* resident;
        const ticket = yield* Desk.open(id, yield* Desk.addDepartment("Desk"));
        yield* operation(
          TicketBills.bill(ticket.id, {
            description: "New design",
            taxable: true,
            taxClassId: null,
            terms: { _tag: "Fixed", unitPrice: Price.make(100_00), quantity: 1, invoicing: "now" },
            offer: { details: "", dueOn: null },
          }),
        ).pipe(Desk.asAdmin(yield* Desk.addAdmin("Zoe")));
        const { fees } = yield* Desk.view(id, ticket.number);
        const fee = yield* known(Effect.succeed(fees[0]?.id));
        const session = World.contactOf(id, ContactPermission.literals);
        return {
          shown: Effect.map(
            inquiry(ofAccount(id)(Support.asCustomer(TicketBills.view(ticket.number, fee, session)))),
            Struct.get("total"),
          ),
          confirm: (total) => World.onAccount(id, Support.asCustomer(TicketBills.accept(ticket.number, fee, total))),
        };
      }),
    );

    tried("for a quote", quotedTo(null));
    tried("for a quote with a deposit", quotedTo({ share: Rate.make(33_333), restAfter: 14 }));
  },
);

layer(World.layer, { buildPerTest: true })("A service for sales taxes", (test) => {
  test.effect("is told of an invoice once it is paid, by what was sold, and of nothing that nobody pays", () =>
    Effect.gen(function* () {
      const { books } = yield* shop();
      const { id } = yield* World.addCustomer("Ada", { address: seattle });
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
        assessed: "",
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
        yield* shop();
        const { id } = yield* World.addCustomer("Ada", { address: seattle });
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
      yield* shop();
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
        yield* shop();
        const { id } = yield* World.addCustomer("Ada", { address: seattle });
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
          Desk.asAdmin(yield* Desk.addAdmin("Zoe")),
        );
        World.isWith(standing?.submitted ?? {}, { waiting: 0, failed: 0, entered: 2 });
        assert.deepStrictEqual(Array.map(standing?.submitted?.latest ?? [], Struct.get("kind")), [
          "credit_note",
          "invoice",
        ]);
      }),
  );

  test.effect("is told of nothing where it was not asked for the taxes", () =>
    Effect.gen(function* () {
      yield* shop();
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
