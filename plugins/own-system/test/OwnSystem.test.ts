import { assert, layer } from "@effect/vitest";
import type { Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Reply, services, simulate } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Layer, Option, Redacted, Schema } from "effect";
import { Mac } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { TestClock } from "effect/testing";

import { ownSystem } from "../src/OwnSystem.ts";

const { account, enter, givePassword, play, server: other } = Panels;

const key = Uint8Array.from(Array.makeBy(32, (index) => index));
const secret = `whsec_${Base64.encode(key)}`;
const server: Panel.Server = { ...other, username: "/hosting/wsctl", secret: Redacted.make(secret) };
const settings = { plan: "gold", takesPasswords: true, signsIn: true, tellsUse: true };

const Call = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

/** The system, which gives each call the same answer, and the calls that it got. */
const answering = Effect.fnUntraced(function* (reply: Reply, chosen: Schema.Json = settings) {
  const { driver, received } = yield* play(ownSystem, () => ({
    headers: { "content-type": "application/json" },
    ...reply,
  }));
  return {
    driver,
    received,
    panel: yield* driver.open(server, chosen),
    calls: Effect.flatMap(
      received,
      Effect.forEach(({ body }) => Schema.decodeEffect(Call)(body)),
    ),
  };
});

const known = { service: account.id, username: "joshop", domain: "example.com", data: {} };
const nothing = { body: "" };

layer(database())("A system of one's own", (it) => {
  it.effect("is told everything at one address, signed so that it knows who tells it", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2027, 0, 1));
      const { driver, received } = yield* answering(nothing);
      yield* driver.test(server);
      const { body, headers, method, url } = yield* Effect.fromOption(Array.head(yield* received));
      assert.strictEqual(`${method} ${url.href}`, "POST https://panel.example.net/hosting/wsctl");
      assert.strictEqual(body, '{"action":"test"}');
      assert.strictEqual(headers["webhook-timestamp"], `${Date.UTC(2027, 0, 1) / 1000}`);
      const content = `${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`;
      const signature = yield* Mac.Mac.use((mac) =>
        Effect.flatMap(Mac.key(Mac.hmacSha256, key), (one) => mac.sign(one, new TextEncoder().encode(content))),
      ).pipe(Effect.provide(yield* Layer.build(services((yield* simulate(() => nothing)).http))));
      assert.strictEqual(headers["webhook-signature"], `v1,${Base64.encode(signature)}`);

      yield* driver.test(server);
      const ids = Array.map(yield* received, (each) => each.headers["webhook-id"]);
      assert.notStrictEqual(ids[0], ids[1]);
    }),
  );

  it.effect.each([
    [
      { secret: Redacted.make("hunter2") },
      "The signing secret is not whsec_ with at least 24 bytes in Base64 after it.",
    ],
    [
      { secret: Redacted.make("whsec_c2hvcnQ=") },
      "The signing secret is not whsec_ with at least 24 bytes in Base64 after it.",
    ],
    [{ username: "@evil.example/" }, "The path does not begin with a slash."],
  ] as const)("is told nothing with %j", ([values, detail]) =>
    Effect.gen(function* () {
      const { driver, received } = yield* answering(nothing);
      assert.deepStrictEqual(yield* failureOf(driver.test({ ...server, ...values })), { reason: "Refused", detail });
      assert.deepStrictEqual(yield* received, []);
    }),
  );

  it.effect.each([
    [{ status: 422, body: '{"message":"No licence is left."}' }, "Refused", "No licence is left."],
    [{ status: 404, body: "<html></html>" }, "Refused", "The system refused it with status 404."],
    [{ status: 302, body: "" }, "Refused", "The system refused it with status 302."],
    [{ status: 429, body: "" }, "Unreachable", "The system answered with status 429."],
    [{ status: 503, body: '{"message":"Later"}' }, "Unreachable", "The system answered with status 503."],
  ] as const)("says no with %j", ([reply, reason, detail]) =>
    Effect.gen(function* () {
      const { panel } = yield* answering(reply);
      assert.deepStrictEqual(yield* failureOf(panel.create(account)), { reason, detail });
      assert.deepStrictEqual(yield* failureOf(panel.terminate(account)), { reason, detail });
    }),
  );
});

layer(database())("An account at a system of one's own", (it) => {
  it.effect("is made of all that was ordered, and is what the system answers", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* answering({
        body: '{"username":"u-1009","password":"ch0sen","ip":"203.0.113.9","data":{"licence":"L-17"}}',
      });
      const made = yield* panel.create({
        ...account,
        options: { seats: "5" },
        fields: { pin: Redacted.make("1234") },
        quantity: 2,
      });
      const { password, ...rest } = made;
      assert.deepStrictEqual(rest, { username: "u-1009", ip: "203.0.113.9", data: { licence: "L-17" } });
      assert.strictEqual(Option.getOrUndefined(Option.map(Option.fromUndefinedOr(password), Redacted.value)), "ch0sen");
      const { company, country, email, isConfirmed, language, name } = account.owner;
      assert.deepStrictEqual(yield* calls, [
        {
          action: "create",
          ...known,
          plan: "gold",
          quantity: 2,
          options: { seats: "5" },
          fields: { pin: "1234" },
          sshKey: null,
          customer: { name, company, email, isEmailConfirmed: isConfirmed, language, country },
          password: "s3cret&=x",
        },
      ]);
    }),
  );

  it.effect("is as it was told if the system answers nothing", () =>
    Effect.gen(function* () {
      const { panel } = yield* answering(nothing);
      assert.deepStrictEqual(yield* panel.create(account), { username: "joshop", data: {} });
      assert.deepStrictEqual(yield* panel.earlier(account), Option.none());
    }),
  );

  it.effect.each(['{"ip":"10.0.0.999"}', '{"username":""}', '{"password":"one\\ntwo"}', "[]", "<p>done</p>"])(
    "is not taken from the answer %s",
    (body) =>
      Effect.gen(function* () {
        const { panel } = yield* answering({ body });
        assert.strictEqual((yield* failureOf(panel.create(account))).reason, "Unreachable");
      }),
  );

  it.effect("is found again by the service that it is for", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* answering({ body: '{"data":{"licence":"L-17"}}' });
      assert.deepStrictEqual(
        yield* panel.earlier(account),
        Option.some({ username: "joshop", data: { licence: "L-17" } }),
      );
      assert.deepStrictEqual(yield* calls, [{ action: "find", ...known }]);
    }),
  );

  it.effect("is suspended, reactivated, changed, given a password and deleted", () =>
    Effect.gen(function* () {
      const held = { ...account, data: { licence: "L-17" } };
      const { calls, panel } = yield* answering(nothing);
      yield* panel.suspend(held, "Overdue");
      yield* panel.unsuspend(held);
      yield* panel.change(held);
      yield* givePassword(panel, held);
      yield* panel.terminate(held);
      const same = { ...known, data: { licence: "L-17" } };
      const told = yield* calls;
      assert.deepStrictEqual(told[0], { action: "suspend", ...same, reason: "Overdue" });
      assert.deepStrictEqual(told[1], { action: "unsuspend", ...same });
      // A password goes only where it is needed.
      assert.strictEqual(told[2]?.["action"], "change");
      assert.strictEqual(told[2]?.["plan"], "gold");
      assert.notProperty(told[2], "password");
      assert.deepStrictEqual(told[3], { action: "password", ...same, password: "s3cret&=x" });
      assert.deepStrictEqual(told[4], { action: "terminate", ...same });
    }),
  );

  it.effect("signs its customer in at an address that the system gives", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* answering({ body: '{"url":"https://app.example.net/enter?once=8f2c"}' });
      assert.strictEqual((yield* enter(panel, account)).href, "https://app.example.net/enter?once=8f2c");
      assert.deepStrictEqual(yield* calls, [{ action: "signIn", ...known, address: "198.51.100.7" }]);

      const unsafe = yield* answering({ body: '{"url":"javascript:alert(1)"}' });
      assert.strictEqual((yield* failureOf(enter(unsafe.panel, account))).reason, "Unreachable");
    }),
  );

  it.effect("tells what it uses", () =>
    Effect.gen(function* () {
      const { panel } = yield* answering({ body: '{"disk":{"used":120,"limit":null}}' });
      assert.deepStrictEqual(yield* panel.usage?.(account) ?? Effect.die("There is no usage."), {
        disk: { used: 120, limit: null },
      });
    }),
  );

  it.effect("does nothing that the product says it cannot", () =>
    Effect.gen(function* () {
      const { panel } = yield* answering(nothing, {
        plan: "gold",
        takesPasswords: false,
        signsIn: false,
        tellsUse: false,
      });
      assert.isUndefined(panel.setPassword);
      assert.isUndefined(panel.login);
      assert.isUndefined(panel.usage);
    }),
  );
});
