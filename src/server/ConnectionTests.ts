/** The tests of connections, of whatever kind. */
import { Cause, Context, DateTime, Duration, Effect, Exit, Option, Ref, Result, Schema } from "effect";

import { type Connection, keyOf, type SettingsTrial, type TakenStep, type TestStep } from "#domain/Connections";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { ModuleError } from "./modules/ModuleError.ts";

/** What the test that runs has asked so far. Outside of a test nobody writes it down. */
class Steps extends Context.Reference<Ref.Ref<ReadonlyArray<TakenStep>> | null>("wsctl/server/ConnectionTests/Steps", {
  defaultValue: () => null,
}) {}

const isAgainst = Schema.is(ModuleError);

/** What the other system said that did not do what it was asked. */
export const against = ({ detail, reason }: ModuleError): string => `${reason}: ${detail}`;

/** Asks something as a step of a test, which has then how long it took and what came of it. */
export const step = <A, E, R>(
  name: TestStep,
  asking: Effect.Effect<A, E, R>,
  saidOf: (answer: A) => TakenStep["said"] = () => null,
) =>
  Effect.gen(function* () {
    const steps = yield* Steps;
    if (steps === null) return yield* asking;
    const [took, exit] = yield* Effect.timed(Effect.exit(asking));
    const note = (said: TakenStep["said"], trouble: string | null) =>
      Ref.update(steps, (before) => [
        ...before,
        { step: name, took: Math.round(Duration.toMillis(took)), said, trouble },
      ]);
    yield* Exit.match(exit, {
      onSuccess: (answer) => note(saidOf(answer), null),
      onFailure: (cause) =>
        Option.match(Option.filter(Cause.findErrorOption(cause), isAgainst), {
          onNone: () => Effect.void,
          onSome: (error) => note(null, against(error)),
        }),
    });
    return yield* exit;
  });

/** Runs a test, and answers with its steps as well. */
export const inSteps = <A, E, R>(test: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const steps = yield* Ref.make<ReadonlyArray<TakenStep>>([]);
    const [took, result] = yield* Effect.timed(Effect.result(Effect.provideService(test, Steps, steps)));
    return { took, result, steps: yield* Ref.get(steps) };
  });

/** Runs a test of something that nobody has saved, of which nothing is kept. It answers whether there was anything to ask. */
export const attempt = Effect.fn("ConnectionTests.attempt")(function* <E, R>(
  test: Effect.Effect<boolean, E | ModuleError, R>,
) {
  const { result, steps } = yield* inSteps(test);
  if (Result.isSuccess(result)) {
    return { trial: { _tag: result.success ? "Works" : "Untried" }, steps } satisfies SettingsTrial;
  }
  if (!isAgainst(result.failure)) return yield* Effect.fail(result.failure);
  return { trial: { _tag: "Fails", detail: against(result.failure) }, steps } satisfies SettingsTrial;
});

/** Keeps how a test went and how long it took: with `null` it let wsctl in, and otherwise it said this. */
export const keep = Effect.fn("ConnectionTests.keep")(function* (
  connection: Connection,
  trouble: string | null,
  duration: Duration.Duration,
  steps: ReadonlyArray<TakenStep> = [],
) {
  const { transaction } = yield* Database;
  const createdAt = yield* DateTime.now;
  const took = Math.round(Duration.toMillis(duration));
  yield* transaction(
    Writer.use((writer) =>
      writer.insert(tables.connectionTests).values({ connection: keyOf(connection), trouble, took, steps, createdAt }),
    ),
  );
});
