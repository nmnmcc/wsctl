/** The command `serve`: it answers whoever asks for pages or uses the API, and does the work in the background. */
import { Effect, Layer } from "effect";

import { notice } from "#domain/Notice";
import * as Postgres from "#server/database/Postgres";
import * as Pages from "#server/http/Pages";
import * as Server from "#server/http/Server";
import * as Installations from "#server/Installations";
import * as Observability from "#server/Observability";
import * as Program from "#server/Program";
import * as Requirements from "#server/Requirements";
import * as SealedSecrets from "#server/SealedSecrets";
import { Site } from "#server/Site";

import { inTime } from "./Ending.ts";
import { isMistake } from "./Explaining.ts";
import { outside } from "./Outside.ts";

export const serve = Layer.mergeAll(Server.layer, Program.background, Postgres.returning).pipe(
  Layer.provideMerge(outside),
  // Before anything connects.
  Layer.provideMerge(Layer.provide(Pages.loaded, Site.layer)),
  // Nobody can have the same happen again to see where it was, as with the other commands.
  Layer.tapCause((cause) => (isMistake(cause) ? Effect.logError("wsctl ends", cause) : Effect.void)),
  (all) => Requirements.after([], all),
  Layer.provideMerge(Observability.layer),
  Layer.build,
  Effect.flatMap((running) =>
    Effect.provideContext(
      Effect.andThen(
        Effect.andThen(
          Effect.logInfo(notice),
          // Whoever serves goes on while the database is away, from the first moment on.
          Effect.forkScoped(
            Effect.andThen(Postgres.awaiting(SealedSecrets.told), Postgres.awaiting(Installations.invite)),
          ),
        ),
        Requirements.overtaken,
      ),
      running,
    ),
  ),
  inTime,
);
