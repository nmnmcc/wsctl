import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { Forbidden } from "#domain/Errors";
import type { CustomerId, InvoiceId, ProductId, QuoteId } from "#domain/Ids";
import type { QuoteInput, QuoteLine } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import { CountryCode, HostName } from "#domain/Text";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as Quotes from "#server/Quotes";
import * as Services from "#server/Services";

import { answerOf } from "../support/desk.ts";
import { wholeCountry } from "../support/places.ts";
import * as World from "../support/world.ts";

const sale = (productId: ProductId, unitPrice: number, values: Partial<QuoteLine> = {}): QuoteLine => ({
  description: "Shop hosting",
  details: "",
  quantity: 1,
  unitPrice: Amount.Amount.make(unitPrice),
  discount: Rate.zero,
  taxable: true,
  taxClassId: null,
  product: { productId, cycle: "annually", domain: null },
  ...values,
});

const work: QuoteLine = {
  description: "Moving in",
  details: "",
  quantity: 1,
  unitPrice: Amount.Amount.make(4900),
  discount: Rate.zero,
  taxable: true,
  taxClassId: null,
};

const written = (customerId: CustomerId, lines: ReadonlyArray<QuoteLine>, deposit: QuoteInput["deposit"] = null) =>
  operation(
    Quotes.create({
      recipient: { _tag: "Customer", id: customerId },
      subject: "Three shops",
      validUntil: CalendarDate.make("2025-02-14"),
      introduction: "",
      lines,
      deposit,
      steps: [],
      notes: "",
      staffNotes: "",
    }),
  );

const delivered = (...quote: Parameters<typeof written>) =>
  Effect.tap(written(...quote), (id) => operation(Quotes.send(id)));

const accept = (customerId: CustomerId, id: QuoteId) =>
  World.onAccount(customerId, Quotes.accept(id, { version: 1, purchaseOrder: "" }, Effect.void));

const servicesOf = (customerId: CustomerId) =>
  Database.use(({ read }) => read.query.services.findMany({ where: { customerId }, orderBy: { id: "asc" } }));

const amounts = (id: InvoiceId) =>
  Effect.map(World.invoiceNow(id), ({ items }) => Array.map(items, Struct.pick(["amount", "kind"])));

/** A product that needs no name, such as a server. */
const unnamed = (setup: "accept" | "payment" = "payment") =>
  World.addProduct({ prices: { annually: 9000 }, setup, values: { requireDomain: false } });

layer(World.layer, { buildPerTest: true })("The products of a quote", (test) => {
  test.effect("are ordered once it is accepted, and set up once it is paid, at its price", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* unnamed();
      const lines = [sale(product, 9000, { quantity: 3, discount: Rate.Rate.make(10_000) }), work];
      const id = yield* delivered(customerId, lines);
      assert.deepStrictEqual(yield* servicesOf(customerId), []);
      const read = yield* inquiry(ofAccount(customerId)(Quotes.view(id)));
      assert.deepStrictEqual(Array.map(read.lines, Struct.get("renewal")), [27_000, null]);
      const invoiceId = yield* accept(customerId, id);
      assert.deepStrictEqual(yield* amounts(invoiceId), [
        ...Array.replicate({ amount: 8100, kind: "service" }, 3),
        { amount: 4900, kind: "manual" },
      ]);
      const { placed } = yield* inquiry(Quotes.staffView(id));
      const [order] = yield* inquiry(ofAccount(customerId)(Orders.list({}))).pipe(Effect.map(Struct.get("entries")));
      assert.strictEqual(order?.id, placed?.id);
      World.isWith(order, { status: "active", total: { amount: 29_200, currency: { code: "USD", decimals: 2 } } });

      yield* World.pay(yield* World.invoiceNow(invoiceId), "quote");
      yield* World.work;
      const services = yield* servicesOf(customerId);
      assert.lengthOf(services, 3);
      yield* Effect.forEach(services, (service) =>
        Effect.sync(() =>
          World.isWith(service, {
            status: "active",
            firstAmount: 8100,
            recurringAmount: 9000,
            nextDue: "2026-01-15",
            orderId: placed?.id,
          }),
        ),
      );
    }),
  );

  test.effect("cost together what their line does, to the last cent, also where taxes are rounded for each", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true, taxPerLine: true });
      yield* operation(
        Writer.use((writer) =>
          writer
            .insert(tables.taxRules)
            .values({ level: 1, country: wholeCountry("DE"), name: { en: "VAT" }, rate: Rate.Rate.make(19_000) }),
        ),
      );
      const { id: customerId } = yield* World.addCustomer("Ada Lovelace", {
        address: { country: CountryCode.make("DE"), area: "" },
      });
      const id = yield* delivered(customerId, [
        sale(yield* unnamed(), 1001, { quantity: 3, discount: Rate.Rate.make(7000) }),
      ]);
      const { total } = yield* inquiry(ofAccount(customerId)(Quotes.view(id)));
      const invoiceId = yield* accept(customerId, id);
      const { items, subtotal, total: billed } = yield* World.invoiceNow(invoiceId);
      assert.deepStrictEqual(Array.map(items, Struct.get("amount")), [931, 931, 931]);
      assert.strictEqual(subtotal, 2793);
      assert.strictEqual(billed, total);
    }),
  );

  test.effect("begin with the deposit, and are suspended if the rest is not paid in time", () =>
    Effect.gen(function* () {
      yield* World.setRules({ suspendAfter: 5 });
      const { id: customerId } = yield* World.addCustomer();
      const deposit = { share: Rate.Rate.make(30_000), restAfter: 14 };
      const id = yield* delivered(customerId, [sale(yield* unnamed(), 9000)], deposit);
      const first = yield* accept(customerId, id);
      assert.deepStrictEqual(yield* amounts(first), [{ amount: 2700, kind: "service" }]);
      yield* World.pay(yield* World.invoiceNow(first), "deposit");
      yield* World.work;
      const [service] = yield* servicesOf(customerId);
      assert(service !== undefined);
      World.isWith(service, { status: "active", nextDue: "2026-01-15" });
      const [rest] = yield* World.unpaid(customerId);
      assert(rest !== undefined);
      assert.deepStrictEqual(yield* amounts(rest.id), [{ amount: 6300, kind: "rest" }]);
      World.isWith(rest, { dueOn: "2025-01-29" });
      assert.strictEqual(
        yield* answerOf(World.onAccount(customerId, Services.requireChangeable(service))),
        "invoice_renewal_exists",
      );

      yield* World.liveThrough("2025-02-02");
      assert.strictEqual((yield* World.serviceNow(service.id)).status, "active");
      yield* World.liveThrough("2025-02-03");
      World.isWith(yield* World.serviceNow(service.id), { status: "suspended", suspension: { _tag: "Overdue" } });
      yield* World.pay(yield* World.invoiceNow(rest.id), "rest");
      yield* World.work;
      World.isWith(yield* World.serviceNow(service.id), { status: "active", nextDue: "2026-01-15" });
      // Its whole price was paid for the year, and not only the deposit.
      const unused = yield* inquiry(ofAccount(customerId)(Services.unusedLines(service.id, World.begin)));
      assert.strictEqual(Amount.sumAll(Array.map(unused, Struct.get("amount"))), 9000);
    }),
  );

  test.effect("wait for staff if they need a name that nobody has given", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({
        prices: { annually: 9000 },
        setup: "accept",
        values: { requireDomain: true },
      });
      const domain = HostName.make("shop.example");
      const id = yield* delivered(customerId, [
        sale(product, 9000),
        sale(product, 9000, { product: { productId: product, cycle: "annually", domain } }),
      ]);
      yield* World.pay(yield* World.invoiceNow(yield* accept(customerId, id)), "quote");
      yield* World.work;
      const states = Array.map(yield* servicesOf(customerId), Struct.pick(["domain", "status"]));
      assert.deepStrictEqual(states, [
        { domain: null, status: "pending" },
        { domain, status: "active" },
      ]);
      assert.deepStrictEqual(yield* World.failures, []);
    }),
  );

  test.effect("are ordered by nobody who may not order", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* delivered(customerId, [sale(yield* unnamed(), 9000)]);
      const refused = yield* Effect.flip(
        World.onAccount(
          customerId,
          Quotes.accept(id, { version: 1, purchaseOrder: "" }, new Forbidden({ why: "permission" })),
        ),
      );
      World.isWith(refused, { _tag: "Forbidden" });
      assert.deepStrictEqual(yield* servicesOf(customerId), []);
      // What is only billed is accepted all the same.
      yield* World.onAccount(
        customerId,
        Quotes.accept(
          yield* delivered(customerId, [work]),
          { version: 1, purchaseOrder: "" },
          new Forbidden({ why: "permission" }),
        ),
      );
    }),
  );

  test.effect("are such as can be ordered at the price of the quote on any day", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const fixed = yield* World.addProduct({ prices: { monthly: 1000 }, values: { billingDay: 1 } });
      const monthly = { productId: fixed, cycle: "monthly", domain: null } as const;
      const once = yield* World.addProduct({ prices: { onetime: 1000 }, values: { payType: "onetime" } });
      assert.strictEqual(
        yield* answerOf(written(customerId, [sale(fixed, 1000, { product: monthly })])),
        "price_not_held",
      );
      assert.strictEqual(
        yield* answerOf(written(customerId, [sale(yield* unnamed(), 1, { quantity: 51 })])),
        "quantity_not_offered",
      );
      const id = yield* delivered(customerId, [
        sale(once, 1000, { product: { productId: once, cycle: "onetime", domain: HostName.make("shop.example") } }),
      ]);
      yield* accept(customerId, id);
      assert.lengthOf(yield* servicesOf(customerId), 1);
    }),
  );
});
