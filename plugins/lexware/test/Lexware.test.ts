import { assert, layer } from "@effect/vitest";
import { type Bookkeeper, Domain, Money } from "@nmnmcc/wsctl/plugin";
import { bill, buyer, database, json, open, problemsOf, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Fiber, Option, Record, Schema, String } from "effect";
import { TestClock } from "effect/testing";

import plugin from "../src/index.ts";
import { lexware } from "../src/Lexware.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);
const country = (code: string) => Domain.CountryCode.make(code);

/** What Lexware Office answers by default: it knows nobody and has no vouchers. */
const usual: Readonly<Record<string, Reply>> = {
  "GET /v1/profile": json({ smallBusiness: false, taxType: "net", companyName: "Rechen GmbH" }),
  "GET /v1/contacts": json({ content: [] }),
  "POST /v1/contacts": json({ id: "c-1", version: 1 }),
  "GET /v1/voucherlist": json({ content: [] }),
  "POST /v1/vouchers": json({ id: "v-1", version: 1 }),
  "POST /v1/vouchers/v-1/files": json({ id: "f-1" }),
};

const opened = (answers: Readonly<Record<string, Reply>> = {}) =>
  open(lexware, { apiKey: "one" }, ({ method, url }) =>
    Option.getOrElse(Record.get({ ...usual, ...answers }, `${method} ${url.pathname}`), () => json({}, 404)),
  );

const read = Schema.decodeEffect(Schema.fromJsonString(Schema.Json));

/** What the last request of its kind has sent. */
const sentTo = Effect.fnUntraced(function* (received: Effect.Effect<ReadonlyArray<Received>>, call: string) {
  const { body } = yield* Effect.fromOption(
    Array.findLast(yield* received, ({ method, url }) => `${method} ${url.pathname}` === call),
  );
  return yield* read(body);
});

/** The voucher that a bill becomes, by its category and its taxes. */
const itemsOf = Effect.fnUntraced(function* (
  one: Partial<Bookkeeper.Bill>,
  answers: Readonly<Record<string, Reply>> = {},
) {
  const { opened: program, received } = yield* opened(answers);
  yield* program.enter({ ...bill, ...one }, "c-1");
  const Sent = Schema.Struct({
    voucherItems: Schema.Array(
      Schema.Struct({
        amount: Schema.Finite,
        taxAmount: Schema.Finite,
        taxRatePercent: Schema.Finite,
        categoryId: Schema.String,
      }),
    ),
  });
  const { voucherItems } = yield* Schema.decodeUnknownEffect(Sent)(yield* sentTo(received, "POST /v1/vouchers"));
  return Array.map(voucherItems, ({ amount: gross, categoryId, taxAmount, taxRatePercent }) => [
    String.slice(0, 8)(categoryId),
    gross,
    taxAmount,
    taxRatePercent,
  ]);
});

/** How a voucher fails to be entered if Lexware Office answers so. */
const failing = Effect.fnUntraced(function* (reply: Reply) {
  const { opened: program } = yield* opened({ "POST /v1/vouchers": reply });
  const { detail, reason } = yield* Effect.flip(program.enter(bill, "c-1"));
  return [reason, detail];
});

const contact = {
  id: "c-7",
  version: 3,
  roles: { customer: { number: 10_307 } },
  company: { name: "Rechen GmbH", vatRegistrationId: "DE123456789", contactPersons: [{ lastName: "Ada" }] },
  addresses: {
    billing: [{ street: "Unter den Linden 1", zip: "10117", city: "Berlin", countryCode: "DE" }],
    shipping: [{ countryCode: "AT" }],
  },
  emailAddresses: { business: ["ada@example.com"] },
  phoneNumbers: { business: ["+493012345678"] },
  note: "Pays late",
};

layer(database())("Lexware Office", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("gets an invoice as an open voucher with its PDF", () =>
    Effect.gen(function* () {
      const { calls, opened: program, received } = yield* opened();
      const { address } = yield* program.enter(bill, "c-1");
      assert.strictEqual(address, "https://app.lexware.de/permalink/vouchers/view/v-1");
      assert.deepStrictEqual(yield* calls, [
        "GET /v1/profile",
        "GET /v1/voucherlist",
        "POST /v1/vouchers",
        "POST /v1/vouchers/v-1/files",
      ]);
      const [first, list] = yield* received;
      assert.strictEqual(first?.headers["authorization"], "Bearer one");
      assert.strictEqual(list?.url.search, "?voucherType=salesinvoice&voucherStatus=any&voucherNumber=2026-0042");
      assert.deepStrictEqual(yield* sentTo(received, "POST /v1/vouchers"), {
        type: "salesinvoice",
        voucherNumber: "2026-0042",
        voucherDate: "2026-03-04",
        dueDate: "2026-03-18",
        totalGrossAmount: 119,
        totalTaxAmount: 19,
        taxType: "gross",
        contactId: "c-1",
        voucherItems: [
          { amount: 119, taxAmount: 19, taxRatePercent: 19, categoryId: "8f8664a0-fd86-11e1-a21f-0800200c9a66" },
        ],
      });
    }),
  );

  it.effect("gets a credit note as one that says which invoice it corrects", () =>
    Effect.gen(function* () {
      const { opened: program, received } = yield* opened();
      yield* program.enter({ ...bill, kind: "credit_note", number: "K-1", corrects: "2026-0042", dueOn: null }, "c-1");
      const sent = yield* sentTo(received, "POST /v1/vouchers");
      assert.containSubset(sent, { type: "salescreditnote", voucherNumber: "K-1", remark: "Zu Rechnung 2026-0042" });
      assert.notProperty(sent, "dueDate");
    }),
  );

  it.effect("has a voucher once, also if an answer was lost, and then gets only the PDF that it lacks", () =>
    Effect.gen(function* () {
      const list = json({ content: [{ id: "v-1", voucherNumber: "2026-0042" }] });
      const lacking = yield* opened({ "GET /v1/voucherlist": list, "GET /v1/vouchers/v-1": json({ files: [] }) });
      yield* lacking.opened.enter(bill, "c-1");
      assert.deepStrictEqual(Array.takeRight(yield* lacking.calls, 2), [
        "GET /v1/vouchers/v-1",
        "POST /v1/vouchers/v-1/files",
      ]);
      const whole = yield* opened({ "GET /v1/voucherlist": list, "GET /v1/vouchers/v-1": json({ files: ["f-1"] }) });
      yield* whole.opened.enter(bill, "c-1");
      assert.deepStrictEqual(Array.takeRight(yield* whole.calls, 1), ["GET /v1/vouchers/v-1"]);
      // The list also has vouchers whose number only contains the one that it is asked for.
      const other = yield* opened({
        "GET /v1/voucherlist": json({ content: [{ id: "v-9", voucherNumber: "2026-00421" }] }),
      });
      yield* other.opened.enter(bill, "c-1");
      assert.include(yield* other.calls, "POST /v1/vouchers");
    }),
  );

  it.effect("books revenue by who owes the tax and where", () =>
    Effect.gen(function* () {
      const there = { "GET /v1/profile": json({ smallBusiness: false, distanceSalesPrinciple: "DESTINATION" }) };
      const small = { "GET /v1/profile": json({ smallBusiness: true }) };
      const free = { taxed: [], untaxed: amount(100_00), total: amount(100_00) };
      const owed = {
        ...free,
        taxed: [{ percent: 0, amount: amount(100_00), tax: amount(0) }],
        untaxed: amount(0),
        isReverseCharge: true,
      };
      const austrian = { taxed: [{ percent: 20, amount: amount(100_00), tax: amount(20_00) }], total: amount(120_00) };
      assert.deepStrictEqual(yield* itemsOf({ buyer: country("AT") }), [["d73b880f", 119, 19, 19]]);
      assert.deepStrictEqual(yield* itemsOf({ ...austrian, buyer: country("AT") }, there), [["7ecea006", 120, 20, 20]]);
      assert.deepStrictEqual(yield* itemsOf({ ...owed, buyer: country("AT") }), [["380a20cb", 100, 0, 0]]);
      assert.deepStrictEqual(yield* itemsOf({ ...free, buyer: country("US") }), [["ef5b1a6e", 100, 0, 0]]);
      assert.deepStrictEqual(yield* itemsOf({ buyer: country("CH") }), [["8f8664a0", 119, 19, 19]]);
      assert.deepStrictEqual(yield* itemsOf(free, small), [["f5c7fee8", 100, 0, 0]]);
      // What is not taxed stands beside what is.
      assert.deepStrictEqual(yield* itemsOf({ untaxed: amount(5_00), total: amount(124_00) }), [
        ["8f8664a0", 119, 19, 19],
        ["8f8664a0", 5, 0, 0],
      ]);
      const rates = {
        taxed: [
          { percent: 19, amount: amount(100_00), tax: amount(19_00) },
          { percent: 7, amount: amount(10_00), tax: amount(70) },
        ],
        total: amount(129_70),
      };
      assert.deepStrictEqual(yield* itemsOf(rates), [
        ["8f8664a0", 119, 19, 19],
        ["8f8664a0", 10.7, 0.7, 7],
      ]);
    }),
  );

  it.effect("leaves to people what it has no place for", () =>
    Effect.gen(function* () {
      const { calls, opened: program } = yield* opened();
      const refused = (one: Partial<Bookkeeper.Bill>) =>
        Effect.map(Effect.flip(program.enter({ ...bill, ...one }, "c-1")), ({ reason }) => reason);
      assert.strictEqual(yield* refused({ secondTax: amount(9_98) }), "Refused");
      assert.strictEqual(yield* refused({ advance: amount(10_00) }), "Refused");
      assert.strictEqual(yield* refused({ isReverseCharge: true }), "Refused");
      const computed = [{ percent: null, amount: amount(100_00), tax: amount(8_25) }];
      assert.strictEqual(yield* refused({ taxed: computed, total: amount(108_25) }), "Refused");
      assert.deepStrictEqual(yield* calls, []);
    }),
  );

  it.effect("knows a new buyer as a company with a person, or as a person", () =>
    Effect.gen(function* () {
      const { opened: program, received } = yield* opened();
      assert.strictEqual(yield* program.customer(buyer, null), "c-1");
      assert.deepStrictEqual(yield* sentTo(received, "POST /v1/contacts"), {
        version: 0,
        roles: { customer: {} },
        company: { name: "Rechen GmbH", vatRegistrationId: "DE123456789", contactPersons: [{ lastName: "Ada" }] },
        addresses: { billing: [{ street: "Unter den Linden 1", zip: "10117", city: "Berlin", countryCode: "DE" }] },
        emailAddresses: { business: ["ada@example.com"] },
        phoneNumbers: { business: ["+493012345678"] },
      });
      yield* program.customer({ ...buyer, company: "", taxId: "", email: null, phone: null, where: null }, null);
      assert.deepStrictEqual(yield* sentTo(received, "POST /v1/contacts"), {
        version: 0,
        roles: { customer: {} },
        person: { lastName: "Ada" },
      });
    }),
  );

  it.effect("finds a buyer who is among the contacts already, by the address and the name", () =>
    Effect.gen(function* () {
      const other = { ...contact, id: "c-6", company: { name: "Another GmbH" } };
      const { calls, opened: program } = yield* opened({ "GET /v1/contacts": json({ content: [other, contact] }) });
      assert.strictEqual(yield* program.customer(buyer, null), "c-7");
      assert.deepStrictEqual(yield* calls, ["GET /v1/contacts"]);
    }),
  );

  it.effect("finds nobody whose address only looks like the one of the buyer", () =>
    Effect.gen(function* () {
      const having = (email: string) => ({ ...contact, emailAddresses: { business: [email] } });
      const found = json({ content: [having("nada@example.com"), having("ada@example.com.au")] });
      const { opened: program } = yield* opened({ "GET /v1/contacts": found });
      assert.strictEqual(yield* program.customer(buyer, null), "c-1");
      // A person of a company can have an address of their own.
      const company = { ...contact.company, contactPersons: [{ lastName: "Ada", emailAddress: "Ada@Example.com" }] };
      const colleague = { ...having("office@example.com"), company };
      const other = yield* opened({
        "GET /v1/contacts": json({ content: [colleague] }),
        "PUT /v1/contacts/c-7": json({ id: "c-7" }),
      });
      assert.strictEqual(yield* other.opened.customer(buyer, null), "c-7");
    }),
  );

  it.effect("is asked for what it reads as a pattern or as HTML in the form that it wants", () =>
    Effect.gen(function* () {
      const { opened: program, received } = yield* opened();
      yield* program.customer({ ...buyer, email: Domain.Email.make("a_b&100%@example.com") }, null);
      yield* program.enter({ ...bill, number: "R&D_7" }, "c-1");
      const asked = Array.map(yield* received, ({ url }) => url.searchParams);
      assert.strictEqual(asked[0]?.get("email"), "a\\_b&amp;100\\%@example.com");
      const list = Array.findFirst(yield* received, ({ url }) => url.pathname === "/v1/voucherlist");
      assert.strictEqual(Option.getOrThrow(list).url.searchParams.get("voucherNumber"), "R&amp;D_7");
    }),
  );

  it.effect("brings a contact up to date and keeps what else is known of it", () =>
    Effect.gen(function* () {
      const answers = {
        "GET /v1/contacts/c-7": json(contact),
        "PUT /v1/contacts/c-7": json({ id: "c-7", version: 4 }),
      };
      const { calls, opened: program, received } = yield* opened(answers);
      assert.strictEqual(yield* program.customer(buyer, "c-7"), "c-7");
      assert.deepStrictEqual(yield* calls, ["GET /v1/contacts/c-7"]);
      yield* program.customer({ ...buyer, company: "Rechen AG", taxId: "DE 987 654 321" }, "c-7");
      assert.deepStrictEqual(yield* sentTo(received, "PUT /v1/contacts/c-7"), {
        ...contact,
        company: { ...contact.company, name: "Rechen AG", vatRegistrationId: "DE987654321" },
      });
    }),
  );

  it.effect("leaves a contact alone that can only be changed there", () =>
    Effect.gen(function* () {
      const several = { ...contact, emailAddresses: { business: ["ada@example.com", "books@example.com"] } };
      const { calls, opened: program } = yield* opened({ "GET /v1/contacts/c-7": json(several) });
      assert.strictEqual(yield* program.customer({ ...buyer, company: "Rechen AG" }, "c-7"), "c-7");
      assert.deepStrictEqual(yield* calls, ["GET /v1/contacts/c-7"]);
    }),
  );

  it.effect("makes a contact anew that is gone, or that was a person and is a company", () =>
    Effect.gen(function* () {
      const gone = yield* opened();
      assert.strictEqual(yield* gone.opened.customer(buyer, "c-7"), "c-1");
      const person = { id: "c-7", version: 1, person: { firstName: "Ada", lastName: "Lovelace" } };
      const other = yield* opened({ "GET /v1/contacts/c-7": json(person) });
      assert.strictEqual(yield* other.opened.customer(buyer, "c-7"), "c-1");
    }),
  );

  it.effect("says what is wrong in its words, and is asked again if that passes", () =>
    Effect.gen(function* () {
      const issues = { IssueList: [{ i18nKey: "missing_entity", source: "voucherDate", type: "validation_failure" }] };
      assert.deepStrictEqual(yield* failing(json(issues, 406)), ["Refused", "voucherDate: missing_entity"]);
      assert.deepStrictEqual(yield* failing(json({ message: "Unauthorized" }, 401)), [
        "Refused",
        "Lexware Office does not accept the API key.",
      ]);
      assert.deepStrictEqual(yield* failing(json({ message: "Endpoint request timed out" }, 504)), [
        "Unreachable",
        "Endpoint request timed out",
      ]);
    }),
  );

  it.effect("waits when it was asked too often, and gives up after some time", () =>
    Effect.gen(function* () {
      const { calls, opened: program } = yield* opened({ "GET /v1/profile": json({ message: "Too many" }, 429) });
      assert(program.trial !== undefined);
      const trying = yield* Effect.forkChild(Effect.flip(program.trial));
      yield* TestClock.adjust("20 seconds");
      assert.strictEqual((yield* Fiber.join(trying)).reason, "Unreachable");
      assert.strictEqual((yield* calls).length, 5);
    }),
  );
});
