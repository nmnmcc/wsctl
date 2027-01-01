import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { database, json, open, problemsOf, type Received, type Reply, subscriber } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Schema } from "effect";

import plugin from "../src/index.ts";
import { listmonk } from "../src/Listmonk.ts";

const settings = { address: "https://lists.example.com/mails/", user: "wsctl", token: "one", list: "3" };
const root = "/mails/api";
const since = DateTime.makeUnsafe("2026-03-01T00:00:00Z");

const person = (values: Values = {}) => ({
  id: 7,
  email: subscriber.email,
  name: "Ada",
  status: "enabled",
  updated_at: "2026-02-03T10:00:00.123456+01:00",
  attribs: { city: "London", wsctl: { orders: 1 } },
  lists: [
    { id: 1, subscription_status: "confirmed", subscription_updated_at: "2026-01-02T10:00:00+01:00" },
    { id: 3, subscription_status: "confirmed", subscription_updated_at: "2026-01-02T10:00:00+01:00" },
  ],
  ...values,
});
const onlyOn = (id: number, status: string) => ({
  lists: [{ id, subscription_status: status, subscription_updated_at: "2026-01-02T10:00:00+01:00" }],
});

type Values = Readonly<Record<string, Schema.Json>>;
type Answers = Readonly<Record<string, Reply | ((one: Received) => Reply)>>;

/** Opens a list that knows nobody, and answers as said to some calls. */
const opened = (answers: Answers = {}) => {
  const usual: Answers = {
    [`GET ${root}/lists/3`]: json({ data: { id: 3, uuid: "0d9c-3", name: "News" } }),
    [`GET ${root}/subscribers`]: json({ data: { results: [], total: 0 } }),
    [`POST ${root}/subscribers`]: json({ data: person() }),
    [`PUT ${root}/subscribers/7`]: json({ data: person() }),
    [`PUT ${root}/subscribers/lists`]: json({ data: true }),
    [`DELETE ${root}/subscribers/7`]: json({ data: true }),
  };
  return open(listmonk, settings, (one) => {
    const answer =
      { ...usual, ...answers }[`${one.method} ${one.url.pathname}`] ?? json({ message: "Subscriber not found" }, 400);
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

const wsctl = {
  company: "Rechen GmbH",
  country: "DE",
  group: "Agencies",
  language: "en",
  products: ["Web hosting S"],
  orders: 2,
  last_order: "2026-03-04",
  customer_since: "2025-01-15",
  paid: 238,
  currency: "EUR",
};
const known = { reference: "7", told: subscriber };
const found = (...people: ReadonlyArray<Values>) => json({ data: { results: people, total: people.length } });

layer(database())("listmonk", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("is asked at its own address, which may be a folder of it", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened();
      assert.strictEqual(yield* list.list, "0d9c-3");
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.href, "https://lists.example.com/mails/api/lists/3");
      assert.strictEqual(asked?.headers["authorization"], "token wsctl:one");
      const { opened: closed } = yield* opened({ [`GET ${root}/lists/3`]: json({ message: "invalid API key" }, 401) });
      assert.deepInclude(yield* Effect.flip(closed.list), {
        reason: "Refused",
        detail: "listmonk does not accept the API user or its token.",
      });
      const { opened: limited } = yield* opened({
        [`GET ${root}/lists/3`]: json({ message: "permission denied: list" }, 403),
      });
      assert.deepInclude(yield* Effect.flip(limited.list), { reason: "Refused", detail: "permission denied: list" });
    }),
  );

  it.effect("gets somebody new, who has agreed already", () =>
    Effect.gen(function* () {
      // It finds parts of addresses too.
      const { opened: list, received } = yield* opened({
        [`GET ${root}/subscribers`]: found(person({ id: 6, email: `not-${subscriber.email}` })),
      });
      assert.deepStrictEqual(yield* list.put(subscriber, null), { reference: "7", leftAt: null });
      assert.deepStrictEqual((yield* sentIn(received))[1], [
        `POST ${root}/subscribers`,
        {
          email: subscriber.email,
          name: "Ada",
          status: "enabled",
          lists: [3],
          attribs: { wsctl },
          preconfirm_subscriptions: true,
        },
      ]);
    }),
  );

  it.effect("keeps what else is written of somebody, and the other lists that they are on", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened({ [`GET ${root}/subscribers/7`]: json({ data: person() }) });
      const email = Domain.Email.make("countess@example.com");
      assert.deepStrictEqual(yield* list.put({ ...subscriber, email }, known), { reference: "7", leftAt: null });
      assert.deepStrictEqual(Array.drop(yield* sentIn(received), 1), [
        [
          `PUT ${root}/subscribers/7`,
          {
            email,
            name: "Ada",
            status: "enabled",
            lists: [1, 3],
            attribs: { city: "London", wsctl },
          },
        ],
      ]);
    }),
  );

  it.effect("puts on the list whom only other lists have, and nobody who has left", () =>
    Effect.gen(function* () {
      const add = { ids: [7], action: "add", target_list_ids: [3], status: "confirmed" };
      const other = yield* opened({ [`GET ${root}/subscribers`]: found(person(onlyOn(1, "confirmed"))) });
      assert.deepStrictEqual(yield* other.opened.put(subscriber, null), { reference: "7", leftAt: null });
      assert.deepStrictEqual((yield* sentIn(other.received))[2], [`PUT ${root}/subscribers/lists`, add]);

      const gone = [
        [onlyOn(3, "unsubscribed"), "2026-01-02T09:00:00Z"],
        [{ status: "blocklisted" }, "2026-02-03T09:00:00.123Z"],
      ] as const;
      for (const [values, moment] of gone) {
        const { calls, opened: list } = yield* opened({ [`GET ${root}/subscribers`]: found(person(values)) });
        assert.deepStrictEqual(yield* list.put(subscriber, null), {
          reference: "7",
          leftAt: DateTime.makeUnsafe(moment),
        });
        assert.notInclude(yield* calls, `PUT ${root}/subscribers/lists`);
      }
      // Whoever was taken off it has no mark that says so.
      const off = yield* opened({ [`GET ${root}/subscribers/7`]: json({ data: person(onlyOn(1, "confirmed")) }) });
      assert.isNotNull((yield* off.opened.put(subscriber, known)).leftAt);
    }),
  );

  it.effect("has somebody anew who was deleted there, and back who has left", () =>
    Effect.gen(function* () {
      const deleted = yield* opened();
      assert.deepStrictEqual(yield* deleted.opened.put(subscriber, known), { reference: "7", leftAt: null });
      assert.deepStrictEqual(yield* deleted.calls, [
        `GET ${root}/subscribers/7`,
        `GET ${root}/subscribers`,
        `POST ${root}/subscribers`,
      ]);

      const { calls, opened: list } = yield* opened({
        [`GET ${root}/subscribers/7`]: json({ data: person(onlyOn(3, "unsubscribed")) }),
      });
      yield* list.rejoin("7");
      assert.include(yield* calls, `PUT ${root}/subscribers/lists`);
      const blocked = yield* opened({
        [`GET ${root}/subscribers/7`]: json({ data: person({ status: "blocklisted" }) }),
      });
      assert.deepInclude(yield* Effect.flip(blocked.opened.rejoin("7")), {
        reason: "Refused",
        detail: "The address is on the blocklist of listmonk.",
      });
    }),
  );

  it.effect("lets go of somebody, who may be gone there already", () =>
    Effect.gen(function* () {
      const { opened: list, received } = yield* opened();
      yield* list.leave("7");
      yield* list.forget("7");
      yield* list.forget("8");
      assert.deepStrictEqual(Array.take(yield* sentIn(received), 2), [
        [`PUT ${root}/subscribers/lists`, { ids: [7], action: "remove", target_list_ids: [3] }],
        [`DELETE ${root}/subscribers/7`, null],
      ]);
    }),
  );

  it.effect("names everybody who has ever left the list, page by page", () =>
    Effect.gen(function* () {
      const everybody = Array.makeBy(501, (index) => person({ id: index + 1 }));
      const { opened: list, received } = yield* opened({
        [`GET ${root}/subscribers`]: ({ url }) => {
          const size = Number(url.searchParams.get("per_page"));
          const start = (Number(url.searchParams.get("page")) - 1) * size;
          return found(...everybody.slice(start, start + size));
        },
      });
      assert.lengthOf(yield* list.left(since), 501);
      const asked = yield* received;
      assert.lengthOf(asked, 2);
      const { searchParams } = asked[0]?.url ?? new URL("about:blank");
      assert.strictEqual(searchParams.get("list_id"), "3");
      assert.strictEqual(searchParams.get("subscription_status"), "unsubscribed");
    }),
  );
});
