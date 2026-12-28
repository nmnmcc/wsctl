/** A way to a server of the machine, which is there as long as its scope: a test can close it, as if the server were gone. */
import * as NodeSocket from "@effect/platform-node/NodeSocket";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import { Effect } from "effect";

import { pass } from "./tls.ts";

/** Listens on a port, and leads whoever comes to a socket in the file system. */
export const leading = Effect.fnUntraced(function* (port: number, path: string) {
  const server = yield* NodeSocketServer.make({ port, host: "127.0.0.1" });
  yield* Effect.forkScoped(
    server.run((outside) =>
      NodeSocket.makeNet({ path }).pipe(
        Effect.flatMap((inside) => Effect.raceFirst(pass(outside, inside), pass(inside, outside))),
        Effect.scoped,
        Effect.ignore,
      ),
    ),
  );
});
