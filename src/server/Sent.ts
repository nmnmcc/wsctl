/**
 * What a call was sent, for whoever does not find a record that it names. So the answer says which part of it names that
 * record, however deep in wsctl it was looked for, and nobody passes on where an ID has come from.
 */
import { Array, Context, Effect, MutableRef, Record, Schema } from "effect";
import { type Statement, Statement as Statements } from "effect/sql";

import { hasParts } from "#domain/Parts";

/** The body of the call in JSON, or nothing where no call is under way. */
const Sent = Context.Reference<Effect.Effect<unknown>>("wsctl/server/Sent", {
  defaultValue: () => Effect.succeed(null),
});

/** Answers a call that was sent something. It is only read if somebody asks where an ID stands in it. */
export const answeringTo =
  (body: Effect.Effect<unknown>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.provideService(effect, Sent, body);

/** What a value has in it, each with its name or its number. */
const partsOf = (value: unknown): ReadonlyArray<readonly [string, unknown]> =>
  Array.isArray(value)
    ? Array.map(value, (part, index) => [`${index}`, part] as const)
    : hasParts(value)
      ? Record.toEntries(value)
      : [];

/** The paths to all places where something stands. */
const placesOf = (sought: string, value: unknown): ReadonlyArray<ReadonlyArray<string>> =>
  value === sought
    ? [[]]
    : Array.flatMap(partsOf(value), ([name, part]) => Array.map(placesOf(sought, part), Array.prepend(name)));

/** Whether nothing else can have the same name. */
const isId = Schema.is(Schema.String.check(Schema.isUUID(7)));

/**
 * The part of what was sent that names a record, if it has one of these names, and none of the others. An ID means the same
 * wherever it stands, and a word can stand elsewhere for something else.
 */
export const partOf = (names: ReadonlyArray<string>): Effect.Effect<{ readonly part?: string }> =>
  Effect.gen(function* () {
    const body = yield* yield* Sent;
    const [first, ...others] = Array.flatMap(Array.dedupe(names), (name) => {
      const places = placesOf(name, body);
      return isId(name) ? Array.take(places, 1) : places;
    });
    return first === undefined || Array.isReadonlyArrayNonEmpty(others) ? {} : { part: Array.join(first, ".") };
  });

/** Runs a query, and says with what it has found also which IDs it looked for. */
export const lookingFor = <A, E, R>(
  query: Effect.Effect<A, E, R>,
): Effect.Effect<readonly [A, ReadonlyArray<string>], E, R> =>
  Effect.gen(function* () {
    const before = yield* Statements.CurrentTransformer;
    const sought = MutableRef.make(Array.empty<string>());
    const noting: Statement.Transformer = (statement, sql, fiber, span) => {
      const [, values] = statement.compile();
      MutableRef.update(sought, Array.appendAll(Array.filter(values, isId)));
      return before === undefined ? Effect.succeed(statement) : before(statement, sql, fiber, span);
    };
    const found = yield* Effect.provideService(query, Statements.CurrentTransformer, noting);
    return [found, MutableRef.get(sought)];
  });
