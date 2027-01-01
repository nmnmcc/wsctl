/** What people, programs and the log are told while something is away that wsctl cannot do without. */
import { NodeHttpClient, NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Exit, Layer, Option, Schedule, Schema, Scope, Stream, String } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { SqlClient } from "effect/sql";

import { catalogs } from "#localization/Catalogs";

import * as TestDatabase from "../support/database.ts";
import { type Environment, freePort, installed, installedBy, isServing, start } from "../support/program.ts";
import { leading } from "../support/valve.ts";

const settled = Layer.mergeAll(NodeServices.layer, NodeHttpClient.layerUndici, TestDatabase.copying);

const Problem = Schema.Struct({ title: Schema.String, status: Schema.Int, detail: Schema.String });

/** Has an installation reach its database through a port that a test can close. */
const through = Effect.fnUntraced(function* (made: Environment) {
  const address = new URL(made["WSCTL_DATABASE_URL"] ?? "");
  const port = yield* freePort;
  return {
    port,
    place: `${address.searchParams.get("host")}/.s.PGSQL.${address.searchParams.get("port") ?? "5432"}`,
    name: String.slice(1)(address.pathname),
    env: {
      ...made,
      WSCTL_PORT: `${yield* freePort}`,
      WSCTL_DATABASE_URL: `postgres://${made["USER"]}@127.0.0.1:${port}${address.pathname}`,
    },
  };
});

/** Serves, and answers the lines of the log, to which others are added as they are written. */
const logged = Effect.fnUntraced(function* (env: Environment) {
  const running = yield* start(["serve"], env);
  const log = Array.empty<string>();
  yield* Effect.forkScoped(
    Stream.runForEach(running.stdout.pipe(Stream.decodeText, Stream.splitLines), (line) =>
      Effect.sync(() => log.push(line)),
    ),
  );
  yield* served(env);
  return { running, log };
});

const served = (env: Environment) =>
  Effect.retry(isServing(env), { schedule: Schedule.spaced("100 millis"), times: 300 });

layer(settled, { timeout: "2 minutes", excludeTestServices: true })("While its database is away", (it) => {
  it.effect(
    "wsctl says so to everyone who asks, and in the log once, and goes on by itself",
    () =>
      Effect.gen(function* () {
        const { env, place, port } = yield* through(yield* installedBy("."));
        const way = yield* Scope.make();
        yield* Scope.provide(leading(port, place), way);
        const { log } = yield* logged(env);

        const asked = (path: string, language = "de") =>
          HttpClient.get(`http://127.0.0.1:${env.WSCTL_PORT}${path}`, { headers: { "accept-language": language } });
        // The store of a new installation is closed until staff open it.
        const isUsed = Effect.flatMap(asked("/admin/login"), HttpClientResponse.filterStatusOk);
        yield* isUsed;

        const before = log.length;
        yield* Scope.close(way, Exit.void);
        for (const path of ["/", "/store", "/admin", "/admin/login", "/look/colors.css"]) {
          const answer = yield* asked(path);
          assert.strictEqual(answer.status, 503, path);
          assert.isDefined(answer.headers["retry-after"], path);
          const text = yield* answer.text;
          assert.include(text, catalogs.de.denial.unavailable, path);
          assert.notInclude(text, "127.0.0.1", path);
          assert.strictEqual(answer.headers["content-language"], "de", path);
        }
        // Whoever has been there before knows the page by the name of the company.
        assert.include(yield* Effect.flatMap(asked("/"), ({ text }) => text), "Example Hosting");
        for (const path of ["/api/store/currencies", "/api/staff/invoices"]) {
          const answer = yield* asked(path, "fr");
          assert.strictEqual(answer.status, 503, path);
          assert.isDefined(answer.headers["retry-after"], path);
          assert.deepStrictEqual(yield* HttpClientResponse.schemaBodyJson(Problem)(answer), {
            title: "Service Unavailable",
            status: 503,
            detail: catalogs.fr.denial.unavailable,
          });
        }

        yield* Effect.sleep("7 seconds");
        const about = Array.filter(Array.drop(log, before), (line) => !String.includes("Sent HTTP response")(line));
        assert.lengthOf(about, 1, Array.join(about, "\n"));
        assert.include(about[0] ?? "", "level=ERROR");
        assert.match(
          about[0] ?? "",
          new RegExp(
            `message="The database cannot be used at 127\\.0\\.0\\.1:${port} \\([^)]+\\)\\. Start PostgreSQL there`,
          ),
        );

        yield* leading(port, place);
        yield* served(env);
        yield* isUsed;
        const back = yield* Effect.sync(() => Array.filter(log, String.includes("The database is back"))).pipe(
          Effect.repeat({ until: Array.isArrayNonEmpty, schedule: Schedule.spaced("1 second"), times: 60 }),
        );
        assert.lengthOf(back, 1);
        assert.match(back[0] ?? "", /level=INFO .*The database is back after (?:\d+m )?\d+s/);
      }),
    120_000,
  );

  it.effect(
    "wsctl ends in good time, also in the middle of a job",
    () =>
      Effect.gen(function* () {
        const { env, name, place, port } = yield* through(yield* installed);
        const way = yield* Scope.make();
        yield* Scope.provide(leading(port, place), way);
        const context = yield* Layer.build(TestDatabase.layerOf(name));
        const { running } = yield* Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          // So the daily work is ordered as soon as wsctl serves, at whatever hour, and waits there for the invoices.
          yield* sql`insert into settings (key, value) values ('settings', '{"dailyHour": 0}')`;
          yield* Effect.forkScoped(sql.withTransaction(Effect.andThen(sql`lock table invoices`, Effect.never)));
          const serving = yield* logged(env);
          yield* TestDatabase.blocked;
          return serving;
        }).pipe(Effect.provideContext(context));

        yield* Scope.close(way, Exit.void);
        const end = yield* Effect.timeoutOption(running.kill(), "30 seconds");
        assert.isTrue(Option.isSome(end));
      }),
    120_000,
  );
});

layer(settled, { timeout: "2 minutes", excludeTestServices: true })("While it begins", (it) => {
  it.effect(
    "wsctl does not take a database for one that is away because it is busy itself",
    () =>
      Effect.gen(function* () {
        const { env, place, port } = yield* through(yield* installed);
        // Whoever connects just before the pages are loaded hears the answer only after that, and gives up by then.
        yield* leading(port, place, "500 millis");
        const { log } = yield* logged({ ...env, WSCTL_DATABASE_URL: `${env.WSCTL_DATABASE_URL}?connect_timeout=2` });
        yield* Effect.sleep("1 second");
        assert.deepStrictEqual(Array.filter(log, String.includes("level=ERROR")), []);
      }),
    120_000,
  );
});
