import { assert, layer } from "@effect/vitest";
import { type Bookkeeper, Domain, Money } from "@nmnmcc/wsctl/plugin";
import {
  bill,
  buyer,
  database,
  json,
  open,
  payment,
  problemsOf,
  type Received,
  type Reply,
} from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, pipe, Record, Schema, String } from "effect";

import plugin from "../src/index.ts";
import { moneybird } from "../src/Moneybird.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);
const country = (code: string) => Domain.CountryCode.make(code);
const netherlands = country("NL");

/** A document of a company in the Netherlands for one in the same country. */
const dutch: Bookkeeper.Bill = {
  ...bill,
  taxed: [{ percent: 21, amount: amount(100_00), tax: amount(21_00) }],
  total: amount(121_00),
  taxedIn: netherlands,
  seller: netherlands,
  buyer: netherlands,
};

const settings = {
  token: "one",
  administration: "123",
  category: "Hosting",
  untaxed: "0% btw",
  reverseCharge: "Btw verlegd EU",
  outside: "Buiten de EU",
  payments: true,
};

const rate = (id: string, name: string, percentage: string | null, where: string | null = null) => ({
  id,
  administration_id: 123,
  name,
  percentage,
  tax_rate_type: "sales_invoice",
  active: true,
  country: where,
});

const invoice = {
  id: "801",
  reference: "2026-0042",
  total_price_incl_tax: "121.0",
  payments: [],
  attachments: [{ id: "1" }],
};

const contact = {
  id: "71",
  company_name: "Rechen GmbH",
  firstname: null,
  lastname: null,
  address1: "Unter den Linden 1",
  address2: null,
  zipcode: "10117",
  city: "Berlin",
  country: "DE",
  phone: "+493012345678",
  tax_number: "DE123456789",
  send_invoices_to_attention: "Ada",
  send_invoices_to_email: "ada@example.com",
};

/** What Moneybird answers by default: it knows nobody, and has no invoices. */
const usual: Readonly<Record<string, Reply>> = {
  "GET tax_rates": json([
    rate("21", "21% btw", "21.0"),
    rate("22", "0% btw", "0.0"),
    rate("23", "Btw verlegd EU", "0.0"),
    rate("24", "Buiten de EU", null),
    rate("25", "21% BE", "21.0", "BE"),
  ]),
  "GET ledger_accounts": json([
    { id: "30", name: "Hosting", account_type: "expenses" },
    { id: "31", name: "Hosting", account_type: "revenue" },
  ]),
  "GET external_sales_invoices": json([]),
  "GET external_sales_invoices/801": json(invoice),
  "POST external_sales_invoices": json({ ...invoice, attachments: [] }, 201),
  "POST external_sales_invoices/801/attachment": json({}),
  "POST external_sales_invoices/801/payments": json({ id: "901" }, 201),
  "DELETE external_sales_invoices/801/payments/901": { status: 204, body: null },
  "POST contacts": json(contact, 201),
  "PATCH contacts/71": json(contact),
};

/** A call by its method and what follows the administration. */
const callOf = (method: string, { pathname }: URL) =>
  pipe(pathname, String.replace("/api/v2/123/", ""), String.replace(/\.json$/u, ""), (path) => `${method} ${path}`);

const opened = Effect.fnUntraced(function* (
  answers: Readonly<Record<string, Reply>> = {},
  others: Partial<typeof settings> = {},
) {
  const { opened: program, received } = yield* open(moneybird, { ...settings, ...others }, ({ method, url }) =>
    Option.getOrElse(Record.get({ ...usual, ...answers }, callOf(method, url)), () => json({ error: "gone" }, 404)),
  );
  const calls = Effect.map(
    received,
    Array.map(({ method, url }) => callOf(method, url)),
  );
  return { program, received, calls };
});

const read = Schema.decodeEffect(Schema.fromJsonString(Schema.Json));

/** What the last request of its kind has sent. */
const sentTo = Effect.fnUntraced(function* (received: Effect.Effect<ReadonlyArray<Received>>, call: string) {
  const { body } = yield* Effect.fromOption(
    Array.findLast(yield* received, ({ method, url }) => callOf(method, url) === call),
  );
  return yield* read(body);
});

const Sent = Schema.Struct({
  external_sales_invoice: Schema.Struct({
    details_attributes: Schema.Array(Schema.Struct({ price: Schema.String, tax_rate_id: Schema.String })),
  }),
});

/** What is charged at which rate of Moneybird in what a document becomes. */
const detailsOf = Effect.fnUntraced(function* (one: Partial<Bookkeeper.Bill>) {
  const { program, received } = yield* opened();
  yield* program.enter({ ...dutch, ...one }, "71");
  const sent = yield* Schema.decodeUnknownEffect(Sent)(yield* sentTo(received, "POST external_sales_invoices"));
  return Array.map(sent.external_sales_invoice.details_attributes, ({ price, tax_rate_id }) => [price, tax_rate_id]);
});

/** Why a document is not entered. Nothing is there of it then. */
const refusalOf = Effect.fnUntraced(function* (one: Partial<Bookkeeper.Bill>, others: Partial<typeof settings> = {}) {
  const { calls, program } = yield* opened({}, others);
  const { detail, reason } = yield* Effect.flip(program.enter({ ...dutch, ...one }, "71"));
  assert.strictEqual(reason, "Refused");
  assert.isFalse(Array.some(yield* calls, String.startsWith("POST")));
  return detail;
});

const untaxed = { taxed: [], untaxed: amount(100_00), total: amount(100_00), taxedIn: null };
const reversed = {
  taxed: [{ percent: 0, amount: amount(100_00), tax: amount(0) }],
  total: amount(100_00),
  taxedIn: null,
  isReverseCharge: true,
};

const pay = (program: Bookkeeper.Bookkeeper, one: Partial<Bookkeeper.Payment> = {}) =>
  program.pay === undefined
    ? Effect.die("It takes no payments.")
    : program.pay({ ...payment, amount: amount(121_00), ...one }, "801");

/** An invoice that has a payment already. */
const withPayment = (price: string) => ({
  "GET external_sales_invoices/801": json({
    ...invoice,
    payments: [{ id: "901", transaction_identifier: "pi_42", price }],
  }),
});

layer(database())("Moneybird", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("gets an invoice with its category, its rate and its PDF", () =>
    Effect.gen(function* () {
      const { calls, program, received } = yield* opened();
      assert.deepStrictEqual(yield* program.enter(dutch, "71"), { id: "801", address: null });
      assert.deepStrictEqual(yield* calls, [
        "GET tax_rates",
        "GET ledger_accounts",
        "GET external_sales_invoices",
        "POST external_sales_invoices",
        "POST external_sales_invoices/801/attachment",
      ]);
      const [first, , third] = yield* received;
      assert.strictEqual(first?.headers["authorization"], "Bearer one");
      assert.strictEqual(third?.url.searchParams.get("filter"), "contact_id:71,period:20260304..20260304,state:all");
      assert.deepStrictEqual(yield* sentTo(received, "POST external_sales_invoices"), {
        external_sales_invoice: {
          contact_id: "71",
          reference: "2026-0042",
          date: "2026-03-04",
          due_date: "2026-03-18",
          currency: "EUR",
          prices_are_incl_tax: true,
          source: "wsctl",
          details_attributes: [
            { description: "2026-0042", price: "121.00", tax_rate_id: "21", ledger_account_id: "31" },
          ],
        },
      });
    }),
  );

  it.effect("gets a credit note as less than nothing, with the invoice that it corrects", () =>
    Effect.gen(function* () {
      const { program, received } = yield* opened({}, { category: "" });
      const note = { kind: "credit_note", number: "K-1", corrects: "2026-0042", dueOn: null } as const;
      yield* program.enter({ ...dutch, ...note }, "71");
      const sent = yield* sentTo(received, "POST external_sales_invoices");
      assert.containSubset(sent, {
        external_sales_invoice: {
          reference: "K-1",
          details_attributes: [{ description: "K-1 (2026-0042)", price: "-121.00", tax_rate_id: "21" }],
        },
      });
      assert.notNestedProperty(sent, "external_sales_invoice.due_date");
      assert.notNestedProperty(sent, "external_sales_invoice.details_attributes[0].ledger_account_id");
    }),
  );

  it.effect("has an invoice once, also if an answer was lost, and then gets only the PDF that it lacks", () =>
    Effect.gen(function* () {
      const whole = yield* opened({ "GET external_sales_invoices": json([invoice]) });
      assert.deepStrictEqual(yield* whole.program.enter(dutch, "71"), { id: "801", address: null });
      assert.isFalse(Array.some(yield* whole.calls, String.startsWith("POST")));
      const lacking = yield* opened({ "GET external_sales_invoices": json([{ ...invoice, attachments: [] }]) });
      yield* lacking.program.enter(dutch, "71");
      assert.deepStrictEqual(Array.filter(yield* lacking.calls, String.startsWith("POST")), [
        "POST external_sales_invoices/801/attachment",
      ]);
    }),
  );

  it.effect("charges each part at the rate of where its tax goes, and what has none at those of the settings", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* detailsOf({ untaxed: amount(5_00), total: amount(126_00) }), [
        ["121.00", "21"],
        ["5.00", "22"],
      ]);
      assert.deepStrictEqual(yield* detailsOf({ buyer: country("BE"), taxedIn: country("BE") }), [["121.00", "25"]]);
      assert.deepStrictEqual(yield* detailsOf(untaxed), [["100.00", "22"]]);
      assert.deepStrictEqual(yield* detailsOf({ ...reversed, buyer: country("DE") }), [["100.00", "23"]]);
      assert.deepStrictEqual(yield* detailsOf({ ...reversed, buyer: country("CH") }), [["100.00", "24"]]);
      assert.deepStrictEqual(yield* detailsOf({ ...untaxed, buyer: country("US") }), [["100.00", "24"]]);
    }),
  );

  it.effect("gets nothing that would be only nearly right", () =>
    Effect.gen(function* () {
      assert.include(yield* refusalOf({ advance: amount(10_00) }), "in advance");
      assert.include(yield* refusalOf({ seller: country("BE") }), "companies in the Netherlands");
      assert.include(yield* refusalOf({ buyer: country("DE"), taxedIn: country("DE") }), "21 % for DE");
      assert.include(yield* refusalOf(reversed), "owes the tax");
      assert.include(yield* refusalOf(untaxed, { untaxed: "" }), "without tax");
      assert.include(yield* refusalOf(untaxed, { untaxed: "Geen" }), "is called Geen");
      const byLine = [{ percent: 21, amount: amount(100_00), tax: amount(21_03) }];
      assert.include(yield* refusalOf({ taxed: byLine, total: amount(121_03) }), "rounded for each line");
    }),
  );

  it.effect("knows whoever pays by the customer number, and changes only what is different now", () =>
    Effect.gen(function* () {
      const fresh = yield* opened();
      assert.strictEqual(yield* fresh.program.customer(buyer, null), "71");
      assert.deepStrictEqual(yield* fresh.calls, ["GET contacts/customer_id/wsctl-1001", "POST contacts"]);
      const { id, ...told } = contact;
      assert.deepStrictEqual(yield* sentTo(fresh.received, "POST contacts"), {
        contact: { ...told, customer_id: "wsctl-1001" },
      });

      const known = yield* opened({ "GET contacts/71": json(contact) });
      assert.strictEqual(yield* known.program.customer(buyer, id), "71");
      assert.deepStrictEqual(yield* known.calls, ["GET contacts/71"]);
      yield* known.program.customer({ ...buyer, company: "", taxId: "" }, id);
      assert.deepStrictEqual(yield* sentTo(known.received, "PATCH contacts/71"), {
        contact: { company_name: null, lastname: "Ada", tax_number: null, send_invoices_to_attention: null },
      });
      // Of whoever was erased nothing more is told, and what is there stays.
      yield* known.program.customer({ ...buyer, name: "Erased", email: null, phone: null, where: null }, id);
      assert.deepStrictEqual(yield* sentTo(known.received, "PATCH contacts/71"), {
        contact: { send_invoices_to_attention: "Erased" },
      });

      const gone = yield* opened({ "GET contacts/customer_id/wsctl-1001": json(contact) });
      assert.strictEqual(yield* gone.program.customer(buyer, "70"), "71");
      assert.deepStrictEqual(yield* gone.calls, ["GET contacts/70", "GET contacts/customer_id/wsctl-1001"]);
    }),
  );

  const paying = "POST external_sales_invoices/801/payments";
  it.effect("gets a payment with the reference by which the money can be found at the bank, and only once", () =>
    Effect.gen(function* () {
      const { program, received } = yield* opened();
      yield* pay(program);
      assert.deepStrictEqual(yield* sentTo(received, paying), {
        payment: { payment_date: "2026-03-06", price: "121.00", transaction_identifier: "pi_42" },
      });
      const again = yield* opened(withPayment("121.0"));
      yield* pay(again.program);
      assert.notInclude(yield* again.calls, paying);
      // What goes back can have the same reference.
      yield* pay(again.program, { amount: amount(-121_00) });
      assert.containSubset(yield* sentTo(again.received, paying), { payment: { price: "-121.00" } });
    }),
  );

  it.effect("has a payment no more that was taken back, unless only a part of it was", () =>
    Effect.gen(function* () {
      const removing = "DELETE external_sales_invoices/801/payments/901";
      const back = { amount: amount(-121_00), reference: "back", strikes: payment };
      const { calls, program } = yield* opened(withPayment("121.0"));
      yield* pay(program, back);
      assert.include(yield* calls, removing);
      const gone = yield* opened();
      yield* pay(gone.program, back);
      assert.deepStrictEqual(yield* gone.calls, ["GET external_sales_invoices/801"]);
      const partly = yield* opened(withPayment("150.0"));
      assert.strictEqual((yield* Effect.flip(pay(partly.program, back))).reason, "Refused");
    }),
  );

  it.effect("is told of no payments if the settings do not want that", () =>
    Effect.gen(function* () {
      const { program } = yield* opened({}, { payments: false });
      assert.isUndefined(program.pay);
    }),
  );

  it.effect("says what is wrong with the settings, and what Moneybird says", () =>
    Effect.gen(function* () {
      const tried = Effect.fnUntraced(function* (
        answers: Readonly<Record<string, Reply>>,
        others: Partial<typeof settings> = {},
      ) {
        const { program } = yield* opened(answers, others);
        const { detail, reason } = yield* Effect.flip(program.trial ?? Effect.die("It can be tried."));
        return [reason, detail];
      });
      assert.deepStrictEqual(yield* tried({ "GET tax_rates": json({ error: "?" }, 401) }), [
        "Refused",
        "Moneybird does not accept the API token.",
      ]);
      assert.deepStrictEqual(yield* tried({}, { outside: "Nergens" }), [
        "Refused",
        "Moneybird has no active VAT rate for sales that is called Nergens.",
      ]);
      assert.deepStrictEqual(yield* tried({}, { category: "Domeinen" }), [
        "Refused",
        "Moneybird has no category for revenue that is called Domeinen.",
      ]);
      assert.deepStrictEqual(yield* tried({ "GET tax_rates": json({}, 429) }), [
        "Unreachable",
        "The answer has the status 429.",
      ]);
      const { program } = yield* opened({
        "POST external_sales_invoices": json({ error: { contact: ["can't be blank"], date: ["is invalid"] } }, 400),
      });
      const { detail } = yield* Effect.flip(program.enter(dutch, "71"));
      assert.strictEqual(detail, "contact: can't be blank. date: is invalid");
    }),
  );

  it.effect("finds a rate that is on a later page", () =>
    Effect.gen(function* () {
      const others = Array.makeBy(100, (index) => rate(`o${index}`, `Other ${index}`, "1.0"));
      const { opened: program, received } = yield* open(moneybird, settings, ({ method, url }) =>
        String.endsWith("/tax_rates.json")(url.pathname) && url.searchParams.get("page") === "1"
          ? json(others)
          : Option.getOrElse(Record.get(usual, callOf(method, url)), () => json({}, 404)),
      );
      yield* program.trial ?? Effect.die("It can be tried.");
      assert.lengthOf(
        Array.filter(yield* received, ({ url }) => String.endsWith("/tax_rates.json")(url.pathname)),
        2,
      );
    }),
  );
});
