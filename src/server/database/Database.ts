/**
 * Access to the database.
 *
 * `read` reads. Only `Writer` writes, and only `transaction` provides it, so
 * that every change is part of a transaction. What breaks a rule that the
 * database enforces comes out of the transaction as `Refused`; every other
 * failure of the database is a defect.
 */
import type { SQL } from "drizzle-orm";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors";
import type { QueryEffectHKTBase } from "drizzle-orm/effect-core/query-effect";
import { PgDialect, type PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { PgEffectDatabase } from "drizzle-orm/pg-core/effect/db";
import { Array, Cause, Context, Effect, Layer, Option, Predicate, Schedule, Schema, Stream, String } from "effect";
import { SqlClient, SqlError } from "effect/sql";

import { Refused, StoredRule } from "#domain/Errors";

import { partOf } from "../Sent.ts";
import { apart, repeatable } from "./Changes.ts";
import type { relations } from "./relations.ts";

/** The parts of PostgreSQL that the migrations ask for. Some systems have them in a package of its own. */
export const extensions = ["btree_gist", "pg_trgm"] as const;

/** How a query fails. */
export type Failure = EffectDrizzleQueryError | SqlError.SqlError;

interface QueryKind extends QueryEffectHKTBase {
  readonly error: EffectDrizzleQueryError;
  readonly context: never;
}

/** What comes of a statement that returns no rows. Each way to connect says it differently, and nobody asks. */
interface ResultKind extends PgQueryResultHKT {
  readonly type: object;
}

type Drizzle = PgEffectDatabase<QueryKind, ResultKind, typeof relations>;

/** Writes and runs the queries, on whatever connects to PostgreSQL. */
export class Queries extends Context.Service<Queries, Drizzle>()("wsctl/server/database/Queries") {}

const isFailure = (error: unknown): error is Failure =>
  SqlError.isSqlError(error) || Predicate.isTagged(error, "EffectDrizzleQueryError");

/** Drizzle keeps what the client reported as the cause of its own error. */
const reasonOf = (failure: Failure): Option.Option<SqlError.SqlErrorReason> =>
  SqlError.isSqlError(failure)
    ? Option.some(failure.reason)
    : Option.liftPredicate(failure.cause, Cause.isCause).pipe(
        Option.flatMap(Cause.findErrorOption),
        Option.filter(SqlError.isSqlError),
        Option.map((error) => error.reason),
      );

const Violation = Schema.Struct({
  code: Schema.String,
  constraint: Schema.optional(Schema.String),
  /** Has the value that refers to nothing, in the words `Key (server_id)=(…) is not present in table "servers".` */
  detail: Schema.optional(Schema.String),
});

/** Whether a record was to be deleted that others need, and not one to be written that needs what is not there. */
const isDeletion = (error: unknown): boolean =>
  isFailure(error) && !SqlError.isSqlError(error) && String.startsWith("delete")(error.query);

/** The rule that the database found broken, if people can run into it. */
const refusalOf = (error: unknown): Option.Option<Effect.Effect<Refused>> =>
  Option.liftPredicate(error, isFailure).pipe(
    Option.flatMap(reasonOf),
    Option.flatMap((reason) => Schema.decodeUnknownOption(Violation)(reason.cause)),
    Option.flatMap(({ code, constraint, detail = "" }) => {
      if (Schema.is(StoredRule)(constraint)) return Option.some(Effect.succeed(new Refused({ rule: constraint })));
      if (code !== "23503") return Option.none();
      if (isDeletion(error)) return Option.some(Effect.succeed(new Refused({ rule: "in_use" })));
      const values = Array.map(
        Array.fromIterable(String.matchAll(/=\(([^)]*)\)/gu)(detail)),
        ([, value = ""]) => value,
      );
      return Option.some(Effect.map(partOf(values), (part) => new Refused({ rule: "reference_missing", ...part })));
    }),
  );

/** Whether something failed only because others wanted the same at the same time. */
export const lostRace = (error: unknown): boolean =>
  isFailure(error) &&
  Option.exists(reasonOf(error), ({ _tag }) => _tag === "DeadlockError" || _tag === "SerializationError");

const Complaint = Schema.Struct({ message: Schema.NonEmptyString });

/** What PostgreSQL said of a query that failed, if it did. */
export const complaintOf = (error: unknown): Option.Option<string> =>
  Option.liftPredicate(error, isFailure).pipe(
    Option.flatMap(reasonOf),
    Option.flatMap(({ cause }) => Schema.decodeUnknownOption(Complaint)(cause)),
    Option.map(({ message }) => message),
  );

const Coded = Schema.Struct({ code: Schema.String });

/** The code by which PostgreSQL tells why it did not do something, or nothing if it was not PostgreSQL that said so. */
export const codeOf = ({ cause }: SqlError.SqlErrorReason): string =>
  Option.match(Schema.decodeUnknownOption(Coded)(cause), { onNone: () => "", onSome: ({ code }) => code });

/** Whether nothing can be asked of the database: nobody answers or lets wsctl in, it has no room, or it is ending. */
const isSilence = (reason: SqlError.SqlErrorReason): boolean =>
  reason._tag === "ConnectionError" || reason._tag === "AuthenticationError" || /^(?:53|57P)/u.test(codeOf(reason));

/** So many errors are looked through that stand behind each other. None that wsctl makes comes near it. */
const deepest = 8;

/**
 * Why the database could not be asked, if that is what stands behind a failure. Whoever tells of it has another error
 * around it, or several beside each other.
 */
export const silenceIn = (error: unknown, depth = 0): Option.Option<SqlError.SqlErrorReason> => {
  if (depth > deepest) return Option.none();
  const within = (inner: unknown) => silenceIn(inner, depth + 1);
  if (Cause.isCause(error)) {
    return Array.findFirst(error.reasons, (reason) =>
      reason._tag === "Fail" ? within(reason.error) : reason._tag === "Die" ? within(reason.defect) : Option.none(),
    );
  }
  if (isFailure(error)) return Option.filter(reasonOf(error), isSilence);
  return Predicate.hasProperty(error, "cause") ? within(error.cause) : Option.none();
};

const isOwn = <E>(error: E): error is Exclude<E, Failure> => !isFailure(error);

/** An error of the operation itself passes; one of the database is a broken rule or a defect. */
export const explain = <E>(error: E): Effect.Effect<never, Exclude<E, Failure> | Refused> =>
  isOwn(error)
    ? Effect.fail(error)
    : Option.match(refusalOf(error), { onNone: () => Effect.die(error), onSome: Effect.flip });

/**
 * The first lock of everyone who changes something, taken while they hold no other. An update takes it before all others as
 * well, and has it to itself. So it waits only for changes that are under way and need nothing from it, and whoever comes
 * later waits with nothing in hand that it could want. A transaction that sees the database as it is at one moment does so
 * from its first query on, and this is none.
 */
export const entering = SqlClient.SqlClient.use((sql) => sql`lock table versions in row share mode`);

/** Changes the database as part of a transaction. */
export class Writer extends Context.Service<
  Writer,
  Pick<Drizzle, "select" | "query" | "insert" | "update" | "delete" | "$count" | "with" | "$with">
>()("wsctl/server/database/Writer") {}

export class Database extends Context.Service<
  Database,
  {
    readonly read: Pick<
      Drizzle,
      "select" | "selectDistinct" | "selectDistinctOn" | "query" | "$count" | "with" | "$with"
    >;
    /** The rows of a query one after the other, for tables that are too long to be in memory as a whole. */
    readonly stream: (query: SQL) => Stream.Stream<unknown>;
    /**
     * Runs an operation in one transaction. It must do nothing but read and
     * write the database, for it runs again if it loses a race.
     */
    readonly transaction: <A, E, R>(
      operation: Effect.Effect<A, E, R>,
    ) => Effect.Effect<A, Exclude<E, Failure> | Refused, Exclude<R, Writer>>;
    /**
     * Has everything that is read find the database as it is at one moment, whatever others change meanwhile. It keeps a
     * connection for itself until then, so nothing is made or sent in it, and nothing asks while it reads a `stream`.
     */
    readonly snapshot: <A, E, R>(reading: Effect.Effect<A, E, R>) => Effect.Effect<A, E | SqlError.SqlError, R>;
    /** Has the rules looked at now that otherwise wait for the end of the transaction, as for one that is to be undone. */
    readonly hold: Effect.Effect<void, Failure, Writer>;
  }
>()("wsctl/server/database/Database") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const client = yield* Queries;
      const enter = Effect.provideService(entering, SqlClient.SqlClient, sql);
      return Database.of({
        read: client,
        stream: (query) => {
          const { params, sql: text } = new PgDialect().sqlToQuery(query);
          return Stream.orDie(sql.unsafe(text, params).stream);
        },
        transaction: (operation) =>
          enter.pipe(
            Effect.andThen(operation),
            Effect.provideService(Writer, client),
            repeatable,
            sql.withTransaction,
            Effect.retry({
              while: lostRace,
              times: 3,
              schedule: Schedule.jittered(Schedule.exponential("20 millis")),
            }),
            Effect.catch(explain),
            apart,
          ),
        // What is remembered may be from before that moment.
        snapshot: (reading) =>
          reading.pipe(
            sql.withTransaction,
            Effect.provideService(SqlClient.BeginTransaction, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"),
            apart,
          ),
        hold: Effect.asVoid(Effect.andThen(Writer, sql`set constraints all immediate`)),
      });
    }),
  );
}

/** Reads what has to agree with itself, as a document does, at one moment. */
export const atOnce = <A, E, R>(reading: Effect.Effect<A, E, R>) => Database.use(({ snapshot }) => snapshot(reading));
