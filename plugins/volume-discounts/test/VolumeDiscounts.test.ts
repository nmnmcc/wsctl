import { assert, layer } from "@effect/vitest";
import { type Decider, Domain, Money } from "@nmnmcc/wsctl/plugin";
import { asked, customer, database, failureOf, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Struct } from "effect";

import { domains } from "../src/Domains.ts";
import plugin from "../src/index.ts";
import { orders } from "../src/Orders.ts";
import { products } from "../src/Products.ts";

const amount = (units: number) => Money.Amount.Amount.make(units);

layer(database())("Discounts by number", (it) => {
  it("load, with their words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("take off what the highest step says that a number of products reaches", () =>
    Effect.gen(function* () {
      const { opened } = yield* open(products, { steps: "10 7.5\n5 3\n" });
      const priceOf = (together: number) =>
        Effect.map(
          opened.decide("Product", { ...asked.Product, together, price: amount(999) }),
          (answer) => answer && { price: answer.price, en: answer.reason.en, de: answer.reason.de },
        );
      assert.deepStrictEqual(yield* priceOf(4), null);
      assert.deepStrictEqual(yield* priceOf(5), {
        price: amount(969),
        en: "3% off from 5 on",
        de: "3\u00a0% Rabatt ab 5 Stück",
      });
      assert.deepStrictEqual(yield* priceOf(40), {
        price: amount(924),
        en: "7.5% off from 10 on",
        de: "7,5\u00a0% Rabatt ab 10 Stück",
      });
      assert.strictEqual(yield* opened.decide("Cart", asked.Cart), null);
    }),
  );

  it.effect("count the domains of the cart, and leave the renewal as it was unless it is to cost less, too", () =>
    Effect.gen(function* () {
      const question: Decider.Question<"Domain"> = {
        ...asked.Domain,
        party: { ...asked.Domain.party, customer: yield* customer("Ada Lovelace") },
        together: 2,
      };
      const costs = Effect.fnUntraced(function* (steps: string, renewals: boolean) {
        const { opened } = yield* open(domains, { steps, renewals });
        const answer = yield* opened.decide("Domain", question);
        return answer && Struct.pick(answer, ["first", "renewal"]);
      });
      assert.deepStrictEqual(yield* costs("3 10", false), null);
      assert.deepStrictEqual(yield* costs("2 10", false), { first: amount(1080), renewal: amount(1500) });
      assert.deepStrictEqual(yield* costs("2 10", true), { first: amount(1080), renewal: amount(1350) });
    }),
  );

  it.effect("take something off a large order in their own currency alone", () =>
    Effect.gen(function* () {
      const { opened } = yield* open(orders, { steps: "100 5\n500 10", currency: "EUR" });
      const off = (sum: number, code = "EUR", decimals = 2) =>
        Effect.map(
          opened.decide("Cart", {
            ...asked.Cart,
            sum: amount(sum),
            currency: { code: Domain.CurrencyCode.make(code), decimals },
          }),
          (answer) => answer?.amount ?? null,
        );
      assert.strictEqual(yield* off(9999), null);
      assert.strictEqual(yield* off(10_000), -500);
      assert.strictEqual(yield* off(50_000), -5000);
      assert.strictEqual(yield* off(50_000, "USD"), null);
      assert.strictEqual((yield* failureOf(open(orders, { steps: "1 5", currency: "Euro" }))).reason, "Refused");
    }),
  );

  it.effect("do not open with steps that are none", () =>
    Effect.forEach(["", "5", "ten 5", "5 101", "5 5 5"], (steps) =>
      Effect.map(failureOf(open(products, { steps })), ({ reason }) => {
        assert.strictEqual(reason, "Refused");
      }),
    ),
  );
});
