/** What other systems say while somebody waits for it. */
import { Duration, Effect, Option } from "effect";

/** For so long somebody waits to hear what their order costs. */
const patience = Duration.seconds(8);

/** What another system answers, if it does within the time that somebody waits for it. `whom` is who was asked, for the log. */
export const inTime =
  (whom: string) =>
  <A, E, R>(asking: Effect.Effect<A, E, R>): Effect.Effect<Option.Option<A>, never, R> =>
    asking.pipe(
      Effect.timeout(patience),
      // That it did not answer is in the log already.
      Effect.option,
      // Nor is a mistake of its plugin a reason to sell nothing.
      Effect.catchCause((cause) => Effect.as(Effect.logError(`${whom} could not be asked.`, cause), Option.none<A>())),
    );
