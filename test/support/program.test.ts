import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Cause, Effect, Exit, Logger, String } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { attended, awaited, eventually } from "./program.ts";

/** Starts something in the place of a server. */
const served = Effect.fnUntraced(function* (script: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* Effect.flatMap(spawner.spawn(ChildProcess.make("node", ["-e", script])), attended);
});

layer(NodeServices.layer, { excludeTestServices: true })("Whoever waits for a server", (it) => {
  it.effect("is told as soon as it has ended, with what it has said", () =>
    Effect.gen(function* () {
      const server = yield* served(`console.log("Here I am"); console.error("No room"); process.exitCode = 3;`);
      const exit = yield* Effect.exit(awaited(server, Effect.never));
      assert(Exit.isFailure(exit));
      assert.include(Cause.pretty(exit.cause), "The server ended with 3, and has said:\nHere I am\nNo room");
    }),
  );

  it.effect("reads what it has said until then if there is no more time", () =>
    Effect.gen(function* () {
      const server = yield* served(`console.log("Still at it"); setInterval(() => {}, 1000);`);
      yield* eventually(Effect.filterOrFail(server.said, String.isNonEmpty));
      const told = Array.empty<unknown>();
      const logger = Logger.make(({ message }) => told.push(message));
      yield* Effect.timeoutOption(awaited(server, Effect.never), "1 millis").pipe(
        Effect.provideService(Logger.CurrentLoggers, new Set([logger])),
      );
      assert.deepStrictEqual(told, [["The server has said until now", "Still at it"]]);
    }),
  );
});
