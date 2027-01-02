/** What is known of those who were turned away: how often, by what, from which networks, and of which country those are. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Only V8 can be told to let go of what nobody holds.
import { setFlagsFromString } from "node:v8";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- What tells it so is only there for a program that asks.
import { runInNewContext } from "node:vm";

import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Fiber, Layer, Number, Option, Redacted, Ref, Result, Schema, String } from "effect";
import { Digest } from "effect/crypto";
import { TestClock } from "effect/testing";

import { work } from "#components/Proving";
import { BlockInput } from "#domain/Blocks";
import type { Puzzle } from "#domain/Captcha";
import { writtenAs } from "#domain/Network";
import type { ReportName } from "#domain/Reports";
import type { SpanFilter } from "#domain/Spans";
import { Email } from "#domain/Text";
import { Actor } from "#server/Actor";
import * as Blocks from "#server/Blocks";
import * as Captcha from "#server/Captcha";
import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Entrance from "#server/Entrance";
import { Http } from "#server/modules/Http";
import * as NetworkCountries from "#server/NetworkCountries";
import { inquiry, operation } from "#server/Operation";
import * as Outgoing from "#server/Outgoing";
import * as Reports from "#server/Reports";
import { Tallies } from "#server/Tallies";

import { simulate } from "../support/http.ts";
import * as World from "../support/world.ts";

const guest = (ip: string) => ({ _tag: "Guest", ip }) as const;
const write = Tallies.use((tallies) => tallies.write);

/** A list as the registries publish it, with a few networks and one of nobody. */
const listOf = (entries: ReadonlyArray<string>) => {
  const told = (family: string) => Array.countBy(entries, String.includes(`|${family}|`));
  return Array.join(
    [
      "2|nro|20250115|9|19821213|20250115|+0000",
      "nro|*|asn|*|1|summary",
      `nro|*|ipv4|*|${told("ipv4")}|summary`,
      `nro|*|ipv6|*|${told("ipv6")}|summary`,
      "arin|US|asn|1|1|20010920|assigned|a|e-stats",
      ...entries,
      "",
    ],
    "\n",
  );
};
const usual = [
  "iana|ZZ|ipv4|0.0.0.0|16777216|19810901|reserved|ietf|iana",
  "ripencc|DE|ipv4|2.0.0.0|256|20100712|assigned|b|e-stats",
  "ripencc|DE|ipv4|2.0.1.0|256|20100712|assigned|c|e-stats",
  "ripencc|FR|ipv4|2.0.2.0|512|20100712|assigned|d|e-stats",
  "iana|ZZ|ipv4|10.0.0.0|16777216|19960201|reserved|ietf|iana",
  "apnic|JP|ipv4|11.0.0.0|1024|20100712|allocated|e|e-stats",
  "apnic||ipv4|11.0.4.0|1024||available||e-stats",
  "iana|ZZ|ipv6|::|8|19960801|reserved|ietf|iana",
  "apnic|JP|ipv6|2001:200::|32|19990813|assigned|f|e-stats",
  "ripencc|DE|ipv6|2a00::|22|20060103|assigned|g|e-stats",
];

/** Takes the list from the registries as they answer now. */
const taking = (status: number, body: string) =>
  Effect.gen(function* () {
    const { http, received } = yield* simulate(() => ({ status, body }));
    const services = yield* Layer.build(http);
    const outcome = yield* Effect.result(
      Effect.provideService(NetworkCountries.take, Http, Context.get(services, Http)),
    );
    return { outcome, asked: Array.map(yield* received, ({ url }) => url.href) };
  });

/** How much the memory that is held grows at most while something is done, in bytes. What nobody holds is let go first. */
const growthWhile = <A, E, R>(doing: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    setFlagsFromString("--expose-gc");
    const now = Effect.sync(() => {
      runInNewContext("gc()");
      return process.memoryUsage().heapUsed;
    });
    const before = yield* now;
    const most = yield* Ref.make(before);
    const watcher = yield* Effect.forkChild(
      Effect.forever(
        Effect.andThen(
          TestClock.withLive(Effect.sleep("40 millis")),
          Effect.flatMap(now, (size) => Ref.update(most, Number.max(size))),
        ),
      ),
    );
    yield* doing;
    yield* Fiber.interrupt(watcher);
    return (yield* Ref.get(most)) - before;
  });

/** As many entries as the registries have, each as long as theirs, in the order of their addresses. */
const asLongAsTheirs = listOf(
  Array.flatMap(Array.range(0, 149_999), (index) => {
    const country = index % 3 === 0 ? "DE" : "FR";
    const [high, low] = [Math.floor(index / 256), index % 256];
    return [
      `ripencc|${country}|ipv4|${100 + Math.floor(high / 256)}.${high % 256}.${low}.0|256|20100712|assigned|${String.repeat(32)("a")}|e-stats`,
      `ripencc|${country}|ipv6|2a00:${high.toString(16)}:${low.toString(16)}::|48|20100712|assigned|${String.repeat(32)("a")}|e-stats`,
    ];
  }),
);

/** The rows of a report, with what is in each cell. */
const rowsOf = (name: ReportName, filter: SpanFilter = {}) =>
  Effect.map(inquiry(Reports.view(name, filter)), ({ rows }) =>
    Array.map(rows, (cells) =>
      Array.map(cells, (cell) =>
        cell._tag === "Nothing" ? null : cell._tag === "Network" ? writtenAs(cell.value) : cell.value,
      ),
    ),
  );
const networksIn = (filter: SpanFilter) =>
  Effect.map(rowsOf("turned_away_networks", filter), (rows) =>
    Array.map(rows, ([network, country, , , , , attempts]) => [network, country, attempts]),
  );
const networks = networksIn({});
const today = Effect.map(rowsOf("turned_away"), (rows) => Array.last(rows).pipe(Option.getOrUndefined)?.slice(1));

const times = (ip: string, count: number) =>
  Tallies.use(({ turnAway }) =>
    Effect.forEach(Array.range(1, count), () => turnAway("sign_in", ip), { discard: true }),
  );

const signIn = (ip: string) =>
  Effect.flip(
    Entrance.signIn("customer", { email: Email.make("eve@example.net"), password: Redacted.make("wrong") }),
  ).pipe(Effect.provideService(Actor, guest(ip)));

/** The puzzle that somebody is asked for. */
const askedOf = (ip: string) => Effect.map(Effect.flip(Captcha.check(["signIn"], guest(ip))), ({ puzzle }) => puzzle);

const solves = Effect.fnUntraced(function* (ip: string, puzzle: Puzzle) {
  assert(puzzle._tag === "Work");
  yield* Captcha.check(["signIn"], guest(ip), yield* work(yield* Digest.Digest)(puzzle));
});

layer(World.layer, { buildPerTest: true })("Who was turned away", (test) => {
  test.effect("is counted for failed sign-ins, blocks and unsolved puzzles, by network", () =>
    Effect.gen(function* () {
      yield* signIn("198.51.100.7");
      yield* signIn("198.51.100.200");
      yield* signIn("2001:db8:1:2::3");

      const block = yield* Schema.decodeEffect(BlockInput)({
        subject: { _tag: "Network", at: "203.0.113.0/24", areas: ["customers"] },
        reason: "",
        until: null,
      });
      yield* operation(Blocks.add(block));
      yield* signIn("203.0.113.9");

      // Everybody is asked for a puzzle first. Only whoever never solves it was turned away.
      const { read } = yield* Database;
      yield* askedOf("192.0.2.1");
      yield* solves("192.0.2.200", yield* askedOf("192.0.2.200"));
      const other = yield* askedOf("192.0.3.1");
      yield* write;
      assert.strictEqual(yield* read.$count(tables.turnedAway), 5);
      yield* solves("192.0.3.1", other);
      yield* write;
      assert.strictEqual(yield* read.$count(tables.turnedAway), 4, "nothing is kept of whoever was not turned away");

      assert.deepStrictEqual(yield* today, [3, 1, 1, 5]);
      assert.deepStrictEqual(yield* networks, [
        ["198.51.100.0/24", null, 2],
        ["192.0.2.0/24", null, 1],
        ["203.0.113.0/24", null, 1],
        ["2001:db8:1::/48", null, 1],
      ]);
    }),
  );

  test.effect(
    "is whoever was asked for a puzzle, wherever somebody solves one that another network was asked for",
    () =>
      Effect.gen(function* () {
        const theirs = yield* askedOf("192.0.2.1");
        yield* askedOf("198.51.100.7");
        yield* solves("198.51.100.7", theirs);
        yield* write;
        assert.deepStrictEqual(yield* networks, [["198.51.100.0/24", null, 1]]);
      }),
  );

  test.effect("is nobody who solves on the next day what they were asked for", () =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      yield* World.setRules({ timeZone: "UTC" });
      yield* TestClock.setTime(Date.UTC(2025, 1, 1, 23, 58));
      const puzzle = yield* askedOf("192.0.2.1");
      yield* write;
      assert.strictEqual(yield* read.$count(tables.turnedAway), 1);
      yield* TestClock.adjust("5 minutes");
      yield* solves("192.0.2.1", puzzle);
      yield* write;
      assert.strictEqual(yield* read.$count(tables.turnedAway), 0);
    }),
  );

  test.effect("has no country until the operator wants the list of the registries", () =>
    Effect.gen(function* () {
      yield* times("2.0.1.9", 1);
      yield* write;
      assert.isFalse(yield* inquiry(NetworkCountries.isDue));
      yield* World.setRules({ askForCountries: true });
      assert.isTrue(yield* inquiry(NetworkCountries.isDue));
    }),
  );

  test.effect("is told apart by country once the list of the registries is there", () =>
    Effect.gen(function* () {
      yield* World.setRules({ askForCountries: true });
      assert.isFalse(yield* inquiry(NetworkCountries.isDue), "nobody was turned away");
      yield* times("", 5);
      yield* write;
      assert.isFalse(yield* inquiry(NetworkCountries.isDue), "nobody knows from where");
      yield* times("2.0.1.9", 3);
      yield* times("2.0.3.1", 2);
      yield* times("10.0.0.1", 1);
      yield* times("2001:200:5::1", 4);
      yield* write;
      assert.isTrue(yield* inquiry(NetworkCountries.isDue));

      const { asked, outcome } = yield* taking(200, listOf(usual));
      assert.strictEqual(outcome._tag, "Success");
      assert.deepStrictEqual(asked, ["https://ftp.ripe.net/pub/stats/ripencc/nro-stats/latest/nro-delegated-stats"]);
      assert.deepStrictEqual(yield* networks, [
        [null, null, 5],
        ["2001:200:5::/48", "JP", 4],
        ["2.0.1.0/24", "DE", 3],
        ["2.0.3.0/24", "FR", 2],
        ["10.0.0.0/24", null, 1],
      ]);
      assert.deepStrictEqual(yield* rowsOf("turned_away_countries"), [
        [null, 1, 6, 0, 0, 6],
        ["JP", 1, 4, 0, 0, 4],
        ["DE", 1, 3, 0, 0, 3],
        ["FR", 1, 2, 0, 0, 2],
      ]);

      assert.isFalse(yield* inquiry(NetworkCountries.isDue), "it is new");
      assert.isNotNull((yield* inquiry(Outgoing.view)).countries.askedAt);
      yield* TestClock.adjust("31 days");
      assert.isTrue(yield* inquiry(NetworkCountries.isDue));
      yield* World.setRules({ askForCountries: false });
      assert.isFalse(yield* inquiry(NetworkCountries.isDue));
    }),
  );

  test.effect("keeps the list that is there if a new one cannot be had as a whole", () =>
    Effect.gen(function* () {
      yield* times("2.0.1.9", 1);
      yield* write;
      yield* taking(200, listOf(usual));
      const whole = listOf(usual);
      for (const [status, body] of [
        [503, "Later"],
        [200, ""],
        [200, String.slice(0, -200)(whole)],
        [200, "<!doctype html><title>Moved</title>"],
      ] as const) {
        const { outcome } = yield* taking(status, body);
        assert.strictEqual(outcome._tag, "Failure");
        assert.deepStrictEqual(yield* networks, [["2.0.1.0/24", "DE", 1]]);
      }
    }),
  );

  test.effect("takes of an address that the list names twice what its first entry says", () =>
    Effect.gen(function* () {
      yield* times("2.0.2.9", 1);
      yield* write;
      const { outcome } = yield* taking(
        200,
        listOf([...usual, "ripencc|IT|ipv4|2.0.2.0|256|20100712|assigned|h|e-stats"]),
      );
      assert.strictEqual(outcome._tag, "Success");
      assert.deepStrictEqual(yield* networks, [["2.0.2.0/24", "FR", 1]]);
    }),
  );

  test.effect(
    "is found in a list as long as that of the registries, which never takes more memory than a part of its length",
    () =>
      Effect.gen(function* () {
        yield* times("100.0.3.9", 1);
        yield* times("2a00:0:4::1", 2);
        yield* write;
        const growth = yield* growthWhile(
          Effect.gen(function* () {
            const { outcome } = yield* taking(200, asLongAsTheirs);
            assert.deepStrictEqual(outcome, Result.succeed(300_000));
          }),
        );
        assert.isBelow(growth, asLongAsTheirs.length / 4, `${asLongAsTheirs.length} bytes took ${growth} more`);
        assert.deepStrictEqual(yield* networks, [
          ["2a00:0:4::/48", "FR", 2],
          ["100.0.3.0/24", "DE", 1],
        ]);
        const { read } = yield* Database;
        assert.strictEqual(yield* read.$count(tables.networkCountries), 200_000, "neighbours in a country are one");
      }),
    60_000,
  );

  test.effect("is known by its country alone after 90 days", () =>
    Effect.gen(function* () {
      yield* taking(200, listOf(usual));
      yield* times("2.0.0.1", 2);
      yield* times("2.0.1.1", 3);
      yield* write;
      const long = { from: World.begin };
      yield* TestClock.adjust("89 days");
      yield* times("11.0.0.1", 1);
      yield* write;
      assert.strictEqual((yield* rowsOf("turned_away_networks", long)).length, 3);

      yield* TestClock.adjust("1 day");
      yield* times("11.0.0.1", 1);
      yield* write;
      assert.deepStrictEqual(yield* networksIn(long), [
        [null, "DE", 5],
        ["11.0.0.0/24", "JP", 2],
      ]);
      const countries = Array.map(yield* rowsOf("turned_away_countries", long), Array.take(3));
      assert.deepStrictEqual(countries, [
        ["DE", 0, 5],
        ["JP", 1, 2],
      ]);
    }),
  );

  test.effect("is known by its country alone after 90 days, also if nobody is turned away any more", () =>
    Effect.gen(function* () {
      yield* taking(200, listOf(usual));
      yield* times("2.0.0.1", 2);
      yield* write;
      yield* TestClock.adjust("91 days");
      yield* Tallies.use((tallies) => tallies.forget);
      assert.deepStrictEqual(yield* networksIn({ from: World.begin }), [[null, "DE", 2]]);
    }),
  );

  test.effect("is not told apart by network if a program has very many of them", () =>
    Effect.gen(function* () {
      yield* taking(200, listOf(usual));
      const some = (from: number, to: number) =>
        Effect.forEach(Array.range(from, to), (index) => times(`2001:200:${index.toString(16)}::1`, 1), {
          discard: true,
        });
      yield* some(1, 1200);
      yield* write;
      assert.deepStrictEqual(Array.map(yield* rowsOf("turned_away_countries"), Array.take(3)), [["JP", 1200, 1200]]);

      // On one day there is room for 5,000, and of the others the country is known.
      yield* Effect.forEach(
        [1001, 2001, 3001, 4001, 5001],
        (first) => Effect.andThen(some(first, first + 999), write),
        { discard: true },
      );
      assert.deepStrictEqual(Array.map(yield* rowsOf("turned_away_countries"), Array.take(3)), [["JP", 5000, 6200]]);
      // Whoever is there already goes on to be told apart.
      yield* times("2001:200:1::1", 1);
      yield* write;
      assert.deepStrictEqual(Array.take(yield* networks, 1), [[null, "JP", 1000]]);
      assert.deepInclude(yield* networks, ["2001:200:1::/48", "JP", 2]);
    }),
  );
});
