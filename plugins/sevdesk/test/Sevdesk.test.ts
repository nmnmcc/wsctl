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
import { Array, Effect, Option, Record, Redacted, Schema, String, Struct } from "effect";

import plugin from "../src/index.ts";
import { sevdesk } from "../src/Sevdesk.ts";

const amount = (value: number) => Money.Amount.Amount.make(value);
const country = (code: string) => Domain.CountryCode.make(code);

const objects = (...found: ReadonlyArray<Schema.Json>) => json({ objects: found });

/** What sevdesk says of an account that can be used for what the tax rules with these numbers are for. */
const guide = (...rules: ReadonlyArray<number>) =>
  objects({
    accountDatevId: 3627,
    accountNumber: "4400",
    accountName: "Umsatzerlöse",
    allowedTaxRules: Array.map(rules, (id) => ({ id, name: `RULE_${id}`, taxRates: ["ZERO", "NINETEEN"] })),
    allowedReceiptTypes: ["REVENUE"],
  });

/** What sevdesk answers by default: it knows nobody, and has no receipts and no transactions. */
const usual: Readonly<Record<string, Reply>> = {
  "GET /api/v1/ReceiptGuidance/forAccountNumber": guide(1, 2, 3, 4, 5, 17),
  "GET /api/v1/CheckAccount": objects(
    { id: "11", name: "wsctl", type: "offline" },
    { id: "12", name: "wsctl", type: "online" },
  ),
  "GET /api/v1/Contact": objects(),
  "POST /api/v1/Contact": json({ objects: { id: "71", objectName: "Contact" } }, 201),
  "PUT /api/v1/Contact/71": json({ objects: { id: "71" } }),
  "GET /api/v1/Voucher": objects(),
  "POST /api/v1/Voucher/Factory/uploadTempFile": json({ objects: { filename: "f019.pdf", pages: 1 } }, 201),
  "POST /api/v1/Voucher/Factory/saveVoucher": json({ objects: { voucher: { id: "501" }, voucherPos: [] } }, 201),
  "GET /api/v1/Voucher/501": objects({ id: "501", description: "2026-0042", sumGross: "119", paidAmount: 0 }),
  "GET /api/v1/CheckAccountTransaction": objects(),
  "POST /api/v1/CheckAccountTransaction": json({ objects: { id: "901" } }, 201),
  "PUT /api/v1/Voucher/501/bookAmount": json({ id: "2", objectName: "VoucherLog" }),
};

const opened = (answers: Readonly<Record<string, Reply>> = {}, payments = "wsctl") =>
  open(sevdesk, { apiKey: "one", account: 4400, payments }, ({ method, url }) =>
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

const Sent = Schema.Struct({
  voucher: Schema.Struct({ taxRule: Schema.Struct({ id: Schema.String }) }),
  voucherPosSave: Schema.Array(
    Schema.Struct({ taxRate: Schema.Finite, net: Schema.Boolean, sumNet: Schema.Finite, sumGross: Schema.Finite }),
  ),
});

/** The tax rule and the positions of the receipt that a document becomes. */
const receiptOf = Effect.fnUntraced(function* (
  one: Partial<Bookkeeper.Bill>,
  answers: Readonly<Record<string, Reply>> = {},
) {
  const { opened: program, received } = yield* opened(answers);
  yield* program.enter({ ...bill, ...one }, "71");
  const sent = yield* sentTo(received, "POST /api/v1/Voucher/Factory/saveVoucher");
  const { voucher, voucherPosSave } = yield* Schema.decodeUnknownEffect(Sent)(sent);
  return [voucher.taxRule.id, ...Array.map(voucherPosSave, Struct.pick(["taxRate", "net", "sumNet", "sumGross"]))];
});

/** Why a document does not become a receipt. Nothing is there of it then, also not its file. */
const refusalOf = Effect.fnUntraced(function* (
  one: Partial<Bookkeeper.Bill>,
  answers: Readonly<Record<string, Reply>> = {},
) {
  const { calls, opened: program } = yield* opened(answers);
  const { detail, reason } = yield* Effect.flip(program.enter({ ...bill, ...one }, "71"));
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
const position = { taxRate: 0, net: false, sumNet: 100, sumGross: 100 };

const pay = (program: Bookkeeper.Bookkeeper, one: Partial<Bookkeeper.Payment> = {}) =>
  program.pay === undefined ? Effect.die("It takes no payments.") : program.pay({ ...payment, ...one }, "501");

layer(database())("sevdesk", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("gets an invoice as an open receipt with its PDF", () =>
    Effect.gen(function* () {
      const { calls, opened: program, received } = yield* opened();
      assert.deepStrictEqual(yield* program.enter(bill, "71"), { id: "501", address: null });
      assert.deepStrictEqual(yield* calls, [
        "GET /api/v1/Voucher",
        "GET /api/v1/ReceiptGuidance/forAccountNumber",
        "POST /api/v1/Voucher/Factory/uploadTempFile",
        "POST /api/v1/Voucher/Factory/saveVoucher",
      ]);
      const [first, second] = yield* received;
      const key = first?.headers["authorization"];
      assert.strictEqual(Redacted.isRedacted(key) ? Redacted.value(key) : key, "one");
      assert.strictEqual(second?.url.search, "?accountNumber=4400");
      assert.deepStrictEqual(yield* sentTo(received, "POST /api/v1/Voucher/Factory/saveVoucher"), {
        voucher: {
          objectName: "Voucher",
          mapAll: true,
          voucherDate: "04.03.2026",
          supplier: { id: 71, objectName: "Contact" },
          description: "2026-0042",
          status: 100,
          taxRule: { id: "1", objectName: "TaxRule" },
          creditDebit: "D",
          voucherType: "VOU",
          currency: "EUR",
          paymentDeadline: "18.03.2026",
        },
        voucherPosSave: [
          {
            objectName: "VoucherPos",
            mapAll: true,
            accountDatev: { id: 3627, objectName: "AccountDatev" },
            taxRate: 19,
            net: false,
            sumNet: 100,
            sumGross: 119,
            comment: null,
          },
        ],
        voucherPosDelete: null,
        filename: "f019.pdf",
      });
    }),
  );

  it.effect("gets a credit note as less than nothing, with the invoice that it corrects", () =>
    Effect.gen(function* () {
      const { opened: program, received } = yield* opened();
      yield* program.enter({ ...bill, kind: "credit_note", number: "K-1", corrects: "2026-0042", dueOn: null }, "71");
      const sent = yield* sentTo(received, "POST /api/v1/Voucher/Factory/saveVoucher");
      assert.containSubset(sent, {
        voucher: { description: "K-1" },
        voucherPosSave: [{ sumNet: -100, sumGross: -119, comment: "Zu Rechnung 2026-0042" }],
      });
      assert.notNestedProperty(sent, "voucher.paymentDeadline");
    }),
  );

  it.effect("has a receipt once, also if an answer was lost", () =>
    Effect.gen(function* () {
      const receipt = { id: "501", description: "2026-0042", sumGross: "119", paidAmount: null };
      const { calls, opened: program } = yield* opened({
        "GET /api/v1/Voucher": objects({ ...receipt, id: "500", description: "12026-0042" }, receipt),
      });
      assert.deepStrictEqual(yield* program.enter(bill, "71"), { id: "501", address: null });
      assert.deepStrictEqual(yield* calls, ["GET /api/v1/Voucher"]);
      // A credit note can have the same number.
      const { id } = yield* program.enter({ ...bill, kind: "credit_note" }, "71");
      assert.strictEqual(id, "501");
      assert.include(yield* calls, "POST /api/v1/Voucher/Factory/saveVoucher");
    }),
  );

  it.effect("gets a tax rule by who buys where, as far as the account allows it", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* receiptOf({ ...bill, untaxed: amount(5_00), total: amount(124_00) }), [
        "1",
        { taxRate: 19, net: false, sumNet: 100, sumGross: 119 },
        { ...position, sumNet: 5, sumGross: 5 },
      ]);
      assert.deepStrictEqual(yield* receiptOf(untaxed), ["1", position]);
      assert.deepStrictEqual(yield* receiptOf({ ...untaxed, buyer: country("CH") }), ["17", position]);
      assert.deepStrictEqual(yield* receiptOf({ ...reversed, buyer: country("CH") }), ["17", position]);
      assert.deepStrictEqual(yield* receiptOf(reversed), ["5", position]);
      const small = { "GET /api/v1/ReceiptGuidance/forAccountNumber": guide(11) };
      assert.deepStrictEqual(yield* receiptOf(untaxed, small), ["11", position]);

      const elsewhere = {
        buyer: country("AT"),
        taxedIn: country("AT"),
        taxed: [{ percent: 20, amount: amount(100_00), tax: amount(20_00) }],
        total: amount(120_00),
      };
      assert.include(yield* refusalOf(elsewhere), "tax rule 19");
      assert.include(yield* refusalOf({ ...reversed, buyer: country("AT") }), "tax rule 21");
      assert.include(yield* refusalOf(bill, small), "tax rule 1 ");
      const all = { "GET /api/v1/ReceiptGuidance/forAccountNumber": guide(1, 19, 21) };
      assert.deepStrictEqual(yield* receiptOf({ ...reversed, buyer: country("AT") }, all), ["21", position]);
      assert.deepStrictEqual(yield* receiptOf(elsewhere, all), [
        "19",
        { taxRate: 20, net: false, sumNet: 100, sumGross: 120 },
      ]);
    }),
  );

  it.effect("gets nothing that would be only nearly right", () =>
    Effect.gen(function* () {
      assert.include(yield* refusalOf({ advance: amount(10_00) }), "in advance");
      assert.include(yield* refusalOf({ seller: country("AT") }), "law of Germany");
      assert.include(yield* refusalOf({ buyer: country("CH"), taxedIn: country("CH") }), "another country");
      assert.include(yield* refusalOf({ buyer: country("AT"), taxedIn: null }), "another country");
      const byLine = [{ percent: 19, amount: amount(100_00), tax: amount(19_03) }];
      assert.include(yield* refusalOf({ taxed: byLine, total: amount(119_03) }), "rounded for each line");
    }),
  );

  it.effect("knows whoever pays by the customer number, and by their name as it is now", () =>
    Effect.gen(function* () {
      const { opened: program, received } = yield* opened();
      assert.strictEqual(yield* program.customer(buyer, null), "71");
      assert.strictEqual((yield* received)[0]?.url.search, "?depth=1&customerNumber=wsctl-1001");
      const company = { name: "Rechen GmbH", surename: null, familyname: null, vatNumber: "DE123456789" };
      assert.deepStrictEqual(yield* sentTo(received, "POST /api/v1/Contact"), {
        ...company,
        customerNumber: "wsctl-1001",
        category: { id: 3, objectName: "Category" },
      });

      const known = yield* opened({ "GET /api/v1/Contact/71": objects({ id: "71", ...company }) });
      assert.strictEqual(yield* known.opened.customer(buyer, "71"), "71");
      assert.deepStrictEqual(yield* known.calls, ["GET /api/v1/Contact/71"]);
      yield* known.opened.customer({ ...buyer, company: "", taxId: "" }, "71");
      assert.deepStrictEqual(yield* sentTo(known.received, "PUT /api/v1/Contact/71"), {
        name: null,
        surename: null,
        familyname: "Ada",
        vatNumber: null,
      });

      // Somebody has deleted it there.
      const gone = yield* opened({ "GET /api/v1/Contact/70": json({ error: { message: "not found" } }, 400) });
      assert.strictEqual(yield* gone.opened.customer(buyer, "70"), "71");
      const found = yield* opened({ "GET /api/v1/Contact": objects({ id: "71", ...company }) });
      assert.strictEqual(yield* found.opened.customer(buyer, null), "71");
      assert.deepStrictEqual(yield* found.calls, ["GET /api/v1/Contact"]);
    }),
  );

  const book = "PUT /api/v1/Voucher/501/bookAmount";

  it.effect("gets a payment as a transaction on the account for that, with which it books the receipt", () =>
    Effect.gen(function* () {
      const { opened: program, received } = yield* opened();
      yield* pay(program);
      const checkAccount = { id: 12, objectName: "CheckAccount" };
      assert.deepStrictEqual(yield* sentTo(received, "POST /api/v1/CheckAccountTransaction"), {
        valueDate: "2026-03-06T00:00:00Z",
        amount: 119,
        payeePayerName: "Stripe",
        paymtPurpose: `2026-0042 / pi_42 / ${payment.id}`,
        checkAccount,
        status: 100,
      });
      const booked = {
        amount: 119,
        date: "2026-03-06T00:00:00Z",
        type: "FULL_PAYMENT",
        checkAccount,
        checkAccountTransaction: { id: 901, objectName: "CheckAccountTransaction" },
        createFeed: true,
      };
      assert.deepStrictEqual(yield* sentTo(received, book), booked);
      yield* pay(program, { amount: amount(20_00) });
      assert.deepStrictEqual(yield* sentTo(received, book), { ...booked, amount: 20, type: "N" });
    }),
  );

  it.effect("books a payment once, wherever an answer was lost", () =>
    Effect.gen(function* () {
      const purpose = `2026-0042 / pi_42 / ${payment.id}`;
      const transaction = (status: string) => ({
        "GET /api/v1/CheckAccountTransaction": objects({ id: "901", paymtPurpose: purpose, status }),
      });
      const made = yield* opened(transaction("100"));
      yield* pay(made.opened);
      assert.notInclude(yield* made.calls, "POST /api/v1/CheckAccountTransaction");
      assert.include(yield* made.calls, book);
      const linked = yield* opened(transaction("200"));
      yield* pay(linked.opened);
      assert.notInclude(yield* linked.calls, book);
    }),
  );

  it.effect("books what a credit note gives back, and leaves to staff what was taken back of an invoice", () =>
    Effect.gen(function* () {
      const {
        calls,
        opened: program,
        received,
      } = yield* opened({
        "GET /api/v1/Voucher/501": objects({ id: "501", description: "K-1", sumGross: "-60", paidAmount: 0 }),
      });
      yield* pay(program, { amount: amount(-60_00), document: { kind: "credit_note", number: "K-1" } });
      assert.containSubset(yield* sentTo(received, book), { amount: -60, type: "FULL_PAYMENT" });
      const before = yield* calls;
      const { detail, reason } = yield* Effect.flip(pay(program, { amount: amount(-60_00), strikes: payment }));
      assert.deepStrictEqual([reason, String.includes("by hand")(detail)], ["Refused", true]);
      assert.deepStrictEqual(yield* calls, before);
    }),
  );

  it.effect("is told of no payments without an account for them", () =>
    Effect.gen(function* () {
      const { calls, opened: program } = yield* opened({}, "");
      assert.isUndefined(program.pay);
      yield* program.trial ?? Effect.die("It can be tried.");
      assert.deepStrictEqual(yield* calls, ["GET /api/v1/ReceiptGuidance/forAccountNumber"]);
    }),
  );

  it.effect("says what is wrong with the settings, and what sevdesk says", () =>
    Effect.gen(function* () {
      const tried = Effect.fnUntraced(function* (answers: Readonly<Record<string, Reply>>) {
        const { opened: program } = yield* opened(answers);
        const { detail, reason } = yield* Effect.flip(program.trial ?? Effect.die("It can be tried."));
        return [reason, detail];
      });
      const guidance = "GET /api/v1/ReceiptGuidance/forAccountNumber";
      assert.deepStrictEqual(yield* tried({ [guidance]: json({}, 401) }), [
        "Refused",
        "sevdesk does not accept the API token.",
      ]);
      assert.deepStrictEqual(yield* tried({ [guidance]: json({ error: { message: "?" } }, 422) }), [
        "Refused",
        "sevdesk has no account with the number 4400.",
      ]);
      assert.deepStrictEqual(yield* tried({ "GET /api/v1/CheckAccount": objects() }), [
        "Refused",
        "sevdesk has no account with file import that is called wsctl.",
      ]);
      assert.deepStrictEqual(yield* tried({ [guidance]: json({}, 503) }), [
        "Unreachable",
        "The answer has the status 503.",
      ]);
      const save = "POST /api/v1/Voucher/Factory/saveVoucher";
      const { opened: program } = yield* opened({ [save]: json({ error: { message: "taxRate not allowed" } }, 422) });
      const { detail } = yield* Effect.flip(program.enter(bill, "71"));
      assert.strictEqual(detail, "taxRate not allowed");
    }),
  );
});
