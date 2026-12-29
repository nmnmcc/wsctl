/**
 * Whether the server can be reached. Each answer to a page says so, and a request that gets none says that it cannot. All
 * that is on the pages stays there then, and is as old as the last answer.
 */
import { Array, Context, DateTime, Duration, Effect, Layer, Ref, Schema, SubscriptionRef } from "effect";
import { HttpClient, type HttpClientResponse } from "effect/http";
import { HttpApiClientError } from "effect/http-api";
import { Command } from "effect/ui";

import { StaffQuestions } from "./Client.ts";

/** What a server in front of wsctl answers while that is away, and wsctl while its database is. */
export const away: ReadonlyArray<number> = [502, 503, 504];

export class Connection extends Context.Service<
  Connection,
  {
    /** When the last answer came, once there are none any more. */
    readonly lostSince: SubscriptionRef.SubscriptionRef<DateTime.Utc | null>;
    /** Nothing has come for so long that it is as good as lost. */
    readonly lose: Effect.Effect<void>;
    /** Has a client tell of each answer, and of each that did not come. */
    readonly hearing: (client: HttpClient.HttpClient) => HttpClient.HttpClient;
  }
>()("wsctl/staff/Connection") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const heardAt = yield* Ref.make(yield* DateTime.now);
      const lostSince = yield* SubscriptionRef.make<DateTime.Utc | null>(null);
      const lost = Effect.flatMap(Ref.get(heardAt), (last) =>
        SubscriptionRef.update(lostSince, (since) => since ?? last),
      );
      const heard = Effect.flatMap(DateTime.now, (now) =>
        Effect.andThen(Ref.set(heardAt, now), SubscriptionRef.set(lostSince, null)),
      );
      const listen = ({ status }: HttpClientResponse.HttpClientResponse) =>
        Array.contains(away, status) ? lost : heard;
      return Connection.of({
        lostSince,
        lose: lost,
        hearing: (client) =>
          client.pipe(
            HttpClient.tap(listen),
            HttpClient.tapError(({ reason }) => (reason._tag === "TransportError" ? lost : Effect.void)),
          ),
      });
    }),
  );
}

/** On a line that has gone quiet a request does not fail. It hangs, and takes one of the few places that a browser has. */
const patience = Duration.seconds(10);

/** Asks the server for something small, which tells whether it is there. What it answers does not matter. */
export const looking = Effect.gen(function* () {
  const { staffSelf } = yield* StaffQuestions;
  const { lose } = yield* Connection;
  yield* staffSelf
    .surroundings()
    .pipe(HttpApiClientError.wrap, Effect.ignore, Effect.timeoutOrElse({ duration: patience, orElse: () => lose }));
});

export class Look extends Command.Service<Look>()("staff/LookForServer", { success: Schema.Void }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.context<Connection | StaffQuestions>(),
      (services) => () => Effect.provideContext(looking, services),
    ),
  );
}
