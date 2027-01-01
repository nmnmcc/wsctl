/** A way to a server of the machine, which is there as long as its scope: a test can close it, as if the server were gone. */
import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import { type Duration, Effect } from "effect";

import { pass } from "./tls.ts";

/** Listens on a port, and leads whoever comes to a socket in the file system, which answers them after a while. */
export const leading = Effect.fnUntraced(function* (port: number, path: string, delay: Duration.Input = 0) {
  const server = yield* NodeSocketServer.make({ port, host: "127.0.0.1" });
  yield* Effect.forkScoped(
    server.run((outside) =>
      NodeSocket.makeNet({ path }).pipe(
        // Only the answers take their time: a connection that nobody reads from yet would not be closed with the way.
        Effect.flatMap((inside) =>
          // oxlint-disable-next-line effecttsgo/race-first-with-sleep-to-timeout -- The delay is no limit for anybody.
          Effect.raceFirst(pass(outside, inside), Effect.delay(pass(inside, outside), delay)),
        ),
        Effect.scoped,
        Effect.ignore,
      ),
    ),
  );
});
