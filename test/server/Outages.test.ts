import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Logger, MutableHashMap } from "effect";
import { TestClock } from "effect/testing";

import { refused, unreachable } from "#server/modules/ModuleError";
import * as Outages from "#server/Outages";

/** What the log says while something is done. */
const logged = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const lines = Array.empty<string>();
    const logger = Logger.make(({ logLevel, message }) => {
      lines.push(`${logLevel} ${globalThis.String(message)}`);
    });
    yield* Effect.ignore(effect).pipe(
      Effect.provideService(Logger.CurrentLoggers, new Set([logger])),
      Effect.provideService(Outages.Away, MutableHashMap.empty()),
    );
    return lines;
  });

const asked = (answer: Effect.Effect<void, Effect.Error<ReturnType<typeof unreachable>>>) =>
  Effect.ignore(Outages.watched("panel.example.net:2087")(answer));

describe("What is away", () => {
  it.effect("is told once, then every minute with how long it has been so, and at last that it is over", () =>
    Effect.gen(function* () {
      const silent = asked(unreachable("panel.example.net:2087 refuses the connection (ECONNREFUSED)."));
      const lines = yield* logged(
        Effect.gen(function* () {
          yield* Effect.forEach(Array.range(1, 90), () => Effect.andThen(silent, TestClock.adjust("1 second")));
          yield* asked(Effect.void);
          yield* asked(Effect.void);
          yield* silent;
        }),
      );
      const says = "Warn panel.example.net:2087 refuses the connection (ECONNREFUSED).";
      assert.deepStrictEqual(lines, [
        says,
        `${says} It has been so for 1m.`,
        "Info panel.example.net:2087 is back after 1m 30s.",
        says,
      ]);
    }),
  );

  it.effect("is not what refuses something, and each thing by itself", () =>
    Effect.gen(function* () {
      const lines = yield* logged(
        Effect.gen(function* () {
          yield* asked(refused("No such plan."));
          yield* asked(unreachable("There was no answer within 60 seconds."));
          yield* Outages.ended("The database");
          yield* asked(refused("No such plan."));
        }),
      );
      assert.deepStrictEqual(lines, [
        "Warn panel.example.net:2087 cannot be used: There was no answer within 60 seconds.",
        "Info panel.example.net:2087 is back after 1s.",
      ]);
    }),
  );
});
