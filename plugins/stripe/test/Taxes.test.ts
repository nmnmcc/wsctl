import { assert, layer } from "@effect/vitest";
import { Money } from "@nmnmcc/wsctl/plugin";
import { database, json, open, question, type Reply, sale } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Record } from "effect";
import { TestClock } from "effect/testing";

import { taxes } from "../src/Taxes.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);

const calculated = json({
  data: [
    { reference: "books", amount: 5000, amount_tax: 414 },
    { reference: "usual", amount: 10_000, amount_tax: 1035 },
  ],
});

const usual: Readonly<Record<string, Reply>> = {
  "GET /v1/tax/settings": json({ status: "active", status_details: { active: {} } }),
  "POST /v1/tax/calculations": json({ id: "taxcalc_1" }),
  "GET /v1/tax/calculations/taxcalc_1/line_items": calculated,
  "POST /v1/tax/transactions/create_from_calculation": json({ id: "tax_1" }),
  "GET /v1/tax/transactions/tax_1/line_items": json({
    data: [{ id: "tax_li_1", reference: "usual", amount_tax: 1034, tax_behavior: "exclusive" }],
  }),
  "POST /v1/tax/transactions/create_reversal": json({ id: "tax_2" }),
  "GET /v1/tax/transactions/tax_2/line_items": json({
    data: [{ id: "tax_li_2", reference: "K-1/usual", amount_tax: -1034, tax_behavior: "exclusive" }],
  }),
};

const opened = (answers: Readonly<Record<string, Reply>> = {}) =>
  open(taxes, { restrictedKey: "rk_test_1" }, ({ method, url }) =>
    Option.getOrElse(Record.get({ ...usual, ...answers }, `${method} ${url.pathname}`), () =>
      json({ error: { type: "invalid_request_error", message: "No such thing" } }, 404),
    ),
  );

/** What a form says, by the names of its fields. */
const fieldsOf = (body: string) => Record.fromEntries(new URLSearchParams(body));

/** Noon in UTC, in seconds. */
const noon = (day: string) => Date.parse(`${day}T12:00:00Z`) / 1000;

layer(database())("Stripe Tax", (it) => {
  it.effect("says the tax on each kind of what is sold in a document, and by what it knows its calculation", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-03-04T08:00:00Z"));
      const { calls, opened: service, received } = yield* opened();
      const books = { kind: "books", code: "txcd_10103001", amount: amount(50_00) };
      assert.deepStrictEqual<unknown>(yield* service.assess({ ...question, sold: [...question.sold, books] }), {
        reference: "taxcalc_1",
        taxes: [10_35, 4_14],
      });
      assert.deepStrictEqual(yield* calls, [
        "POST /v1/tax/calculations",
        "GET /v1/tax/calculations/taxcalc_1/line_items",
      ]);
      const [asked] = yield* received;
      assert.strictEqual(asked?.headers["authorization"], "Bearer rk_test_1");
      assert.deepStrictEqual(fieldsOf(asked?.body ?? ""), {
        currency: "usd",
        tax_date: `${noon("2026-03-04")}`,
        "customer_details[address][line1]": "600 4th Ave",
        "customer_details[address][line2]": "Floor 2",
        "customer_details[address][city]": "Seattle",
        "customer_details[address][state]": "WA",
        "customer_details[address][postal_code]": "98104",
        "customer_details[address][country]": "US",
        "customer_details[address_source]": "billing",
        "customer_details[taxability_override]": "none",
        "line_items[0][amount]": "10000",
        "line_items[0][reference]": "usual",
        "line_items[0][tax_behavior]": "exclusive",
        "line_items[1][amount]": "5000",
        "line_items[1][reference]": "books",
        "line_items[1][tax_behavior]": "exclusive",
        "line_items[1][tax_code]": "txcd_10103001",
      });
    }),
  );

  it.effect("finds the tax in a price that contains it, and gives back both together", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened({
        "GET /v1/tax/transactions/tax_1/line_items": json({
          data: [{ id: "tax_li_1", reference: "usual", amount_tax: 1035, tax_behavior: "inclusive" }],
        }),
      });
      yield* service.assess({ ...question, isIncluded: true });
      yield* service.returned({ ...sale, number: "K-1" }, { number: sale.number, on: sale.on, reference: "tax_1" });
      const [calculation, , , reversal] = yield* received;
      assert.containSubset(fieldsOf(calculation?.body ?? ""), { "line_items[0][tax_behavior]": "inclusive" });
      assert.containSubset(fieldsOf(reversal?.body ?? ""), {
        "line_items[0][amount]": "-11035",
        "line_items[0][amount_tax]": "-1035",
      });
    }),
  );

  it.effect("writes down what it has calculated for the document, and anew only if it has forgotten that", () =>
    Effect.gen(function* () {
      const told = { ...sale, assessed: "taxcalc_7" };
      const { calls, opened: service, received } = yield* opened();
      assert.deepStrictEqual(yield* service.sold(told), { reference: "tax_1", tax: 10_34 });
      const entered = "POST /v1/tax/transactions/create_from_calculation";
      const written = "GET /v1/tax/transactions/tax_1/line_items";
      assert.deepStrictEqual(yield* calls, [entered, written]);
      const [transaction] = yield* received;
      assert.deepStrictEqual(fieldsOf(transaction?.body ?? ""), { calculation: "taxcalc_7", reference: "2026-0042" });
      assert.strictEqual(transaction?.headers["idempotency-key"], "tax/2026-0042/taxcalc_7");
      const gone = json({ error: { type: "invalid_request_error", message: "No such tax calculation" } }, 404);
      const { calls: again, opened: forgetful } = yield* opened({ [entered]: gone });
      assert.strictEqual((yield* Effect.flip(forgetful.sold(told))).reason, "Refused");
      assert.deepStrictEqual(yield* again, [entered, "POST /v1/tax/calculations", entered]);
      const away = json({ error: { type: "api_error", message: "Later" } }, 503);
      const { calls: once, opened: absent } = yield* opened({ [entered]: away });
      assert.strictEqual((yield* Effect.flip(absent.sold(told))).reason, "Unreachable");
      assert.deepStrictEqual(yield* once, [entered]);
    }),
  );

  it.effect(
    "calculates a sale anew that it has not calculated before, once however often it is told, and says what it comes to",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.parse("2026-03-11T08:00:00Z"));
        const { opened: service, received } = yield* opened();
        const untaxed = { kind: "untaxed", code: null, amount: amount(2_50), tax: amount(0) };
        const recorded = yield* service.sold({ ...sale, isExempt: true, sold: [...sale.sold, untaxed] });
        assert.deepStrictEqual(recorded, { reference: "tax_1", tax: 10_34 });
        const [calculation, transaction] = yield* received;
        const day = noon("2026-03-04");
        assert.containSubset(fieldsOf(calculation?.body ?? ""), {
          tax_date: `${day}`,
          "customer_details[taxability_override]": "customer_exempt",
          "line_items[0][amount]": "10000",
          "line_items[0][reference]": "usual",
          "line_items[1][amount]": "250",
          "line_items[1][tax_code]": "txcd_00000000",
        });
        assert.deepStrictEqual(fieldsOf(transaction?.body ?? ""), { calculation: "taxcalc_1", reference: "2026-0042" });
        assert.strictEqual(calculation?.headers["idempotency-key"], `tax/2026-0042/${day}/calculation`);
        assert.strictEqual(transaction?.headers["idempotency-key"], "tax/2026-0042/taxcalc_1");
      }),
  );

  it.effect("takes the rates of thirty days ago for a sale that is older, as it knows no earlier ones", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse("2026-06-30T23:00:00Z"));
      const { opened: service, received } = yield* opened();
      yield* service.sold(sale);
      const [calculation] = yield* received;
      assert.strictEqual(fieldsOf(calculation?.body ?? "")["tax_date"], `${Date.parse("2026-05-31T00:00:00Z") / 1000}`);
    }),
  );

  it.effect("gives back what a credit note says, but no more tax than it has written down", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened();
      const of = { number: sale.number, on: sale.on, reference: "tax_1" };
      assert.deepStrictEqual(yield* service.returned({ ...sale, number: "K-1" }, of), {
        reference: "tax_2",
        tax: 10_34,
      });
      const reversal = Array.findFirst(yield* received, ({ method }) => method === "POST");
      assert.deepStrictEqual(fieldsOf(Option.getOrThrow(reversal).body), {
        mode: "partial",
        original_transaction: "tax_1",
        reference: "K-1",
        "line_items[0][original_line_item]": "tax_li_1",
        "line_items[0][reference]": "K-1/usual",
        "line_items[0][amount]": "-10000",
        "line_items[0][amount_tax]": "-1034",
      });
      const other = [{ kind: "books", code: "txcd_1", amount: amount(1_00), tax: amount(0) }];
      const refused = yield* Effect.flip(service.returned({ ...sale, number: "K-2", sold: other }, of));
      assert.strictEqual(refused.reason, "Refused");
    }),
  );

  it.effect("says what Stripe Tax still lacks", () =>
    Effect.gen(function* () {
      const { opened: ready } = yield* opened();
      yield* ready.trial;
      const pending = { status: "pending", status_details: { pending: { missing_fields: ["head_office"] } } };
      const { opened: service } = yield* opened({ "GET /v1/tax/settings": json(pending) });
      const { detail, reason } = yield* Effect.flip(service.trial);
      assert.deepStrictEqual([reason, detail], ["Refused", "Stripe Tax is not set up yet. It lacks: head_office."]);
    }),
  );
});
