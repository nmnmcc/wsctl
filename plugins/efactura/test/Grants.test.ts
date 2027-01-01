import { assert, layer } from "@effect/vitest";
import { Ids, Tables } from "@nmnmcc/wsctl/plugin";
import { database, failureOf } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Layer, String } from "effect";
import { TestClock } from "effect/testing";

import { efactura } from "../src/EFactura.ts";
import { grants } from "../src/Tables.ts";
import { anaf, clientSecret } from "./anaf.ts";
import { invoice, now } from "./documents.ts";

/** One that ANAF was never sent. To ask for it takes a token, and changes nothing. */
const record = {
  id: Ids.ClearanceId.make("019b3a5e-0000-7000-8000-0000000000aa"),
  document: invoice,
  content: "",
  memory: null,
  writtenAt: now,
  reference: "",
};

/** Lets time pass for as long as something takes, as the driver waits for what another worker writes. */
const meanwhile = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.raceFirst(
    effect,
    Effect.forever(Effect.andThen(TestClock.withLive(Effect.sleep("5 millis")), TestClock.adjust("1 second"))),
  );

/** wsctl, connected to an ANAF of its own. */
const connected = Effect.gen(function* () {
  yield* TestClock.setTime(DateTime.toEpochMillis(now));
  const played = yield* anaf;
  const context = yield* Layer.build(played.services);
  const open = (more: Readonly<Record<string, string>> = {}) =>
    Effect.provide(efactura.open({ ...played.settings, ...more }), context);
  const { progress, trial } = yield* open();
  return {
    ...played,
    open,
    trial,
    ask: Effect.asVoid(progress([record])),
    /** The refresh tokens that were used so far. */
    used: Effect.map(
      played.requests,
      Array.flatMap(({ said }) => (said["refresh_token"] === undefined ? [] : [said["refresh_token"]])),
    ),
  };
});

const tables = database(new URL("../drizzle", import.meta.url));

layer(tables)("The tokens of ANAF", (it) => {
  it.effect("are kept, and renewed with the newest one after half of their time", () =>
    Effect.gen(function* () {
      const { ask, open, settings, used } = yield* connected;
      yield* ask;
      yield* TestClock.adjust("44 days");
      yield* ask;
      const again = yield* open();
      yield* again.progress([record]);
      assert.deepStrictEqual(yield* used, [settings.refreshToken]);

      yield* TestClock.adjust("2 days");
      yield* ask;
      yield* ask;
      yield* TestClock.adjust("46 days");
      yield* ask;
      const [, second = "", third = "", ...others] = yield* used;
      assert.match(second, /^refresh-\d+-1$/u);
      assert.match(third, /^refresh-\d+-2$/u);
      assert.deepStrictEqual(others, []);
    }),
  );

  it.effect("are sealed in the database, and in no failure", () =>
    Effect.gen(function* () {
      const { ask, ends, settings } = yield* connected;
      yield* ask;
      const { read } = yield* Tables.Database;
      const rows = yield* Effect.orDie(read.select().from(grants));
      assert.isAbove(rows.length, 0);
      const secrets = ["access-", "refresh-", "entered-", clientSecret];
      const kept = Array.map(rows, ({ mark, tokens }) => mark + new TextDecoder("latin1").decode(tokens));
      yield* ends("refresh");
      yield* ends("access");
      const { detail } = yield* meanwhile(failureOf(ask));
      for (const secret of [...secrets, settings.refreshToken])
        for (const text of [...kept, detail]) assert.notInclude(text, secret);
    }),
  );

  it.effect("go on working while ANAF gives no new ones, until they end", () =>
    Effect.gen(function* () {
      const { ask, meets } = yield* connected;
      yield* ask;
      yield* TestClock.adjust("60 days");
      yield* meets({ token: "unreached" });
      yield* ask;
      yield* TestClock.adjust("31 days");
      assert.strictEqual((yield* failureOf(ask)).reason, "Unreachable");
      yield* meets({ token: () => new Response("<html></html>", { status: 502 }) });
      assert.strictEqual((yield* failureOf(ask)).reason, "Unreachable");
      yield* meets({});
      yield* ask;
    }),
  );

  it.effect("are asked for once more if the answer that had them was lost", () =>
    Effect.gen(function* () {
      const { ask, meets, settings, used } = yield* connected;
      yield* meets({ token: "lost" });
      assert.strictEqual((yield* failureOf(ask)).reason, "Unreachable");
      yield* meets({});
      yield* ask;
      assert.deepStrictEqual(yield* used, [settings.refreshToken, settings.refreshToken]);

      // Later as well, with the one that is there.
      yield* TestClock.adjust("91 days");
      yield* meets({ token: "lost" });
      assert.strictEqual((yield* failureOf(ask)).reason, "Unreachable");
      yield* meets({});
      yield* ask;
      const [third, fourth] = Array.drop(yield* used, 2);
      assert.strictEqual(third, fourth);
    }),
  );

  it.effect("are asked for with the one that staff have entered if a later one does not count", () =>
    Effect.gen(function* () {
      const { ask, meets, settings, used } = yield* connected;
      yield* ask;
      yield* TestClock.adjust("91 days");
      yield* meets({
        token: () => Response.json({ error: "invalid_grant" }, { status: 400 }),
      });
      yield* meanwhile(failureOf(ask));
      assert.strictEqual((yield* used)[2], settings.refreshToken);
    }),
  );

  it.effect("end with words for the staff that somebody has to sign in, and begin with what they enter then", () =>
    Effect.gen(function* () {
      const { accepts, ask, ends, open, used } = yield* connected;
      yield* ask;
      yield* TestClock.adjust("60 days");
      yield* ends("refresh");
      // What is there still works, and ANAF is not asked with every request.
      yield* meanwhile(ask);
      const tries = (yield* used).length;
      yield* ask;
      assert.strictEqual((yield* used).length, tries);
      yield* TestClock.adjust("31 days");
      const { detail, reason } = yield* meanwhile(failureOf(ask));
      assert.strictEqual(reason, "Refused");
      assert.strictEqual(
        detail,
        "ANAF does not let wsctl in any more. Somebody has to sign in at ANAF with the qualified certificate again and enter the new refresh token. ANAF says: invalid_grant: The refresh token has ended.",
      );

      yield* accepts("signed-in-again");
      const renewed = yield* open({ refreshToken: "signed-in-again" });
      yield* renewed.trial;
      yield* renewed.progress([record]);
      assert.include(yield* used, "signed-in-again");
    }),
  );

  it.effect("are renewed when ANAF turns one away before its time", () =>
    Effect.gen(function* () {
      const { ask, ends, says, used } = yield* connected;
      yield* ask;
      yield* ends("access");
      yield* ask;
      assert.strictEqual((yield* used).length, 2);
      yield* says(({ call }) => (String.endsWith("/token")(call) ? undefined : new Response("", { status: 401 })));
      const { detail, reason } = yield* failureOf(ask);
      assert.strictEqual(reason, "Refused");
      assert.match(detail, /SPV/u);
    }),
  );

  it.effect("are renewed by one of several workers, while the others go on with what is there", () =>
    Effect.gen(function* () {
      const { ask, rotates, settings, used } = yield* connected;
      yield* ask;
      yield* rotates;
      yield* TestClock.adjust("46 days");
      yield* Effect.all([ask, ask, ask, ask], { concurrency: "unbounded" });
      const [first, second, ...others] = yield* used;
      assert.strictEqual(first, settings.refreshToken);
      assert.match(second ?? "", /^refresh-/u);
      assert.deepStrictEqual(others, []);
      yield* TestClock.adjust("2 hours");
      yield* ask;
      assert.strictEqual((yield* used).length, 2);
    }),
  );

  it.effect("are there for two workers who ask at once", () =>
    Effect.gen(function* () {
      const { ask, rotates, trial, used } = yield* connected;
      yield* Effect.all([ask, trial], { concurrency: "unbounded" });
      yield* ask;
      yield* TestClock.adjust("46 days");
      // Even if a refresh token counted only once, the second would get what the first has got.
      yield* rotates;
      const before = (yield* used).length;
      yield* meanwhile(Effect.all([trial, trial], { concurrency: "unbounded" }));
      const [first, second] = Array.drop(yield* used, before);
      assert.strictEqual(first, second);
      yield* ask;
    }),
  );

  it.effect("are tried with a new one when staff test the connection", () =>
    Effect.gen(function* () {
      const { ask, ends, files, trial } = yield* connected;
      yield* trial;
      yield* ends("refresh");
      yield* ask;
      assert.strictEqual((yield* meanwhile(failureOf(trial))).reason, "Refused");
      assert.deepStrictEqual(yield* files, []);
    }),
  );
});
