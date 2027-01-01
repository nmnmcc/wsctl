import { assert, describe, layer } from "@effect/vitest";
import { Gateway } from "@nmnmcc/wsctl/plugin";
import {
  computer,
  database,
  failureOf,
  holder,
  json,
  money,
  payable,
  play,
  problemsOf,
  type Received,
  type Reply,
} from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Exit, Layer, Redacted, Result, Schema, String, Struct } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64, Hex } from "effect/encoding";
import { Headers } from "effect/http";

import { adyen } from "../src/Adyen.ts";
import plugin from "../src/index.ts";

/** The keys of the examples in Adyen's documentation, one for each kind of web hook. */
const standardKey = "44782DEF547AAA06C910C43932B1EB0C71FC68D9D0C057550C48EC2ACF6BA056";
const tokenKey = "6D5BADA576A73109D879220DCB793FFD67DEF7AA18C74CCC0AB66FD87AC8AEEA";

const settings = {
  merchantAccount: "ExampleHosting",
  livePrefix: "1797a841fbb37ca7-Example",
  themeId: "",
  keepMethods: true,
  apiKey: "made-up key",
  hmacKey: `${standardKey} ${tokenKey}`,
};

const customerId = holder.id;
const invoiceId = payable.payableId;
const somebodyElse = Gateway.CustomerId.make("019b3a5e-0000-7000-8000-000000000008");
const token = Redacted.make(`M5N7TQ4TG5PFWR50/${customerId}`);

const sessions = "POST /checkout/v72/sessions";
const session = "GET /checkout/v72/sessions/CS1234";
const charges = "POST /checkout/v72/payments";
const refunds = "POST /checkout/v72/payments/PAY1/refunds";
const stored = "GET /checkout/v72/storedPaymentMethods";

type Json = Readonly<Record<string, Schema.Json>>;

const visa = {
  id: "M5N7TQ4TG5PFWR50",
  type: "scheme",
  brand: "visa",
  lastFour: "1111",
  expiryMonth: "3",
  expiryYear: "30",
  holderName: "Ada",
};
const debit = { id: "SEPA1", type: "sepadirectdebit", name: "SEPA Direct Debit", iban: "DE89370400440532013000" };
const list = (...methods: ReadonlyArray<Json>) =>
  json({ merchantAccount: "ExampleHosting", shopperReference: customerId, storedPaymentMethods: methods });

const keptVisa: Gateway.Kept = { token, label: "Visa •••• 1111", expires: Gateway.Month.make("2030-03") };
const keptDebit: Gateway.Kept = {
  token: Redacted.make(`SEPA1/${customerId}`),
  label: "IBAN •••• 3000",
  expires: null,
};

/** What a visit to the page came to. */
const visited = (status: string, payments: ReadonlyArray<Schema.Json> = [], reference = `${invoiceId}/${customerId}`) =>
  json({ id: "CS1234", reference, status, payments });
const payment = (resultCode: string) => ({
  pspReference: "PAY1",
  resultCode,
  amount: { currency: "USD", value: 12345 },
  paymentMethod: { type: "scheme", brand: "mc" },
});
const back = { sessionId: "CS1234", sessionResult: "X3XtfGC9!H4s=" };

/** What a charge came to. */
const charged = (resultCode: string, others: Json = {}) =>
  json({ pspReference: "PAY1", resultCode, amount: { currency: "USD", value: 12345 }, ...others });

/** The network between the two gave up, after Adyen had read the request or before. */
const lost: Reply = { status: 502, body: "" };

const paid = (others: Partial<Extract<Gateway.Event, { _tag: "Paid" }>> = {}): Gateway.Event => ({
  _tag: "Paid",
  payableId: invoiceId,
  reference: "PAY1",
  amount: money(123_45, "USD", 2),
  fee: null,
  kept: null,
  ...others,
});

const Body = Schema.fromJsonString(Schema.Json);
const written = (body: Schema.Json) => Result.getOrThrow(Schema.encodeResult(Body)(body));

const signed = Effect.fnUntraced(function* (text: string, key: string) {
  const mac = yield* Mac.Mac;
  const secret = yield* Mac.key(Mac.hmacSha256, Result.getOrThrow(Hex.decode(key)));
  return Base64.encode(yield* mac.sign(secret, new TextEncoder().encode(text)));
}, Effect.orDie);

interface Told {
  readonly eventCode: string;
  readonly pspReference?: string;
  readonly originalReference?: string;
  readonly merchantAccountCode?: string;
  readonly merchantReference?: string;
  readonly amount?: { readonly currency: string; readonly value: number };
  readonly success?: string;
  readonly reason?: string;
  readonly eventDate?: string;
  readonly additionalData?: Json;
}

const arriving = (body: string, headers: Readonly<Record<string, string>> = {}): Gateway.Notification => ({
  url: payable.notifyUrl,
  headers: Headers.fromInput(headers),
  body,
});

/** What the standard web hook sends of something that happened, signed as Adyen does. */
const notice = Effect.fnUntraced(function* (told: Told, key = standardKey) {
  const item = {
    amount: { currency: "USD", value: 12345 },
    eventDate: "2026-11-02T10:00:00+01:00",
    merchantAccountCode: "ExampleHosting",
    merchantReference: invoiceId,
    pspReference: "PAY1",
    reason: "",
    success: "true",
    ...told,
  };
  const text = Array.join(
    [
      item.pspReference,
      told.originalReference ?? "",
      item.merchantAccountCode,
      item.merchantReference,
      `${item.amount.value}`,
      item.amount.currency,
      item.eventCode,
      item.success,
    ],
    ":",
  );
  const additionalData = { ...told.additionalData, hmacSignature: yield* signed(text, key) };
  return arriving(
    written({ live: "true", notificationItems: [{ NotificationRequestItem: { ...item, additionalData } }] }),
  );
});

/** What the web hook for tokens sends. */
const tokenNotice = Effect.fnUntraced(function* (type: string, shopperReference: string = customerId) {
  const body = written({
    createdAt: "2026-11-02T10:00:00+01:00",
    environment: "live",
    type: `recurring.token.${type}`,
    data: {
      merchantAccount: "ExampleHosting",
      shopperReference,
      storedPaymentMethodId: "M5N7TQ4TG5PFWR50",
      type: "visa",
    },
    eventId: "QBQQ9DLNRHHKGK38",
  });
  return arriving(body, { hmacsignature: yield* signed(body, tokenKey), protocol: "HmacSHA256" });
});

const Sent = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

/** The requests with a method and a path: what each of them said, its idempotency key and our reference in it. */
const sentTo = (command: string, received: ReadonlyArray<Received>) =>
  Effect.forEach(
    Array.filter(received, ({ method, url }) => `${method} ${url.pathname}` === command),
    ({ body, headers }) =>
      Effect.map(Effect.orDie(Schema.decodeEffect(Sent)(body)), (said) => {
        const { reference } = said;
        return { said, key: headers["idempotency-key"] ?? "", reference: String.isString(reference) ? reference : "" };
      }),
  );

/** How many different requests they are to Adyen. */
const different = (requests: ReadonlyArray<{ readonly key: string }>) =>
  Array.dedupe(Array.map(requests, ({ key }) => key)).length;

/** A dispute of a part of the payment, as the notifications name it. */
const dispute = {
  amount: { currency: "USD", value: 5000 },
  originalReference: "PAY1",
  pspReference: "DIS1",
  reason: "Fraudulent Processing",
};

/** What is made of it. */
const disputed = (others: Partial<Extract<Gateway.Event, { _tag: "Disputed" }>>): Gateway.Event => ({
  _tag: "Disputed",
  payment: "PAY1",
  reference: "DIS1",
  amount: money(50_00, "USD", 2),
  reason: "Fraudulent Processing",
  cause: undefined,
  state: "waits",
  dueBy: null,
  fee: null,
  takesBack: true,
  ...others,
});

const crypto = Layer.provideMerge(Mac.layerWebCrypto, SecureRandom.layerWebCrypto);

// What a test keeps in the tables is its own.
layer(Layer.merge(crypto, database(new URL("../drizzle", import.meta.url))), { buildPerTest: true })("Adyen", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  describe("the account", () => {
    it.effect("is a test account without the prefix of live addresses, which is no other part of an address", () =>
      Effect.gen(function* () {
        const live = yield* play(adyen, settings, {});
        assert.isFalse(live.gateway.isTest);
        assert.strictEqual(live.gateway.disputesPage.href, "https://ca-live.adyen.com/");
        const test = yield* live.open({ ...settings, livePrefix: "" });
        assert.isTrue(test.isTest);
        assert.strictEqual(test.disputesPage.href, "https://ca-test.adyen.com/");
        assert.isTrue(Exit.isFailure(yield* Effect.exit(live.open({ ...settings, livePrefix: "evil.example/" }))));
      }),
    );

    it.effect("is tried without paying, and refused if it would never capture what is paid", () =>
      Effect.gen(function* () {
        const merchant = "GET /v3/merchants/ExampleHosting";
        const methods = "POST /checkout/v72/paymentMethods";
        const good = yield* play(adyen, settings, {
          [methods]: json({ paymentMethods: [] }),
          [stored]: list(),
          [merchant]: [
            json({ id: "ExampleHosting", name: "Example Hosting", captureDelay: "Immediate" }),
            json({ id: "ExampleHosting", captureDelay: "Manual" }),
            json({ title: "Forbidden", status: 403, errorCode: "00_403" }, 403),
          ],
        });
        yield* good.gateway.trial;
        const [asked] = yield* good.received;
        assert.strictEqual(
          asked?.url.href,
          "https://1797a841fbb37ca7-example-checkout-live.adyenpayments.com/checkout/v72/paymentMethods",
        );
        assert.strictEqual(asked?.headers["x-api-key"], "made-up key");
        assert.include((yield* failureOf(good.gateway.trial)).detail, "captures payments by hand");
        yield* good.gateway.trial;
        const bad = yield* play(adyen, settings, { [methods]: { status: 401, body: "" } });
        assert.deepStrictEqual(yield* failureOf(bad.gateway.trial), {
          reason: "Refused",
          detail: "Adyen does not accept the API key.",
        });
      }),
    );

    it.effect("has a name, which is another one in the test environment", () =>
      Effect.gen(function* () {
        const answers = { "GET /v3/merchants/ExampleHosting": json({ id: "ExampleHosting", name: "Example" }) };
        const { gateway, open } = yield* play(adyen, settings, answers);
        assert.deepStrictEqual(yield* gateway.merchant, { id: "ExampleHosting", name: "Example" });
        assert.deepStrictEqual(yield* (yield* open({ ...settings, livePrefix: "" })).merchant, {
          id: "ExampleHosting test",
          name: "Example (test)",
        });
        const unseen = yield* play(adyen, settings, {
          "GET /v3/merchants/ExampleHosting": json({ title: "Forbidden" }, 403),
        });
        assert.isNull(yield* unseen.gateway.merchant);
      }),
    );

    it.effect("is told where to send notifications, in place of what sent there before", () =>
      Effect.gen(function* () {
        const webhooks = "/v3/merchants/ExampleHosting/webhooks";
        const url = payable.notifyUrl.href;
        const { calls, gateway, received } = yield* play(adyen, settings, {
          [`POST ${webhooks}`]: json({ id: "S2-NEW", url, type: "standard" }),
          [`POST ${webhooks}/S2-NEW/generateHmac`]: json({ hmacKey: standardKey }),
          [`GET ${webhooks}`]: json({
            data: [
              { id: "S2-NEW", url },
              { id: "S2-OLD", url },
              { id: "S2-SHOP", url: "https://shop.example.com/hook" },
            ],
          }),
          [`DELETE ${webhooks}/S2-OLD`]: { status: 204, body: null },
        });
        assert.strictEqual(Redacted.value(yield* gateway.subscribe(payable.notifyUrl)), standardKey);
        const [made] = yield* sentTo(`POST ${webhooks}`, yield* received);
        assert.strictEqual(made?.said["type"], "standard");
        assert.strictEqual(made?.said["url"], url);
        assert.deepStrictEqual(made?.said["additionalSettings"], {
          includeEventCodes: Array.filter(adyen.notifications?.events ?? [], (event) => !String.includes(".")(event)),
          properties: { includeOriginalReferenceForChargebackReversed: true },
        });
        assert.deepStrictEqual(
          Array.map(yield* calls, ([command]) => command),
          [`POST ${webhooks}`, `POST ${webhooks}/S2-NEW/generateHmac`, `GET ${webhooks}`, `DELETE ${webhooks}/S2-OLD`],
        );
      }),
    );
  });

  describe("a visit to the page", () => {
    it.effect("is for the amount owed, and keeps what is paid with", () =>
      Effect.gen(function* () {
        const begun = json({ id: "CS1234", url: "https://checkout-live.adyen.com/pay/CS1234" }, 201);
        const { gateway, received } = yield* play(adyen, settings, { [sessions]: begun });
        assert.deepStrictEqual(yield* gateway.checkout(payable, computer), {
          _tag: "Redirect",
          url: new URL("https://checkout-live.adyen.com/pay/CS1234"),
        });
        yield* gateway.checkout({ ...payable, keeps: false }, computer);
        yield* gateway.checkout({ ...payable, holder: null }, computer);
        const [keeping, paying, other] = yield* sentTo(sessions, yield* received);
        const both = {
          merchantAccount: "ExampleHosting",
          amount: { currency: "USD", value: 12345 },
          returnUrl: "https://my.example.com/invoices/42/return",
          mode: "hosted",
          shopperLocale: "en-US",
          shopperEmail: "ada@example.com",
          applicationInfo: { externalPlatform: { name: "wsctl" } },
        };
        const offering = { shopperInteraction: "Ecommerce", recurringProcessingModel: "CardOnFile" };
        assert.deepStrictEqual(keeping?.said, {
          ...both,
          ...offering,
          reference: `${invoiceId}/${customerId}`,
          shopperReference: customerId,
          storePaymentMethodMode: "enabled",
        });
        assert.deepStrictEqual(paying?.said, {
          ...both,
          ...offering,
          reference: invoiceId,
          shopperReference: customerId,
        });
        // Whoever pays for the customer sees nothing that is kept of them.
        assert.deepStrictEqual(other?.said, { ...both, reference: invoiceId, shopperReference: invoiceId });
      }),
    );

    it.effect("counts money as Adyen does, and not always as the standard", () =>
      Effect.gen(function* () {
        const begun = json({ id: "CS1234", url: "https://checkout-live.adyen.com/pay/CS1234" });
        const { gateway, received } = yield* play(adyen, { ...settings, themeId: "THEME1" }, { [sessions]: begun });
        const owed = (amount: number, code: string, decimals: number) =>
          gateway.checkout({ ...payable, amount: money(amount, code, decimals) }, computer);
        yield* owed(5000, "JPY", 0);
        yield* owed(5000, "CLP", 0);
        yield* owed(5_000_00, "IDR", 2);
        yield* owed(5_000, "KWD", 3);
        const asked = yield* sentTo(sessions, yield* received);
        assert.deepStrictEqual(
          Array.map(asked, ({ said }) => said["amount"]),
          [
            { currency: "JPY", value: 5000 },
            { currency: "CLP", value: 500_000 },
            { currency: "IDR", value: 5000 },
            { currency: "KWD", value: 5000 },
          ],
        );
        assert.strictEqual(asked[0]?.said["themeId"], "THEME1");
        assert.strictEqual((yield* failureOf(owed(5_000_50, "IDR", 2))).reason, "Refused");
        assert.lengthOf(yield* received, 4);
      }),
    );

    it.effect("is refused in the words of Adyen, unless it will pass", () =>
      Effect.gen(function* () {
        const wrong = { status: 500, errorCode: "14_0438", message: "A default theme must be configured" };
        const { gateway } = yield* play(adyen, settings, {
          [sessions]: [
            json({ ...wrong, errorType: "configuration" }, 500),
            json({ ...wrong, errorType: "internal", message: "Try again" }, 500),
            { ...json({ errorCode: "901", message: "Not now" }, 422), headers: { "transient-error": "true" } },
            json({ id: "CS1234", url: "javascript:alert(1)" }),
          ],
        });
        const begun = failureOf(gateway.checkout(payable, computer));
        assert.deepStrictEqual(yield* begun, {
          reason: "Refused",
          detail: "A default theme must be configured (14_0438)",
        });
        assert.deepStrictEqual(yield* begun, { reason: "Unreachable", detail: "Try again (14_0438)" });
        assert.deepStrictEqual(yield* begun, { reason: "Unreachable", detail: "Not now (901)" });
        assert.strictEqual((yield* begun).reason, "Unreachable");
      }),
    );

    it.effect("is believed only as Adyen tells it, and only for its own payable", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(adyen, settings, {
          [session]: [
            visited("completed", [payment("Authorised")]),
            visited("completed", [payment("Received")]),
            visited("completed", [payment("Authorised")], "019b3a5e-0000-7000-8000-00000000002b"),
            visited("refused"),
            visited("canceled"),
            visited("active"),
          ],
          [stored]: list(visa),
        });
        const returned = gateway.returned(payable, back);
        assert.deepStrictEqual(yield* returned, [
          paid({ method: "Mastercard" }),
          { _tag: "Kept", customerId, kept: keptVisa },
        ]);
        assert.deepStrictEqual((yield* calls)[0], [session, { sessionResult: back.sessionResult }]);
        assert.deepInclude(yield* returned, { _tag: "Pending", payableId: invoiceId, reference: "PAY1" });
        assert.strictEqual((yield* failureOf(returned)).reason, "Refused");
        const failed = { _tag: "Failed", payableId: invoiceId, reference: "CS1234" } as const;
        assert.deepStrictEqual(yield* returned, [{ ...failed, reason: "refused", cause: "declined" }]);
        assert.deepStrictEqual(yield* returned, [{ ...failed, reason: "canceled", cause: "abandoned" }]);
        assert.deepStrictEqual(yield* returned, []);
        assert.deepStrictEqual(yield* gateway.returned(payable, {}), []);
        const before = (yield* calls).length;
        yield* failureOf(gateway.returned(payable, { ...back, sessionId: "../payments" }));
        assert.lengthOf(yield* calls, before);
      }),
    );
  });

  describe("keeping", () => {
    const keeping: Gateway.Keeping = {
      customer: holder,
      onPage: false,
      currency: payable.amount.currency.code,
      description: "Renewals",
      returnUrl: new URL("https://my.example.com/account/methods/kept"),
      cancelUrl: new URL("https://my.example.com/account/methods"),
      notifyUrl: payable.notifyUrl,
    };

    it.effect("takes nothing, and finds what is new", () =>
      Effect.gen(function* () {
        const { gateway, received } = yield* play(adyen, settings, {
          [sessions]: json({ id: "CS1234", url: "https://checkout-live.adyen.com/pay/CS1234" }),
          [session]: visited("completed", [], `keep/${customerId}`),
          [stored]: [list(debit), list(debit, visa), list(debit)],
        });
        const begun = yield* gateway.keep(keeping);
        assert.deepStrictEqual(begun, {
          _tag: "Redirect",
          url: new URL("https://checkout-live.adyen.com/pay/CS1234"),
          held: "SEPA1",
        });
        const [asked] = yield* sentTo(sessions, yield* received);
        assert.deepInclude(asked?.said, {
          amount: { currency: "USD", value: 0 },
          reference: `keep/${customerId}`,
          storePaymentMethodMode: "enabled",
        });
        assert.deepStrictEqual(yield* gateway.kept(holder, back, "SEPA1"), [
          { _tag: "Kept", customerId, kept: keptVisa },
        ]);
        // It takes Adyen a moment to list it, and then a notification tells of it.
        assert.deepStrictEqual(yield* gateway.kept(holder, back, "SEPA1"), []);
      }),
    );

    it.effect("gives nobody what somebody else has kept", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(adyen, settings, {
          [session]: [visited("completed", [], `keep/${somebodyElse}`), visited("refused", [], `keep/${customerId}`)],
          [stored]: list(visa),
        });
        assert.deepStrictEqual(yield* failureOf(gateway.kept(holder, back, "")), {
          reason: "Refused",
          detail: "The payment method is someone else's.",
        });
        assert.strictEqual((yield* failureOf(gateway.kept(holder, back, ""))).reason, "Refused");
        assert.strictEqual((yield* failureOf(gateway.kept(holder, back, null))).reason, "Refused");
        assert.lengthOf(yield* calls, 2);
      }),
    );

    it.effect("is ended at Adyen too, also if it has ended there before", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(adyen, settings, {
          "DELETE /checkout/v72/storedPaymentMethods/M5N7TQ4TG5PFWR50": [
            { status: 204, body: null },
            json({ status: 404, message: "Not found" }, 404),
            json({ status: 403, errorCode: "010", message: "Not allowed" }, 403),
          ],
        });
        yield* gateway.forget(token);
        yield* gateway.forget(token);
        assert.deepStrictEqual((yield* calls)[0]?.[1], {
          merchantAccount: "ExampleHosting",
          shopperReference: customerId,
        });
        assert.deepStrictEqual(yield* failureOf(gateway.forget(token)), {
          reason: "Refused",
          detail: "Not allowed (010)",
        });
      }),
    );

    it.effect("takes over what another program kept, if it is clear which", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {
          [stored]: [list(debit, visa), list(debit, visa), list()],
        });
        const known = Redacted.make("whoever/7");
        assert.deepStrictEqual(yield* gateway.adopt(holder, Redacted.make(["whoever/7", visa.id])), {
          ...keptVisa,
          token: Redacted.make(`${visa.id}/${Redacted.value(known)}`),
        });
        assert.include((yield* failureOf(gateway.adopt(holder, Redacted.make(["whoever/7"])))).detail, "several");
        assert.include((yield* failureOf(gateway.adopt(holder, Redacted.make(["whoever/7"])))).detail, "nothing");
      }),
    );

    it.effect("is not offered without the setting", () =>
      Effect.gen(function* () {
        const { offered } = yield* play(adyen, { ...settings, keepMethods: false }, {});
        assert.notProperty(offered, "charge");
        assert.notProperty(offered, "keep");
        assert.notProperty(offered, "lookUp");
        assert.notProperty(offered, "answer");
      }),
    );
  });

  describe("a charge", () => {
    it.effect("is made to what is kept, without its holder", () =>
      Effect.gen(function* () {
        const { gateway, received } = yield* play(adyen, settings, { [charges]: charged("Authorised") });
        assert.deepStrictEqual(yield* gateway.charge(payable, token, "renewal"), [paid()]);
        const [asked] = yield* sentTo(charges, yield* received);
        const key = asked?.key ?? "";
        assert.match(key, /^[\da-f]{32}$/);
        assert.deepStrictEqual(asked?.said, {
          merchantAccount: "ExampleHosting",
          amount: { currency: "USD", value: 12345 },
          reference: `${invoiceId}/${key}`,
          paymentMethod: { storedPaymentMethodId: "M5N7TQ4TG5PFWR50" },
          shopperReference: customerId,
          shopperInteraction: "ContAuth",
          recurringProcessingModel: "Subscription",
          returnUrl: "https://my.example.com/invoices/42/return",
          metadata: { invoice: "2026-0042" },
          applicationInfo: { externalPlatform: { name: "wsctl" } },
        });
        assert.strictEqual((yield* failureOf(gateway.charge(payable, token, "customer"))).reason, "Refused");
        assert.lengthOf(yield* received, 1);
      }),
    );

    it.effect("whose answer was lost is the same one when it is made again", () =>
      Effect.gen(function* () {
        const { gateway, open, received } = yield* play(adyen, settings, {
          [charges]: [
            lost,
            json({ status: 422, errorCode: "704", message: "request already processed or in progress" }, 422),
            { status: 401, body: "" },
            json({ status: 403, errorCode: "010", message: "Not allowed" }, 403),
            charged("Authorised"),
          ],
        });
        const charge = gateway.charge(payable, token, "renewal");
        assert.strictEqual((yield* failureOf(charge)).reason, "Unreachable");
        assert.strictEqual((yield* failureOf(charge)).reason, "Unreachable");
        assert.strictEqual((yield* failureOf(charge)).reason, "Refused");
        assert.strictEqual((yield* failureOf(charge)).reason, "Refused");
        assert.deepStrictEqual(yield* (yield* open(settings)).charge(payable, token, "renewal"), [paid()]);
        const asked = yield* sentTo(charges, yield* received);
        assert.lengthOf(asked, 5);
        assert.strictEqual(different(asked), 1);
      }),
    );

    it.effect("that two make at once is one", () =>
      Effect.gen(function* () {
        const { gateway, received } = yield* play(adyen, settings, { [charges]: charged("Authorised") });
        yield* Effect.replicateEffect(gateway.charge(payable, token, "renewal"), 3, { concurrency: 3 });
        assert.strictEqual(different(yield* sentTo(charges, yield* received)), 1);
      }),
    );

    it.effect("that was declined is another one when it is made again", () =>
      Effect.gen(function* () {
        const refused = charged("Refused", { refusalReason: "Not enough balance", refusalReasonCode: "12" });
        const { gateway, received } = yield* play(adyen, settings, {
          [charges]: [
            refused,
            json({ status: 422, errorCode: "800", errorType: "validation", message: "Contract not found" }, 422),
            charged("Authorised"),
          ],
        });
        const charge = gateway.charge(payable, token, "renewal");
        const { cause, detail, reason } = yield* Effect.flip(charge);
        assert.deepStrictEqual(
          { cause, detail, reason },
          {
            cause: "funds",
            detail: "Not enough balance",
            reason: "Refused",
          },
        );
        assert.deepStrictEqual(yield* failureOf(charge), { reason: "Refused", detail: "Contract not found (800)" });
        assert.deepStrictEqual(yield* charge, [paid()]);
        const asked = yield* sentTo(charges, yield* received);
        assert.strictEqual(different(asked), 3);
        // Adyen tells of the refusal once more, of which everything is known.
        const told = yield* notice({
          eventCode: "AUTHORISATION",
          merchantReference: asked[0]?.reference ?? "",
          reason: "Not enough balance",
          success: "false",
        });
        assert.deepStrictEqual(yield* gateway.notified(told), []);
      }),
    );

    it.effect("that the bank wants confirmed needs its holder", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, { [charges]: charged("RedirectShopper") });
        const { cause, reason } = yield* Effect.flip(gateway.charge(payable, token, "renewal"));
        assert.deepStrictEqual({ cause, reason }, { cause: "unconfirmed", reason: "Refused" });
      }),
    );

    it.effect("with a result that is not documented is neither paid nor failed, and stays the same", () =>
      Effect.gen(function* () {
        const { gateway, received } = yield* play(adyen, settings, {
          [charges]: [charged("PartlyAuthorised"), json({ hello: "world" })],
        });
        const charge = gateway.charge(payable, token, "renewal");
        assert.strictEqual((yield* failureOf(charge)).reason, "Unreachable");
        assert.strictEqual((yield* failureOf(charge)).reason, "Unreachable");
        assert.strictEqual(different(yield* sentTo(charges, yield* received)), 1);
      }),
    );

    it.effect("that takes days can fail at the end, and is then another one when it is made again", () =>
      Effect.gen(function* () {
        const { gateway, received } = yield* play(adyen, settings, { [charges]: charged("Received") });
        const charge = gateway.charge(payable, token, "renewal");
        const waiting = [{ _tag: "Pending", payableId: invoiceId, reference: "PAY1" }] as const;
        assert.deepStrictEqual(yield* charge, waiting);
        const [asked] = yield* sentTo(charges, yield* received);
        const told = yield* notice({
          eventCode: "AUTHORISATION",
          merchantReference: asked?.reference ?? "",
          reason: "Refused",
          success: "false",
        });
        const failed = [
          { _tag: "Failed", payableId: invoiceId, reference: "PAY1", reason: "Refused", cause: "declined" },
        ] as const;
        assert.deepStrictEqual(yield* gateway.notified(told), failed);
        assert.deepStrictEqual(yield* gateway.notified(told), failed);
        yield* charge;
        assert.strictEqual(different(yield* sentTo(charges, yield* received)), 2);
      }),
    );

    it.effect("that takes days can be paid at the end", () =>
      Effect.gen(function* () {
        const { gateway, received } = yield* play(adyen, settings, { [charges]: charged("Pending") });
        yield* gateway.charge(payable, token, "unscheduled");
        const [asked] = yield* sentTo(charges, yield* received);
        assert.strictEqual(asked?.said["recurringProcessingModel"], "UnscheduledCardOnFile");
        const merchantReference = asked?.reference ?? "";
        assert.deepStrictEqual(
          yield* gateway.notified(yield* notice({ eventCode: "AUTHORISATION", merchantReference })),
          [paid()],
        );
      }),
    );
  });

  describe("a notification", () => {
    it.effect("is believed with the signatures that Adyen makes", () =>
      Effect.gen(function* () {
        const { open } = yield* play(adyen, settings, {});
        const example = {
          live: "false",
          notificationItems: [
            {
              NotificationRequestItem: {
                additionalData: { hmacSignature: "coqCmt/IZ4E3CzPvMY8zTjQVL5hYJUiBRg8UU+iCWo0=" },
                amount: { value: 1130, currency: "EUR" },
                pspReference: "7914073381342284",
                eventCode: "AUTHORISATION",
                eventDate: "2019-05-06T17:15:34.121+02:00",
                merchantAccountCode: "TestMerchant",
                operations: ["CANCEL", "CAPTURE", "REFUND"],
                merchantReference: "TestPayment-1407325143704",
                paymentMethod: "visa",
                success: "true",
              },
            },
          ],
        };
        // The payment is another program's, so nothing comes of it.
        const standard = yield* open({ ...settings, merchantAccount: "TestMerchant" });
        assert.deepStrictEqual(yield* standard.notified(arriving(written(example))), []);
        const tokens = yield* open({ ...settings, merchantAccount: "YOUR_MERCHANT_ACCOUNT" });
        const body =
          '{"createdAt":"2024-01-14T18:10:49+01:00","environment":"test","type":"recurring.token.disabled",' +
          '"data":{"merchantAccount":"YOUR_MERCHANT_ACCOUNT","shopperReference":"YOUR_SHOPPER_REFERENCE",' +
          '"storedPaymentMethodId":"M5N7TQ4TG5PFWR50","type":"visa"},"eventId":"QBQQ9DLNRHHKGK38"}';
        // The signature beside this example in the documentation is that of another text. This one is from OpenSSL.
        const signature = { hmacsignature: "Qq3rWC8MOdd8c0gqVsTV5VBOZt7H+o+TnSivFQfx9m0=" };
        assert.deepStrictEqual(yield* tokens.notified(arriving(body, signature)), [
          { _tag: "Lapsed", token: Redacted.make("M5N7TQ4TG5PFWR50/YOUR_SHOPPER_REFERENCE") },
        ]);
        assert.strictEqual((yield* failureOf(tokens.notified(arriving(`${body} `, signature)))).reason, "Refused");
      }),
    );

    it.effect("is refused without a signature, with another one, or if it was changed", () =>
      Effect.gen(function* () {
        const { gateway, open } = yield* play(adyen, settings, {});
        const told = yield* notice({ eventCode: "AUTHORISATION" });
        assert.deepStrictEqual(yield* gateway.notified(told), [paid()]);
        const refused = (notification: Gateway.Notification) =>
          Effect.map(failureOf(gateway.notified(notification)), ({ reason }) => {
            assert.strictEqual(reason, "Refused");
          });
        yield* refused({ ...told, body: String.replace("12345", "1")(told.body) });
        yield* refused({ ...told, body: String.replace('"hmacSignature"', '"signature"')(told.body) });
        yield* refused(yield* notice({ eventCode: "AUTHORISATION" }, String.repeat(32)("00")));
        yield* refused({ ...(yield* tokenNotice("disabled")), headers: Headers.empty });
        // Without a key nobody can have signed anything.
        const unset = yield* open(Struct.omit(settings, ["hmacKey"]));
        assert.strictEqual((yield* failureOf(unset.notified(told))).reason, "Refused");
        assert.strictEqual((yield* failureOf(open({ ...settings, hmacKey: "no key" }))).reason, "Refused");
        assert.strictEqual((yield* failureOf(gateway.notified(arriving("{}")))).reason, "Unreachable");
      }),
    );

    it.effect("of another merchant account or another program tells nothing", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {});
        const nothing = Effect.fnUntraced(function* (told: Told) {
          assert.deepStrictEqual(yield* gateway.notified(yield* notice(told)), []);
        });
        yield* nothing({ eventCode: "AUTHORISATION", merchantAccountCode: "ExampleShop" });
        yield* nothing({ eventCode: "AUTHORISATION", merchantReference: "order 42" });
        yield* nothing({ eventCode: "AUTHORISATION", merchantReference: "order 42", success: "false" });
        yield* nothing({ eventCode: "REFUND", originalReference: "SHOP1", merchantReference: "order 42" });
        yield* nothing({ eventCode: "CHARGEBACK", originalReference: "SHOP1", merchantReference: "order 42" });
        yield* nothing({ eventCode: "REPORT_AVAILABLE" });
      }),
    );

    it.effect("of a payment says the same when it comes twice, and brings what was kept with it", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {
          [stored]: [list(visa, debit), list(visa, debit), json({ errorCode: "010", message: "Not allowed" }, 403)],
        });
        const told = yield* notice({ eventCode: "AUTHORISATION", merchantReference: `${invoiceId}/${customerId}` });
        const events = [
          paid(),
          { _tag: "Kept", customerId, kept: keptVisa },
          { _tag: "Kept", customerId, kept: keptDebit },
        ] as const;
        assert.deepStrictEqual(yield* gateway.notified(told), events);
        assert.deepStrictEqual(yield* gateway.notified(told), events);
        // A key that may not see what is kept does not hold up the payment.
        assert.deepStrictEqual(yield* gateway.notified(told), [paid()]);
      }),
    );

    it.effect("tells what became of a token", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {
          [stored]: [list(visa), list({ ...visa, expiryYear: "2033" }), list()],
        });
        const told = (type: string, shopper?: string) =>
          Effect.flatMap(tokenNotice(type, shopper), (notification) => gateway.notified(notification));
        assert.deepStrictEqual(yield* told("created"), [{ _tag: "Kept", customerId, kept: keptVisa }]);
        assert.deepStrictEqual(yield* told("updated"), [
          { _tag: "Renewed", kept: { ...keptVisa, expires: Gateway.Month.make("2033-03") } },
        ]);
        assert.deepStrictEqual(yield* told("alreadyExisting"), []);
        assert.deepStrictEqual(yield* told("created", "a shopper of the shop"), []);
        assert.deepStrictEqual(yield* told("disabled"), [{ _tag: "Lapsed", token }]);
      }),
    );
  });

  describe("a refund", () => {
    const key = `${invoiceId}:12345`;
    const received = json({ pspReference: "REF1", paymentPspReference: "PAY1", status: "received" }, 201);

    it.effect("of a part is asked for once, and told by Adyen", () =>
      Effect.gen(function* () {
        const { gateway, received: log } = yield* play(adyen, settings, { [refunds]: [lost, received] });
        const refund = gateway.refund("PAY1", money(10_00, "USD", 2), key);
        assert.strictEqual((yield* failureOf(refund)).reason, "Unreachable");
        assert.deepStrictEqual(yield* refund, []);
        assert.deepStrictEqual(yield* refund, []);
        const asked = yield* sentTo(refunds, yield* log);
        assert.strictEqual(different(asked), 1);
        assert.deepStrictEqual(asked[0]?.said, {
          merchantAccount: "ExampleHosting",
          amount: { currency: "USD", value: 1000 },
          reference: asked[0]?.key ?? "",
          applicationInfo: { externalPlatform: { name: "wsctl" } },
        });
        const told = {
          amount: { currency: "USD", value: 1000 },
          eventCode: "REFUND",
          merchantReference: asked[0]?.reference ?? "",
          originalReference: "PAY1",
          pspReference: "REF1",
        };
        assert.deepStrictEqual(yield* gateway.notified(yield* notice(told)), [
          { _tag: "Refunded", payment: "PAY1", reference: "REF1", amount: money(10_00, "USD", 2) },
        ]);
        // Another part of the same payment is another refund.
        yield* gateway.refund("PAY1", money(20_00, "USD", 2), `${invoiceId}:11345`);
        assert.strictEqual(different(yield* sentTo(refunds, yield* log)), 2);
      }),
    );

    it.effect("that fails later can be asked for again", () =>
      Effect.gen(function* () {
        const { gateway, received: log } = yield* play(adyen, settings, { [refunds]: received });
        const refund = gateway.refund("PAY1", money(123_45, "USD", 2), key);
        yield* refund;
        // Adyen's example of this has no reference of ours.
        const told = { merchantReference: "", originalReference: "PAY1", pspReference: "REF1" };
        const reason = "Account of the shopper is closed";
        const failed = [{ _tag: "RefundFailed", payment: "PAY1", reference: "REF1", reason }] as const;
        assert.deepStrictEqual(
          yield* gateway.notified(yield* notice({ ...told, eventCode: "REFUND_FAILED", reason })),
          failed,
        );
        yield* refund;
        const [, again] = yield* sentTo(refunds, yield* log);
        assert.deepStrictEqual(
          yield* gateway.notified(
            yield* notice({
              ...told,
              eventCode: "REFUND",
              merchantReference: again?.reference ?? "",
              reason,
              success: "false",
            }),
          ),
          failed,
        );
        yield* refund;
        assert.strictEqual(different(yield* sentTo(refunds, yield* log)), 3);
      }),
    );

    it.effect("that Adyen does not take is refused in its words", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {
          [refunds]: json({ status: 422, errorCode: "137", message: "Invalid amount specified" }, 422),
        });
        assert.deepStrictEqual(yield* failureOf(gateway.refund("PAY1", money(10_00, "USD", 2), key)), {
          reason: "Refused",
          detail: "Invalid amount specified (137)",
        });
        assert.strictEqual(
          (yield* failureOf(gateway.refund("../sessions", money(10_00, "USD", 2), key))).reason,
          "Refused",
        );
      }),
    );

    it.effect("from the Customer Area is told too", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {});
        const told = { eventCode: "CANCEL_OR_REFUND", merchantReference: "", originalReference: "PAY1" };
        const cancelled = yield* notice({ ...told, pspReference: "REF2" });
        assert.deepStrictEqual(yield* gateway.notified(cancelled), []);
        yield* gateway.notified(yield* notice({ eventCode: "AUTHORISATION" }));
        assert.deepStrictEqual(yield* gateway.notified(cancelled), [
          { _tag: "Refunded", payment: "PAY1", reference: "REF2", amount: money(123_45, "USD", 2) },
        ]);
      }),
    );
  });

  describe("a dispute", () => {
    it.effect("of a part goes from the first word of the bank to its end, in the order in which it happened", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {});
        const tell = (one: Told) => Effect.flatMap(notice({ ...dispute, ...one }), gateway.notified);
        const visaFraud = { chargebackReasonCode: "10.4", chargebackSchemeCode: "visa" };
        assert.deepStrictEqual(
          yield* tell({
            eventCode: "NOTIFICATION_OF_CHARGEBACK",
            additionalData: {
              ...visaFraud,
              defendable: "true",
              defensePeriodEndsAt: "2026-11-20T10:00:00+01:00",
              disputeStatus: "Undefended",
            },
          }),
          [
            disputed({
              cause: "unauthorized",
              dueBy: DateTime.makeUnsafe("2026-11-20T09:00:00Z"),
              state: "answer",
            }),
          ],
        );
        const reversed = {
          additionalData: { ...visaFraud, disputeStatus: "Pending" },
          eventCode: "CHARGEBACK_REVERSED",
          eventDate: "2026-11-05T10:00:00+01:00",
          originalReference: "",
        };
        assert.deepStrictEqual(yield* tell(reversed), [disputed({ cause: "unauthorized" })]);
        // What happened before that came late.
        assert.deepStrictEqual(
          yield* tell({
            additionalData: { disputeStatus: "Undefended" },
            eventCode: "CHARGEBACK",
            eventDate: "2026-11-04T10:00:00+01:00",
          }),
          [],
        );
        const end = { eventDate: "2026-12-05T10:00:00+01:00", originalReference: "" };
        assert.deepStrictEqual(yield* tell({ ...end, eventCode: "PREARBITRATION_WON" }), [disputed({ state: "won" })]);
        assert.deepStrictEqual(yield* tell({ ...end, eventCode: "SECOND_CHARGEBACK" }), [disputed({ state: "lost" })]);
      }),
    );

    it.effect("is told nothing of if its payment is not known", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {});
        const notification = yield* notice({ ...dispute, eventCode: "PREARBITRATION_LOST", originalReference: "" });
        assert.deepStrictEqual(yield* gateway.notified(notification), []);
      }),
    );

    it.effect("stands where its notification says", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {});
        const cases = [
          ["REQUEST_FOR_INFORMATION", { disputeStatus: "Unresponded" }, "answer"],
          ["REQUEST_FOR_INFORMATION", { disputeStatus: "Responded" }, "waits"],
          ["INFORMATION_SUPPLIED", {}, "waits"],
          ["NOTIFICATION_OF_CHARGEBACK", { disputeStatus: "Undefended", defendable: "false" }, "waits"],
          ["CHARGEBACK", { disputeStatus: "Undefended", defendable: "true" }, "answer"],
          ["CHARGEBACK", { disputeStatus: "Pending" }, "waits"],
          ["CHARGEBACK", { disputeStatus: "Accepted" }, "lost"],
          ["CHARGEBACK", {}, "lost"],
          ["CHARGEBACK_REVERSED", { disputeStatus: "Won" }, "won"],
          ["DISPUTE_DEFENSE_PERIOD_ENDED", {}, "lost"],
        ] as const;
        yield* Effect.forEach(cases, ([eventCode, additionalData, state]) =>
          Effect.gen(function* () {
            const events = yield* gateway.notified(yield* notice({ ...dispute, additionalData, eventCode }));
            assert.deepStrictEqual(events, [disputed({ state })], eventCode);
          }),
        );
      }),
    );

    it.effect("is what a payment becomes that could not be captured, until it is", () =>
      Effect.gen(function* () {
        const { gateway } = yield* play(adyen, settings, {});
        const capture = { ...dispute, amount: { currency: "USD", value: 12345 }, pspReference: "CAP1" };
        const whole = { amount: money(123_45, "USD", 2), reference: "PAY1" };
        const took = { ...capture, eventCode: "CAPTURE", reason: "" };
        assert.deepStrictEqual(yield* gateway.notified(yield* notice(took)), []);
        const failed = yield* notice({ ...capture, eventCode: "CAPTURE_FAILED", reason: "Capture Failed" });
        assert.deepStrictEqual(yield* gateway.notified(failed), [
          disputed({ ...whole, reason: "Capture Failed", state: "lost" }),
        ]);
        const again = yield* notice({
          ...took,
          eventDate: "2026-11-08T10:00:00+01:00",
          reason: "Transaction Recaptured",
        });
        assert.deepStrictEqual(yield* gateway.notified(again), [
          disputed({ ...whole, reason: "Transaction Recaptured", state: "won" }),
        ]);
      }),
    );

    it.effect("can be given up", () =>
      Effect.gen(function* () {
        const { calls, gateway } = yield* play(adyen, settings, {
          "POST /ca/services/DisputeService/v30/acceptDispute": [
            json({ disputeServiceResult: { success: true } }),
            json({ disputeServiceResult: { success: false, errorMessage: "Dispute was already accepted" } }),
          ],
        });
        assert.deepStrictEqual(yield* gateway.accept("DIS1"), []);
        assert.deepStrictEqual((yield* calls)[0]?.[1], {
          disputePspReference: "DIS1",
          merchantAccountCode: "ExampleHosting",
        });
        assert.deepStrictEqual(yield* failureOf(gateway.accept("DIS1")), {
          reason: "Refused",
          detail: "Dispute was already accepted",
        });
      }),
    );
  });
});
