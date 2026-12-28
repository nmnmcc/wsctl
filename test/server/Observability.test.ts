import { assert, describe, it } from "@effect/vitest";
import {
  Array,
  Cause,
  Effect,
  Exit,
  Layer,
  Logger,
  type LogLevel,
  Metric,
  MutableHashMap,
  Option,
  Redacted,
  References,
  Schema,
  String,
  Struct,
} from "effect";
import { HttpEffect, HttpRouter, HttpServer } from "effect/http";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware } from "effect/http-api";
import { SqlError } from "effect/sql";
import { TestClock } from "effect/testing";

import { NotFound } from "#domain/Errors";
import { calls, measured } from "#server/Measures";
import * as Observability from "#server/Observability";
import * as Outages from "#server/Outages";

const api = HttpApi.make("test").add(
  HttpApiGroup.make("numbers")
    .add(
      HttpApiEndpoint.get("wrong", "/wrong", { success: Schema.Struct({ count: Schema.Int }) }),
      HttpApiEndpoint.get("missing", "/missing", { error: NotFound }),
    )
    .middleware(HttpApiMiddleware.ProblemDetails),
);

const numbers = HttpApiBuilder.group(api, "numbers", (handlers) =>
  handlers.handle("wrong", () => Effect.succeed({ count: 0.5 })).handle("missing", () => Effect.fail(new NotFound())),
);

/** The status of an answer, and what was logged as an error meanwhile. */
const ask = (path: string) =>
  Effect.gen(function* () {
    const logged = Array.empty<string>();
    const logger = Logger.make(({ cause, logLevel }) => {
      if (logLevel === "Error") logged.push(Cause.pretty(cause));
    });
    const answer = yield* HttpRouter.toHttpEffect(
      HttpApiBuilder.layer(api).pipe(
        Layer.provide(numbers),
        Layer.provide([HttpApiMiddleware.layerProblemDetails(), HttpServer.layerServices]),
      ),
    );
    const services = yield* Layer.build(Layer.merge(Observability.reports, Logger.layer([logger])));
    const response = yield* Effect.promise(() =>
      HttpEffect.toWebHandler(answer)(new Request(new URL(path, "http://localhost")), services),
    );
    return { status: response.status, logged };
  }).pipe(Effect.scoped);

const call = (host: string) => measured(calls, (exit) => ({ host, answered: Exit.isSuccess(exit) ? "yes" : "no" }));
const stateOf = (host: string, answered: string) =>
  Effect.map(Metric.value(Metric.withAttributes(calls, { host, answered })), Struct.pick(["count", "sum"]));

/** What the log has at a level of what is said, if something stands between the two. */
const toldAt = (level: LogLevel.LogLevel, between: typeof Observability.discreet) =>
  Effect.fnUntraced(function* <A, E, R>(saying: Effect.Effect<A, E, R>) {
    const lines = Array.empty<string>();
    const log = Logger.make(({ logLevel, message }) => void lines.push(`${logLevel} ${globalThis.String(message)}`));
    yield* saying.pipe(
      Effect.provideService(Logger.CurrentLoggers, new Set([between([log])])),
      Effect.provideService(Outages.Away, MutableHashMap.empty()),
      Effect.provideService(References.MinimumLogLevel, level),
    );
    return lines;
  });

describe("Whoever runs wsctl", () => {
  it.effect("reads in the log why a request failed, but nothing of what the rules answer", () =>
    Effect.gen(function* () {
      const wrong = yield* ask("/wrong");
      assert.strictEqual(wrong.status, 500);
      assert.lengthOf(wrong.logged, 1);
      assert.include(Array.join(wrong.logged, "\n"), "count");
      assert.deepStrictEqual(yield* ask("/missing"), { status: 404, logged: [] });
    }),
  );

  it.effect("sees how long things took, by what came of them", () =>
    Effect.gen(function* () {
      yield* Effect.sleep("2 seconds").pipe(call("a.test"), Effect.forkChild);
      yield* Effect.fail("no").pipe(call("b.test"), Effect.ignore);
      yield* Effect.yieldNow;
      yield* TestClock.adjust("2 seconds");
      assert.deepStrictEqual(yield* stateOf("a.test", "yes"), { count: 1, sum: 2 });
      assert.deepStrictEqual(yield* stateOf("b.test", "no"), { count: 1, sum: 0 });
    }),
  );

  it.effect("reads one message in each line, and beside it by their names what else is said", () =>
    Effect.gen(function* () {
      const lines = Array.empty<string>();
      const log = Logger.map(
        Observability.line,
        (line) => void lines.push(String.replace(/^.* fiber=\S+ /u, "")(line)),
      );
      yield* Effect.gen(function* () {
        yield* Effect.logWarning("Nobody answered", { reason: "Unreachable", detail: "No route." });
        yield* Effect.logWarning("Something failed", new Error("Why not"));
        yield* Effect.logInfo("A mail", { to: "ada@example.com" });
        yield* Effect.annotateLogs(Effect.logInfo("The daily work is done"), { failures: 0 });
      }).pipe(Effect.provideService(Logger.CurrentLoggers, new Set([log])));
      assert.deepStrictEqual(lines, [
        'message="Nobody answered" reason=Unreachable detail="No route."',
        'message="Something failed" reason="Why not"',
        'message="A mail" to=ada@example.com',
        'message="The daily work is done" failures=0',
      ]);
    }),
  );

  it.effect("reads that the database is away, and with the details also what has failed for it", () =>
    Effect.gen(function* () {
      const cause = { message: "connect ECONNREFUSED 127.0.0.1:5432" };
      const lost = new SqlError.SqlError({ reason: new SqlError.ConnectionError({ cause, message: "lost" }) });
      const address = Option.some(Redacted.make("postgres://ada:geheim@localhost/wsctl"));
      const read = (level: LogLevel.LogLevel) =>
        Effect.gen(function* () {
          yield* Effect.logError("A job could not be taken up", Cause.die(new Error("Failed", { cause: lost })));
          yield* Effect.logWarning(lost);
          yield* Effect.logWarning("Something else");
        }).pipe(toldAt(level, (loggers) => Observability.calm(address, loggers)));
      const away =
        "Error The database cannot be used at localhost:5432 (connect ECONNREFUSED 127.0.0.1:5432). Start PostgreSQL there, or correct WSCTL_DATABASE_URL.";
      assert.deepStrictEqual(yield* read("Info"), [away, "Warn Something else"]);
      const whole = yield* read("Debug");
      assert.lengthOf(whole, 4);
      assert.deepStrictEqual(Array.take(whole, 2), [away, "Debug A job could not be taken up"]);
    }),
  );

  it.effect("hears of a warning that is for whoever writes pages only with the details", () =>
    Effect.gen(function* () {
      const said = Effect.andThen(Effect.logWarning("Its state holds a secret"), Effect.logError("It failed"));
      assert.deepStrictEqual(yield* said.pipe(toldAt("Info", Observability.discreet)), ["Error It failed"]);
      assert.deepStrictEqual(yield* said.pipe(toldAt("Debug", Observability.discreet)), [
        "Debug Its state holds a secret",
        "Error It failed",
      ]);
    }),
  );
});
