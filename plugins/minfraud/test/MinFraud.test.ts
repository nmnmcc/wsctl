import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { database, json, open, order, problemsOf, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Schema } from "effect";

import { usual } from "../src/Emails.ts";
import plugin from "../src/index.ts";
import { minfraud } from "../src/MinFraud.ts";

const asking = (reply: Reply) =>
  open(minfraud, { accountId: "42", licenseKey: "a1b2", service: "factors", limit: 20 }, () => reply);

const reply = (more: { readonly [key: string]: Schema.Json }) =>
  json({
    id: "27d26476-e2bc-11e4-92b8-962e705b4af5",
    risk_score: 12.5,
    funds_remaining: 10,
    queries_remaining: 5,
    ...more,
  });

const usually = (address: string) => usual(Domain.Email.make(address));

layer(database())("minFraud", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("is told of an order, and neither the name of the customer nor their email address", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(reply({}));
      yield* opened.assess(order);
      const [asked] = yield* received;
      assert(asked !== undefined);
      assert.strictEqual(asked.url.href, "https://minfraud.maxmind.com/minfraud/v2.0/factors");
      assert.strictEqual(asked.headers["authorization"], `Basic ${btoa("42:a1b2")}`);
      assert.deepStrictEqual(yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Json))(asked.body), {
        device: { ip_address: "203.0.113.7" },
        account: { user_id: order.customer.id },
        event: { transaction_id: "2026-0042", time: "2026-03-04T05:06:07.000Z", type: "purchase" },
        // The digest of ada@example.com.
        email: {
          address: "3e3417d7ef77d5932a6734b916515ed5",
          domain: "example.com",
          was_verification_successful: true,
        },
        billing: {
          address: "Unter den Linden 1",
          city: "Berlin",
          postal: "10117",
          country: "DE",
          phone_number: "3012345678",
          phone_country_code: "49",
        },
        order: { amount: 123.45, currency: "USD" },
      });
    }),
  );

  it.effect("says nothing of what is not known", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(reply({}));
      yield* opened.assess({
        ...order,
        ip: null,
        email: null,
        customer: { ...order.customer, phone: null, where: null },
      });
      const [asked] = yield* received;
      const told = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject))(asked?.body ?? "");
      assert.notProperty(told, "device");
      assert.notProperty(told, "email");
      assert.deepStrictEqual(told["billing"], {});
    }),
  );

  it.effect("finds an order suspicious from the score that the operator has named", () =>
    Effect.gen(function* () {
      const said = Effect.fnUntraced(function* (score: number) {
        const { opened } = yield* asking(reply({ risk_score: score }));
        return (yield* opened.assess(order)).isSuspicious;
      });
      assert.isFalse(yield* said(19.99));
      assert.isTrue(yield* said(20));
    }),
  );

  it.effect("follows a rule of the operator at MaxMind before the score, unless it is only tried", () =>
    Effect.gen(function* () {
      const said = Effect.fnUntraced(function* (score: number, action: string) {
        const disposition = { action, reason: "custom_rule", rule_label: "My rule" };
        const { opened } = yield* asking(reply({ risk_score: score, disposition }));
        const { isSuspicious, reasons } = yield* opened.assess(order);
        return { isSuspicious, reasons };
      });
      assert.deepStrictEqual(yield* said(90, "accept"), { isSuspicious: false, reasons: ["My rule"] });
      assert.deepStrictEqual(yield* said(1, "manual_review"), { isSuspicious: true, reasons: ["My rule"] });
      assert.deepStrictEqual(yield* said(1, "reject"), { isSuspicious: true, reasons: ["My rule"] });
      assert.deepStrictEqual(yield* said(90, "test"), { isSuspicious: true, reasons: [] });
    }),
  );

  it.effect("gives the reasons that speak against an order, those that weigh most first", () =>
    Effect.gen(function* () {
      const { opened } = yield* asking(
        reply({
          risk_score_reasons: [
            { multiplier: 2, reasons: [{ code: "EMAIL_DOMAIN_NEW", reason: "The domain is new" }] },
            { multiplier: 0.3, reasons: [{ code: "IP_LONG_HISTORY", reason: "The address is well known" }] },
            { multiplier: 45, reasons: [{ code: "ANONYMOUS_IP", reason: "The address is anonymous" }] },
          ],
        }),
      );
      const { reasons } = yield* opened.assess(order);
      assert.deepStrictEqual(reasons, ["The address is anonymous", "The domain is new"]);
    }),
  );

  it.effect("tells one who is not let in from an account without money", () =>
    Effect.gen(function* () {
      const failing = Effect.fnUntraced(function* (status: number) {
        const { opened } = yield* asking(json({ code: "CODE", error: "It is so." }, status));
        return yield* Effect.flip(opened.assess(order));
      });
      assert.deepInclude(yield* failing(401), { reason: "Refused", detail: "It is so. (CODE)" });
      assert.deepInclude(yield* failing(402), { reason: "Unreachable", detail: "It is so. (CODE)" });
    }),
  );

  it.effect("is tried with a question about nobody", () =>
    Effect.gen(function* () {
      const tried = Effect.fnUntraced(function* (status: number) {
        const { opened, received } = yield* asking(json({ code: "CODE", error: "It is so." }, status));
        const { trial } = opened;
        assert(trial !== undefined);
        const outcome = yield* Effect.result(trial);
        assert.deepStrictEqual(
          yield* Effect.map(
            received,
            Array.map(({ body }) => body),
          ),
          ["{}"],
        );
        return outcome._tag;
      });
      assert.strictEqual(yield* tried(400), "Success");
      assert.strictEqual(yield* tried(401), "Failure");
    }),
  );

  it("knows a mailbox however its address is written", () => {
    assert.strictEqual(usually("Ada.Lovelace+shop@Googlemail.com"), "adalovelace@gmail.com");
    assert.strictEqual(usually("ada-shop@yahoo.com"), "ada@yahoo.com");
    assert.strictEqual(usually("ada-b+shop@example.com"), "ada-b@example.com");
    assert.strictEqual(usually("shop@ada.fastmail.com"), "ada@fastmail.com");
  });
});
