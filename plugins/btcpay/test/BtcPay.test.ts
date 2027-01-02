import { assert, layer } from "@effect/vitest";
import type { Gateway } from "@nmnmcc/wsctl/plugin";
import {
  computer,
  database,
  failureOf,
  json,
  money,
  payable,
  play,
  problemsOf,
  type Reply,
} from "@nmnmcc/wsctl/plugin/testing";
import { Array, Context, Effect, Layer, Record, Redacted, Result, Schema, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Hex } from "effect/encoding";
import { Headers } from "effect/http";

import { btcpay } from "../src/BtcPay.ts";
import plugin from "../src/index.ts";

type Event = Gateway.Event;

const store = "9CiNzKoANXxmk5ayZngSXrHTiVvvgCrwrpFQd4m2K776";
const settings = {
  address: "https://btcpay.example.com/",
  store,
  apiKey: "made-up-key",
  webhookSecret: "secret-of-the-webhook",
};
const payableId = payable.payableId;
const id = "HMprBnL9BTXWuPvpoKBS6e";

const invoicePath = `/api/v1/invoices/${id}`;
const waysPath = `${invoicePath}/payment-methods`;
const storePath = `/api/v1/stores/${store}`;
const ratesPath = `${storePath}/rates`;

/** An invoice of $123.45, as BTCPay Server describes it, which wsctl began for the payable. */
const invoice = (status: string, others: Readonly<Record<string, Schema.Json>> = {}) =>
  json({
    id,
    storeId: store,
    amount: "123.45",
    paidAmount: "0.00",
    currency: "USD",
    type: "Standard",
    checkoutLink: `https://btcpay.example.com/i/${id}`,
    createdTime: 1_767_225_600,
    expirationTime: inTime,
    monitoringExpiration: 1_767_312_900,
    status,
    additionalStatus: "None",
    availableStatusesForManualMarking: ["Settled", "Invalid"],
    archived: false,
    metadata: { wsctl: { payable: payableId, decimals: 2 }, orderId: "2026-0042" },
    checkout: { speedPolicy: "MediumSpeed", paymentTolerance: 0 },
    receipt: {},
    ...others,
  });

/** A transaction of a blockchain, by one digit of its name. */
const hash = (digit: string) => String.repeat(64)(digit);

interface Came {
  readonly id: string;
  readonly value: string;
  readonly status: string;
  readonly fee?: string;
  readonly at?: number;
}

/** What came by a way to pay, at 100,000 dollars for a bitcoin. */
const way = (paymentMethodId: string, payments: ReadonlyArray<Came>, currency = "BTC", rate = "100000.0") => ({
  paymentMethodId,
  currency,
  destination: "bc1qexample",
  paymentLink: "bitcoin:bc1qexample",
  rate,
  paymentMethodPaid: "0",
  totalPaid: "0",
  due: "0",
  amount: "0.0012345",
  paymentMethodFee: "0",
  activated: true,
  additionalData: {},
  payments: Array.map(payments, ({ at = 1_767_225_700, fee = "0", ...payment }) => ({
    ...payment,
    receivedDate: at,
    fee,
    destination: "bc1qexample",
  })),
});
const ways = (...payments: ReadonlyArray<Came>) => json([way("BTC-CHAIN", payments), way("BTC-LN", [])]);

const first = `${hash("a")}-0`;
const second = `${hash("b")}-1`;
const third = `${hash("c")}-0`;

const paid = (payment: string, amount: number, method = "BTC", currency = "USD", decimals = 2): Event => ({
  _tag: "Paid",
  payableId,
  reference: `${id}/${payment}`,
  amount: money(amount, currency, decimals),
  fee: null,
  kept: null,
  method,
});
/** A payment that came too late for the rate of its invoice, where nobody knows another one. */
const unvalued = (payment: string, came: string, method = "BTC"): Event => ({
  _tag: "Paid",
  payableId,
  reference: `${id}/${payment}`,
  amount: came,
  fee: null,
  kept: null,
  method,
});
/** Seconds within which an invoice can be paid, and after that. */
const inTime = 1_767_226_500;
const tooLate = 1_767_226_501;
/** A payment that is settled, by its place among others. */
const part = (payment: string, at: number, value: string): Came => ({ id: payment, at, value, status: "Settled" });

const failed = (reference: string, reason: string): Event => ({ _tag: "Failed", payableId, reference, reason });
const pending = (payment: string): Event => ({ _tag: "Pending", payableId, reference: `${id}/${payment}` });

/** What BTCPay Server tells of an invoice and what came for it, when it is asked because of a notification. */
const toldBy = Effect.fnUntraced(function* (answer: Reply, payments: Reply, rate?: Reply) {
  const { gateway } = yield* play(btcpay, settings, {
    [`GET ${invoicePath}`]: answer,
    [`GET ${waysPath}`]: payments,
    ...(rate && { [`GET ${ratesPath}`]: rate }),
  });
  return yield* gateway.notified(yield* notice("InvoiceSettled"));
});

/** What a unit is worth in another currency now. */
const rateNow = (pair: string, rate: string | null, errors: ReadonlyArray<string> = []) =>
  json([{ currencyPair: pair, errors, rate }]);

const Body = Schema.fromJsonString(Schema.Json);

/** A notification, signed as BTCPay Server signs it. */
const notice = Effect.fnUntraced(function* (
  type: string,
  others: Readonly<Record<string, Schema.Json>> = {},
  secret = settings.webhookSecret,
) {
  const body = Result.getOrThrow(
    Schema.encodeResult(Body)({
      deliveryId: "delivery",
      webhookId: "webhook",
      originalDeliveryId: "delivery",
      isRedelivery: false,
      type,
      timestamp: 1_767_225_800,
      storeId: store,
      invoiceId: id,
      metadata: { wsctl: { payable: payableId, decimals: 2 } },
      ...others,
    }),
  );
  const crypto = yield* Layer.build(Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto)));
  const encoder = new TextEncoder();
  const key = yield* Mac.key(Mac.hmacSha256, encoder.encode(secret));
  const signature = Hex.encode(yield* Context.get(crypto, Mac.Mac).sign(key, encoder.encode(body)));
  return {
    url: new URL("https://my.example.com/api/gateways/btcpay/notifications"),
    body,
    headers: Headers.fromInput({ "BTCPay-Sig": `sha256=${signature}` }),
  };
}, Effect.orDie);

const webhook = (name: string, url: string) => ({ id: name, url, enabled: true });

const made = (others: Readonly<Record<string, Schema.Json>> = {}) => ({
  [`POST ${storePath}/invoices`]: invoice("New", others),
});

layer(database())("BTCPay Server", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("sends the customer to an invoice in the currency of the books", () =>
    Effect.gen(function* () {
      const { calls, gateway, offered, received } = yield* play(btcpay, settings, made());
      assert.deepStrictEqual(yield* gateway.checkout(payable, computer), {
        _tag: "Redirect",
        url: new URL(`https://btcpay.example.com/i/${id}`),
      });
      assert.deepStrictEqual(yield* calls, [
        [
          `POST ${storePath}/invoices`,
          {
            amount: "123.45",
            currency: "USD",
            metadata: {
              wsctl: { payable: payableId, decimals: 2 },
              orderId: "2026-0042",
              itemDesc: "Invoice 2026-0042",
            },
            checkout: {
              redirectURL: "https://my.example.com/invoices/42/return?btcpay={InvoiceId}",
              redirectAutomatically: true,
              paymentTolerance: 0,
            },
          },
        ],
      ]);
      const [request] = yield* received;
      assert.strictEqual(request?.headers["authorization"], "token made-up-key");
      assert.isTrue(request?.isVerified);
      // It keeps nothing of customers, and a refund there is a link that somebody has to pick up.
      assert.doesNotHaveAnyKeys(offered, ["charge", "keep", "refund", "isTest", "currencies"]);
    }),
  );

  it.effect("reaches a server below a path, and keeps what was in the address to come back to", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(
        btcpay,
        { ...settings, address: "https://example.com/btcpay" },
        { [`POST /btcpay${storePath}/invoices`]: invoice("New") },
      );
      const returnUrl = new URL("https://my.example.com/return?page=https%3A%2F%2Fexample.com%2F");
      yield* gateway.checkout({ ...payable, returnUrl }, computer);
      const [[, sent] = []] = yield* calls;
      assert.deepInclude(sent?.["checkout"], {
        redirectURL: "https://my.example.com/return?page=https%3A%2F%2Fexample.com%2F&btcpay={InvoiceId}",
      });
    }),
  );

  it.effect("writes amounts with the decimals of the currency, and refuses one that is rounded there", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(btcpay, settings, {
        [`POST ${storePath}/invoices`]: [
          invoice("New", { amount: "5000", currency: "JPY" }),
          invoice("New", { amount: "12.345", currency: "KWD" }),
          invoice("New", { amount: "100.5", currency: "USD" }),
          invoice("New", { amount: "101", currency: "ARS" }),
        ],
      });
      yield* gateway.checkout({ ...payable, amount: money(5000, "JPY", 0) }, computer);
      yield* gateway.checkout({ ...payable, amount: money(12_345, "KWD", 3) }, computer);
      yield* gateway.checkout({ ...payable, amount: money(100_50, "USD", 2) }, computer);
      const failure = yield* failureOf(gateway.checkout({ ...payable, amount: money(100_50, "ARS", 2) }, computer));
      assert.deepStrictEqual(failure, {
        reason: "Refused",
        detail: "The provider does not take 100.50 ARS exactly.",
      });
      assert.deepStrictEqual(
        Array.map(yield* calls, ([, sent]) => sent["amount"]),
        ["5000", "12.345", "100.50", "100.50"],
      );
    }),
  );

  it.effect("sends nobody to a page that only the server of wsctl can open", () =>
    Effect.gen(function* () {
      const { gateway } = yield* play(
        btcpay,
        { ...settings, address: "http://btcpay.internal" },
        made({ checkoutLink: `http://btcpay.internal/i/${id}` }),
      );
      assert.deepStrictEqual(yield* failureOf(gateway.checkout(payable, computer)), {
        reason: "Refused",
        detail:
          "Customers cannot open http://btcpay.internal. Enter the address with https at which they reach BTCPay Server.",
      });
    }),
  );

  it.effect("says in the words of the server why it did not do something, and whether that will pass", () =>
    Effect.gen(function* () {
      const { gateway } = yield* play(btcpay, settings, {
        [`POST ${storePath}/invoices`]: [
          { status: 401, body: '{"code":"unauthenticated","message":"Authentication is required."}' },
          { status: 403, body: '{"code":"missing-permission","message":"Insufficient API Permissions."}' },
          {
            status: 422,
            body: '[{"path":"amount","message":"Too much."},{"path":"currency","message":"Unknown."}]',
          },
          { status: 400, body: '{"code":"generic-error","message":"No wallet has been linked to your BTCPay Store."}' },
          { status: 503, body: '{"code":"generic-error","message":"Starting."}' },
          { status: 502, body: "<html>Bad gateway</html>" },
          json({ id }),
        ],
      });
      const failures = yield* Effect.replicateEffect(failureOf(gateway.checkout(payable, computer)), 7);
      assert.deepStrictEqual(Array.take(failures, 5), [
        { reason: "Refused", detail: "BTCPay Server does not accept the API key." },
        { reason: "Refused", detail: "Insufficient API Permissions." },
        { reason: "Refused", detail: "Too much. Unknown." },
        { reason: "Refused", detail: "No wallet has been linked to your BTCPay Store." },
        { reason: "Unreachable", detail: "Starting." },
      ]);
      assert.deepStrictEqual(
        Array.map(Array.drop(failures, 5), ({ reason }) => reason),
        ["Unreachable", "Unreachable"],
      );
      assert.isFalse(Array.some(failures, ({ detail }) => String.includes(settings.apiKey)(detail)));
    }),
  );

  it.effect("tries whether the key may see the invoices of the store, and whether the server is new enough", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(btcpay, settings, {
        "GET /api/v1/server/info": [
          json({ version: "2.5.1", fullySynched: true }),
          json({ version: "3.0.0-rc1" }),
          json({ version: "2.3.9" }),
          json({ version: "2.5.1" }),
        ],
        [`GET ${storePath}/invoices`]: [
          json([]),
          json([{ id }]),
          { status: 403, body: '{"code":"missing-permission","message":"Insufficient API Permissions."}' },
        ],
      });
      yield* gateway.trial;
      yield* gateway.trial;
      assert.deepStrictEqual(yield* failureOf(gateway.trial), {
        reason: "Refused",
        detail: "wsctl needs BTCPay Server 2.4 or later, and this is 2.3.9.",
      });
      assert.strictEqual((yield* failureOf(gateway.trial)).detail, "Insufficient API Permissions.");
      assert.isTrue(Array.every(yield* calls, ([command]) => String.startsWith("GET ")(command)));
    }),
  );

  it.effect("knows the store by its ID, and by its name if the key may see that", () =>
    Effect.gen(function* () {
      const { gateway } = yield* play(btcpay, settings, {
        [`GET ${storePath}`]: [
          json({ id: store, name: "Aoi Hosting", defaultCurrency: "EUR" }),
          { status: 403, body: '{"code":"missing-permission","message":"Insufficient API Permissions."}' },
          { status: 503, body: '{"code":"generic-error","message":"Starting."}' },
        ],
      });
      assert.deepStrictEqual(yield* gateway.merchant, { id: store, name: "Aoi Hosting" });
      assert.deepStrictEqual(yield* gateway.merchant, { id: store, name: store });
      assert.strictEqual((yield* failureOf(gateway.merchant)).reason, "Unreachable");
    }),
  );

  it.effect("makes the webhook itself, and ends former ones for the same address", () =>
    Effect.gen(function* () {
      const url = payable.notifyUrl;
      const { calls, gateway } = yield* play(btcpay, Record.remove(settings, "webhookSecret"), {
        [`POST ${storePath}/webhooks`]: json({ ...webhook("new", url.href), secret: "made there" }),
        [`GET ${storePath}/webhooks`]: json([
          webhook("old", url.href),
          webhook("gone", url.href),
          webhook("other", "https://shop.example.com/"),
          webhook("new", url.href),
        ]),
        "DELETE /api/v1/webhooks/old": { body: null },
        "DELETE /api/v1/webhooks/gone": {
          status: 404,
          body: '{"code":"webhook-not-found","message":"The webhook was not found"}',
        },
      });
      assert.strictEqual(Redacted.value(yield* gateway.subscribe(url)), "made there");
      const sent = yield* calls;
      assert.deepStrictEqual(sent[0], [
        `POST ${storePath}/webhooks`,
        {
          url: url.href,
          enabled: true,
          automaticRedelivery: true,
          authorizedEvents: {
            everything: false,
            specificEvents: [
              "InvoiceReceivedPayment",
              "InvoicePaymentSettled",
              "InvoiceSettled",
              "InvoiceExpired",
              "InvoiceInvalid",
            ],
          },
        },
      ]);
      assert.deepStrictEqual(
        Array.map(Array.drop(sent, 2), ([command]) => command),
        ["DELETE /api/v1/webhooks/old", "DELETE /api/v1/webhooks/gone"],
      );
      // Without a secret, nobody can be believed.
      const { reason } = yield* failureOf(gateway.notified(yield* notice("InvoiceSettled")));
      assert.strictEqual(reason, "Refused");
    }),
  );

  it.effect("believes only what is signed, and then only what the server says of it now", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(btcpay, settings, {
        [`GET ${invoicePath}`]: invoice("Settled"),
        [`GET ${waysPath}`]: ways({ id: first, value: "0.0012345", status: "Settled" }),
      });
      const right = yield* notice("InvoiceExpired");
      const refused = { reason: "Refused", detail: "The notification is not signed by BTCPay Server." };
      const unsigned = { ...right, headers: Headers.empty };
      const changed = { ...right, body: `${right.body} ` };
      const foreign = yield* notice("InvoiceExpired", {}, "another secret");
      for (const wrong of [unsigned, changed, foreign]) {
        assert.deepStrictEqual(yield* failureOf(gateway.notified(wrong)), refused);
      }
      assert.deepStrictEqual(yield* calls, []);
      // The notification says that the invoice has expired. Told twice, it is the same payment.
      assert.deepStrictEqual(yield* gateway.notified(right), [paid(first, 123_45)]);
      assert.deepStrictEqual(yield* gateway.notified(right), [paid(first, 123_45)]);
      assert.deepStrictEqual(Array.take(yield* calls, 2), [
        [`GET ${invoicePath}`, {}],
        [`GET ${waysPath}`, { onlyAccountedPayments: "false" }],
      ]);
    }),
  );

  it.effect("asks nothing about what is not about an invoice of the store", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(btcpay, settings, {});
      const others = [
        yield* notice("PayoutUpdated"),
        yield* notice("InvoiceSettled", { storeId: "another" }),
        yield* notice("InvoiceSettled", { invoiceId: "../stores" }),
        yield* notice("InvoiceSettled", { invoiceId: "__test__f3a__test__" }),
      ];
      for (const other of others) assert.deepStrictEqual(yield* gateway.notified(other), []);
      assert.deepStrictEqual(yield* calls, []);
      const nothing = yield* failureOf(gateway.notified(yield* notice("InvoiceSettled", { type: 5 })));
      assert.strictEqual(nothing.reason, "Unreachable");
    }),
  );

  it.effect("tells nothing of an invoice that another program made, or one of another store", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(btcpay, settings, {
        [`GET ${invoicePath}`]: [
          invoice("Settled", { metadata: { orderId: "shop-7" }, currency: "SATS" }),
          invoice("Settled", { metadata: {} }),
          invoice("Settled", { storeId: "another" }),
        ],
      });
      const told = yield* Effect.replicateEffect(Effect.flatMap(notice("InvoiceSettled"), gateway.notified), 3);
      assert.deepStrictEqual(told, [[], [], []]);
      assert.isTrue(Array.every(yield* calls, ([command]) => command === `GET ${invoicePath}`));
    }),
  );

  it.effect("waits for a payment until it is settled", () =>
    Effect.gen(function* () {
      const { gateway } = yield* play(btcpay, settings, {
        [`GET ${invoicePath}`]: [invoice("New"), invoice("Processing"), invoice("Settled")],
        [`GET ${waysPath}`]: [
          ways(),
          ways({ id: first, value: "0.0012345", status: "Processing" }),
          ways({ id: first, value: "0.0012345", status: "Settled" }),
        ],
      });
      const told = yield* Effect.replicateEffect(Effect.flatMap(notice("InvoiceReceivedPayment"), gateway.notified), 3);
      assert.deepStrictEqual(told, [[], [pending(first)], [paid(first, 123_45)]]);
    }),
  );

  it.effect("books each of several payments as what it was worth when it came", () =>
    Effect.gen(function* () {
      // Half of it came before the invoice expired, and the rest and more after that, when a bitcoin was worth less.
      const half = { id: first, value: "0.0006", status: "Settled", at: inTime };
      const now = rateNow("BTC_USD", "80000.0");
      const partial = invoice("Expired", { additionalStatus: "PaidPartial" });
      assert.deepStrictEqual(yield* toldBy(partial, ways(half)), [paid(first, 60_00)]);
      const late = { id: second, value: "0.001", status: "Processing", at: tooLate };
      const paidLate = invoice("Expired", { additionalStatus: "PaidLate" });
      assert.deepStrictEqual(yield* toldBy(paidLate, ways(late, half)), [paid(first, 60_00), pending(second)]);
      assert.deepStrictEqual(yield* toldBy(paidLate, ways({ ...late, status: "Settled" }, half), now), [
        paid(first, 60_00),
        paid(second, 80_00),
      ]);
      // One that came last can be settled first.
      assert.deepStrictEqual(
        yield* toldBy(
          invoice("Processing", { additionalStatus: "PaidOver" }),
          ways({ ...half, status: "Processing" }, { ...late, status: "Settled" }),
          now,
        ),
        [pending(first), paid(second, 80_00)],
      );
    }),
  );

  it.effect("values what came too late by each currency as it is now, and by nothing else", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(btcpay, settings, {
        [`GET ${invoicePath}`]: invoice("Expired", { additionalStatus: "PaidLate" }),
        [`GET ${waysPath}`]: json([
          way("BTC-CHAIN", [{ id: first, value: "0.0005", status: "Settled", at: tooLate }]),
          way("BTC-LN", [{ id: hash("d"), value: "0.0001", status: "Settled", at: tooLate + 1 }]),
          way("LTC-CHAIN", [{ id: third, value: "0.5", status: "Settled", at: tooLate + 2 }], "LTC", "80.5"),
        ]),
        [`GET ${ratesPath}`]: [rateNow("BTC_USD", "120000.0"), rateNow("LTC_USD", "70")],
      });
      assert.deepStrictEqual(yield* gateway.notified(yield* notice("InvoicePaymentSettled")), [
        paid(first, 60_00),
        paid(hash("d"), 12_00, "BTC Lightning"),
        paid(third, 35_00, "LTC"),
      ]);
      assert.deepStrictEqual(
        Array.filter(yield* calls, ([command]) => command === `GET ${ratesPath}`),
        [
          [`GET ${ratesPath}`, { currencyPair: "BTC_USD" }],
          [`GET ${ratesPath}`, { currencyPair: "LTC_USD" }],
        ],
      );
    }),
  );

  it.effect("leaves it to the staff what money is worth that came too late, if it does not know", () =>
    Effect.gen(function* () {
      const late = invoice("Expired", { additionalStatus: "PaidLate" });
      const came = ways({ id: first, value: "0.00061", fee: "0.00001", status: "Settled", at: tooLate });
      const forbidden = {
        status: 403,
        body: '{"code":"missing-permission","message":"Insufficient API Permissions."}',
      };
      const nowhere = rateNow("BTC_USD", null, ["No exchange answers."]);
      for (const answer of [forbidden, nowhere]) {
        assert.deepStrictEqual(yield* toldBy(late, came, answer), [unvalued(first, "0.0006 BTC")]);
      }
      // What came in time beside it keeps the rate at which the customer was asked for it.
      const both = ways(part(second, inTime, "0.0006"), part(first, tooLate, "0.0006"));
      assert.deepStrictEqual(yield* toldBy(late, both, forbidden), [
        paid(second, 60_00),
        unvalued(first, "0.0006 BTC"),
      ]);
      const away = { status: 503, body: '{"code":"generic-error","message":"Starting."}' };
      assert.strictEqual((yield* failureOf(toldBy(late, came, away))).reason, "Unreachable");
    }),
  );

  it.effect("loses no cent by rounding, and leaves out what is less than one", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* toldBy(
          invoice("Settled", { amount: "25.00" }),
          ways(part(first, 1, "0.00008334"), part(second, 2, "0.00008333"), part(third, 3, "0.00008333")),
        ),
        [paid(first, 8_33), paid(second, 8_34), paid(third, 8_33)],
      );
      assert.deepStrictEqual(
        yield* toldBy(invoice("New"), ways(part(first, 1, "0.00000003"), part(second, 2, "0.00001003"))),
        [paid(second, 1_01)],
      );
    }),
  );

  it.effect("adds up what came by several ways, without the network fee that was asked for on top", () =>
    Effect.gen(function* () {
      const payments = json([
        way("BTC-CHAIN", [{ id: first, value: "0.00061", fee: "0.00001", status: "Settled", at: 2 }]),
        way("BTC-LN", [{ id: hash("d"), value: "0.0001", status: "Settled", at: 1 }]),
        way("BTC-LNURL", [{ id: hash("e"), value: "0.0001", status: "Settled", at: 3 }]),
        way("LTC-CHAIN", [{ id: third, value: "0.5", status: "Settled", at: 4 }], "LTC", "80.5"),
        // A dust payment that is less than its fee brings nothing.
        way("DOGE-CHAIN", [{ id: second, value: "1", fee: "2", status: "Settled", at: 5 }], "DOGE", "0.2"),
      ]);
      assert.deepStrictEqual(yield* toldBy(invoice("Settled"), payments), [
        paid(hash("d"), 10_00, "BTC Lightning"),
        paid(first, 60_00),
        paid(hash("e"), 10_00, "BTC Lightning"),
        paid(third, 40_25, "LTC"),
      ]);
    }),
  );

  it.effect("rounds to the decimals that the books have", () =>
    Effect.gen(function* () {
      const told = yield* toldBy(
        invoice("Settled", {
          amount: "5000",
          currency: "HUF",
          metadata: { wsctl: { payable: payableId, decimals: 0 } },
        }),
        json([way("BTC-CHAIN", [{ id: first, value: "0.00014286", status: "Settled" }], "BTC", "35000000")]),
      );
      assert.deepStrictEqual(told, [paid(first, 5000, "BTC", "HUF", 0)]);
    }),
  );

  it.effect("books no money for an invoice that somebody marked as settled", () =>
    Effect.gen(function* () {
      const marked = invoice("Settled", { additionalStatus: "Marked" });
      assert.deepStrictEqual(yield* toldBy(marked, ways()), []);
      const unconfirmed = { id: first, value: "0.0012345", status: "Processing" };
      assert.deepStrictEqual(yield* toldBy(marked, ways(unconfirmed)), [pending(first)]);
    }),
  );

  it.effect("says that a payment failed if nothing of it can come any more", () =>
    Effect.gen(function* () {
      // Nobody paid.
      assert.deepStrictEqual(yield* toldBy(invoice("Expired"), ways()), [
        { _tag: "Failed", payableId, reference: id, reason: "Expired", cause: "abandoned" },
      ]);
      // The payment was spent elsewhere before it was confirmed.
      const replaced = { id: first, value: "0.0012345", status: "Invalid" };
      assert.deepStrictEqual(yield* toldBy(invoice("Expired"), ways(replaced)), [failed(`${id}/${first}`, "Expired")]);
      // Until the invoice has expired, it can be paid again. Another transaction may have taken the place of the first.
      assert.deepStrictEqual(yield* toldBy(invoice("New"), ways(replaced)), []);
      const replacing = { id: second, value: "0.0012345", status: "Settled" };
      assert.deepStrictEqual(yield* toldBy(invoice("Settled"), ways(replaced, replacing)), [paid(second, 123_45)]);
      // What took its place may be less than the invoice, and then nobody has to wait for the rest.
      assert.deepStrictEqual(
        yield* toldBy(
          invoice("Expired", { additionalStatus: "PaidPartial" }),
          ways(replaced, { ...replacing, value: "0.0006" }),
        ),
        [paid(second, 60_00), failed(`${id}/${first}`, "Expired (PaidPartial)")],
      );
    }),
  );

  it.effect("waits on for what has too few confirmations in time, unless somebody gave it up", () =>
    Effect.gen(function* () {
      const slow = { id: first, value: "0.0012345", status: "Processing" };
      assert.deepStrictEqual(yield* toldBy(invoice("Invalid"), ways(slow)), [pending(first)]);
      const givenUp = invoice("Invalid", { additionalStatus: "Marked" });
      assert.deepStrictEqual(yield* toldBy(givenUp, ways(slow)), [failed(`${id}/${first}`, "Invalid (Marked)")]);
      // It may be settled all the same.
      assert.deepStrictEqual(yield* toldBy(givenUp, ways({ ...slow, status: "Settled" })), [paid(first, 123_45)]);
    }),
  );

  it.effect("guesses nothing from a status that it does not know", () =>
    Effect.gen(function* () {
      const settled = ways({ id: first, value: "0.0012345", status: "Settled" });
      const unknown = yield* failureOf(toldBy(invoice("Frozen"), settled));
      assert.strictEqual(unknown.reason, "Unreachable");
      const { reason } = yield* failureOf(
        toldBy(invoice("Settled"), ways({ id: first, value: "0.0012345", status: "Frozen" })),
      );
      assert.strictEqual(reason, "Unreachable");
    }),
  );

  it.effect("asks about the invoice that the customer comes back from, if it is for what they pay", () =>
    Effect.gen(function* () {
      const { gateway } = yield* play(btcpay, settings, {
        [`GET ${invoicePath}`]: [
          invoice("Processing"),
          invoice("New"),
          invoice("Processing", {
            metadata: { wsctl: { payable: "019b3a5e-0000-7000-8000-00000000002b", decimals: 2 } },
          }),
          invoice("Settled", { metadata: {} }),
        ],
        [`GET ${waysPath}`]: [
          ways({ id: first, value: "0.0012345", status: "Processing" }),
          ways(),
          ways({ id: first, value: "0.0012345", status: "Processing" }),
        ],
      });
      const back = gateway.returned(payable, { btcpay: id });
      assert.deepStrictEqual(yield* back, [pending(first)]);
      assert.deepStrictEqual(yield* back, []);
      const elsewhere = { reason: "Refused", detail: "The invoice is for something else." };
      assert.deepStrictEqual(yield* failureOf(back), elsewhere);
      assert.deepStrictEqual(yield* failureOf(back), elsewhere);
      for (const parameters of [{}, { btcpay: "../stores" }, { btcpay: "{InvoiceId}" }]) {
        assert.strictEqual((yield* failureOf(gateway.returned(payable, parameters))).reason, "Refused");
      }
    }),
  );

  it.effect("finds a payment by its invoice, by its name in the books, and by its transaction", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(btcpay, settings, {
        [`GET ${invoicePath}`]: invoice("Settled"),
        [`GET ${waysPath}`]: ways({ id: first, value: "0.0012345", status: "Settled" }),
        [`GET ${storePath}/invoices`]: [json([{ id }]), json([{ id }]), json([])],
      });
      const known: Gateway.Known = {
        name: id,
        amount: money(123_45, "USD", 2),
        isOurs: true,
        events: [paid(first, 123_45)],
      };
      for (const reference of [id, `${id}/${first}`, first, hash("a")]) {
        assert.deepStrictEqual(yield* gateway.lookUp(reference), known);
      }
      const searches = Array.filter(yield* calls, ([command]) => command === `GET ${storePath}/invoices`);
      const search = [`GET ${storePath}/invoices`, { textSearch: hash("a"), take: "1" }] as const;
      assert.deepStrictEqual(searches, [search, search]);
      assert.deepStrictEqual(yield* failureOf(gateway.lookUp(hash("f"))), {
        reason: "Refused",
        detail: `The store has no invoice that was paid with ${hash("f")}.`,
      });
      assert.strictEqual((yield* failureOf(gateway.lookUp("../stores"))).reason, "Refused");
    }),
  );

  it.effect("looks up what another program began, and says so", () =>
    Effect.gen(function* () {
      const { gateway } = yield* play(btcpay, settings, {
        [`GET ${invoicePath}`]: [
          invoice("Settled", { metadata: { orderId: "shop-7" }, amount: "0.00100000", currency: "BTC" }),
          invoice("Settled", { metadata: {}, amount: "1000", currency: "SATS" }),
          { status: 404, body: '{"code":"invoice-not-found","message":"The invoice was not found"}' },
        ],
      });
      assert.deepStrictEqual(yield* gateway.lookUp(id), {
        name: id,
        amount: money(100_000, "BTC", 8),
        isOurs: false,
        events: [],
      });
      assert.deepStrictEqual(yield* failureOf(gateway.lookUp(id)), {
        reason: "Refused",
        detail: "The invoice is in SATS, which is no currency of wsctl.",
      });
      assert.deepStrictEqual(yield* failureOf(gateway.lookUp(id)), {
        reason: "Refused",
        detail: "The invoice was not found",
      });
    }),
  );
});
