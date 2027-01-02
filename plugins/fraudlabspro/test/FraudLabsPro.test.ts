import { assert, layer } from "@effect/vitest";
import { database, json, open, order, problemsOf, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Record, type Schema } from "effect";

import { fraudlabspro } from "../src/FraudLabsPro.ts";
import plugin from "../src/index.ts";

const asking = (reply: Reply) => open(fraudlabspro, { apiKey: "a1b2" }, () => reply);

const reply = (more: { readonly [key: string]: Schema.Json } = {}) =>
  json({
    ip_geolocation: { ip: "203.0.113.7", country_code: "DE", is_proxy: false },
    user_order_id: "2026-0042",
    fraudlabspro_id: "20260304-HW4WJM",
    fraudlabspro_score: 76,
    fraudlabspro_status: "APPROVE",
    fraudlabspro_rules: [],
    api_version: "2.0.0",
    remaining_credits: 9999,
    ...more,
  });

const failure = (error_code: number, error_message: string) => json({ error: { error_code, error_message } }, 400);

const toldTo = (body: string | undefined) => Record.fromEntries(new URLSearchParams(body));

layer(database())("FraudLabs Pro", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("is told of an order, and neither the name of the customer nor their email address", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(reply());
      yield* opened.assess(order);
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.href, "https://api.fraudlabspro.com/v2/order/screen");
      assert.deepStrictEqual(toldTo(asked?.body), {
        key: "a1b2",
        format: "json",
        ip: "203.0.113.7",
        user_order_id: "2026-0042",
        amount: "123.45",
        currency: "USD",
        bill_addr: "Unter den Linden 1",
        bill_city: "Berlin",
        bill_zip_code: "10117",
        bill_country: "DE",
        user_phone: "+493012345678",
        // The digest of ada@example.com.
        email_hash: "b5fc85e55755f9e0d030a10ab4429b6b2944855f9a0d60077fe832becbc41d72",
        email_domain: "example.com",
      });
    }),
  );

  it.effect("says nothing of what is not known, and gives no number that is too long", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(reply());
      yield* opened.assess({
        ...order,
        number: "ORDER-2026-000042",
        email: null,
        customer: { ...order.customer, phone: null, where: null },
      });
      const [asked] = yield* received;
      assert.sameMembers(Record.keys(toldTo(asked?.body)), ["key", "format", "ip", "amount", "currency"]);
    }),
  );

  it.effect("decides by its rules, whatever the score is", () =>
    Effect.gen(function* () {
      const said = Effect.fnUntraced(function* (more: { readonly [key: string]: Schema.Json }) {
        const { opened } = yield* asking(reply(more));
        return yield* opened.assess(order);
      });
      assert.deepStrictEqual(yield* said({}), {
        score: 76,
        reasons: [],
        reference: "20260304-HW4WJM",
        isSuspicious: false,
      });
      const rules = ["IP address is a proxy"];
      const held = yield* said({ fraudlabspro_status: "REVIEW", fraudlabspro_score: 3, fraudlabspro_rules: rules });
      assert.deepInclude(held, { score: 3, reasons: rules, isSuspicious: true });
      assert.isTrue((yield* said({ fraudlabspro_status: "REJECT" })).isSuspicious);
      // A plan that does not name them answers all the same.
      assert.deepStrictEqual((yield* said({ fraudlabspro_rules: null })).reasons, []);
      assert.deepStrictEqual((yield* said({ fraudlabspro_rules: "N/A" })).reasons, []);
    }),
  );

  it.effect("is not asked about an order of which nobody knows where it came from", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(reply());
      assert.deepInclude(yield* Effect.flip(opened.assess({ ...order, ip: null })), { reason: "Refused" });
      assert.deepStrictEqual(yield* received, []);
    }),
  );

  it.effect("tells a key that is none from an account without credit", () =>
    Effect.gen(function* () {
      const failing = Effect.fnUntraced(function* (code: number, message: string) {
        const { opened } = yield* asking(failure(code, message));
        return yield* Effect.flip(opened.assess(order));
      });
      assert.deepInclude(yield* failing(10_001, "INVALID API KEY"), {
        reason: "Refused",
        detail: "INVALID API KEY (10001)",
      });
      assert.deepInclude(yield* failing(10_007, "INSUFFICIENT CREDIT"), { reason: "Unreachable" });
    }),
  );

  it.effect("is tried with a question about nobody", () =>
    Effect.gen(function* () {
      const tried = Effect.fnUntraced(function* (code: number) {
        const { opened, received } = yield* asking(failure(code, "IT IS SO"));
        const { trial } = opened;
        assert(trial !== undefined);
        const outcome = yield* Effect.result(trial);
        assert.deepStrictEqual(
          Array.map(yield* received, ({ body }) => toldTo(body)),
          [{ key: "a1b2", format: "json" }],
        );
        return outcome._tag;
      });
      assert.strictEqual(yield* tried(10_002), "Success");
      assert.strictEqual(yield* tried(10_001), "Failure");
      assert.strictEqual(yield* tried(10_006), "Failure");
    }),
  );
});
