import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schedule, Stream, String } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { leash } from "./leash.ts";

/** Starts a server as a run of tests does, says which process it is, and waits for as long as nobody ends it. */
const run = `
const { spawn } = require("node:child_process");
const forever = "setInterval(() => {}, 1000)";
const served = \`new (require("node:worker_threads").Worker)(\${JSON.stringify(forever)}, { eval: true }); \${forever}\`;
console.log(spawn("node", [${Array.join(
  Array.map(leash, (part) => `"${part}"`),
  ", ",
)}, "-e", served]).pid);
setInterval(() => {}, 1000);`;

layer(NodeServices.layer, { excludeTestServices: true })("A server that a test has started", (test) => {
  test.effect("ends with a run that is killed", () =>
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const running = yield* spawner.spawn(ChildProcess.make("node", ["-e", run], { stderr: "inherit" }));
      const pid = String.trim(yield* Stream.mkString(Stream.take(Stream.decodeText(running.stdout), 1)));
      const isThere = Effect.map(spawner.exitCode(ChildProcess.make("ps", ["-p", pid])), (code) => code === 0);
      yield* Effect.sleep("1 second");
      assert.isTrue(yield* isThere, "it does not end by itself");
      // Only the run is killed, and not what it has started, as the system does it when memory is short.
      yield* spawner.exitCode(ChildProcess.make("kill", ["-KILL", `${running.pid}`]));
      const isGone = Effect.repeat(isThere, {
        until: (is) => !is,
        schedule: Schedule.max([Schedule.spaced("100 millis"), Schedule.recurs(50)]),
      });
      assert.isFalse(yield* isGone);
    }),
  );
});
