import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { database, json, open, problemsOf, type Received, type Reply, subscriber } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Record, Schema } from "effect";

import { brevo } from "../src/Brevo.ts";
import plugin from "../src/index.ts";

const settings = { key: "xkeysib-one", list: "2" };
const done: Reply = { status: 204, body: null };
const byEmail = `/v3/contacts/${encodeURIComponent(subscriber.email)}`;
const contact = (values: Values = {}) => ({
  id: 7,
  emailBlacklisted: false,
  modifiedAt: "2026-01-02T10:00:00.000+01:00",
  listIds: [2, 5],
  listUnsubscribed: null,
  ...values,
});

type Values = Readonly<Record<string, Schema.Json>>;
type Answers = Readonly<Record<string, Reply | ((one: Received) => Reply)>>;

/** Opens a list that knows nobody, and answers as said to some calls. */
const opened = (answers: Answers = {}) => {
  const usual: Answers = {
    "GET /v3/account": json({ organization_id: "acme", email: "office@example.com" }),
    "GET /v3/contacts/lists/2": json({ id: 2, name: "News" }),
    "POST /v3/contacts": json({ id: 7 }, 201),
    "PUT /v3/contacts/7": done,
    "DELETE /v3/contacts/7": done,
  };
  return open(brevo, settings, (one) => {
    const answer =
      { ...usual, ...answers }[`${one.method} ${one.url.pathname}`] ??
      json({ code: "document_not_found", message: "Contact does not exist" }, 404);
    return typeof answer === "function" ? answer(one) : answer;
  });
};

const Body = Schema.NullOr(Schema.Record(Schema.String, Schema.Json));
const read = Schema.decodeEffect(Schema.fromJsonString(Body));

/** Every call with what it has sent. */
const sentIn = (received: Effect.Effect<ReadonlyArray<Received>>) =>
  Effect.flatMap(
    received,
    Effect.forEach(({ body, method, url }) =>
      Effect.map(
        body === "" ? Effect.succeed(null) : read(body),
        (sent) => [`${method} ${url.pathname}${url.search}`, sent] as const,
      ),
    ),
  );

const attributes = {
  WS_NAME: "Ada",
  WS_COMPANY: "Rechen GmbH",
  WS_LANGUAGE: "en",
  WS_COUNTRY: "DE",
  WS_GROUP: "Agencies",
  WS_PRODUCTS: "Web hosting S",
  WS_ORDERS: 2,
  WS_LAST_ORDER: "2026-03-04",
  WS_CUSTOMER_SINCE: "2025-01-15",
  WS_PAID: 238,
  WS_CURRENCY: "EUR",
};
const known = { reference: "7", told: subscriber };
const leftAt = DateTime.makeUnsafe("2026-01-02T09:00:00Z");

layer(database())("Brevo", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("tells its lists apart by the account, as each of these counts them from one on", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened();
      assert.strictEqual(yield* list.list, "acme/2");
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.origin, "https://api.brevo.com");
      assert.strictEqual(asked?.headers["api-key"], settings.key);
      const { opened: closed } = yield* opened({ "GET /v3/account": json({ message: "Key not found" }, 401) });
      assert.deepInclude(yield* Effect.flip(closed.list), {
        reason: "Refused",
        detail: "Brevo does not accept the API key.",
      });
      const { opened: missing } = yield* opened({
        "GET /v3/contacts/lists/2": json({ message: "List ID does not exist" }, 404),
      });
      assert.deepInclude(yield* Effect.flip(missing.list), { reason: "Refused", detail: "List ID does not exist" });
    }),
  );

  it.effect("gets the attributes that it lacks, and no others", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened({
        "GET /v3/contacts/attributes": json({
          attributes: Array.map(["FIRSTNAME", ...Array.drop(Record.keys(attributes), 1)], (name) => ({ name })),
        }),
        "POST /v3/contacts/attributes/normal/WS_NAME": { status: 201, body: null },
      });
      yield* list.prepare;
      assert.deepStrictEqual(Array.drop(yield* sentIn(received), 1), [
        ["POST /v3/contacts/attributes/normal/WS_NAME", { type: "text" }],
      ]);
    }),
  );

  it.effect("gets somebody new with what is known of them", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened();
      assert.deepStrictEqual(yield* list.put(subscriber, null), { reference: "7", leftAt: null });
      assert.deepStrictEqual(yield* sentIn(received), [
        [`GET ${byEmail}?identifierType=email_id`, null],
        ["POST /v3/contacts", { email: subscriber.email, attributes, listIds: [2] }],
      ]);
    }),
  );

  it.effect("has whoever it knows at their new address", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened({ "GET /v3/contacts/7": json(contact()) });
      const email = Domain.Email.make("countess@example.com");
      const now = { ...subscriber, email, group: null, lastOrderOn: null };
      assert.deepStrictEqual(yield* list.put(now, known), { reference: "7", leftAt: null });
      assert.deepStrictEqual((yield* sentIn(received))[1], [
        "PUT /v3/contacts/7?identifierType=contact_id",
        { attributes: { ...attributes, WS_GROUP: "", WS_LAST_ORDER: "", EMAIL: email }, listIds: [2] },
      ]);
    }),
  );

  it.effect("puts on the list whom only other lists have, and nobody who has left", () =>
    Effect.gen(function* () {
      const other = yield* opened({ [`GET ${byEmail}`]: json(contact({ listIds: [5] })) });
      assert.deepStrictEqual(yield* other.opened.put(subscriber, null), { reference: "7", leftAt: null });
      assert.deepInclude((yield* sentIn(other.received))[1]?.[1], { listIds: [2] });
      for (const values of [{ emailBlacklisted: true }, { listIds: [5], listUnsubscribed: [2] }]) {
        const { opened: list, received } = yield* opened({ [`GET ${byEmail}`]: json(contact(values)) });
        assert.deepStrictEqual(yield* list.put(subscriber, null), { reference: "7", leftAt });
        assert.notProperty((yield* sentIn(received))[1]?.[1], "listIds");
      }
      // Whoever was taken off it is no one else there.
      const off = yield* opened({ "GET /v3/contacts/7": json(contact({ listIds: [5] })) });
      assert.deepStrictEqual(yield* off.opened.put(subscriber, known), { reference: "7", leftAt });
    }),
  );

  it.effect("has somebody anew who was deleted there", () =>
    Effect.gen(function* () {
      const { calls, opened: list } = yield* opened();
      assert.deepStrictEqual(yield* list.put(subscriber, known), { reference: "7", leftAt: null });
      assert.deepStrictEqual(yield* calls, ["GET /v3/contacts/7", `GET ${byEmail}`, "POST /v3/contacts"]);
    }),
  );

  it.effect("has somebody back, and lets go of whoever may be gone there already", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened();
      yield* list.rejoin("7");
      yield* list.leave("7");
      yield* list.forget("7");
      yield* list.leave("8");
      yield* list.forget("8");
      assert.deepStrictEqual(Array.take(yield* sentIn(received), 3), [
        ["PUT /v3/contacts/7?identifierType=contact_id", { emailBlacklisted: false, listIds: [2] }],
        ["PUT /v3/contacts/7?identifierType=contact_id", { unlinkListIds: [2] }],
        ["DELETE /v3/contacts/7?identifierType=contact_id", null],
      ]);
      const { opened: strict } = yield* opened({ "PUT /v3/contacts/7": json({ message: "Invalid list" }, 400) });
      assert.deepInclude(yield* Effect.flip(strict.rejoin("7")), { reason: "Refused", detail: "Invalid list" });
      const { opened: down } = yield* opened({ "PUT /v3/contacts/7": { status: 502, body: "Bad gateway" } });
      assert.deepInclude(yield* Effect.flip(down.leave("7")), { reason: "Unreachable" });
    }),
  );

  it.effect("names whoever has left among all that have changed since a moment", () =>
    Effect.gen(function* () {
      const everybody = Array.makeBy(1002, (index) =>
        contact({ id: index + 1, emailBlacklisted: index === 0, listUnsubscribed: index === 1001 ? [2] : [5] }),
      );
      const { opened: list, received } = yield* opened({
        "GET /v3/contacts": ({ url }) => {
          const offset = Number(url.searchParams.get("offset"));
          return json({ contacts: everybody.slice(offset, offset + Number(url.searchParams.get("limit"))) });
        },
      });
      assert.deepStrictEqual(yield* list.left(DateTime.makeUnsafe("2026-03-01T00:00:00Z")), ["1", "1002"]);
      const asked = yield* received;
      assert.lengthOf(asked, 2);
      assert.strictEqual(asked[0]?.url.searchParams.get("modifiedSince"), "2026-03-01T00:00:00.000Z");
    }),
  );
});
