import { assert, layer } from "@effect/vitest";
import { Money } from "@nmnmcc/wsctl/plugin";
import { database, json, open, problemsOf, type Received, type Reply, sale, trade } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Record, Schema } from "effect";

import { avalara } from "../src/Avalara.ts";
import plugin from "../src/index.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);

/** Rates in percent. */
const inPercent = Array.map((rate: number) => rate / 1000);

const detail = (rate: number, taxableAmount: number, more: object = {}) => ({ rate, taxableAmount, ...more });

/** The answer about two things: one taxed by the state and the city, with a fee, and one taxed on a part of its price. */
const estimated = json({
  code: "",
  totalTax: 163.5,
  lines: [
    { lineNumber: "0", details: [detail(0.065, 1000), detail(0.0385, 1000), detail(0.4, 1000, { isFee: true })] },
    { lineNumber: "1", details: [detail(0.0625, 800), detail(0.02, 800)] },
  ],
});

const usual: Readonly<Record<string, Reply>> = {
  "GET /api/v2/companies": json({ value: [{ companyCode: "OTHER" }, { companyCode: "DEFAULT" }] }),
  "POST /api/v2/transactions/create": estimated,
  "POST /api/v2/transactions/createoradjust": json({ code: "2026-0042", totalTax: 10.35 }, 201),
};

const settings = { accountId: "2000", licenseKey: "key", companyCode: "DEFAULT", taxCode: "SW050400", sandbox: false };

const opened = (answers: Readonly<Record<string, Reply>> = {}, changed: Partial<typeof settings> = {}) =>
  open(avalara, { ...settings, ...changed }, ({ method, url }) =>
    Option.getOrElse(Record.get({ ...usual, ...answers }, `${method} ${url.pathname}`), () => json({}, 404)),
  );

const read = Schema.decodeEffect(Schema.fromJsonString(Schema.Json));

const lastSent = Effect.fnUntraced(function* (received: Effect.Effect<ReadonlyArray<Received>>) {
  const { body } = yield* Effect.fromOption(Array.last(yield* received));
  return yield* read(body);
});

const seattle = {
  line1: "600 4th Ave",
  line2: "Floor 2",
  line3: "",
  city: "Seattle",
  region: "WA",
  postalCode: "98104",
  country: "US",
};

layer(database())("Avalara", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("tells the rate of each code at an address, without what is a sum for each piece", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened();
      assert.deepStrictEqual(inPercent(yield* service.rates(trade, ["", "SW050300"])), [10.35, 6.6]);
      const [first] = yield* received;
      assert.strictEqual(first?.url.host, "rest.avatax.com");
      assert.strictEqual(first?.url.search, "?%24include=Lines%2CDetails");
      assert.strictEqual(first?.headers["authorization"], "Basic MjAwMDprZXk=");
      assert.containSubset(yield* lastSent(received), {
        type: "SalesOrder",
        companyCode: "DEFAULT",
        date: "2026-03-04",
        currencyCode: "USD",
        addresses: { shipTo: seattle, billTo: seattle },
        lines: [
          { number: "0", quantity: 1, amount: 1000, taxCode: "SW050400" },
          { number: "1", quantity: 1, amount: 1000, taxCode: "SW050300" },
        ],
      });
    }),
  );

  it.effect("is told of a sale with the tax that was charged, and says what it has written down", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened();
      const untaxed = { kind: "untaxed", code: null, amount: amount(2_50), tax: amount(0) };
      const recorded = yield* service.sold({ ...sale, sold: [...sale.sold, untaxed] });
      assert.deepStrictEqual(recorded, { reference: "2026-0042", tax: 10_35 });
      assert.containSubset(yield* lastSent(received), {
        createTransactionModel: {
          type: "SalesInvoice",
          code: "2026-0042",
          date: "2026-03-11",
          commit: true,
          customerCode: sale.customer,
          lines: [
            {
              number: "usual",
              amount: 100,
              taxCode: "SW050400",
              taxOverride: { type: "TaxAmount", taxAmount: 10.35, reason: "Charged by wsctl" },
            },
            { number: "untaxed", amount: 2.5, taxCode: "NT", taxOverride: { type: "TaxAmount", taxAmount: 0 } },
          ],
        },
      });
    }),
  );

  it.effect("is told of a credit note in negative amounts, taxed as on the day of the invoice", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened({
        "POST /api/v2/transactions/createoradjust": json({ code: "K-1", totalTax: -5.17 }, 201),
      });
      const back = {
        ...sale,
        number: "K-1",
        sold: [{ kind: "usual", code: "", amount: amount(50_00), tax: amount(5_18) }],
      };
      const recorded = yield* service.returned(back, { number: sale.number, on: sale.on, reference: "2026-0042" });
      assert.deepStrictEqual(recorded, { reference: "K-1", tax: 5_17 });
      assert.containSubset(yield* lastSent(received), {
        createTransactionModel: {
          type: "ReturnInvoice",
          code: "K-1",
          referenceCode: "2026-0042",
          taxOverride: { type: "TaxDate", taxDate: "2026-03-04", reason: "Credit note" },
          lines: [{ number: "usual", quantity: 1, amount: -50, taxCode: "SW050400" }],
        },
      });
    }),
  );

  it.effect("learns that a customer is exempt", () =>
    Effect.gen(function* () {
      const { opened: service, received } = yield* opened();
      yield* service.sold({ ...sale, isExempt: true });
      assert.containSubset(yield* lastSent(received), { createTransactionModel: { exemptionNo: "EXEMPT" } });
    }),
  );

  it.effect("is tried with the company whose sales these are, and says what is wrong", () =>
    Effect.gen(function* () {
      const played = yield* opened({}, { sandbox: true });
      yield* played.opened.trial;
      assert.strictEqual((yield* played.received)[0]?.url.host, "sandbox-rest.avatax.com");
      const failing = Effect.fnUntraced(function* (reply: Reply, companyCode = "DEFAULT") {
        const { opened: service } = yield* opened({ "GET /api/v2/companies": reply }, { companyCode });
        const { detail: told, reason } = yield* Effect.flip(service.trial);
        return [reason, told];
      });
      assert.deepStrictEqual(yield* failing(json({ value: [{ companyCode: "DEFAULT" }] }), "default"), [
        "Refused",
        "There is no company with the code default at Avalara.",
      ]);
      assert.deepStrictEqual(yield* failing(json({}, 401)), [
        "Refused",
        "Avalara does not accept the account and the license key.",
      ]);
      const problem = {
        error: { code: "x", message: "No access.", details: [{ description: "Ask an administrator." }] },
      };
      assert.deepStrictEqual(yield* failing(json(problem, 403)), ["Refused", "No access. Ask an administrator."]);
      assert.deepStrictEqual(yield* failing(json({}, 502)), ["Unreachable", "The answer has the status 502."]);
    }),
  );
});
