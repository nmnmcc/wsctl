/** What an update and those who work with the tables meanwhile have of each other. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import {
  Array,
  type Config,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Number,
  Ref,
  Schedule,
  Struct,
} from "effect";
import { SqlClient, type SqlError } from "effect/sql";

import { Database } from "#server/database/Database";
import * as Postgres from "#server/database/Postgres";

import * as TestDatabase from "../support/database.ts";
import { type Environment, meddle, release, run, withDatabase } from "../support/program.ts";

const settled = Layer.mergeAll(NodeServices.layer, TestDatabase.copying);

/** An installation of an earlier version, whose tables have all that this one knows. */
const earlier = Effect.gen(function* () {
  const name = yield* TestDatabase.copy;
  const env = yield* withDatabase(name);
  yield* meddle(env, (sql) => sql`insert into versions (version) values ('0.0.1') returning id`);
  return { env, context: yield* Layer.build(Layer.provideMerge(Postgres.layer, TestDatabase.layerOf(name))) };
});

const tables = (sql: SqlClient.SqlClient) =>
  Effect.map(
    sql<{ name: string }>`
      select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname = 'public'
    `,
    Array.map(Struct.get("name")),
  );

/** How often PostgreSQL has had to end somebody, as otherwise nobody could have gone on. */
const deadlocks = (env: Environment) =>
  Effect.map(
    meddle(
      env,
      (sql) => sql<{ count: number }>`
        select deadlocks::int as count from pg_stat_database where datname = current_database()
      `,
    ),
    Array.map(Struct.get("count")),
  );

/** Has somebody in the middle of changing something go on with it once an update waits for them, and answers the update. */
const changedMeanwhile = Effect.fnUntraced(function* (
  goOn: (sql: SqlClient.SqlClient, env: Environment) => Effect.Effect<unknown, Config.ConfigError | SqlError.SqlError>,
) {
  const { context, env } = yield* earlier;
  const sql = Context.get(context, SqlClient.SqlClient);
  const { transaction } = Context.get(context, Database);
  const [isBegun, isAwaited] = [yield* Deferred.make<void>(), yield* Deferred.make<void>()];
  const runs = yield* Ref.make(0);
  const changing = yield* Effect.forkScoped(
    transaction(
      Effect.gen(function* () {
        yield* Ref.update(runs, Number.increment);
        yield* sql`select from customers for update`;
        yield* Deferred.succeed(isBegun, undefined);
        yield* Deferred.await(isAwaited);
        yield* goOn(sql, env);
      }),
    ),
  );
  yield* Deferred.await(isBegun);
  const updating = yield* Effect.forkScoped(run(["migrate"], env));
  yield* Effect.provideContext(TestDatabase.blocked, context);
  yield* Deferred.succeed(isAwaited, undefined);
  const { code, err } = yield* Fiber.join(updating);
  yield* Fiber.join(changing);
  return { code, err, runs: yield* Ref.get(runs), deadlocks: yield* deadlocks(env) };
});

layer(settled, { excludeTestServices: true })("While tables are brought up to date", (it) => {
  it.effect(
    "whoever is in the middle of changing something comes to an end with it, whatever tables that takes",
    () =>
      Effect.gen(function* () {
        const came = yield* changedMeanwhile((sql) =>
          Effect.flatMap(
            tables(sql),
            Effect.forEach((name) => sql.unsafe(`delete from ${name} where false`)),
          ),
        );
        assert.deepStrictEqual(came, { err: "", code: 0, runs: 1, deadlocks: [0] });
      }),
    60_000,
  );

  it.effect(
    "the same goes for whoever waits for somebody else meanwhile, which PostgreSQL does not see",
    () =>
      Effect.gen(function* () {
        // Tries are counted beside the transaction that they belong to.
        const came = yield* changedMeanwhile((_, env) => meddle(env, (sql) => sql`delete from tries where false`));
        assert.deepStrictEqual(came, { err: "", code: 0, runs: 1, deadlocks: [0] });
      }),
    60_000,
  );

  it.effect(
    "whoever reads does not stand in the way, in whatever order that is",
    () =>
      Effect.gen(function* () {
        const { context, env } = yield* earlier;
        const sql = Context.get(context, SqlClient.SqlClient);
        const { snapshot } = Context.get(context, Database);
        const next = yield* release("99.0.0", {
          migrations: {
            // PostgreSQL looks for a deadlock only once somebody has waited for a second.
            "29990101000000_slow": Array.join(
              [
                "alter table admins add column nickname text;",
                "select pg_sleep(2);",
                "alter table departments add column nickname text;",
              ],
              "--> statement-breakpoint\n",
            ),
          },
        });
        const [isBegun, isReached] = [yield* Deferred.make<void>(), yield* Deferred.make<void>()];
        const reading = yield* Effect.forkScoped(
          snapshot(
            Effect.gen(function* () {
              yield* sql`select from departments`;
              yield* Deferred.succeed(isBegun, undefined);
              yield* Deferred.await(isReached);
              yield* Effect.forEach(yield* tables(sql), (name) => sql.unsafe(`select from ${name}`), { discard: true });
            }),
          ),
        );
        yield* Deferred.await(isBegun);
        const updating = yield* Effect.forkScoped(run(["migrate"], env, next));
        yield* sql`
          select from pg_locks where mode = 'AccessExclusiveLock' and relation in ('admins'::regclass, 'departments'::regclass)
        `.pipe(Effect.repeat({ while: Array.isReadonlyArrayEmpty, schedule: Schedule.spaced("50 millis") }));
        yield* Deferred.succeed(isReached, undefined);
        const updated = yield* Fiber.join(updating);
        assert.deepStrictEqual({ err: updated.err, code: updated.code }, { err: "", code: 0 });
        assert.isTrue(Exit.isFailure(yield* Fiber.await(reading)));
        assert.deepStrictEqual(yield* deadlocks(env), [0]);
      }),
    60_000,
  );
});
