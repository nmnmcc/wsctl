import { assert, layer } from "@effect/vitest";
import { Domain, Money } from "@nmnmcc/wsctl/plugin";
import {
  database,
  json,
  open,
  problemsOf,
  question,
  type Received,
  type Reply,
  sale,
} from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Record, Schema } from "effect";

import plugin from "../src/index.ts";
import { taxjar } from "../src/TaxJar.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);

/** Two things, of which the second is taxed on a part of its price, and what TaxJar answers about them. */
const two = { ...question, sold: [...question.sold, { kind: "books", code: "81100", amount: amount(50_00) }] } as const;
const taxed = json({
  tax: {
    amount_to_collect: 14.49,
    rate: 0.1035,
    has_nexus: true,
    breakdown: {
      combined_tax_rate: 0.1035,
      line_items: [
        { id: "books", taxable_amount: 40, tax_collectable: 4.14, combined_tax_rate: 0.1035 },
        { id: "usual", taxable_amount: 100, tax_collectable: 10.35, combined_tax_rate: 0.1035 },
      ],
    },
  },
});

const usual: Readonly<Record<string, Reply>> = {
  "GET /v2/nexus/regions": json({ regions: [{ country_code: "US", region_code: "WA" }] }),
  "POST /v2/taxes": taxed,
  "POST /v2/transactions/orders": json({ order: { transaction_id: "2026-0042", sales_tax: "10.35" } }, 201),
  "POST /v2/transactions/refunds": json({ refund: { transaction_id: "K-1", sales_tax: "-5.18" } }, 201),
};

const opened = (answers: Readonly<Record<string, Reply>> = {}, settings: { readonly sandbox?: boolean } = {}) =>
  open(taxjar, { token: "one", taxCode: "30070", sandbox: false, ...settings }, ({ method, url }) =>
    Option.getOrElse(Record.get({ ...usual, ...answers }, `${method} ${url.pathname}`), () => json({}, 404)),
  );

const read = Schema.decodeEffect(Schema.fromJsonString(Schema.Json));

const sentIn = Effect.fnUntraced(function* (received: Effect.Effect<ReadonlyArray<Received>>, call: string) {
  const { body } = yield* Effect.fromOption(
    Array.findLast(yield* received, ({ method, url }) => `${method} ${url.pathname}` === call),
  );
  return yield* read(body);
});

layer(database())("TaxJar", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("says the tax on each kind of what is sold in a document, whatever its order", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened();
      assert.deepStrictEqual<unknown>(yield* service.assess(two), { reference: "", taxes: [10_35, 4_14] });
      const [first] = yield* received;
      assert.strictEqual(first?.url.host, "api.taxjar.com");
      assert.strictEqual(first?.headers["authorization"], "Bearer one");
      assert.deepStrictEqual(yield* sentIn(received, "POST /v2/taxes"), {
        from_country: "US",
        from_zip: "97204",
        from_state: "OR",
        from_city: "Portland",
        from_street: "1000 SW Broadway",
        to_country: "US",
        to_zip: "98104",
        to_state: "WA",
        to_city: "Seattle",
        to_street: "600 4th Ave, Floor 2",
        shipping: 0,
        line_items: [
          { id: "usual", quantity: 1, unit_price: 100, product_tax_code: "30070" },
          { id: "books", quantity: 1, unit_price: 50, product_tax_code: "81100" },
        ],
      });
    }),
  );

  it.effect("is asked what comes on top of the part of a price that is not tax, if that contains it", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened({
        "POST /v2/taxes": json({
          tax: { has_nexus: true, breakdown: { line_items: [{ id: "usual", tax_collectable: 10.35 }] } },
        }),
      });
      assert.deepStrictEqual<unknown>(yield* service.assess({ ...question, isIncluded: true }), {
        reference: "",
        taxes: [10_35],
      });
      const asked = yield* Effect.forEach(yield* received, ({ body }) => read(body));
      assert.containSubset(asked, [
        { line_items: [{ id: "usual", unit_price: 100 }] },
        // 90.62 and 10.35 % of it are 100.
        { line_items: [{ id: "usual", unit_price: 90.62 }] },
      ]);
    }),
  );

  it.effect("says that nothing is due where the operator does not have to collect the tax", () =>
    Effect.gen(function* () {
      const { opened: service } = yield* opened({ "POST /v2/taxes": json({ tax: { rate: 0, has_nexus: false } }) });
      assert.deepStrictEqual<unknown>(yield* service.assess(two), { reference: "", taxes: [0, 0] });
    }),
  );

  it.effect("is told of a sale with the tax that was charged", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened();
      const untaxed = { kind: "untaxed", code: null, amount: amount(2_50), tax: amount(0) };
      const recorded = yield* service.sold({ ...sale, sold: [...sale.sold, untaxed] });
      assert.deepStrictEqual(recorded, { reference: "2026-0042", tax: 10_35 });
      assert.containSubset(yield* sentIn(received, "POST /v2/transactions/orders"), {
        transaction_id: "2026-0042",
        transaction_date: "2026-03-11",
        to_zip: "98104",
        amount: 102.5,
        shipping: 0,
        sales_tax: 10.35,
        line_items: [
          { id: "usual", quantity: 1, unit_price: 100, sales_tax: 10.35, product_tax_code: "30070" },
          { id: "untaxed", quantity: 1, unit_price: 2.5, sales_tax: 0 },
        ],
      });
    }),
  );

  it.effect("has a sale once, also if an answer was lost, and spells the signs that it does not take", () =>
    Effect.gen(function* () {
      const { calls, opened: service } = yield* opened({
        "POST /v2/transactions/orders": json({ status: 422, error: "Unprocessable Entity", detail: "exists" }, 422),
        "PUT /v2/transactions/orders/INV_2f7": json({ order: { transaction_id: "INV_2f7", sales_tax: "10.35" } }),
      });
      const recorded = yield* service.sold({ ...sale, number: "INV/7" });
      assert.deepStrictEqual(recorded, { reference: "INV_2f7", tax: 10_35 });
      assert.deepStrictEqual(yield* calls, ["POST /v2/transactions/orders", "PUT /v2/transactions/orders/INV_2f7"]);
    }),
  );

  it.effect("is told of a credit note in negative amounts, and to which sale it belongs", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened();
      const back = {
        ...sale,
        number: "K-1",
        sold: [{ kind: "usual", code: "", amount: amount(50_00), tax: amount(5_18) }],
      };
      const recorded = yield* service.returned(back, { number: sale.number, on: sale.on, reference: "2026-0042" });
      assert.deepStrictEqual(recorded, { reference: "K-1", tax: 5_18 });
      assert.containSubset(yield* sentIn(received, "POST /v2/transactions/refunds"), {
        transaction_id: "K-1",
        transaction_reference_id: "2026-0042",
        amount: -50,
        sales_tax: -5.18,
        line_items: [{ id: "usual", quantity: 1, unit_price: -50, sales_tax: -5.18 }],
      });
    }),
  );

  it.effect("learns that a customer is exempt, and takes nothing but dollars", () =>
    Effect.gen(function* () {
      const { calls, opened: service, received } = yield* opened();
      yield* service.sold({ ...sale, isExempt: true });
      assert.containSubset(yield* sentIn(received, "POST /v2/transactions/orders"), { exemption_type: "other" });
      const euros = { ...sale, currency: { code: Domain.CurrencyCode.make("EUR"), decimals: 2 } };
      assert.strictEqual((yield* Effect.flip(service.sold(euros))).reason, "Refused");
      const { currency } = euros;
      assert.strictEqual((yield* Effect.flip(service.assess({ ...question, currency }))).reason, "Refused");
      assert.lengthOf(yield* calls, 1);
    }),
  );

  it.effect("is asked in its test environment, and says why it lets nobody in", () =>
    Effect.gen(function* () {
      const played = yield* opened({}, { sandbox: true });
      yield* played.opened.trial;
      assert.strictEqual((yield* played.received)[0]?.url.host, "api.sandbox.taxjar.com");
      const failing = Effect.fnUntraced(function* (reply: Reply) {
        const { opened: service } = yield* opened({ "GET /v2/nexus/regions": reply });
        const { detail, reason } = yield* Effect.flip(service.trial);
        return [reason, detail];
      });
      assert.deepStrictEqual(yield* failing(json({ error: "Unauthorized" }, 401)), [
        "Refused",
        "TaxJar does not accept the API token.",
      ]);
      assert.deepStrictEqual(yield* failing(json({ error: "Forbidden", detail: "No active plan" }, 403)), [
        "Refused",
        "No active plan",
      ]);
      assert.deepStrictEqual(yield* failing(json({}, 503)), ["Unreachable", "The answer has the status 503."]);
    }),
  );
});
