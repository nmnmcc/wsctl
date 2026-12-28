/** What can happen between any two queries of something that asks the database more than once. */
import { Deferred, Effect, Fiber, Number, Ref } from "effect";
import { Statement } from "effect/sql";

/** Runs an effect, and has the query with a number, counted from 1, go another way. Answers how many there were as well. */
const counting = <A, E, R>(effect: Effect.Effect<A, E, R>, number: number, otherwise: Statement.Transformer) =>
  Effect.gen(function* () {
    const asked = yield* Ref.make(0);
    const transformer: Statement.Transformer = (statement, ...given) =>
      Effect.flatMap(Ref.updateAndGet(asked, Number.increment), (count) =>
        count === number ? otherwise(statement, ...given) : Effect.succeed(statement),
      );
    const result = yield* Effect.provideService(effect, Statement.CurrentTransformer, transformer);
    return { result, queries: yield* Ref.get(asked) };
  });

/** How many queries an effect has. */
export const queriesOf = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(counting(effect, 0, Effect.succeed), ({ queries }) => queries);

/** Has somebody else do something right before the query with this number, and be done with it. */
export const meanwhile = <E, R>(number: number, other: Effect.Effect<unknown, E, R>) =>
  Effect.fnUntraced(function* <A, E2, R2>(effect: Effect.Effect<A, E2, R2>) {
    const isTime = yield* Deferred.make<void>();
    // It is there before the effect has a connection, and so gets one of its own.
    const doing = yield* Effect.forkChild(Effect.andThen(Deferred.await(isTime), other));
    const { queries, result } = yield* counting(effect, number, (statement) =>
      Deferred.succeed(isTime, undefined).pipe(Effect.andThen(Fiber.await(doing)), Effect.as(statement)),
    );
    yield* queries < number ? Fiber.interrupt(doing) : Fiber.join(doing);
    return result;
  });

/** Has the query with this number fail, as each does when the database goes away. */
export const failing =
  (number: number) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.map(
      counting(effect, number, (_, sql) => Effect.succeed(sql`select 1 / 0`)),
      ({ result }) => result,
    );
