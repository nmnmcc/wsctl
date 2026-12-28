/**
 * What somebody has asked for is done, also once they have gone on from where they asked. A command ends with the part of
 * the page that has given it, and its request would be broken off, which the server takes for a change of mind. So every
 * request that is no question is looked after here, and goes on without the one who made it. Once it has ended, all that
 * the pages know is asked for anew, and if it was not done, that is told. No page has to think of it.
 */
import {
  Context,
  Effect,
  Exit,
  Fiber,
  Layer,
  Number,
  Option,
  Predicate,
  Queue,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect";
import { HttpClient, type HttpClientResponse } from "effect/http";
import { HttpApiClientError } from "effect/http-api";

import { Denial } from "#domain/Errors";

import { Failure } from "./Failure.ts";

/** What has ended without the one who asked for it. */
export const End = Schema.Struct({
  /** Why it was not done, if it was not. */
  failure: Schema.NullOr(Failure),
  /** Where they asked for it. */
  href: Schema.String,
});
export type End = typeof End.Type;

type FailureOf<A, E> = (exit: Exit.Exit<A, E>) => Effect.Effect<Failure | null>;

/** Between what is asked of the server and the page that tells what has become of it. */
export class Unattended extends Context.Service<
  Unattended,
  {
    /** Does it, whether or not somebody still waits for it. */
    readonly finishing: <A, E, R>(deed: Effect.Effect<A, E, R>, failureOf: FailureOf<A, E>) => Effect.Effect<A, E, R>;
    /** Each is told once. */
    readonly ends: Stream.Stream<End>;
    /** Whether anything is not done yet, whoever waits for it. It would be broken off with the window. */
    readonly isUnderway: Stream.Stream<boolean>;
  }
>()("wsctl/components/Unattended") {
  /** Needs to know where somebody is. */
  static readonly layer = (here: Effect.Effect<string>) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const scope = yield* Effect.scope;
        const ends = yield* Queue.unbounded<End>();
        const underway = yield* SubscriptionRef.make(0);
        return {
          finishing: (deed, failureOf) =>
            Effect.uninterruptibleMask((restore) =>
              Effect.gen(function* () {
                const href = yield* here;
                yield* SubscriptionRef.update(underway, Number.increment);
                const under = yield* Effect.interruptible(deed).pipe(
                  Effect.ensuring(SubscriptionRef.update(underway, Number.decrement)),
                  Effect.forkIn(scope, { startImmediately: true }),
                );
                const told = Fiber.await(under).pipe(
                  Effect.flatMap(failureOf),
                  Effect.flatMap((failure) => Queue.offer(ends, { failure, href })),
                );
                return yield* Effect.onInterrupt(restore(Fiber.join(under)), () => Effect.forkIn(told, scope));
              }),
            ),
          ends: Stream.fromQueue(ends),
          isUnderway: Stream.changes(Stream.map(SubscriptionRef.changes(underway), Number.isGreaterThan(0))),
        };
      }),
    );
}

const ask = (event: BeforeUnloadEvent) => {
  event.preventDefault();
};

/** Has the browser ask before it leaves the page as a whole, as long as anything would be broken off by that. */
export const staying = Unattended.use(({ isUnderway }) =>
  Stream.runForEach(isUnderway, (is) =>
    Effect.sync(() =>
      is ? window.addEventListener("beforeunload", ask) : window.removeEventListener("beforeunload", ask),
    ),
  ),
);

/** Ends once nothing is underway any more. */
export const settling = Unattended.use(({ isUnderway }) => Stream.runDrain(Stream.takeUntil(isUnderway, (is) => !is)));

/** What is said of it if the server has not said it in a way that somebody could read. */
const unexplained = (kind: HttpApiClientError.HttpApiClientError["kind"], status?: number): Failure =>
  new HttpApiClientError.HttpApiClientError({ kind, status });

const readDenial = Schema.decodeUnknownOption(Schema.toCodecJson(Denial));

const refusalIn = ({ json, status }: HttpClientResponse.HttpClientResponse): Effect.Effect<Failure | null> =>
  status < 400
    ? Effect.succeed(null)
    : Effect.map(Effect.option(json), (said) =>
        Option.getOrElse(Option.flatMap(said, readDenial), () => unexplained("StatusCodeError", status)),
      );

/** Whether a request only asks for something, which its method does not always say. */
const IsQuestion = Context.Reference<boolean>("wsctl/components/IsQuestion", { defaultValue: () => false });

/** Has a client finish what it was asked for. */
export const lasting =
  ({ finishing }: Unattended["Service"]) =>
  (client: HttpClient.HttpClient): HttpClient.HttpClient =>
    HttpClient.transform(client, (effect, { method }) =>
      Effect.flatMap(IsQuestion, (isQuestion) =>
        isQuestion || method === "GET"
          ? effect
          : finishing(
              effect,
              Exit.match({ onSuccess: refusalIn, onFailure: () => Effect.succeed(unexplained("TransportError")) }),
            ),
      ),
    );

/* oxlint-disable effecttsgo/any-unknown-in-error-context -- Each call has types of its own, which its caller sees and this does not. */
/**
 * The same client for what only asks. A question that nobody waits for any more is given up, and nobody hears that it
 * failed. Another client would take a while to make, as that walks through the whole API.
 */
export const questionsOf = <Client extends object>(client: Client): Client =>
  new Proxy(client, {
    get: (all, name) => {
      const found: unknown = Reflect.get(all, name);
      if (Predicate.isFunction(found)) {
        return (request: unknown) => {
          const asked: unknown = Reflect.apply(found, undefined, [request]);
          return Effect.isEffect(asked) ? Effect.provideService(asked, IsQuestion, true) : asked;
        };
      }
      return Predicate.isObject(found) ? questionsOf(found) : found;
    },
  });

/* oxlint-enable effecttsgo/any-unknown-in-error-context */

/** Has several requests made that belong together: whoever goes on after the first one has asked for all of them. */
export const wholly = <Args, A, E extends Failure>(run: (args: Args) => Effect.Effect<A, E>) =>
  Effect.map(
    Unattended,
    ({ finishing }) =>
      (args: Args) =>
        finishing(run(args), (exit) =>
          Effect.succeed(
            Exit.isSuccess(exit)
              ? null
              : Option.getOrElse(Exit.findErrorOption(exit), () => unexplained("StatusCodeError")),
          ),
        ),
  );
