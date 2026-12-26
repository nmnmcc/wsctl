import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import { PromotionCode } from "#domain/Promotions";
import * as Rate from "#domain/Rate";
import { HostName } from "#domain/Text";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as InvoiceContents from "#server/InvoiceContents";
import { first, inquiry, known, ofAccount, operation } from "#server/Operation";
import * as OrderList from "#server/OrderList";
import * as Orders from "#server/Orders";
import * as OwnInvoices from "#server/OwnInvoices";
import * as PromotionSales from "#server/PromotionSales";
import * as Reports from "#server/Reports";
import * as Upgrades from "#server/Upgrades";

import * as World from "../support/world.ts";

const { domains, promotions, services } = tables;

layer(World.layer)("What was ordered and invoiced", (test) => {
  test.effect("is told as it was, whatever became of it since", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const small = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Starter" } } });
      const big = yield* World.addProduct({ prices: { monthly: 4000 }, values: { name: { en: "Business" } } });
      yield* World.makeExchangeable(small, big, "staff");
      const code = PromotionCode.make("WINTER");
      const discount = { _tag: "Percent", rate: Rate.Rate.make(10_000) } as const;
      const promotion = yield* operation(
        Writer.use((writer) =>
          known(first(writer.insert(promotions).values({ code, discount, cycles: [] }).returning())),
        ),
      );
      const domain = HostName.make("shop.example");
      const { invoice, order } = yield* World.order(customerId, {
        products: [{ ...World.cartProduct(small), domain }],
        domains: [World.cartDomain("second.com")],
        promotion: code,
      });
      yield* World.pay(invoice, "first");
      yield* World.work;
      const website = yield* Database.use(({ read }) => known(read.query.services.findFirst()));

      const of = <A, E, R>(effect: Effect.Effect<A, E, R>) => inquiry(ofAccount(customerId)(effect));
      /** Everything that people read about it. */
      const told = Effect.gen(function* () {
        const view = yield* of(Orders.view(order.id));
        const staffView = yield* inquiry(Orders.staffView(order.id));
        const what = (some: typeof view.services) =>
          Array.map(some, (one) => Struct.pick(one, ["product", "domain", "quantity", "cycle"]));
        return {
          list: Array.flatMap((yield* of(Orders.list({}))).entries, ({ about, contents, id }) =>
            id === order.id ? [{ about, contents }] : [],
          ),
          staffList: Array.flatMap((yield* inquiry(OrderList.list({}))).entries, ({ about, contents, id }) =>
            id === order.id ? [{ about, contents }] : [],
          ),
          services: what(view.services),
          staffServices: what(staffView.services),
          years: Array.map([...view.domains, ...staffView.domains], Struct.get("years")),
          invoices: Array.map((yield* of(OwnInvoices.list({}))).entries, Struct.get("about")),
          invoice: (yield* of(OwnInvoices.view(invoice.id))).about,
          contents: yield* inquiry(InvoiceContents.contentsOf([invoice.id])),
          sold: (yield* inquiry(Reports.view("products", {}))).rows,
          promoted: (yield* inquiry(PromotionSales.use(promotion.id))).sold,
        };
      });
      const before = yield* told;
      assert.deepStrictEqual(before.services, [{ product: { en: "Starter" }, domain, quantity: 1, cycle: "monthly" }]);

      yield* World.onAccount(
        customerId,
        Upgrades.decide(website.id, { productId: big, cycle: "monthly", quantity: 1, choices: [], starts: "now" }),
      );
      yield* operation(
        Writer.use((writer) =>
          Effect.andThen(
            writer
              .update(services)
              .set({ domain: HostName.make("other.example"), quantity: 3, cycle: "annually" })
              .where(eq(services.id, website.id)),
            writer.update(domains).set({ years: 5 }),
          ),
        ),
      );
      assert.strictEqual((yield* World.serviceNow(website.id)).productId, big);
      assert.deepStrictEqual(yield* told, before);
    }),
  );
});
