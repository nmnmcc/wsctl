import { assert, layer } from "@effect/vitest";
import { Domain, type Gateway } from "@nmnmcc/wsctl/plugin";
import {
  computer,
  database,
  failureOf,
  holder,
  json,
  money,
  payable as bill,
  play,
  problemsOf,
  type Received,
  type Reply,
} from "@nmnmcc/wsctl/plugin/testing";
import { Array, Context, DateTime, Effect, Layer, Record, Redacted, type Schema, String } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Base64, Hex } from "effect/encoding";
import { Headers } from "effect/http";
import { TestClock } from "effect/testing";

import plugin from "../src/index.ts";
import { razorpay } from "../src/Razorpay.ts";

type Event = Gateway.Event;
type Fields = Readonly<Record<string, Schema.Json>>;

const settings = {
  keepMethods: true,
  international: false,
  businessName: "Aoi Hosting",
  keyId: "rzp_live_key",
  keySecret: "key-secret",
  webhookSecret: "webhook-secret",
};

const payable: Gateway.Payable = { ...bill, amount: money(1234_50, "INR", 2), keeps: false };
const { payableId } = payable;
const amount = payable.amount;

/** Noon in India on the second of March 2026. */
const noon = 1_772_433_000;
const atNoon = TestClock.setTime(noon * 1000);

const ours = { wsctl: payableId, invoice: "2026-0042" };
const keeping = { ...ours, keeps: "yes" };

const list = (...items: ReadonlyArray<Fields>) => json({ entity: "collection", count: items.length, items });

const orderWith = (more: Fields = {}): Fields => ({
  id: "order_A1",
  entity: "order",
  amount: 123_450,
  amount_paid: 0,
  amount_due: 123_450,
  currency: "INR",
  receipt: null,
  offer_id: null,
  status: "created",
  attempts: 0,
  notes: ours,
  created_at: noon,
  ...more,
});

const paymentWith = (status: string, more: Fields = {}): Fields => ({
  id: "pay_P1",
  entity: "payment",
  amount: 123_450,
  currency: "INR",
  status,
  order_id: "order_A1",
  invoice_id: null,
  international: false,
  method: "card",
  amount_refunded: 0,
  refund_status: null,
  captured: status === "captured",
  description: "Invoice 2026-0042",
  card_id: "card_C1",
  card: { id: "card_C1", entity: "card", last4: "1111", network: "Visa", type: "credit", issuer: "KARB" },
  bank: null,
  wallet: null,
  vpa: null,
  email: "ada@example.com",
  contact: "+919000000000",
  notes: [],
  fee: status === "captured" ? 2914 : null,
  tax: status === "captured" ? 444 : null,
  error_code: null,
  error_description: null,
  error_source: null,
  error_step: null,
  error_reason: null,
  created_at: noon,
  ...more,
});

const declined = (reason: string, description: string, more: Fields = {}) =>
  paymentWith("failed", {
    error_code: "BAD_REQUEST_ERROR",
    error_description: description,
    error_reason: reason,
    ...more,
  });

const problem = (description: string, reason = "input_validation_failed", status = 400): Reply =>
  json(
    {
      error: {
        code: status === 400 ? "BAD_REQUEST_ERROR" : "SERVER_ERROR",
        description,
        source: "business",
        step: "payment_initiation",
        reason,
        metadata: {},
      },
    },
    status,
  );
const unknown = problem("The id provided does not exist");

const refundWith = (status: string, more: Fields = {}): Fields => ({
  id: "rfnd_R1",
  entity: "refund",
  amount: 100_000,
  currency: "INR",
  payment_id: "pay_P1",
  notes: { wsctl: "refund-key" },
  receipt: null,
  status,
  speed_processed: "normal",
  created_at: noon,
  ...more,
});

const disputeWith = (status: string, more: Fields = {}): Fields => ({
  id: "disp_D1",
  entity: "dispute",
  payment_id: "pay_P1",
  amount: 50_000,
  currency: "INR",
  amount_deducted: 0,
  reason_code: "goods_or_services_not_received_or_partially_received",
  respond_by: noon + 86_400,
  status,
  phase: "chargeback",
  created_at: noon,
  ...more,
});

const tokenWith = (status: string, more: Fields = {}): Fields => ({
  id: "token_T1",
  entity: "token",
  token: "2aqzyte2",
  bank: null,
  wallet: null,
  method: "card",
  card: { entity: "card", last4: "1111", network: "Visa", type: "credit", expiry_month: "04", expiry_year: 2031 },
  recurring: true,
  recurring_details: { status, failure_reason: null },
  max_amount: 1_500_000,
  created_at: noon,
  expired_at: noon + 86_400,
  ...more,
});

const paid: Event = {
  _tag: "Paid",
  payableId,
  reference: "pay_P1",
  amount,
  fee: money(29_14, "INR", 2),
  kept: null,
  method: "Visa •••• 1111",
};
const pending: Event = { _tag: "Pending", payableId, reference: "pay_P1" };
const back = (reference = "rfnd_R1"): Event => ({
  _tag: "Refunded",
  payment: "pay_P1",
  reference,
  amount: money(1000_00, "INR", 2),
});
const questioned = (state: Gateway.DisputeState, more: Partial<Extract<Event, { _tag: "Disputed" }>> = {}): Event => ({
  _tag: "Disputed",
  payment: "pay_P1",
  reference: "disp_D1",
  amount: money(500_00, "INR", 2),
  reason: "goods_or_services_not_received_or_partially_received",
  cause: "not_received",
  state,
  dueBy: null,
  fee: null,
  takesBack: true,
  ...more,
});

const mandate = Redacted.make("cust_C1/token_T1/+919000000000");
const kept: Gateway.Kept = { token: mandate, label: "Visa •••• 1111", expires: "2031-04" };

/** What Razorpay signs with a secret, as it signs it. */
const sign = Effect.fnUntraced(function* (text: string, secret: string) {
  const crypto = yield* Layer.build(Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto)));
  const mac = Context.get(crypto, Mac.Mac);
  const encoder = new TextEncoder();
  const key = yield* Mac.key(Mac.hmacSha256, encoder.encode(secret));
  return Hex.encode(yield* mac.sign(key, encoder.encode(text)));
});

const comeBack = (signature: string) => ({
  razorpay_payment_id: "pay_P1",
  razorpay_order_id: "order_A1",
  razorpay_signature: signature,
});

/** A notification about something, signed. What it says of it is old, or a lie. */
const notification = Effect.fnUntraced(function* (event: string, about: Fields, secret = settings.webhookSecret) {
  const { body } = json({
    entity: "event",
    account_id: "acc_A1",
    event,
    contains: [],
    payload: Record.map(about, (entity) => ({ entity })),
    created_at: noon,
  });
  const text = body ?? "";
  return {
    url: new URL("https://my.example.com/api/gateways/razorpay/notifications"),
    body: text,
    headers: Headers.fromInput({ "X-Razorpay-Signature": yield* sign(text, secret) }),
  };
});

/** What was sent, without what it said. */
const commandsOf = Effect.map(Array.map(([command]: readonly [string, unknown]) => command));

/** By which receipts an order was looked for. */
const receiptsIn = (received: ReadonlyArray<Received>) =>
  Array.flatMap(received, ({ url }) => url.searchParams.getAll("receipt"));

const orderMade = {
  "GET /v1/orders": list(),
  "POST /v1/orders": json(orderWith()),
};
/** An order for which there is nothing yet, and a mandate that can be charged. */
const chargeable = {
  ...orderMade,
  "GET /v1/orders/order_A1/payments": list(),
  "GET /v1/customers/cust_C1/tokens/token_T1": json(tokenWith("confirmed")),
  "POST /v1/payments/create/recurring": json({ razorpay_payment_id: "pay_P1" }),
  "GET /v1/payments/pay_P1": json(paymentWith("created", { customer_id: "cust_C1", token_id: "token_T1" })),
};
const debited = { customer_id: "cust_C1", token_id: "token_T1" };

const evidence: Gateway.Evidence = {
  productDescription: "Web hosting for a year",
  customerName: "Ada",
  customerEmailAddress: "",
  billingAddress: "",
  serviceDate: "March 2026",
  accessActivityLog: "Signed in on 3 March",
  cancellationPolicyDisclosure: "At the end of a term",
  refundPolicyDisclosure: "Within 14 days",
  uncategorizedText: "",
};
const file = (kind: Gateway.EvidenceKind): Gateway.EvidenceFile => ({
  kind,
  name: `${kind}.pdf`,
  type: "application/pdf",
  content: new TextEncoder().encode("%PDF-1.7"),
});
const document = (id: string) => json({ id, entity: "document", purpose: "dispute_evidence" });

const settled = (id: string, status: string, at: number): Fields => ({
  id,
  entity: "settlement",
  amount: 97_100,
  currency: "INR",
  status,
  fees: 0,
  tax: 0,
  utr: status === "processed" ? `UTR${id}` : null,
  created_at: at,
});
const entry = (id: string, type: string, settlement: string): Fields => ({
  entity_id: id,
  type,
  settlement_id: settlement,
  notes: null,
});

layer(database())("Razorpay", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("has the browser post an order to the page of Razorpay", () =>
    Effect.gen(function* () {
      const { calls, gateway, received } = yield* play(razorpay, settings, orderMade);
      assert.deepStrictEqual(yield* gateway.checkout(payable, computer), {
        _tag: "Posted",
        url: new URL("https://api.razorpay.com/v1/checkout/embedded"),
        fields: {
          key_id: "rzp_live_key",
          order_id: "order_A1",
          amount: "123450",
          currency: "INR",
          name: "Aoi Hosting",
          description: "Invoice 2026-0042",
          "prefill[name]": "Ada",
          "prefill[email]": "ada@example.com",
          callback_url: "https://my.example.com/invoices/42/return",
          cancel_url: "https://my.example.com/invoices/42",
        },
      });
      const [[asked, { receipt: wanted = "" }] = ["", {}], [made, body] = []] = yield* calls;
      assert.deepStrictEqual([asked, made], ["GET /v1/orders", "POST /v1/orders"]);
      assert.match(receiptsIn(yield* received)[0] ?? "", /^[0-9a-f]{40}$/);
      assert.deepStrictEqual(body, {
        amount: 123_450,
        currency: "INR",
        receipt: wanted,
        unique_receipt: true,
        payment_capture: true,
        notes: ours,
      });
      const [first] = yield* received;
      assert.strictEqual(first?.headers["authorization"], `Basic ${Base64.encode("rzp_live_key:key-secret")}`);
    }),
  );

  it.effect("uses the order again that is there for the same turn and amount, and takes no money for it twice", () =>
    Effect.gen(function* () {
      const first = yield* play(razorpay, settings, orderMade);
      yield* first.gateway.checkout(payable, computer);
      const [receipt = ""] = receiptsIn(yield* first.received);

      const again = yield* play(razorpay, settings, {
        "GET /v1/orders": [
          list(
            orderWith({ id: "order_B1", receipt, notes: { wsctl: "something else" } }),
            orderWith({ receipt, status: "attempted" }),
          ),
          list(orderWith({ receipt, status: "paid" })),
        ],
      });
      yield* again.gateway.checkout(payable, computer);
      assert.deepStrictEqual(yield* failureOf(again.gateway.checkout(payable, computer)), {
        reason: "Refused",
        detail: "Razorpay has taken the money for this already.",
      });
      assert.deepStrictEqual(yield* commandsOf(again.calls), ["GET /v1/orders", "GET /v1/orders"]);

      const others = yield* play(razorpay, settings, orderMade);
      yield* others.gateway.checkout({ ...payable, turn: 1 }, computer);
      yield* others.gateway.checkout({ ...payable, amount: money(1000_00, "INR", 2) }, computer);
      assert.strictEqual(Array.dedupe([receipt, ...receiptsIn(yield* others.received)]).length, 3);
    }),
  );

  it.effect("writes the amounts of each currency as Razorpay counts them", () =>
    Effect.gen(function* () {
      const { calls, gateway, offered } = yield* play(
        razorpay,
        { ...settings, international: true },
        { "GET /v1/orders": list(), "POST /v1/orders": problem("Nothing is made here") },
      );
      for (const one of [money(500, "JPY", 0), money(12_340, "KWD", 3), money(99_90, "USD", 2)])
        yield* failureOf(gateway.checkout({ ...payable, amount: one }, computer));
      const sent = Array.flatMap(yield* calls, ([command, { amount: units, currency }]) =>
        command === "POST /v1/orders" ? [[units, currency]] : [],
      );
      assert.deepStrictEqual(sent, [
        [500, "JPY"],
        [12_340, "KWD"],
        [9990, "USD"],
      ]);
      for (const one of [money(12_341, "KWD", 3), money(5050, "JPY", 2)]) {
        const { reason } = yield* failureOf(gateway.checkout({ ...payable, amount: one }, computer));
        assert.strictEqual(reason, "Refused");
      }
      const taken: ReadonlyArray<string> = offered.currencies ?? [];
      assert.includeMembers([...taken], ["EUR", "INR", "JPY", "KWD"]);
      const { offered: domestic } = yield* play(razorpay, settings, {});
      const only: ReadonlyArray<string> | undefined = domestic.currencies;
      assert.deepStrictEqual(only, ["INR"]);
    }),
  );

  it.effect("asks for a mandate from a customer who wants to be charged for renewals", () =>
    Effect.gen(function* () {
      yield* atNoon;
      const { calls, gateway } = yield* play(razorpay, settings, {
        "POST /v1/customers": json({ id: "cust_C1", entity: "customer", notes: { wsctl: holder.id } }),
        "GET /v1/orders": list(),
        "POST /v1/orders": json(orderWith({ notes: keeping })),
      });
      const checkout = yield* gateway.checkout({ ...payable, keeps: true }, computer);
      assert.ownInclude(checkout._tag === "Posted" ? checkout.fields : {}, { customer_id: "cust_C1", recurring: "1" });
      const [customer, , order] = yield* calls;
      assert.deepStrictEqual(customer, [
        "POST /v1/customers",
        { name: "Ada", email: "ada@example.com", fail_existing: "0", notes: { wsctl: holder.id } },
      ]);
      assert.deepInclude(order?.[1], {
        customer_id: "cust_C1",
        // Ten years later.
        token: { max_amount: 1_500_000, expire_at: 2_088_052_200, frequency: "as_presented" },
        notes: keeping,
      });
    }),
  );

  it.effect("asks for none where no mandate can be used, or where somebody else pays", () =>
    Effect.gen(function* () {
      const none = Effect.fnUntraced(function* (one: Gateway.Payable, chosen = settings, customer: Fields = {}) {
        const { calls, gateway } = yield* play(razorpay, chosen, {
          ...orderMade,
          "POST /v1/customers": json({ id: "cust_C1", ...customer }),
        });
        const checkout = yield* gateway.checkout({ ...one, keeps: true }, computer);
        assert.notProperty(checkout._tag === "Posted" ? checkout.fields : {}, "recurring");
        const order = Array.findFirst(yield* calls, ([command]) => command === "POST /v1/orders");
        assert.notProperty(order._tag === "Some" ? order.value[1] : {}, "token");
      });
      yield* none({ ...payable, amount: money(15_000_01, "INR", 2) });
      yield* none({ ...payable, amount: money(10_00, "USD", 2) });
      yield* none({ ...payable, holder: null });
      yield* none(payable, { ...settings, keepMethods: false });
      // Razorpay had a customer with the same address, who is somebody else.
      yield* none(payable, settings, { notes: [] });
      yield* none(payable, settings, { notes: { wsctl: "019b3a5e-0000-7000-8000-0000000000ff" } });
    }),
  );

  it.effect("takes the payment with which the customer comes back, if Razorpay signed it", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": [json(paymentWith("authorized")), json(paymentWith("captured"))],
        "GET /v1/orders/order_A1": json(orderWith({ status: "attempted" })),
        "POST /v1/payments/pay_P1/capture": problem("This payment has already been captured"),
      });
      const signature = yield* sign("order_A1|pay_P1", settings.keySecret);
      assert.deepStrictEqual(yield* gateway.returned(payable, comeBack(signature)), [paid]);
      assert.deepStrictEqual(yield* calls, [
        ["GET /v1/payments/pay_P1", { "expand[]": "card" }],
        ["GET /v1/orders/order_A1", {}],
        ["POST /v1/payments/pay_P1/capture", { amount: 123_450, currency: "INR" }],
        ["GET /v1/payments/pay_P1", { "expand[]": "card" }],
      ]);
    }),
  );

  it.effect("believes nothing that comes back with a wrong signature, or that is for something else", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": json(paymentWith("captured")),
        "GET /v1/orders/order_A1": json(orderWith({ notes: { wsctl: holder.id } })),
      });
      const forged = yield* sign("order_A1|pay_P1", "another-secret");
      const unsigned = { reason: "Refused", detail: "Razorpay did not sign this." } as const;
      assert.deepStrictEqual(yield* failureOf(gateway.returned(payable, comeBack(forged))), unsigned);
      assert.deepStrictEqual(yield* failureOf(gateway.returned(payable, { razorpay_payment_id: "pay_P1" })), unsigned);
      assert.deepStrictEqual(yield* calls, []);

      const elsewhere = { reason: "Refused", detail: "The payment is for something else." } as const;
      const right = yield* sign("order_A1|pay_P1", settings.keySecret);
      assert.deepStrictEqual(yield* failureOf(gateway.returned(payable, comeBack(right))), elsewhere);
      const metadata = { "error[metadata]": '{"payment_id":"pay_P1","order_id":"order_A1"}' };
      assert.deepStrictEqual(yield* failureOf(gateway.returned(payable, metadata)), elsewhere);
    }),
  );

  it.effect("tells why a payment did not go through, as Razorpay knows it", () =>
    Effect.gen(function* () {
      const said = Effect.fnUntraced(function* (payment: Fields, order = orderWith({ status: "attempted" })) {
        const { gateway } = yield* play(razorpay, settings, {
          "GET /v1/payments/pay_P1": json(payment),
          "GET /v1/orders/order_A1": json(order),
          "POST /v1/payments/pay_P1/capture": problem("Not now", "server_error", 500),
        });
        return yield* gateway.returned(payable, { "error[metadata]": '{"payment_id":"pay_P1"}' });
      });
      const failed = { _tag: "Failed", payableId, reference: "pay_P1" } as const;
      assert.deepStrictEqual(yield* said(declined("insufficient_funds", "Not enough money.")), [
        { ...failed, reason: "Not enough money.", cause: "funds" },
      ]);
      assert.deepStrictEqual(yield* said(declined("card_declined", "The card was declined.")), [
        { ...failed, reason: "The card was declined.", cause: "declined" },
      ]);
      assert.deepStrictEqual(yield* said(declined("incorrect_otp", "The code was wrong.")), [
        { ...failed, reason: "The code was wrong.", cause: "unconfirmed" },
      ]);
      assert.deepStrictEqual(yield* said(declined("something_new", "Who knows.")), [
        { ...failed, reason: "Who knows.", cause: undefined },
      ]);
      assert.deepStrictEqual(yield* said(paymentWith("authorized")), [pending]);
      assert.deepStrictEqual(yield* said(paymentWith("created")), []);
      assert.deepStrictEqual(yield* said(paymentWith("something_new")), []);
      // It was never taken, so nothing of it is in the books.
      assert.deepStrictEqual(yield* said(paymentWith("refunded")), [
        { ...failed, reason: "Razorpay gave it back untaken." },
      ]);
      // The order was paid with another payment.
      assert.deepStrictEqual(yield* said(paymentWith("refunded"), orderWith({ status: "paid" })), []);

      const { calls, gateway } = yield* play(razorpay, settings, {});
      assert.deepStrictEqual(yield* gateway.returned(payable, {}), []);
      assert.deepStrictEqual(yield* calls, []);
    }),
  );

  it.effect("keeps the mandate that came with a payment, and only that", () =>
    Effect.gen(function* () {
      const keptOf = Effect.fnUntraced(function* (token: Reply, order: Fields, more: Fields = {}) {
        const { gateway } = yield* play(razorpay, settings, {
          "GET /v1/payments/pay_P1": json(paymentWith("captured", { ...debited, ...more })),
          "GET /v1/orders/order_A1": json(order),
          "GET /v1/customers/cust_C1/tokens/token_T1": token,
        });
        const [event] = yield* gateway.returned(payable, comeBack(yield* sign("order_A1|pay_P1", settings.keySecret)));
        return event?._tag === "Paid" ? event.kept : undefined;
      });
      const mandated = orderWith({ status: "paid", notes: keeping });
      assert.deepStrictEqual(yield* keptOf(json(tokenWith("confirmed")), mandated), kept);
      const upi = { method: "upi", card: null, vpa: { username: "ada", handle: "upi", name: null } };
      assert.deepStrictEqual(yield* keptOf(json(tokenWith("confirmed", upi)), mandated), {
        token: mandate,
        label: "UPI ada@upi",
        expires: null,
      });
      assert.isNull(yield* keptOf(json(tokenWith("rejected")), mandated));
      assert.isNull(yield* keptOf(unknown, mandated));
      assert.isNull(yield* keptOf(json(tokenWith("confirmed")), mandated, { contact: null }));
      // Nobody has agreed to it with this payment.
      assert.isNull(yield* keptOf(json(tokenWith("confirmed")), orderWith()));
    }),
  );

  it.effect("debits a mandate, and waits until it is known what became of it", () =>
    Effect.gen(function* () {
      const { calls, gateway, offered } = yield* play(razorpay, settings, chargeable);
      assert.deepStrictEqual(yield* gateway.charge(payable, mandate, "renewal"), [pending]);
      const debit = Array.findFirst(yield* calls, ([command]) => command === "POST /v1/payments/create/recurring");
      assert.deepStrictEqual(debit._tag === "Some" ? debit.value[1] : undefined, {
        email: "ada@example.com",
        contact: "+919000000000",
        amount: 123_450,
        currency: "INR",
        order_id: "order_A1",
        customer_id: "cust_C1",
        token: "token_T1",
        recurring: true,
        description: "Invoice 2026-0042",
      });
      assert.isTrue(offered.chargesAbsentOnly);

      // Days later, Razorpay tells of the end.
      const later = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": [
          json(paymentWith("captured", debited)),
          json(declined("insufficient_funds", "Not enough money.", debited)),
        ],
        "GET /v1/orders/order_A1": [json(orderWith({ status: "paid" })), json(orderWith({ status: "attempted" }))],
      });
      const tell = (event: string) =>
        Effect.flatMap(notification(event, { payment: paymentWith("created") }), later.gateway.notified);
      assert.deepStrictEqual(yield* tell("payment.captured"), [paid]);
      assert.deepStrictEqual(yield* tell("payment.failed"), [
        { _tag: "Failed", payableId, reference: "pay_P1", reason: "Not enough money.", cause: "funds" },
      ]);
    }),
  );

  it.effect("finds a debit again whose answer was lost, and never makes it twice", () =>
    Effect.gen(function* () {
      const found = Effect.fnUntraced(function* (...payments: ReadonlyArray<Fields>) {
        const { calls, gateway } = yield* play(razorpay, settings, {
          ...chargeable,
          "GET /v1/orders/order_A1/payments": list(...payments),
          "GET /v1/payments/pay_P1": json(payments[payments.length - 1] ?? {}),
        });
        const events = yield* Effect.result(gateway.charge(payable, mandate, "renewal"));
        assert.notInclude(yield* commandsOf(calls), "POST /v1/payments/create/recurring");
        return events._tag === "Success" ? events.success : events.failure.reason;
      });
      yield* atNoon;
      assert.deepStrictEqual(yield* found(paymentWith("created", debited)), [pending]);
      assert.deepStrictEqual(yield* found(paymentWith("captured", debited)), [paid]);
      // The customer was faster, on the page of Razorpay.
      assert.deepStrictEqual(yield* found(declined("payment_failed", "No.", debited), paymentWith("captured")), [paid]);
      assert.deepStrictEqual(yield* found(declined("payment_failed", "No.", debited)), [
        { _tag: "Failed", payableId, reference: "pay_P1", reason: "No.", cause: "declined" },
      ]);
      assert.strictEqual(yield* found(paymentWith("something_new", debited)), "Unreachable");
    }),
  );

  it.effect("loses an answer and repeats the charge, which takes the money once", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {
        ...chargeable,
        "GET /v1/orders": [list(), list(orderWith())],
        "GET /v1/orders/order_A1/payments": [list(), list(paymentWith("created", debited))],
        "POST /v1/payments/create/recurring": { status: 504, body: "<html>Gateway timeout</html>" },
      });
      const { reason } = yield* failureOf(gateway.charge(payable, mandate, "renewal"));
      assert.strictEqual(reason, "Unreachable");
      assert.deepStrictEqual(yield* gateway.charge(payable, mandate, "renewal"), [pending]);
      const debits = Array.filter(
        yield* commandsOf(calls),
        (command) => command === "POST /v1/payments/create/recurring",
      );
      assert.strictEqual(debits.length, 1);
    }),
  );

  it.effect("tries a debit again for the same order once Razorpay lets it", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime((noon + 37 * 3600) * 1000);
      const { gateway } = yield* play(razorpay, settings, {
        ...chargeable,
        "GET /v1/orders/order_A1/payments": list(
          declined("insufficient_funds", "Not enough money.", { ...debited, id: "pay_P0" }),
          // Somebody has the page of Razorpay open.
          paymentWith("created", { id: "pay_P9" }),
        ),
      });
      assert.deepStrictEqual(yield* gateway.charge(payable, mandate, "renewal"), [pending]);
    }),
  );

  it.effect("says why a mandate cannot be debited", () =>
    Effect.gen(function* () {
      const why = Effect.fnUntraced(function* (
        answers: Readonly<Record<string, Reply>>,
        one: Gateway.Payable = payable,
        started: Gateway.Started = "renewal",
        token = mandate,
      ) {
        const { calls, gateway } = yield* play(razorpay, settings, { ...chargeable, ...answers });
        const { cause, reason } = yield* Effect.flip(gateway.charge(one, token, started));
        return [reason, cause, Array.contains(yield* commandsOf(calls), "POST /v1/payments/create/recurring")];
      });
      const token = "GET /v1/customers/cust_C1/tokens/token_T1";
      for (const status of ["cancelled", "cancellation_initiated", "paused", "rejected"])
        assert.deepStrictEqual(yield* why({ [token]: json(tokenWith(status)) }), ["Refused", "closed", false]);
      assert.deepStrictEqual(yield* why({ [token]: unknown }), ["Refused", "closed", false]);
      for (const status of ["initiated", "something_new"])
        assert.deepStrictEqual(yield* why({ [token]: json(tokenWith(status)) }), ["Refused", undefined, false]);
      assert.deepStrictEqual(yield* why({ [token]: json(tokenWith("confirmed", { max_amount: 100_000 })) }), [
        "Refused",
        "disallowed",
        false,
      ]);
      // The bank would have the customer confirm it.
      const large = { ...payable, amount: money(15_000_01, "INR", 2) };
      assert.deepStrictEqual(yield* why({}, large), ["Refused", "unconfirmed", false]);
      const dollars = { ...payable, amount: money(10_00, "USD", 2) };
      assert.deepStrictEqual(yield* why({}, dollars), ["Refused", "disallowed", false]);
      assert.deepStrictEqual(yield* why({}, payable, "customer"), ["Refused", undefined, false]);
      assert.deepStrictEqual(yield* why({}, payable, "renewal", Redacted.make("cust_C1/../orders/+919000000000")), [
        "Refused",
        undefined,
        false,
      ]);
      const debit = "POST /v1/payments/create/recurring";
      assert.deepStrictEqual(yield* why({ [debit]: problem("The card has expired.", "card_expired") }), [
        "Refused",
        "expired",
        true,
      ]);
      assert.deepStrictEqual(yield* why({ [debit]: problem("Too many requests", "", 429) }), [
        "Unreachable",
        undefined,
        true,
      ]);
    }),
  );

  it.effect("debits a mandate of UPI by its name", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {
        ...chargeable,
        "GET /v1/customers/cust_C1/tokens/token_T1": json(tokenWith("confirmed", { method: "upi", card: null })),
      });
      yield* gateway.charge(payable, mandate, "unscheduled");
      const debit = Array.findFirst(yield* calls, ([command]) => command === "POST /v1/payments/create/recurring");
      assert.strictEqual(debit._tag === "Some" ? debit.value[1]["method"] : undefined, "upi");
    }),
  );

  it.effect("takes over the mandates that another program has had its customers give", () =>
    Effect.gen(function* () {
      const customer = { id: "cust_C1", contact: "+919000000000", notes: [] };
      const adopted = Effect.fnUntraced(function* (
        who: Fields,
        tokens: Reply,
        ...names: readonly [string, ...string[]]
      ) {
        const { gateway } = yield* play(razorpay, settings, {
          "GET /v1/customers/cust_C1": json(who),
          "GET /v1/customers/cust_C1/tokens": tokens,
          "GET /v1/customers/cust_C1/tokens/token_T1": tokens,
        });
        return yield* gateway.adopt(holder, Redacted.make(names));
      });
      const all = list(
        tokenWith("confirmed", { id: "token_T0", created_at: noon - 1 }),
        tokenWith("confirmed"),
        tokenWith("cancelled", { id: "token_T2", created_at: noon + 1 }),
      );
      assert.deepStrictEqual(yield* adopted(customer, all, "cust_C1"), kept);
      const one = json(tokenWith("confirmed"));
      assert.deepStrictEqual(yield* adopted(customer, one, "token_T1", "cust_C1"), kept);

      const none = yield* failureOf(adopted(customer, json(tokenWith("cancelled")), "cust_C1", "token_T1"));
      assert.strictEqual(none.detail, "There is no mandate that can still be charged.");
      const silent = yield* failureOf(adopted({ ...customer, contact: null }, one, "cust_C1", "token_T1"));
      assert.include(silent.detail, "no telephone number");
      const stranger = { ...customer, notes: { wsctl: "019b3a5e-0000-7000-8000-0000000000ff" } };
      const theirs = yield* failureOf(adopted(stranger, all, "cust_C1"));
      assert.strictEqual(theirs.detail, "It belongs to another customer.");
      assert.strictEqual((yield* failureOf(adopted(customer, all, "token_T1"))).reason, "Refused");
    }),
  );

  it.effect("ends a mandate at the bank when it is forgotten", () =>
    Effect.gen(function* () {
      const path = "/v1/customers/cust_C1/tokens/token_T1";
      const forgotten = Effect.fnUntraced(function* (token: Reply) {
        const { calls, gateway } = yield* play(razorpay, settings, {
          [`GET ${path}`]: token,
          [`DELETE ${path}`]: json({ deleted: true }),
          [`PUT ${path}/cancel`]: json({ status: "cancellation_initiated" }),
        });
        yield* gateway.forget(mandate);
        return Array.drop(yield* commandsOf(calls), 1);
      });
      assert.deepStrictEqual(yield* forgotten(json(tokenWith("confirmed"))), [`DELETE ${path}`]);
      assert.deepStrictEqual(yield* forgotten(json(tokenWith("paused", { method: "upi" }))), [`PUT ${path}/cancel`]);
      assert.deepStrictEqual(yield* forgotten(json(tokenWith("cancelled", { method: "upi" }))), []);
      assert.deepStrictEqual(yield* forgotten(unknown), []);
    }),
  );

  it.effect("turns away notifications without the right signature", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {});
      const forged = yield* notification("payment.captured", { payment: paymentWith("captured") }, "another-secret");
      const right = yield* notification("payment.captured", { payment: paymentWith("captured") });
      const unsigned = { reason: "Refused", detail: "The notification is not signed by Razorpay." } as const;
      assert.deepStrictEqual(yield* failureOf(gateway.notified(forged)), unsigned);
      assert.deepStrictEqual(yield* failureOf(gateway.notified({ ...right, headers: Headers.empty })), unsigned);
      // One that was signed, and changed since.
      assert.deepStrictEqual(yield* failureOf(gateway.notified({ ...right, body: `${right.body} ` })), unsigned);
      assert.deepStrictEqual(yield* calls, []);
    }),
  );

  it.effect("tells what Razorpay says now, however old the notification is and however often it comes", () =>
    Effect.gen(function* () {
      const { gateway } = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": json(paymentWith("captured")),
        "GET /v1/orders/order_A1": json(orderWith({ status: "paid" })),
      });
      const old = yield* notification("payment.failed", { payment: declined("payment_failed", "No.") });
      assert.deepStrictEqual(yield* gateway.notified(old), [paid]);
      assert.deepStrictEqual(yield* gateway.notified(old), [paid]);
    }),
  );

  it.effect("tells nothing of what belongs to another account or another program, or of other things", () =>
    Effect.gen(function* () {
      const told = Effect.fnUntraced(function* (payment: Reply, order: Reply, about: Fields) {
        const { gateway } = yield* play(razorpay, settings, {
          "GET /v1/payments/pay_P1": payment,
          "GET /v1/orders/order_A1": order,
        });
        return yield* Effect.flatMap(notification("payment.captured", about), gateway.notified);
      });
      const captured = { payment: paymentWith("captured") };
      assert.deepStrictEqual(yield* told(unknown, json(orderWith()), captured), []);
      assert.deepStrictEqual(yield* told(json(paymentWith("captured")), json(orderWith({ notes: [] })), captured), []);
      const alone = json(paymentWith("captured", { order_id: null }));
      assert.deepStrictEqual(yield* told(alone, json(orderWith()), captured), []);
      assert.deepStrictEqual(yield* told(unknown, unknown, { settlement: { id: "setl_S1" } }), []);
    }),
  );

  it.effect("counts what is paid in another currency as it was paid, and the fee in rupees", () =>
    Effect.gen(function* () {
      const foreign = { currency: "JPY", amount: 500, base_amount: 30_000, base_currency: "INR", fee: 900 };
      const { gateway } = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": json(paymentWith("captured", foreign)),
        "GET /v1/orders/order_A1": json(orderWith({ status: "paid", amount: 500, currency: "JPY" })),
      });
      const told = yield* Effect.flatMap(
        notification("payment.captured", { payment: paymentWith("captured") }),
        gateway.notified,
      );
      assert.deepStrictEqual(told, [{ ...paid, amount: money(500, "JPY", 0), fee: money(9_00, "INR", 2) }]);
    }),
  );

  it.effect("pays back a part once for a key, also when the answer was lost", () =>
    Effect.gen(function* () {
      const { calls, gateway, received } = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": json(paymentWith("captured")),
        "GET /v1/payments/pay_P1/refunds": [
          list(refundWith("processed", { id: "rfnd_R0", notes: { wsctl: "another-key" } })),
          list(refundWith("processed")),
        ],
        "POST /v1/payments/pay_P1/refund": { status: 504, body: "" },
      });
      const part = money(1000_00, "INR", 2);
      assert.strictEqual((yield* failureOf(gateway.refund("pay_P1", part, "refund-key"))).reason, "Unreachable");
      assert.deepStrictEqual(yield* gateway.refund("pay_P1", part, "refund-key"), [back()]);
      const made = Array.filter(yield* calls, ([command]) => String.startsWith("POST ")(command));
      assert.deepStrictEqual(made, [
        ["POST /v1/payments/pay_P1/refund", { amount: 100_000, speed: "normal", notes: { wsctl: "refund-key" } }],
      ]);
      const sent = Array.findFirst(yield* received, ({ method }) => method === "POST");
      assert.match(`${sent._tag === "Some" ? sent.value.headers["x-refund-idempotency"] : ""}`, /^[0-9a-f]{40}$/);
    }),
  );

  it.effect("books a refund once it is done, and tells when one fails later", () =>
    Effect.gen(function* () {
      const part = money(1000_00, "INR", 2);
      const { gateway } = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": json(paymentWith("captured")),
        "GET /v1/orders/order_A1": json(orderWith({ status: "paid" })),
        "GET /v1/payments/pay_P1/refunds": [
          list(),
          list(refundWith("processed")),
          list(refundWith("failed")),
          list(refundWith("failed")),
          list(),
        ],
        "POST /v1/payments/pay_P1/refund": [
          json(refundWith("pending")),
          json(refundWith("processed", { id: "rfnd_R2" })),
          problem("The amount is invalid", "input_validation_failed"),
        ],
      });
      assert.deepStrictEqual(yield* gateway.refund("pay_P1", part, "refund-key"), []);
      const tell = (event: string) =>
        Effect.flatMap(notification(event, { refund: refundWith("pending") }), gateway.notified);
      assert.deepStrictEqual(yield* tell("refund.processed"), [paid, back()]);
      const failed = { _tag: "RefundFailed", payment: "pay_P1", reference: "rfnd_R1", reason: "failed" } as const;
      assert.deepStrictEqual(yield* tell("refund.failed"), [paid, failed]);
      // One that failed does not stand in the way of the next.
      assert.deepStrictEqual(yield* gateway.refund("pay_P1", part, "refund-key"), [back("rfnd_R2")]);
      const refused = yield* failureOf(gateway.refund("pay_P1", part, "refund-key"));
      assert.deepStrictEqual(refused, { reason: "Refused", detail: "The amount is invalid" });
      const dollars = yield* failureOf(gateway.refund("pay_P1", money(10_00, "USD", 2), "refund-key"));
      assert.deepStrictEqual(dollars, { reason: "Refused", detail: "The payment was made in INR." });
    }),
  );

  it.effect("tells how a dispute of a part of a payment stands", () =>
    Effect.gen(function* () {
      const stages = [
        disputeWith("open"),
        disputeWith("under_review", {
          fee: { phase: "arbitration", amount: 300_000, currency: "INR", reversed: false },
        }),
        disputeWith("won", { fee: { phase: "arbitration", amount: 300_000, currency: "INR", reversed: true } }),
        disputeWith("lost", { reason_code: "1084", reason_description: "Duplicate Processing" }),
        disputeWith("closed", { phase: "fraud", reason_code: "1" }),
        disputeWith("something_new"),
      ] as const;
      const { gateway } = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": json(paymentWith("captured")),
        "GET /v1/orders/order_A1": json(orderWith({ status: "paid" })),
        "GET /v1/disputes/disp_D1": Array.map(stages, (stage) => json(stage)),
      });
      const told = yield* Effect.forEach(stages, () =>
        Effect.flatMap(
          notification("payment.dispute.created", { payment: paymentWith("captured"), dispute: disputeWith("open") }),
          gateway.notified,
        ),
      );
      const due = questioned("answer", { dueBy: DateTime.makeUnsafe((noon + 86_400) * 1000) });
      assert.deepStrictEqual(Array.map(told, Array.drop(1)), [
        [due],
        [questioned("waits", { fee: money(3000_00, "INR", 2) })],
        [questioned("won")],
        [questioned("lost", { reason: "Duplicate Processing", cause: "duplicate" })],
        [questioned("won", { reason: "1", cause: "unauthorized" })],
        [],
      ]);
    }),
  );

  it.effect("sends the bank what speaks for the operator", () =>
    Effect.gen(function* () {
      const { calls, gateway, received } = yield* play(razorpay, settings, {
        "GET /v1/disputes/disp_D1": [
          json(disputeWith("open")),
          json(disputeWith("open")),
          json(disputeWith("under_review")),
        ],
        "POST /v1/documents": [document("doc_1"), document("doc_2")],
        "PATCH /v1/disputes/disp_D1/contest": [json(disputeWith("open")), json(disputeWith("under_review"))],
      });
      const [draft] = yield* gateway.answer("disp_D1", evidence, false, []);
      assert.strictEqual(draft?._tag === "Disputed" ? draft.state : undefined, "answer");
      const files = [file("receipt"), file("other")];
      assert.deepStrictEqual(yield* gateway.answer("disp_D1", evidence, true, files), [questioned("waits")]);
      // Once it is there, it is not sent again.
      assert.deepStrictEqual(yield* gateway.answer("disp_D1", evidence, true, files), [questioned("waits")]);

      const summary =
        "Sold: Web hosting for a year\nService date: March 2026\nCustomer: Ada\nUse: Signed in on 3 March\n" +
        "Cancellation: At the end of a term\nRefunds: Within 14 days";
      const contested = Array.filter(yield* calls, ([command]) => String.startsWith("PATCH ")(command));
      assert.deepStrictEqual(
        Array.map(contested, ([, body]) => body),
        [
          { summary, action: "draft" },
          {
            summary,
            billing_proof: ["doc_1"],
            others: [{ type: "other", document_ids: ["doc_2"] }],
            action: "submit",
          },
        ],
      );
      const upload = Array.findFirst(yield* received, ({ method }) => method === "POST");
      const form = upload._tag === "Some" ? upload.value.body : "";
      assert.include(form, 'name="purpose"\r\n\r\ndispute_evidence');
      assert.include(form, 'filename="receipt.pdf"\r\nContent-Type: application/pdf');
    }),
  );

  it.effect("says what Razorpay does not take for a dispute, before anything is sent", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {
        "GET /v1/disputes/disp_D1": json(disputeWith("open")),
      });
      const alone = yield* failureOf(gateway.answer("disp_D1", evidence, true, []));
      assert.include(alone.detail, "one file at least");
      const long = { ...evidence, accessActivityLog: String.repeat(1000)("x") };
      const much = yield* failureOf(gateway.answer("disp_D1", long, false, []));
      assert.include(much.detail, "1,000 characters");
      assert.deepStrictEqual(Array.dedupe(yield* commandsOf(calls)), ["GET /v1/disputes/disp_D1"]);
    }),
  );

  it.effect("gives a dispute up once", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {
        "GET /v1/disputes/disp_D1": [json(disputeWith("open")), json(disputeWith("lost"))],
        "POST /v1/disputes/disp_D1/accept": json(disputeWith("lost")),
      });
      assert.deepStrictEqual(yield* gateway.accept("disp_D1"), [questioned("lost")]);
      assert.deepStrictEqual(yield* gateway.accept("disp_D1"), [questioned("lost")]);
      const accepted = Array.filter(yield* commandsOf(calls), String.startsWith("POST "));
      assert.deepStrictEqual(accepted, ["POST /v1/disputes/disp_D1/accept"]);
    }),
  );

  it.effect("tells all of a payment by its name or that of its order, and changes nothing", () =>
    Effect.gen(function* () {
      const { calls, gateway } = yield* play(razorpay, settings, {
        "GET /v1/orders/order_A1/payments": list(
          declined("payment_failed", "No.", { id: "pay_P0" }),
          paymentWith("captured"),
        ),
        "GET /v1/payments/pay_P1": json(paymentWith("captured", { amount_refunded: 100_000 })),
        "GET /v1/orders/order_A1": json(orderWith({ status: "paid" })),
        "GET /v1/payments/pay_P1/refunds": list(refundWith("processed")),
        "GET /v1/disputes": list(disputeWith("lost"), disputeWith("lost", { id: "disp_D2", payment_id: "pay_P7" })),
      });
      const known = { name: "pay_P1", amount, isOurs: true, events: [paid, back(), questioned("lost")] };
      assert.deepStrictEqual(yield* gateway.lookUp("pay_P1"), known);
      assert.deepStrictEqual(yield* gateway.lookUp("order_A1"), known);
      assert.isTrue(Array.every(yield* commandsOf(calls), String.startsWith("GET ")));

      const other = yield* play(razorpay, settings, {
        "GET /v1/payments/pay_P1": json(paymentWith("captured")),
        "GET /v1/orders/order_A1": json(orderWith({ notes: [] })),
        "GET /v1/payments/pay_P2": unknown,
        "GET /v1/orders/order_A1/payments": list(),
      });
      assert.deepStrictEqual(yield* other.gateway.lookUp("pay_P1"), { ...known, isOurs: false, events: [] });
      const none = yield* failureOf(other.gateway.lookUp("pay_P2"));
      assert.deepStrictEqual(none, { reason: "Refused", detail: "The id provided does not exist" });
      assert.strictEqual((yield* failureOf(other.gateway.lookUp("order_A1"))).reason, "Refused");
      assert.strictEqual((yield* failureOf(other.gateway.lookUp("../orders"))).reason, "Refused");
    }),
  );

  it.effect("lists what has gone to the bank, by the days of India", () =>
    Effect.gen(function* () {
      // The last half hour of February in London, and March in India already.
      const late = 1_772_321_400;
      const { calls, gateway } = yield* play(razorpay, settings, {
        "GET /v1/settlements": list(
          settled("setl_S1", "processed", late),
          settled("setl_S2", "failed", noon),
          settled("setl_S3", "created", noon),
          settled("setl_S4", "processed", noon),
        ),
        "GET /v1/settlements/recon/combined": list(
          entry("pay_P1", "payment", "setl_S1"),
          entry("rfnd_R1", "refund", "setl_S1"),
          entry("pay_P2", "payment", "setl_S4"),
          entry("pay_P3", "payment", "setl_S1"),
        ),
      });
      const sent = yield* gateway.settlements(Domain.CalendarDate.make("2026-03-01"));
      assert.deepStrictEqual(
        Array.map(sent, ({ amount: sum, day, payments, reference, statement }) => [
          reference,
          day,
          sum,
          statement,
          payments,
        ]),
        [
          ["setl_S1", "2026-03-01", money(971_00, "INR", 2), "UTRsetl_S1", ["pay_P1", "pay_P3"]],
          ["setl_S4", "2026-03-02", money(971_00, "INR", 2), "UTRsetl_S4", ["pay_P2"]],
        ],
      );
      assert.deepStrictEqual(yield* calls, [
        ["GET /v1/settlements", { from: "1772303400", count: "100", skip: "0" }],
        ["GET /v1/settlements/recon/combined", { year: "2026", month: "3", count: "1000", skip: "0" }],
      ]);
    }),
  );

  it.effect("tells a wrong key, an outage and an answer of something else apart", () =>
    Effect.gen(function* () {
      const tried = Effect.fnUntraced(function* (reply: Reply) {
        const { gateway } = yield* play(razorpay, settings, { "GET /v1/payments": reply });
        return yield* failureOf(gateway.trial);
      });
      const wrong = yield* tried(problem("The api key provided is invalid", "NA", 401));
      assert.deepStrictEqual(wrong, { reason: "Refused", detail: "Razorpay does not accept the API key." });
      assert.strictEqual((yield* tried(problem("We are down", "server_error", 500))).reason, "Unreachable");
      assert.strictEqual((yield* tried(json({ items: "none" }))).reason, "Unreachable");
      assert.strictEqual((yield* tried({ status: 200, body: "<html></html>" })).reason, "Unreachable");
      const { gateway } = yield* play(razorpay, settings, { "GET /v1/payments": list() });
      yield* gateway.trial;
    }),
  );

  it.effect("offers what the settings and the key allow", () =>
    Effect.gen(function* () {
      const { offered } = yield* play(razorpay, { ...settings, keepMethods: false, keyId: "rzp_test_key" }, {});
      assert.isTrue(offered.isTest);
      for (const ability of ["charge", "adopt", "forget", "keep", "subscribe", "merchant", "balance", "disputesPage"])
        assert.notProperty(offered, ability);
      const { offered: live } = yield* play(razorpay, settings, {});
      assert.isFalse(live.isTest);
    }),
  );
});
