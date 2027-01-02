import { assert, layer } from "@effect/vitest";
import { Array, Effect, Layer, Option, Order, Record, Redacted, Schema } from "effect";
import { HttpServer } from "effect/http";

import { GroupTerms } from "#domain/Terms";
import { catalogs } from "#localization/Catalogs";
import { Backend } from "#server/http/Backend";
import * as Keys from "#server/Keys";
import { operation } from "#server/Operation";

import { jsonOf, patiently, send, type Sent } from "../support/calls.ts";
import { addAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const services = Backend.layer.pipe(Layer.provide(HttpServer.layerServices), Layer.provideMerge(World.layer));

const Group = Schema.Struct({ name: Schema.String });

/** Two programs with the key of an administrator, and a customer group that both look after. */
const programs = Effect.gen(function* () {
  const { key } = yield* operation(
    Keys.addForStaff(yield* addAdmin("Ada"), { description: "Script", permissions: ["all"], networks: [], days: null }),
  );
  const ask = (path: string, { headers = {}, ...sent }: Sent = {}) =>
    send(path, { ...sent, isProgram: true, headers: { ...headers, authorization: `Bearer ${Redacted.value(key)}` } });
  const terms = {
    name: "Resellers",
    discount: 0,
    hourlyRate: null,
    ...Record.map(GroupTerms.fields, () => false),
  };
  const made = yield* ask("/api/staff/customer-groups", { method: "POST", body: terms });
  const id = yield* Effect.flatMap(
    Effect.promise(() => made.json()),
    Schema.decodeUnknownEffect(Schema.String),
  );
  const path = `/api/staff/customer-groups/${id}`;
  const read = Effect.gen(function* () {
    const answer = yield* ask(path);
    const version = yield* Effect.fromNullishOr(answer.headers.get("etag"));
    return { version, ...(yield* Effect.flatMap(jsonOf(answer), Schema.decodeUnknownEffect(Group))) };
  });
  const rename = (name: string, headers: Readonly<Record<string, string>> = {}) =>
    ask(path, { method: "PUT", body: { ...terms, name, tellsCustomers: false }, headers });
  return { ask, path, read, rename };
});

layer(services, { buildPerTest: true })("A change of what a program has read", (test) => {
  test.effect("is refused once somebody else has changed it", () =>
    Effect.gen(function* () {
      const { ask, path, read, rename } = yield* programs;
      const { version } = yield* read;
      assert.strictEqual((yield* read).version, version);
      assert.strictEqual((yield* rename("Partners")).status, 204);

      const late = yield* rename("Resellers again", { "if-match": version });
      assert.strictEqual(late.status, 412);
      assert.deepStrictEqual(yield* jsonOf(late), { _tag: "Outdated", message: catalogs.en.denial.outdated });
      assert.strictEqual((yield* read).name, "Partners");
      assert.strictEqual((yield* ask(path, { method: "DELETE", headers: { "if-match": version } })).status, 412);

      // Whoever reads it again can change it, once.
      const { version: next } = yield* read;
      // What compresses an answer on the way calls its tag a weak one.
      assert.strictEqual((yield* rename("Friends", { "if-match": `"other", W/${next}` })).status, 204);
      assert.strictEqual((yield* rename("Foes", { "if-match": next })).status, 412);
      assert.strictEqual((yield* rename("Family", { "if-match": "*" })).status, 204);
      assert.strictEqual((yield* read).name, "Family");
    }),
  );

  test.effect("is made by one of those who make theirs at the same moment", () =>
    Effect.gen(function* () {
      const { read, rename } = yield* programs;
      const { version } = yield* read;
      const answers = yield* patiently(
        Effect.forEach(["A", "B", "C", "D"], (name) => rename(name, { "if-match": version }), {
          concurrency: "unbounded",
        }),
      );
      assert.deepStrictEqual(
        Array.sort(
          Array.map(answers, ({ status }) => status),
          Order.Number,
        ),
        [204, 412, 412, 412],
      );
    }),
  );

  test.effect("is answered alike when it is sent again with its key", () =>
    Effect.gen(function* () {
      const { read, rename } = yield* programs;
      const { version } = yield* read;
      const change = rename("Partners", { "if-match": version, "idempotency-key": "one" });
      assert.strictEqual((yield* change).status, 204);
      const again = yield* change;
      assert.deepStrictEqual([again.status, again.headers.get("idempotent-replayed")], [204, "true"]);
    }),
  );

  test.effect("is never made where wsctl cannot compare it", () =>
    Effect.gen(function* () {
      const { ask, path, read } = yield* programs;
      const headers = { "if-match": (yield* read).version };
      const refused = [
        yield* ask("/api/staff/customer-groups", { method: "POST", body: { name: "Others" }, headers }),
        // Its list shows only what it is asked for.
        yield* ask("/api/staff/queue/look", { method: "PUT", body: {}, headers }),
        yield* ask(path, { method: "DELETE", headers: { "if-match": "no quotation marks" } }),
      ];
      assert.deepStrictEqual(
        Array.map(refused, ({ status }) => status),
        [400, 400, 400],
      );
      assert.isTrue(Option.isSome(yield* Effect.option(read)));
    }),
  );
});
