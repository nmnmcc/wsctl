import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { database, json, open, problemsOf, type Received, type Reply, subscriber } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Record, Schema, String } from "effect";

import plugin from "../src/index.ts";
import { mailchimp } from "../src/Mailchimp.ts";

const settings = { key: "one-us6", audience: "b1234346" };
const root = "/3.0/lists/b1234346";
const at = `${root}/members/${encodeURIComponent(subscriber.email)}`;
const byId = `${root}/members/c-1`;
const byHash = `${root}/members/4b9b`;
const member = (values: Values = {}) =>
  json({ id: "4b9b", contact_id: "c-1", status: "subscribed", last_changed: "2026-01-02T10:00:00+00:00", ...values });

type Values = Readonly<Record<string, Schema.Json>>;
type Answers = Readonly<Record<string, Reply | ((one: Received) => Reply)>>;

/** Opens an audience that knows nobody, and answers as said to some calls. */
const opened = (answers: Answers = {}) => {
  const usual: Answers = {
    [`GET ${root}`]: json({ id: settings.audience }),
    [`PUT ${at}`]: member(),
    [`PATCH ${byId}`]: member(),
    [`POST ${byHash}/tags`]: { status: 204, body: null },
  };
  return open(mailchimp, settings, (one) => {
    const answer =
      { ...usual, ...answers }[`${one.method} ${one.url.pathname}`] ?? json({ title: "Resource Not Found" }, 404);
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
        (sent) => [`${method} ${url.pathname}`, sent] as const,
      ),
    ),
  );

const fields = {
  WS_NAME: "Ada",
  WS_COMPANY: "Rechen GmbH",
  WS_COUNTRY: "DE",
  WS_GROUP: "Agencies",
  WS_ORDERS: 2,
  WS_LAST: "2026-03-04",
  WS_SINCE: "2025-01-15",
  WS_PAID: 238,
  WS_CURR: "EUR",
};

layer(database())("Mailchimp", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("is asked where the account is, which the key says", () =>
    Effect.gen(function* () {
      const { opened: audience, received } = yield* opened();
      assert.strictEqual(yield* audience.list, settings.audience);
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.origin, "https://us6.api.mailchimp.com");
      assert.strictEqual(asked?.headers["authorization"], `Basic ${btoa(`wsctl:${settings.key}`)}`);
      for (const key of ["one", "one-us6.evil.example", "one-us6/../"]) {
        const { reason } = yield* Effect.flip(open(mailchimp, { ...settings, key }));
        assert.strictEqual(reason, "Refused");
      }
      const { opened: closed } = yield* opened({ [`GET ${root}`]: json({ title: "API Key Invalid" }, 401) });
      assert.deepInclude(yield* Effect.flip(closed.list), {
        reason: "Refused",
        detail: "Mailchimp does not accept the API key.",
      });
      const { opened: busy } = yield* opened({ [`GET ${root}`]: json({ detail: "Too many requests." }, 429) });
      assert.deepInclude(yield* Effect.flip(busy.list), { reason: "Unreachable", detail: "Too many requests." });
    }),
  );

  it.effect("gets the fields that it lacks, and no others", () =>
    Effect.gen(function* () {
      const { opened: audience, received } = yield* opened({
        [`GET ${root}/merge-fields`]: json({
          merge_fields: Array.map(["FNAME", ...Array.drop(Record.keys(fields), 2)], (tag) => ({ tag })),
        }),
        [`POST ${root}/merge-fields`]: json({ merge_id: 1 }),
      });
      yield* audience.prepare;
      assert.deepStrictEqual(Array.drop(yield* sentIn(received), 1), [
        [`POST ${root}/merge-fields`, { tag: "WS_NAME", name: "Name (wsctl)", type: "text", public: false }],
        [`POST ${root}/merge-fields`, { tag: "WS_COMPANY", name: "Company (wsctl)", type: "text", public: false }],
      ]);
    }),
  );

  it.effect("gets somebody new with what is known of them, and their products as tags", () =>
    Effect.gen(function* () {
      const { opened: audience, received } = yield* opened();
      assert.deepStrictEqual(yield* audience.put(subscriber, null), { reference: "c-1", leftAt: null });
      assert.deepStrictEqual(yield* sentIn(received), [
        [`GET ${at}`, null],
        [
          `PUT ${at}`,
          { email_address: subscriber.email, language: "en", merge_fields: fields, status_if_new: "subscribed" },
        ],
        [`POST ${byHash}/tags`, { tags: [{ name: "Web hosting S", status: "active" }] }],
      ]);
    }),
  );

  it.effect("has whoever it knows at their new address, with the products that they have now", () =>
    Effect.gen(function* () {
      const { opened: audience, received } = yield* opened();
      const email = Domain.Email.make("countess@example.com");
      const now = { ...subscriber, email, language: "zh-Hant" as const, products: ["Web hosting M"] };
      yield* audience.put(now, { reference: "c-1", told: subscriber });
      assert.deepStrictEqual(yield* sentIn(received), [
        [`PATCH ${byId}`, { email_address: email, language: "zh_TW", merge_fields: fields }],
        [
          `POST ${byHash}/tags`,
          {
            tags: [
              { name: "Web hosting M", status: "active" },
              { name: "Web hosting S", status: "inactive" },
            ],
          },
        ],
      ]);
      // Nothing is said of tags that stay as they are.
      const again = yield* opened();
      yield* again.opened.put(subscriber, { reference: "c-1", told: subscriber });
      assert.deepStrictEqual(yield* again.calls, [`PATCH ${byId}`]);
    }),
  );

  it.effect("says since when somebody has left, and not since they were written of just now", () =>
    Effect.gen(function* () {
      const gone = { status: "unsubscribed" };
      const { opened: audience } = yield* opened({
        [`GET ${at}`]: member(gone),
        [`PUT ${at}`]: member({ ...gone, last_changed: "2026-05-05T00:00:00+00:00" }),
      });
      const leftAt = DateTime.makeUnsafe("2026-01-02T10:00:00Z");
      assert.deepStrictEqual(yield* audience.put(subscriber, null), { reference: "c-1", leftAt });
    }),
  );

  it.effect("has somebody anew who was archived or deleted there", () =>
    Effect.gen(function* () {
      const known = { reference: "c-1", told: subscriber };
      const archived = yield* opened({
        [`PATCH ${byId}`]: member({ status: "archived" }),
        [`GET ${at}`]: member({ status: "archived" }),
      });
      yield* archived.opened.put(subscriber, known);
      const sent = yield* sentIn(archived.received);
      assert.deepInclude(sent[2]?.[1], { status: "subscribed" });
      // It has lost the tags with them.
      assert.deepStrictEqual(sent[3]?.[1], { tags: [{ name: "Web hosting S", status: "active" }] });

      const deleted = yield* opened({ [`PATCH ${byId}`]: json({ title: "Resource Not Found" }, 404) });
      assert.deepStrictEqual(yield* deleted.opened.put(subscriber, known), { reference: "c-1", leftAt: null });
      assert.deepStrictEqual(Array.take(yield* deleted.calls, 3), [`PATCH ${byId}`, `GET ${at}`, `PUT ${at}`]);
    }),
  );

  it.effect("asks whoever has left there to confirm it if they have to say so themselves", () =>
    Effect.gen(function* () {
      const { opened: audience, received } = yield* opened({
        [`PATCH ${byId}`]: ({ body }) =>
          String.includes("pending")(body)
            ? member({ status: "pending" })
            : json({ title: "Member In Compliance State" }, 400),
      });
      yield* audience.rejoin("c-1");
      assert.deepStrictEqual(
        Array.map(yield* sentIn(received), ([, sent]) => sent),
        [{ status: "subscribed" }, { status: "pending" }],
      );
      const { opened: strict } = yield* opened({
        [`PUT ${at}`]: json(
          {
            title: "Invalid Resource",
            detail: "Your request is not valid.",
            errors: [{ field: "email_address", message: "This looks fake." }],
          },
          400,
        ),
      });
      assert.deepInclude(yield* Effect.flip(strict.put(subscriber, null)), {
        reason: "Refused",
        detail: "Your request is not valid. email_address: This looks fake.",
      });
    }),
  );

  it.effect("lets go of somebody, who may be gone there already", () =>
    Effect.gen(function* () {
      const { opened: audience, received } = yield* opened({
        [`GET ${byId}`]: member(),
        [`POST ${byHash}/actions/delete-permanent`]: { status: 204, body: null },
      });
      yield* audience.leave("c-1");
      yield* audience.forget("c-1");
      yield* audience.leave("c-2");
      yield* audience.forget("c-2");
      assert.deepStrictEqual(Array.take(yield* sentIn(received), 3), [
        [`PATCH ${byId}`, { status: "unsubscribed" }],
        [`GET ${byId}`, null],
        [`POST ${byHash}/actions/delete-permanent`, null],
      ]);
    }),
  );

  it.effect("names everybody who has left since a moment, page by page", () =>
    Effect.gen(function* () {
      const everybody = Array.makeBy(1001, (index) => ({ contact_id: `c-${index}` }));
      const { opened: audience, received } = yield* opened({
        [`GET ${root}/members`]: ({ url }) => {
          const offset = Number(url.searchParams.get("offset"));
          return json({ members: everybody.slice(offset, offset + Number(url.searchParams.get("count"))) });
        },
      });
      const left = yield* audience.left(DateTime.makeUnsafe("2026-03-01T00:00:00Z"));
      assert.deepStrictEqual(
        left,
        Array.map(everybody, ({ contact_id: id }) => id),
      );
      const asked = yield* received;
      assert.lengthOf(asked, 2);
      const { searchParams } = asked[0]?.url ?? new URL("about:blank");
      assert.strictEqual(searchParams.get("status"), "unsubscribed");
      assert.strictEqual(searchParams.get("unsubscribed_since"), "2026-03-01T00:00:00.000Z");
    }),
  );
});
