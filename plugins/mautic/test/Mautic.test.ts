import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { database, json, open, problemsOf, type Received, type Reply, subscriber } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Record, Schema, String } from "effect";

import plugin from "../src/index.ts";
import { mautic } from "../src/Mautic.ts";

const settings = { address: "https://mautic.example.com", user: "wsctl", password: "one", segment: "4" };

const contact = (values: Values = {}) => json({ contact: { id: 7, doNotContact: [], ...values } });
const rows = (...stats: ReadonlyArray<Values>) => json({ total: stats.length, stats });

type Values = Readonly<Record<string, Schema.Json>>;
type Answers = Readonly<Record<string, Reply | ((one: Received) => Reply)>>;

/** Opens a segment that nobody is in, and answers as said to some calls. */
const opened = (answers: Answers = {}) => {
  const usual: Answers = {
    "GET /api/segments/4": json({ list: { id: 4, name: "News" } }),
    "POST /api/contacts/new": contact(),
    "PATCH /api/contacts/7/edit": contact(),
    "GET /api/stats/lead_donotcontact": rows(),
    "GET /api/stats/lead_lists_leads": rows(),
    "POST /api/segments/4/contact/7/add": json({ success: 1 }),
    "POST /api/segments/4/contact/7/remove": json({ success: 1 }),
    "POST /api/contacts/7/dnc/email/remove": contact(),
    "DELETE /api/contacts/7/delete": contact(),
  };
  return open(mautic, settings, (one) => {
    const answer =
      { ...usual, ...answers }[`${one.method} ${one.url.pathname}`] ??
      json({ errors: [{ message: "Item was not found.", code: 404, type: null }] }, 404);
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
  wsctl_name: "Ada",
  wsctl_company: "Rechen GmbH",
  wsctl_language: "en",
  wsctl_country: "DE",
  wsctl_group: "Agencies",
  wsctl_orders: 2,
  wsctl_last_order: "2026-03-04",
  wsctl_since: "2025-01-15",
  wsctl_paid: 238,
  wsctl_currency: "EUR",
};
const known = { reference: "7", told: subscriber };
const unsubscribed = { doNotContact: [{ id: 1, reason: 1, comments: "", channel: "email" }] };

layer(database())("Mautic", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("tells its segments apart by its address, as each Mautic counts them from one on", () =>
    Effect.gen(function* () {
      const { opened: segment, received } = yield* opened();
      assert.strictEqual(yield* segment.list, "https://mautic.example.com/4");
      const [asked] = yield* received;
      assert.strictEqual(asked?.headers["authorization"], `Basic ${btoa("wsctl:one")}`);
      const { opened: closed } = yield* opened({
        "GET /api/segments/4": json({ errors: [{ message: "API authorization denied.", code: 401 }] }, 401),
      });
      assert.deepInclude(yield* Effect.flip(closed.list), {
        reason: "Refused",
        detail: "Mautic does not accept the user or the password, or basic authentication is off.",
      });
      const { opened: missing } = yield* opened({
        "GET /api/segments/4": json({ errors: [{ message: "Item was not found.", code: 404 }] }, 404),
      });
      assert.deepInclude(yield* Effect.flip(missing.list), { reason: "Refused", detail: "Item was not found." });
    }),
  );

  it.effect("gets the fields that it lacks, however it writes down those that it has", () =>
    Effect.gen(function* () {
      const all = Array.map(Record.keys(fields), (alias) => ({ alias }));
      const answers = [[], all, Record.fromEntries(Array.map(all, (one, index) => [`${index + 40}`, one]))] as const;
      const made = yield* Effect.forEach(answers, (there) =>
        Effect.gen(function* () {
          const { opened: segment, received } = yield* opened({
            "GET /api/fields/contact": json({ total: 1, fields: there }),
            "POST /api/fields/contact/new": json({ field: { id: 1 } }, 201),
          });
          yield* segment.prepare;
          return Array.map(Array.drop(yield* sentIn(received), 1), ([, sent]) => sent);
        }),
      );
      assert.deepStrictEqual(
        Array.map(made, (each) => each.length),
        [10, 0, 0],
      );
      assert.deepStrictEqual(made[0]?.[0], { alias: "wsctl_name", label: "Name (wsctl)", type: "text" });
    }),
  );

  it.effect("gets somebody new into the segment, with their products as tags", () =>
    Effect.gen(function* () {
      const { opened: segment, received } = yield* opened();
      assert.deepStrictEqual(yield* segment.put(subscriber, null), { reference: "7", leftAt: null });
      const sent = yield* sentIn(received);
      assert.deepStrictEqual(sent[0], [
        "POST /api/contacts/new",
        { email: subscriber.email, ...fields, tags: ["Web hosting S"] },
      ]);
      assert.deepStrictEqual(Array.last(sent), Array.last([["POST /api/segments/4/contact/7/add", null] as const]));
    }),
  );

  it.effect("has whoever it knows at their new address, and anew if they were deleted", () =>
    Effect.gen(function* () {
      const { opened: segment, received } = yield* opened();
      const email = Domain.Email.make("countess@example.com");
      yield* segment.put({ ...subscriber, email, products: ["Web hosting M"] }, known);
      assert.deepStrictEqual((yield* sentIn(received))[0], [
        "PATCH /api/contacts/7/edit",
        { email, ...fields, tags: ["Web hosting M", "-Web hosting S"] },
      ]);
      const deleted = yield* opened({ "PATCH /api/contacts/7/edit": json({ errors: [{ message: "Gone." }] }, 404) });
      yield* deleted.opened.put(subscriber, known);
      assert.deepStrictEqual(Array.take(yield* deleted.calls, 2), [
        "PATCH /api/contacts/7/edit",
        "POST /api/contacts/new",
      ]);
    }),
  );

  it.effect("says since when somebody has left, and does not put them in again", () =>
    Effect.gen(function* () {
      const gone = yield* opened({
        "POST /api/contacts/new": contact(unsubscribed),
        "GET /api/stats/lead_donotcontact": ({ url }) =>
          url.searchParams.get("where[1][val]") === "1"
            ? rows(
                { lead_id: "7", date_added: "2026-01-02 10:00:00" },
                { lead_id: "7", date_added: "2025-01-02 10:00:00" },
              )
            : rows(),
      });
      assert.deepStrictEqual(yield* gone.opened.put(subscriber, null), {
        reference: "7",
        leftAt: DateTime.makeUnsafe("2026-01-02T10:00:00Z"),
      });
      assert.notInclude(yield* gone.calls, "POST /api/segments/4/contact/7/add");

      // Whose mails came back has not left. That is for Mautic to deal with.
      const bounced = yield* opened({
        "POST /api/contacts/new": contact({ doNotContact: [{ reason: 2, channel: "email" }] }),
      });
      assert.isNull((yield* bounced.opened.put(subscriber, null)).leftAt);

      const out = yield* opened({ "GET /api/stats/lead_lists_leads": rows({ lead_id: 7 }) });
      assert.isNotNull((yield* out.opened.put(subscriber, null)).leftAt);
    }),
  );

  it.effect("has somebody back, and lets go of whoever may be gone there already", () =>
    Effect.gen(function* () {
      const { calls, opened: segment } = yield* opened();
      yield* segment.rejoin("7");
      yield* segment.leave("7");
      yield* segment.forget("7");
      assert.deepStrictEqual(yield* calls, [
        "POST /api/contacts/7/dnc/email/remove",
        "POST /api/segments/4/contact/7/add",
        "POST /api/segments/4/contact/7/remove",
        "DELETE /api/contacts/7/delete",
      ]);
      yield* segment.leave("8");
      yield* segment.forget("8");
    }),
  );

  it.effect("names whoever has unsubscribed since a moment, and everybody who was taken out of the segment", () =>
    Effect.gen(function* () {
      const { opened: segment, received } = yield* opened({
        "GET /api/stats/lead_donotcontact": ({ url }) =>
          url.searchParams.get("where[1][val]") === "1"
            ? rows(...Array.makeBy(url.searchParams.get("start") === "0" ? 500 : 1, () => ({ lead_id: 7 })))
            : rows({ lead_id: "8" }),
        "GET /api/stats/lead_lists_leads": rows({ lead_id: 9 }, { lead_id: 8 }),
      });
      assert.sameMembers([...(yield* segment.left(DateTime.makeUnsafe("2026-03-01T09:08:07.123Z")))], ["7", "8", "9"]);
      const [first] = yield* received;
      const where = Array.filter([...(first?.url.searchParams ?? [])], ([name]) => String.startsWith("where")(name));
      assert.deepStrictEqual(where, [
        ["where[0][col]", "channel"],
        ["where[0][expr]", "eq"],
        ["where[0][val]", "email"],
        ["where[1][col]", "reason"],
        ["where[1][expr]", "eq"],
        ["where[1][val]", "1"],
        ["where[2][col]", "date_added"],
        ["where[2][expr]", "gte"],
        ["where[2][val]", "2026-03-01 09:08:07"],
      ]);
    }),
  );
});
