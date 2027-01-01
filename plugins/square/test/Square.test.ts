import { assert, describe, layer } from "@effect/vitest";
import { Domain, type Gateway } from "@nmnmcc/wsctl/plugin";
import {
  bodiesOf,
  complete,
  computer,
  database,
  failureOf,
  holder,
  json,
  money,
  open,
  payable,
  play,
  problemsOf,
  type Received,
  type Reply,
} from "@nmnmcc/wsctl/plugin/testing";
import { Array, Context, DateTime, Effect, Layer, MutableRef, Option, Redacted, Schema, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { Headers } from "effect/http";

import plugin from "../src/index.ts";
import { square } from "../src/Square.ts";

const settings = {
  sandbox: false,
  accessToken: "made-up-token",
  currency: "USD",
  locationId: "L1",
  keepMethods: false,
  signatureKey: "made-up-key",
};
const keeping = { ...settings, keepMethods: true };

const invoiceId = payable.payableId;
const otherInvoice = "019b3a5e-0000-7000-8000-00000000002b";
const otherCustomer = "019b3a5e-0000-7000-8000-000000000008";
const mark = `${invoiceId}/0`;

type Fields = Readonly<Record<string, Schema.Json>>;

const dollars = (amount: number) => ({ amount, currency: "USD" });
const visa = { card_brand: "VISA", last_4: "1111", exp_month: 11, exp_year: 2028 };

const location = (fields: Fields = {}): Reply =>
  json({
    location: {
      id: "L1",
      name: "Hosting",
      status: "ACTIVE",
      capabilities: ["CREDIT_CARD_PROCESSING", "AUTOMATIC_TRANSFERS"],
      currency: "USD",
      merchant_id: "M1",
      ...fields,
    },
  });

const payment = (fields: Fields = {}) => ({
  id: "pay1",
  created_at: "2026-11-02T10:00:00.000Z",
  amount_money: dollars(123_45),
  total_money: dollars(123_45),
  status: "COMPLETED",
  source_type: "CARD",
  card_details: { status: "CAPTURED", card: visa, entry_method: "KEYED" },
  location_id: "L1",
  order_id: "ord1",
  ...fields,
});

const order = (fields: Fields = {}) => ({
  id: "ord1",
  location_id: "L1",
  reference_id: mark,
  state: "COMPLETED",
  version: 4,
  total_money: dollars(123_45),
  created_at: "2026-11-02T09:58:00.000Z",
  tenders: [{ id: "pay1", type: "CARD", payment_id: "pay1" }],
  ...fields,
});

const card = (fields: Fields = {}) => ({
  id: "ccof:1",
  ...visa,
  customer_id: "CUS1",
  merchant_id: "M1",
  enabled: true,
  version: 1,
  ...fields,
});

const refund = (fields: Fields = {}) => ({
  id: "pay1_ref1",
  status: "COMPLETED",
  amount_money: dollars(10_00),
  payment_id: "pay1",
  order_id: "ord2",
  reason: "wsctl key",
  ...fields,
});

const dispute = (fields: Fields = {}) => ({
  id: "dis1",
  dispute_id: "dis1",
  amount_money: dollars(20_00),
  reason: "NO_KNOWLEDGE",
  state: "EVIDENCE_REQUIRED",
  due_at: "2026-11-20T00:00:00.000Z",
  card_brand: "VISA",
  disputed_payment: { payment_id: "pay1" },
  location_id: "L1",
  ...fields,
});

const customer = (fields: Fields = {}) =>
  json({ customer: { id: "CUS1", given_name: "Ada", reference_id: holder.id, version: 0, ...fields } });

const trouble = (status: number, code: string, category = "INVALID_REQUEST_ERROR", detail = "Said by Square."): Reply =>
  json({ errors: [{ category, code, detail }] }, status);

const amount = money(123_45, "USD", 2);
const paid: Gateway.Event = {
  _tag: "Paid",
  payableId: invoiceId,
  reference: "pay1",
  amount,
  fee: null,
  kept: null,
  method: "Visa •••• 1111",
};
const kept = { token: Redacted.make("ccof:1"), label: "Visa •••• 1111", expires: "2028-11" };

const link = (version: number): Reply =>
  json({
    payment_link: {
      id: "LINK1",
      version,
      order_id: "ord1",
      url: "https://square.link/u/EXAMPLE",
      long_url: "https://checkout.square.site/EXAMPLE",
    },
  });
const linked = {
  "POST /v2/online-checkout/payment-links": link(1),
  "PUT /v2/online-checkout/payment-links/LINK1": link(2),
};

const address = "https://my.example.com/api/gateways/square/notifications";

/** Signs as Square does: the address, and what is sent there. */
const sign = Effect.fnUntraced(function* (body: string, key = settings.signatureKey, url = address) {
  const crypto = Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
  const mac = Context.get(yield* Layer.build(crypto), Mac.Mac);
  const encoder = new TextEncoder();
  const secret = yield* Mac.key(Mac.hmacSha256, encoder.encode(key));
  return Base64.encode(yield* mac.sign(secret, encoder.encode(`${url}${body}`)));
}, Effect.orDie);

const notice = (body: string, signature: string | null, url = address): Gateway.Notification => ({
  url: new URL(url),
  body,
  headers: Headers.fromInput(signature === null ? {} : { "x-square-hmacsha256-signature": signature }),
});

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const written = Schema.encodeSync(Schema.fromJsonString(Schema.Json));

/** A notification of Square, which says more than it should, as nothing of that is believed. */
const told = Effect.fnUntraced(function* (type: string, id: string, merchant = "M1") {
  const body = written({
    merchant_id: merchant,
    type,
    event_id: "6a8f5f28-54a1-4eb0-a98a-3111513fd4fc",
    created_at: "2026-11-02T10:00:01.000Z",
    data: { type: String.split(".")(type)[0], id, object: { payment: { id, status: "COMPLETED" } } },
  });
  return notice(body, yield* sign(body));
});

const ours = {
  "GET /v2/locations/L1": location(),
  "GET /v2/payments/pay1": json({ payment: payment() }),
  "GET /v2/orders/ord1": json({ order: order() }),
};
/** What another program sold at the same account. */
const theirs = { ...ours, "GET /v2/orders/ord1": json({ order: order({ reference_id: "table 12" }) }) };

/** What the plugin is to tell. */
const telling = (...events: ReadonlyArray<Gateway.Event>) => events;

const namesOf = Effect.map(Array.map(([command]: readonly [string, unknown]) => command));

const Asked = Schema.Struct({
  idempotency_key: Schema.optionalKey(Schema.String),
  order_id: Schema.optionalKey(Schema.String),
  order: Schema.optionalKey(
    Schema.Struct({
      reference_id: Schema.String,
      line_items: Schema.NonEmptyArray(
        Schema.Struct({ base_price_money: Schema.Struct({ amount: Schema.Int, currency: Schema.String }) }),
      ),
    }),
  ),
});
const asked = (body: string) => Effect.orDie(Schema.decodeEffect(Schema.fromJsonString(Asked))(body));

/** What becomes of a payment that is asked for: it is made, or refused, and the answer may get lost. */
interface Turn {
  readonly made?: Fields;
  readonly refused?: Reply;
  readonly isLost?: boolean;
}

/**
 * The part of Square that charges cards, which remembers what it was told. Each payment that is asked for takes the
 * next turn. Whether it still knows requests by their names is up to the test, as Square does not say how long it does.
 */
const till = (turns: ReadonlyArray<Turn>, remembers = true) => {
  const orders = MutableRef.make<ReadonlyArray<ReturnType<typeof order>>>([]);
  const payments = MutableRef.make<ReadonlyArray<ReturnType<typeof payment>>>([]);
  const known = MutableRef.make<Readonly<Record<string, Reply>>>({});
  const remember = (name: string, reply: Reply) => {
    if (remembers) MutableRef.update(known, (before) => ({ ...before, [name]: reply }));
    return reply;
  };
  const answer = Effect.fnUntraced(function* ({ body, method, url }: Received) {
    const command = `${method} ${url.pathname}`;
    if (command === "GET /v2/cards/ccof:1") return json({ card: card() });
    if (command === "POST /v2/orders/search") return json({ orders: MutableRef.get(orders) });
    if (command === "GET /v2/payments") return json({ payments: MutableRef.get(payments) });
    const { idempotency_key: name = "", order: wanted, order_id: paidOrder = "" } = yield* asked(body);
    const before = MutableRef.get(known)[name];
    if (before !== undefined) return before;
    if (wanted !== undefined) {
      const id = `ord${MutableRef.get(orders).length + 1}`;
      const [{ base_price_money: total_money }] = wanted.line_items;
      const added = order({ id, state: "OPEN", reference_id: wanted.reference_id, total_money, tenders: null });
      MutableRef.update(orders, (all) => [...all, added]);
      return remember(name, json({ order: added }));
    }
    const count = MutableRef.get(payments).length;
    const { isLost = false, made = {}, refused } = turns[count] ?? {};
    const added = payment({
      id: `pay${count + 1}`,
      order_id: paidOrder,
      ...(refused === undefined ? made : { status: "FAILED" }),
    });
    MutableRef.update(payments, (all) => [...all, added]);
    if (refused !== undefined) return refused;
    remember(name, json({ payment: added }));
    return isLost ? { status: 504, body: "<html>Gateway Timeout</html>" } : json({ payment: added });
  });
  /** What Square has taken. */
  const taken = () => Array.filter(MutableRef.get(payments), ({ status }) => status !== "FAILED").length;
  return { answer, taken };
};

const back = money(10_00, "USD", 2);
const refunded = telling({ _tag: "Refunded", payment: "pay1", reference: "pay1_ref1", amount: back });
const withRefund = (fields: Fields = {}) => ({
  ...ours,
  "GET /v2/payments/pay1": json({ payment: payment({ refund_ids: ["pay1_ref1"] }) }),
  "GET /v2/refunds/pay1_ref1": json({ refund: refund(fields) }),
});

const token = Redacted.make("ccof:1");

const charging = Effect.fnUntraced(function* (turns: ReadonlyArray<Turn>, remembers = true) {
  const { answer, taken } = till(turns, remembers);
  const { calls, opened, received } = yield* open(square, keeping, answer);
  const { charge } = complete(opened);
  return { calls, received, taken, charge: (one = payable) => charge(one, token, "renewal") };
});

layer(database())("Square", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  describe("the page", () => {
    it.effect("is one of Square for an order of the amount, which the customer comes back from", () =>
      Effect.gen(function* () {
        const { calls, gateway, received } = yield* play(square, settings, linked);
        assert.deepStrictEqual(yield* gateway.checkout(payable, computer), {
          _tag: "Redirect",
          url: new URL("https://square.link/u/EXAMPLE"),
        });
        const options = {
          allow_tipping: false,
          enable_coupon: false,
          enable_loyalty: false,
          ask_for_shipping_address: false,
          phone_collection: "HIDDEN",
          accepted_payment_methods: { bank_account: false },
        };
        assert.deepStrictEqual(yield* calls, [
          [
            "POST /v2/online-checkout/payment-links",
            {
              order: {
                location_id: "L1",
                reference_id: mark,
                line_items: [{ name: "Invoice 2026-0042", quantity: "1", base_price_money: dollars(123_45) }],
              },
              checkout_options: options,
              pre_populated_data: { buyer_email: "ada@example.com" },
              payment_note: "Invoice 2026-0042",
            },
          ],
          [
            "PUT /v2/online-checkout/payment-links/LINK1",
            {
              payment_link: {
                version: 1,
                checkout_options: {
                  ...options,
                  redirect_url: "https://my.example.com/invoices/42/return?order=ord1",
                },
              },
            },
          ],
        ]);
        const [request] = yield* received;
        assert.strictEqual(request?.url.origin, "https://connect.squareup.com");
        assert.strictEqual(request?.headers["authorization"], "Bearer made-up-token");
        assert.strictEqual(request?.headers["square-version"], "2026-12-16");
      }),
    );

    it.effect("asks the sandbox in the test environment, for its main location if none is named", () =>
      Effect.gen(function* () {
        const { calls, gateway, offered, received } = yield* play(
          square,
          { ...settings, sandbox: true, locationId: "" },
          { ...linked, "GET /v2/locations/main": location({ id: "L9" }) },
        );
        yield* gateway.checkout(payable, computer);
        assert.isTrue(offered.isTest);
        assert.strictEqual((yield* received)[0]?.url.origin, "https://connect.squareupsandbox.com");
        assert.include(written((yield* calls)[1]?.[1] ?? null), '"location_id":"L9"');
      }),
    );

    it.effect("takes yen as whole ones, and refuses what it cannot write", () =>
      Effect.gen(function* () {
        const { calls, gateway, offered } = yield* play(square, { ...settings, currency: "JPY" }, linked);
        assert.deepStrictEqual(offered.currencies, [Domain.CurrencyCode.make("JPY")]);
        yield* gateway.checkout({ ...payable, amount: money(5000_00, "JPY", 2) }, computer);
        assert.include(written((yield* calls)[0]?.[1] ?? null), '"base_price_money":{"amount":5000,"currency":"JPY"}');
        assert.deepStrictEqual(
          yield* failureOf(gateway.checkout({ ...payable, amount: money(5000_50, "JPY", 2) }, computer)),
          { reason: "Refused", detail: "The provider does not take 5000.50 JPY exactly." },
        );
      }),
    );

    it.effect("notes for whom a card is to be kept, who is one customer at Square", () =>
      Effect.gen(function* () {
        const search = "POST /v2/customers/search";
        const added = yield* play(square, keeping, {
          ...linked,
          [search]: json({}),
          "POST /v2/customers": customer(),
        });
        yield* added.gateway.checkout(payable, computer);
        const [searched, made, asked_] = yield* added.calls;
        assert.deepStrictEqual(searched, [search, { query: { filter: { reference_id: { exact: holder.id } } } }]);
        assert.deepStrictEqual(made, [
          "POST /v2/customers",
          { given_name: "Ada", email_address: "ada@example.com", reference_id: holder.id },
        ]);
        assert.include(written(asked_?.[1] ?? null), '"metadata":{"keeps":"CUS1"}');

        const known = yield* play(square, keeping, {
          ...linked,
          [search]: json({ customers: [{ id: "CUS7", reference_id: holder.id }] }),
        });
        yield* known.gateway.checkout(payable, computer);
        assert.include(written((yield* known.calls)[1]?.[1] ?? null), '"metadata":{"keeps":"CUS7"}');
      }),
    );

    it.effect("keeps nothing that the customer did not agree to, or of somebody else who pays", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, keeping, linked);
        yield* gateway.checkout({ ...payable, keeps: false }, computer);
        yield* gateway.checkout({ ...payable, holder: null }, computer);
        assert.notInclude(written(Array.map(yield* calls, ([, said]) => said)), "metadata");
      }),
    );
  });

  describe("coming back", () => {
    it.effect("tells how the payments of the order stand", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, ours);
        assert.deepStrictEqual(yield* gateway.returned(payable, { order: "ord1" }), [paid]);
      }),
    );

    it.effect("tells nothing as long as there is no payment", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, {
          "GET /v2/orders/ord1": json({ order: order({ state: "DRAFT", tenders: null }) }),
        });
        assert.deepStrictEqual(yield* gateway.returned(payable, { order: "ord1" }), []);
      }),
    );

    it.effect("believes nobody who names an order for something else", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, settings, {
          "GET /v2/orders/ord1": json({ order: order({ reference_id: `${otherInvoice}/0` }) }),
        });
        const wrong = { reason: "Refused", detail: "The payment is for something else." } as const;
        assert.deepStrictEqual(yield* failureOf(gateway.returned(payable, { order: "ord1" })), wrong);
        const named = yield* failureOf(gateway.returned(payable, { order: "../payments" }));
        assert.strictEqual(named.reason, "Refused");
        assert.strictEqual((yield* calls).length, 1);
      }),
    );
  });

  describe("a payment", () => {
    const standing = Effect.fnUntraced(function* (fields: Fields) {
      const { gateway } = yield* play(square, settings, {
        ...ours,
        "GET /v2/payments/pay1": json({ payment: payment(fields) }),
      });
      return yield* gateway.notified(yield* told("payment.updated", "pay1"));
    });
    const own = { payableId: invoiceId, reference: "pay1" };

    it.effect("is paid with what Square says, and with its fee once that is known", () =>
      Effect.gen(function* () {
        const fees = [
          { type: "INITIAL", effective_at: "2026-11-02T10:00:10.000Z", amount_money: dollars(3_88) },
          { type: "ADJUSTMENT", effective_at: "2026-11-03T10:00:10.000Z", amount_money: dollars(-8) },
        ];
        assert.deepStrictEqual(yield* standing({ total_money: dollars(100_00), processing_fee: fees }), [
          { ...paid, amount: money(100_00, "USD", 2), fee: money(3_80, "USD", 2) },
        ]);
        const yen = { amount: 5000, currency: "JPY" };
        assert.deepStrictEqual(yield* standing({ total_money: yen }), [{ ...paid, amount: money(5000, "JPY", 0) }]);
      }),
    );

    it.effect("names a wallet as its payer knows it", () =>
      Effect.gen(function* () {
        const wallet = { source_type: "WALLET", card_details: null, wallet_details: { brand: "CASH_APP" } };
        assert.deepStrictEqual(yield* standing(wallet), [{ ...paid, method: "Cash App Pay" }]);
        const { method: _, ...unnamed } = paid;
        assert.deepStrictEqual(yield* standing({ source_type: "WALLET", card_details: null }), [unnamed]);
      }),
    );

    it.effect("is awaited until it is completed", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* standing({ status: "PENDING" }), [{ _tag: "Pending", ...own }]);
        assert.deepStrictEqual(yield* standing({ status: "APPROVED" }), [{ _tag: "Pending", ...own }]);
      }),
    );

    it.effect("fails for what the bank said", () =>
      Effect.gen(function* () {
        const failing = (code: string) =>
          standing({
            status: "FAILED",
            card_details: {
              status: "FAILED",
              card: visa,
              errors: [{ category: "PAYMENT_METHOD_ERROR", code, detail: "Authorization error" }],
            },
          });
        const failed = (code: string, cause: Gateway.FailureCause) =>
          telling({ _tag: "Failed", ...own, reason: `${code}: Authorization error`, cause });
        for (const [code, cause] of [
          ["INSUFFICIENT_FUNDS", "funds"],
          ["CARD_EXPIRED", "expired"],
          ["CVV_FAILURE", "details"],
          ["CARD_DECLINED_VERIFICATION_REQUIRED", "unconfirmed"],
          ["CARD_NOT_SUPPORTED", "disallowed"],
          ["INVALID_ACCOUNT", "closed"],
          ["GENERIC_DECLINE", "declined"],
        ] as const)
          assert.deepStrictEqual(yield* failing(code), failed(code, cause));
        assert.deepStrictEqual(yield* standing({ status: "CANCELED" }), [
          { _tag: "Failed", ...own, reason: "CANCELED" },
        ]);
      }),
    );

    it.effect("is not guessed at if Square calls its status something new", () =>
      Effect.gen(function* () {
        assert.strictEqual((yield* failureOf(standing({ status: "HELD" }))).reason, "Unreachable");
      }),
    );
  });

  describe("a card", () => {
    const wanted = { ...ours, "GET /v2/orders/ord1": json({ order: order({ metadata: { keeps: "CUS1" } }) }) };
    const notified = Effect.fnUntraced(function* (
      answers: Readonly<Record<string, Reply>>,
      chosen: Schema.Json = keeping,
    ) {
      const { calls, gateway } = yield* play(square, chosen, { ...wanted, ...answers });
      const events = yield* gateway.notified(yield* told("payment.updated", "pay1"));
      return { events, calls: yield* calls };
    });

    it.effect("is kept from the payment of a customer who agreed to that, once", () =>
      Effect.gen(function* () {
        const first = yield* notified({ "GET /v2/cards": json({}), "POST /v2/cards": json({ card: card() }) });
        assert.deepStrictEqual(first.events, [{ ...paid, kept }]);
        const [looked, made] = Array.takeRight(first.calls, 2);
        assert.deepStrictEqual(looked, ["GET /v2/cards", { reference_id: "pay1", include_disabled: "true" }]);
        assert.strictEqual(made?.[0], "POST /v2/cards");
        const { idempotency_key: name, ...said } = made?.[1] ?? {};
        assert.match(written(name ?? null), /^"[0-9a-f]{32}"$/);
        assert.deepStrictEqual(said, { source_id: "pay1", card: { customer_id: "CUS1", reference_id: "pay1" } });

        const again = yield* notified({ "GET /v2/cards": json({ cards: [card()] }) });
        assert.deepStrictEqual(again.events, [{ ...paid, kept }]);
      }),
    );

    it.effect("is not kept again after its holder had it forgotten", () =>
      Effect.gen(function* () {
        const { events } = yield* notified({ "GET /v2/cards": json({ cards: [card({ enabled: false })] }) });
        assert.deepStrictEqual(events, [paid]);
      }),
    );

    it.effect("that Square does not keep leaves the payment as it is", () =>
      Effect.gen(function* () {
        const { events } = yield* notified({
          "GET /v2/cards": json({}),
          "POST /v2/cards": trouble(400, "INVALID_CARD_DATA"),
        });
        assert.deepStrictEqual(events, [paid]);
      }),
    );

    it.effect("is not kept of a wallet, of a payment that is not made, or by an operator who keeps none", () =>
      Effect.gen(function* () {
        const wallet = payment({ source_type: "WALLET", card_details: null, wallet_details: { brand: "CASH_APP" } });
        const other = yield* notified({ "GET /v2/payments/pay1": json({ payment: wallet }) });
        const pending = yield* notified({ "GET /v2/payments/pay1": json({ payment: payment({ status: "PENDING" }) }) });
        const none = yield* notified({}, settings);
        for (const { calls } of [other, pending, none])
          assert.notInclude(
            Array.map(calls, ([command]) => command),
            "GET /v2/cards",
          );
      }),
    );

    it.effect("is renewed and lapses as Square tells", () =>
      Effect.gen(function* () {
        const about = Effect.fnUntraced(function* (type: string, answers: Readonly<Record<string, Reply>>) {
          const { gateway } = yield* play(square, keeping, { ...ours, ...answers });
          return yield* gateway.notified(yield* told(type, "ccof:1"));
        });
        const there = { "GET /v2/cards/ccof:1": json({ card: card() }), "GET /v2/customers/CUS1": customer() };
        const renewed = telling({ _tag: "Renewed", kept });
        assert.deepStrictEqual(yield* about("card.automatically_updated", there), renewed);
        assert.deepStrictEqual(yield* about("card.updated", there), renewed);
        const foreign = { ...there, "GET /v2/customers/CUS1": customer({ reference_id: null }) };
        assert.deepStrictEqual(yield* about("card.updated", foreign), []);

        const lapsed = telling({ _tag: "Lapsed", token });
        const disabled = { "GET /v2/cards/ccof:1": json({ card: card({ enabled: false }) }) };
        assert.deepStrictEqual(yield* about("card.disabled", disabled), lapsed);
        const gone = { "GET /v2/cards/ccof:1": trouble(404, "NOT_FOUND") };
        assert.deepStrictEqual(yield* about("card.forgotten", gone), lapsed);
        assert.deepStrictEqual(yield* about("card.disabled", there), []);
      }),
    );

    it.effect("is forgotten, also if it is gone already", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, settings, {
          "POST /v2/cards/ccof:1/disable": [json({ card: card({ enabled: false }) }), trouble(404, "NOT_FOUND")],
        });
        yield* gateway.forget(token);
        yield* gateway.forget(token);
        assert.strictEqual((yield* calls).length, 2);
      }),
    );

    it.effect("of another program is taken over by its name or by that of its customer", () =>
      Effect.gen(function* () {
        const there = {
          "GET /v2/cards": json({ cards: [card()] }),
          "GET /v2/cards/ccof:1": json({ card: card() }),
          "GET /v2/customers/CUS1": customer({ reference_id: "client-7" }),
          "PUT /v2/customers/CUS1": customer(),
        };
        const byCard = yield* play(square, keeping, there);
        assert.deepStrictEqual(yield* byCard.gateway.adopt(holder, Redacted.make(["CUS1", "ccof:1"])), kept);
        assert.deepStrictEqual((yield* byCard.calls).at(-1), ["PUT /v2/customers/CUS1", { reference_id: holder.id }]);
        const byCustomer = yield* play(square, keeping, there);
        assert.deepStrictEqual(yield* byCustomer.gateway.adopt(holder, Redacted.make(["CUS1"])), kept);
        assert.deepStrictEqual((yield* byCustomer.calls)[0], [
          "GET /v2/cards",
          { customer_id: "CUS1", sort_order: "DESC" },
        ]);
      }),
    );

    it.effect("of someone else, or one that is no good, is not taken over", () =>
      Effect.gen(function* () {
        const adopting = Effect.fnUntraced(function* (answers: Readonly<Record<string, Reply>>) {
          const { calls, gateway } = yield* play(square, keeping, {
            "GET /v2/cards/ccof:1": json({ card: card() }),
            "GET /v2/customers/CUS1": customer(),
            ...answers,
          });
          const why = yield* gateway.adopt(holder, Redacted.make(["ccof:1"])).pipe(
            Effect.as(""),
            Effect.catchTag("ModuleError", ({ detail }) => Effect.succeed(detail)),
          );
          return { why, names: yield* namesOf(calls) };
        });
        const same = yield* adopting({});
        assert.strictEqual(same.why, "");
        assert.deepStrictEqual(same.names, ["GET /v2/cards/ccof:1", "GET /v2/customers/CUS1"]);
        const other = yield* adopting({ "GET /v2/customers/CUS1": customer({ reference_id: otherCustomer }) });
        assert.strictEqual(other.why, "It belongs to another customer.");
        const disabled = yield* adopting({ "GET /v2/cards/ccof:1": json({ card: card({ enabled: false }) }) });
        assert.strictEqual(disabled.why, "Nobody can be charged with it any more.");
      }),
    );

    it.effect("is neither charged nor taken over if the operator keeps none", () =>
      Effect.gen(function* () {
        const { offered } = yield* play(square, settings, {});
        assert.isUndefined(offered.charge);
        assert.isUndefined(offered.adopt);
      }),
    );
  });

  describe("a charge", () => {
    const made = { ...paid, reference: "pay1" };

    it.effect("pays an order with the card, and says who started it", () =>
      Effect.gen(function* () {
        const { charge, received } = yield* charging([]);
        assert.deepStrictEqual(yield* charge(), [made]);
        const requests = yield* received;
        assert.deepStrictEqual(
          Array.map(requests, ({ method, url }) => `${method} ${url.pathname}`),
          [
            "GET /v2/cards/ccof:1",
            "POST /v2/orders/search",
            "POST /v2/orders",
            "GET /v2/payments",
            "POST /v2/payments",
          ],
        );
        const [searched, ordered, charged] = yield* bodiesOf(Array.filter(requests, ({ method }) => method === "POST"));
        assert.deepStrictEqual(searched, {
          location_ids: ["L1"],
          query: {
            filter: {
              customer_filter: { customer_ids: ["CUS1"] },
              state_filter: { states: ["OPEN", "COMPLETED"] },
            },
            sort: { sort_field: "CREATED_AT", sort_order: "DESC" },
          },
        });
        assert.include(written(ordered ?? null), written(mark));
        assert.include(
          written(charged ?? null),
          String.slice(1)(
            written({
              source_id: "ccof:1",
              customer_id: "CUS1",
              location_id: "L1",
              order_id: "ord1",
              amount_money: dollars(123_45),
              note: "Invoice 2026-0042",
              customer_details: { customer_initiated: false, seller_keyed_in: false },
            }),
          ),
        );
      }),
    );

    it.effect("takes the money once, however often it is asked to", () =>
      Effect.gen(function* () {
        const { charge, taken } = yield* charging([]);
        assert.deepStrictEqual(yield* charge(), [made]);
        assert.deepStrictEqual(yield* charge(), [made]);
        assert.strictEqual(taken(), 1);
      }),
    );

    it.effect("is found again if its answer got lost, also when Square knows its name no more", () =>
      Effect.gen(function* () {
        for (const remembers of [true, false]) {
          const { charge, taken } = yield* charging([{ isLost: true }], remembers);
          assert.strictEqual((yield* failureOf(charge())).reason, "Unreachable");
          assert.deepStrictEqual(yield* charge(), [made]);
          assert.strictEqual(taken(), 1);
        }
      }),
    );

    it.effect("is known by its name as long as the lists of Square do not have it yet", () =>
      Effect.gen(function* () {
        const { answer } = till([{ isLost: true }]);
        const late = (request: Received) =>
          request.url.pathname === "/v2/orders/search" ||
          (request.method === "GET" && request.url.pathname === "/v2/payments")
            ? json({})
            : answer(request);
        const { opened, received } = yield* open(square, keeping, late);
        const { charge } = complete(opened);
        yield* failureOf(charge(payable, token, "renewal"));
        assert.deepStrictEqual(yield* charge(payable, token, "renewal"), [made]);
        const names = yield* Effect.forEach(
          Array.filter(yield* received, ({ method, url }) => method === "POST" && url.pathname === "/v2/payments"),
          ({ body }) => Effect.map(asked(body), ({ idempotency_key: name }) => name),
        );
        assert.strictEqual(names.length, 2);
        assert.strictEqual(new Set(names).size, 1);
      }),
    );

    it.effect("is found by what its order says, if the payments are not listed yet", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, keeping, {
          "GET /v2/cards/ccof:1": json({ card: card() }),
          "POST /v2/orders/search": json({ orders: [order()] }),
          "GET /v2/payments": json({}),
          "GET /v2/payments/pay1": json({ payment: payment() }),
        });
        assert.deepStrictEqual(yield* gateway.charge(payable, token, "renewal"), [made]);
        assert.notInclude(yield* namesOf(calls), "POST /v2/payments");
      }),
    );

    it.effect("is another one with another turn, or of another amount", () =>
      Effect.gen(function* () {
        const { charge, taken } = yield* charging([]);
        yield* charge();
        yield* charge({ ...payable, turn: 1 });
        yield* charge({ ...payable, amount: money(50_00, "USD", 2) });
        assert.strictEqual(taken(), 3);
      }),
    );

    it.effect("is tried anew after a decline, for the same order", () =>
      Effect.gen(function* () {
        const declined = trouble(402, "INSUFFICIENT_FUNDS", "PAYMENT_METHOD_ERROR", "Authorization error");
        const { calls, charge, taken } = yield* charging([{ refused: declined }]);
        const error = yield* Effect.flip(charge());
        assert.strictEqual(error.reason, "Refused");
        assert.strictEqual(error.detail, "INSUFFICIENT_FUNDS: Authorization error");
        assert.strictEqual(error.cause, "funds");
        assert.deepStrictEqual(yield* charge(), [{ ...paid, reference: "pay2" }]);
        assert.strictEqual(taken(), 1);
        assert.strictEqual(Array.filter(yield* calls, (command) => command === "POST /v2/orders").length, 1);
      }),
    );

    it.effect("that the bank wants confirmed needs the customer", () =>
      Effect.gen(function* () {
        const { charge } = yield* charging([
          { refused: trouble(402, "CARD_DECLINED_VERIFICATION_REQUIRED", "PAYMENT_METHOD_ERROR") },
        ]);
        assert.strictEqual((yield* Effect.flip(charge())).cause, "unconfirmed");
      }),
    );

    it.effect("that failed without an error is refused all the same", () =>
      Effect.gen(function* () {
        const { charge } = yield* charging([{ made: { status: "FAILED" } }]);
        assert.deepStrictEqual(yield* failureOf(charge()), { reason: "Refused", detail: "FAILED" });
      }),
    );

    it.effect("waits while it is pending, and ends by a notification", () =>
      Effect.gen(function* () {
        const { charge, taken } = yield* charging([{ made: { status: "PENDING" } }]);
        const pending = telling({ _tag: "Pending", payableId: invoiceId, reference: "pay1" });
        assert.deepStrictEqual(yield* charge(), pending);
        assert.deepStrictEqual(yield* charge(), pending);
        assert.strictEqual(taken(), 1);
        const { gateway } = yield* play(square, settings, ours);
        assert.deepStrictEqual(yield* gateway.notified(yield* told("payment.updated", "pay1")), [paid]);
      }),
    );

    it.effect("whose name was used for something else may be done, so it is no decline", () =>
      Effect.gen(function* () {
        const { charge } = yield* charging([{ refused: trouble(400, "IDEMPOTENCY_KEY_REUSED") }]);
        assert.strictEqual((yield* failureOf(charge())).reason, "Unreachable");
      }),
    );

    it.effect("of a card that is gone asks for no money", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, keeping, {
          "GET /v2/cards/ccof:1": json({ card: card({ enabled: false }) }),
        });
        assert.strictEqual((yield* Effect.flip(gateway.charge(payable, token, "renewal"))).cause, "closed");
        assert.strictEqual((yield* calls).length, 1);
      }),
    );
  });

  describe("a notification", () => {
    it.effect("is believed only if Square signed it for this address", () =>
      Effect.gen(function* () {
        const { calls, gateway, open: reopen } = yield* play(square, settings, ours);
        const body = '{"hello":"world"}';
        const signature = yield* sign(body);
        const unsigned = { reason: "Refused", detail: "The notification is not signed by Square." } as const;
        for (const wrong of [
          notice(body, null),
          notice(body, "nonsense"),
          notice(body, yield* sign(body, "another-key")),
          notice(`${body} `, signature),
          notice(body, signature, "https://my.example.com/api/gateways/other/notifications"),
        ])
          assert.deepStrictEqual(yield* failureOf(gateway.notified(wrong)), unsigned);
        const { signatureKey: _, ...without } = settings;
        const early = yield* reopen(without);
        assert.deepStrictEqual(yield* failureOf(early.notified(notice(body, signature))), unsigned);
        assert.deepStrictEqual(yield* calls, []);
      }),
    );

    it.effect("has the signature of the example in the documentation", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, { ...settings, signatureKey: "asdf1234" }, {});
        const example = notice(
          '{"hello":"world"}',
          "2kRE5qRU2tR+tBGlDwMEw2avJ7QM4ikPYD/PJ3bd9Og=",
          "https://example.com/webhook",
        );
        // It is signed, but says nothing of what happened.
        assert.strictEqual((yield* failureOf(gateway.notified(example))).reason, "Unreachable");
      }),
    );

    it.effect("says the same when it comes again, and when it is old", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, ours);
        const one = yield* told("payment.updated", "pay1");
        assert.deepStrictEqual(yield* gateway.notified(one), [paid]);
        assert.deepStrictEqual(yield* gateway.notified(one), [paid]);
      }),
    );

    it.effect("of another seller, of another program or of no interest tells nothing", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, settings, theirs);
        assert.deepStrictEqual(yield* gateway.notified(yield* told("payment.updated", "pay1", "M2")), []);
        assert.deepStrictEqual(yield* gateway.notified(yield* told("inventory.count.updated", "x")), []);
        assert.deepStrictEqual(yield* namesOf(calls), ["GET /v2/locations/L1"]);
        assert.deepStrictEqual(yield* gateway.notified(yield* told("payment.updated", "pay1")), []);
        const apart = yield* play(square, settings, {
          ...ours,
          "GET /v2/payments/pay1": json({ payment: payment({ order_id: null }) }),
        });
        assert.deepStrictEqual(yield* apart.gateway.notified(yield* told("payment.updated", "pay1")), []);
      }),
    );
  });

  describe("a refund", () => {
    it.effect("is asked for in the currency of the payment, and told once it is made", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, settings, {
          ...ours,
          "POST /v2/refunds": [json({ refund: refund() }), json({ refund: refund({ status: "PENDING" }) })],
        });
        assert.deepStrictEqual(yield* gateway.refund("pay1", back, "key"), refunded);
        assert.deepStrictEqual(yield* gateway.refund("pay1", back, "key"), []);
        assert.strictEqual(
          (yield* failureOf(gateway.refund("pay1", money(10_00, "EUR", 2), "key"))).detail,
          "The payment was made in USD.",
        );
        const asking = Array.filter(yield* calls, ([command]) => command === "POST /v2/refunds");
        const [first, second] = asking;
        assert.strictEqual(asking.length, 2);
        assert.deepStrictEqual(first, second);
        assert.include(
          written(first?.[1] ?? null),
          '"payment_id":"pay1","amount_money":{"amount":1000,"currency":"USD"},"reason":"wsctl key"',
        );
      }),
    );

    it.effect("that was made already is found, and not made again", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, settings, withRefund());
        assert.deepStrictEqual(yield* gateway.refund("pay1", back, "key"), refunded);
        assert.notInclude(yield* namesOf(calls), "POST /v2/refunds");
      }),
    );

    it.effect("with another key or after one that failed is another one", () =>
      Effect.gen(function* () {
        const again = { "POST /v2/refunds": json({ refund: refund({ id: "pay1_ref2" }) }) };
        const nameOf = Effect.fnUntraced(function* (key: string, fields: Fields) {
          const { calls, gateway } = yield* play(square, settings, { ...withRefund(fields), ...again });
          yield* gateway.refund("pay1", back, key);
          const last = Array.last(yield* calls);
          return Option.map(last, ([, said]) => said["idempotency_key"]);
        });
        const names = [
          yield* nameOf("key", { status: "FAILED" }),
          yield* nameOf("key", { reason: "From the Dashboard" }),
          yield* nameOf("other", {}),
        ];
        assert.strictEqual(new Set(Array.getSomes(names)).size, 3);
      }),
    );

    it.effect("that Square does not make is refused", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, {
          ...ours,
          "POST /v2/refunds": [
            json({ refund: refund({ status: "REJECTED" }) }),
            trouble(400, "REFUND_AMOUNT_INVALID", "REFUND_ERROR", "The requested refund amount exceeds the amount."),
          ],
        });
        assert.strictEqual((yield* failureOf(gateway.refund("pay1", back, "key"))).detail, "The refund is REJECTED.");
        assert.deepStrictEqual(yield* failureOf(gateway.refund("pay1", back, "key")), {
          reason: "Refused",
          detail: "REFUND_AMOUNT_INVALID: The requested refund amount exceeds the amount.",
        });
      }),
    );

    it.effect("is told of when it is made or fails later, if the payment is ours", () =>
      Effect.gen(function* () {
        const about = Effect.fnUntraced(function* (fields: Fields, answers: Readonly<Record<string, Reply>> = {}) {
          const { gateway } = yield* play(square, settings, { ...withRefund(fields), ...answers });
          return yield* gateway.notified(yield* told("refund.updated", "pay1_ref1"));
        });
        assert.deepStrictEqual(yield* about({}), refunded);
        assert.deepStrictEqual(yield* about({ status: "PENDING" }), []);
        assert.deepStrictEqual(yield* about({ status: "FAILED" }), [
          { _tag: "RefundFailed", payment: "pay1", reference: "pay1_ref1", reason: "FAILED" },
        ]);
        assert.strictEqual((yield* failureOf(about({ status: "HELD" }))).reason, "Unreachable");
        assert.deepStrictEqual(yield* about({}, { "GET /v2/orders/ord1": theirs["GET /v2/orders/ord1"] }), []);
      }),
    );
  });

  describe("a dispute", () => {
    const disputed: Gateway.Event = {
      _tag: "Disputed",
      payment: "pay1",
      reference: "dis1",
      amount: money(20_00, "USD", 2),
      reason: "NO_KNOWLEDGE",
      cause: "unauthorized",
      state: "answer",
      dueBy: DateTime.makeUnsafe("2026-11-20T00:00:00Z"),
      fee: null,
      takesBack: true,
    };
    const waiting: Gateway.Event = { ...disputed, state: "waits", dueBy: null };
    const evidence: Gateway.Evidence = {
      productDescription: "Web hosting",
      customerName: "Ada",
      customerEmailAddress: "ada@example.com",
      billingAddress: "",
      serviceDate: "",
      accessActivityLog: "",
      cancellationPolicyDisclosure: "",
      refundPolicyDisclosure: "",
      uncategorizedText: String.repeat(501)("x"),
    };

    it.effect("is told of with the part that it is about, and where it stands", () =>
      Effect.gen(function* () {
        const about = Effect.fnUntraced(function* (fields: Fields, answers: Readonly<Record<string, Reply>> = ours) {
          const { gateway } = yield* play(square, settings, {
            ...answers,
            "GET /v2/disputes/dis1": json({ dispute: dispute(fields) }),
          });
          return yield* gateway.notified(yield* told("dispute.state.updated", "dis1"));
        });
        assert.deepStrictEqual(yield* about({}), [disputed]);
        for (const [state, ours_] of [
          ["INQUIRY_EVIDENCE_REQUIRED", "answer"],
          ["INQUIRY_PROCESSING", "waits"],
          ["INQUIRY_CLOSED", "won"],
          ["PROCESSING", "waits"],
          ["WON", "won"],
          ["LOST", "lost"],
          ["ACCEPTED", "lost"],
        ] as const)
          assert.deepStrictEqual(yield* about({ state }), [
            { ...disputed, state: ours_, dueBy: ours_ === "answer" ? disputed.dueBy : null },
          ]);
        assert.deepStrictEqual(yield* about({ reason: "EMV_LIABILITY_SHIFT" }), [
          { ...disputed, reason: "EMV_LIABILITY_SHIFT", cause: undefined },
        ]);
        assert.strictEqual((yield* failureOf(about({ state: "PAUSED" }))).reason, "Unreachable");
        assert.deepStrictEqual(yield* about({}, theirs), []);
      }),
    );

    it.effect("is answered with texts in pieces and with files, and then handed in", () =>
      Effect.gen(function* () {
        const { gateway, received } = yield* play(square, settings, {
          ...ours,
          "POST /v2/disputes/dis1/evidence-text": json({ evidence: { id: "ev1" } }),
          "POST /v2/disputes/dis1/evidence-files": json({ evidence: { id: "ev2" } }),
          "POST /v2/disputes/dis1/submit-evidence": json({ dispute: dispute({ state: "PROCESSING" }) }),
        });
        const name = `${String.repeat(50)("a")}.pdf`;
        const content = new TextEncoder().encode("%PDF-1.7");
        const files = [{ kind: "contract", name, type: "application/pdf", content }] as const;
        assert.deepStrictEqual(yield* gateway.answer("dis1", evidence, true, files), [waiting]);

        const requests = yield* received;
        const texts = Array.filter(requests, ({ url }) => String.endsWith("evidence-text")(url.pathname));
        const Text = Schema.fromJsonString(
          Schema.Struct({ evidence_type: Schema.String, evidence_text: Schema.String }),
        );
        assert.deepStrictEqual(
          yield* Effect.forEach(texts, ({ body }) =>
            Effect.map(Schema.decodeEffect(Text)(body), ({ evidence_text: text, evidence_type: type }) => [
              type,
              text.length > 20 ? text.length : text,
            ]),
          ),
          [
            ["PRODUCT_OR_SERVICE_DESCRIPTION", "Web hosting"],
            ["CARDHOLDER_INFORMATION", "Ada\nada@example.com"],
            ["REBUTTAL_EXPLANATION", 500],
            ["REBUTTAL_EXPLANATION", "x"],
          ],
        );
        const sent = Array.findFirst(requests, ({ url }) => String.endsWith("evidence-files")(url.pathname));
        const form = Option.getOrThrow(sent).body;
        assert.include(form, '"evidence_type":"AUTHORIZATION_DOCUMENTATION","content_type":"application/pdf"');
        assert.include(form, `filename="${String.repeat(36)("a")}.pdf"`);
        assert.include(form, "%PDF-1.7");
        const paths = Array.map(requests, ({ url }) => url.pathname);
        assert.isAbove(
          paths.indexOf("/v2/disputes/dis1/submit-evidence"),
          paths.indexOf("/v2/disputes/dis1/evidence-files"),
        );
      }),
    );

    it.effect("stays at the Dashboard of Square until the evidence is handed in", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(square, settings, {
          ...ours,
          "GET /v2/disputes/dis1": json({ dispute: dispute() }),
        });
        assert.deepStrictEqual(yield* gateway.answer("dis1", evidence, false, []), [disputed]);
        assert.isTrue(Array.every(yield* namesOf(calls), String.startsWith("GET")));
      }),
    );

    it.effect("is given up", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, {
          ...ours,
          "POST /v2/disputes/dis1/accept": json({ dispute: dispute({ state: "ACCEPTED" }) }),
        });
        assert.deepStrictEqual(yield* gateway.accept("dis1"), [{ ...waiting, state: "lost" }]);
      }),
    );

    it.effect("is found with its payment when staff look that up, as are its refunds", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, {
          ...ours,
          "GET /v2/payments/pay1": json({ payment: payment({ refund_ids: ["pay1_ref1"] }) }),
          "GET /v2/refunds/pay1_ref1": json({ refund: refund() }),
          "GET /v2/disputes": [
            json({ disputes: [dispute({ id: "dis0", disputed_payment: { payment_id: "pay0" } })], cursor: "next" }),
            json({ disputes: [dispute()] }),
          ],
        });
        assert.deepStrictEqual(yield* gateway.lookUp("pay1"), {
          name: "pay1",
          amount,
          isOurs: true,
          events: [
            paid,
            { _tag: "Refunded", payment: "pay1", reference: "pay1_ref1", amount: money(10_00, "USD", 2) },
            disputed,
          ],
        });
      }),
    );
  });

  describe("the account", () => {
    it.effect("tells of a payment of another program only that it is there", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, {
          ...theirs,
          "GET /v2/payments/pay9": trouble(404, "NOT_FOUND", "INVALID_REQUEST_ERROR", "Could not find payment."),
        });
        assert.deepStrictEqual(yield* gateway.lookUp("pay1"), { name: "pay1", amount, isOurs: false, events: [] });
        assert.deepStrictEqual(yield* failureOf(gateway.lookUp("pay9")), {
          reason: "Refused",
          detail: "NOT_FOUND: Could not find payment.",
        });
      }),
    );

    it.effect("works if its location is active, takes cards and has the currency", () =>
      Effect.gen(function* () {
        const trying = Effect.fnUntraced(function* (fields: Fields) {
          const { gateway } = yield* play(square, settings, { "GET /v2/locations/L1": location(fields) });
          yield* gateway.trial;
        });
        yield* trying({});
        assert.strictEqual(
          (yield* failureOf(trying({ status: "INACTIVE" }))).detail,
          "This location is not active at Square.",
        );
        assert.strictEqual(
          (yield* failureOf(trying({ capabilities: null }))).detail,
          "This location cannot take cards yet. Activate that at Square.",
        );
        assert.strictEqual((yield* failureOf(trying({ currency: "CAD" }))).detail, "This location takes CAD.");
      }),
    );

    it.effect("says whose it is", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(square, settings, {
          "GET /v2/merchants/me": json({ merchant: { id: "M1", business_name: "Hosting", country: "US" } }),
        });
        assert.deepStrictEqual(yield* gateway.merchant, { id: "M1", name: "Hosting" });
      }),
    );

    it.effect("tells failures that pass from those that do not, and never repeats the token", () =>
      Effect.gen(function* () {
        const failing = Effect.fnUntraced(function* (reply: Reply) {
          const { gateway } = yield* play(square, settings, { "GET /v2/merchants/me": reply });
          return yield* failureOf(gateway.merchant);
        });
        assert.deepStrictEqual(yield* failing(trouble(401, "UNAUTHORIZED", "AUTHENTICATION_ERROR", "made-up-token")), {
          reason: "Refused",
          detail: "Square does not accept the access token.",
        });
        assert.strictEqual((yield* failing(trouble(403, "INSUFFICIENT_SCOPES"))).reason, "Refused");
        assert.strictEqual((yield* failing(trouble(429, "RATE_LIMITED"))).reason, "Unreachable");
        assert.strictEqual((yield* failing(trouble(503, "SERVICE_UNAVAILABLE", "API_ERROR"))).reason, "Unreachable");
        assert.strictEqual((yield* failing(json({ merchants: [] }))).reason, "Unreachable");
      }),
    );

    it.effect("has Square send its notifications, and stops what sent them before", () =>
      Effect.gen(function* () {
        const path = "/v2/webhooks/subscriptions";
        const { calls, gateway } = yield* play(square, settings, {
          [`POST ${path}`]: json({ subscription: { id: "wbhk_2", signature_key: "made-up-new-key" } }),
          [`GET ${path}`]: json({
            subscriptions: [
              { id: "wbhk_1", notification_url: address },
              { id: "wbhk_2", notification_url: address },
              { id: "wbhk_3", notification_url: "https://shop.example.com/square" },
            ],
          }),
          [`DELETE ${path}/wbhk_1`]: json({}),
        });
        assert.strictEqual(Redacted.value(yield* gateway.subscribe(new URL(address))), "made-up-new-key");
        const made = (yield* calls)[0];
        assert.deepStrictEqual(made, [
          `POST ${path}`,
          {
            subscription: {
              name: "wsctl",
              event_types: [...(square.notifications?.events ?? [])],
              notification_url: address,
              api_version: "2026-12-16",
            },
          },
        ]);
        assert.deepStrictEqual(yield* namesOf(calls), [`POST ${path}`, `GET ${path}`, `DELETE ${path}/wbhk_1`]);
      }),
    );

    it.effect("lists what went to the bank, with the payments in it", () =>
      Effect.gen(function* () {
        const payout = (id: string, fields: Fields = {}) => ({
          id,
          status: "PAID",
          location_id: "L1",
          type: "BATCH",
          amount_money: dollars(500_00),
          arrival_date: "2026-11-05",
          destination: { type: "BANK_ACCOUNT", id: "bact:1" },
          ...fields,
        });
        const { calls, gateway } = yield* play(square, settings, {
          "GET /v2/payouts": json({
            payouts: [
              payout("po_1"),
              payout("po_2", { type: "SIMPLE" }),
              payout("po_3", { status: "FAILED" }),
              payout("po_4", { arrival_date: "2026-10-31" }),
              payout("po_5", { amount_money: dollars(-20_00) }),
              payout("po_6", { destination: { type: "SQUARE_STORED_BALANCE" } }),
            ],
          }),
          "GET /v2/payouts/po_1/payout-entries": [
            json({
              payout_entries: [{ id: "poe_1", type: "CHARGE", type_charge_details: { payment_id: "pay1" } }],
              cursor: "next",
            }),
            json({
              payout_entries: [
                { id: "poe_2", type: "REFUND", type_refund_details: { payment_id: "pay2" } },
                { id: "poe_3", type: "CHARGE", type_charge_details: { payment_id: "pay3" } },
              ],
            }),
          ],
        });
        const sent = {
          day: Domain.CalendarDate.make("2026-11-05"),
          amount: money(500_00, "USD", 2),
          statement: "Square",
        };
        assert.deepStrictEqual(yield* gateway.settlements(Domain.CalendarDate.make("2026-11-01")), [
          { reference: "po_1", ...sent, payments: ["pay1", "pay3"] },
          { reference: "po_2", ...sent, payments: [] },
        ]);
        assert.deepStrictEqual((yield* calls)[0], [
          "GET /v2/payouts",
          { location_id: "L1", begin_time: "2026-10-18T00:00:00Z" },
        ]);
      }),
    );
  });
});
