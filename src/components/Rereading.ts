/**
 * Shows the page that is open to its reader in another way, such as in another language or with the taxes of another
 * country. What the server says of the reader is asked for anew and takes the place of what the page came with. The page
 * itself stays, and with it all that somebody has typed and chosen on it.
 */
import { type Cause, Context, Data, Effect, Layer, Option, Ref, Schema, Semaphore, SubscriptionRef } from "effect";
import { FetchHttpClient, HttpClient, type HttpClientError } from "effect/http";
import { Command, Router } from "effect/ui";

import { invalidating } from "./Everything.ts";
import { choosing, Lasting, withoutChoice } from "./Searching.ts";
import { SessionStanding } from "./SessionOver.ts";

/** What the server has put into a page under a name. */
export const embeddedIn = <A, I>(page: Document, id: string, schema: Schema.Codec<A, I>) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(schema)))(
    page.querySelector(`script#${id}`)?.textContent,
  );

/** How a page takes what another one says of its reader. */
type Taking = (page: Document) => Effect.Effect<void, Schema.SchemaError>;

/** The server led to another page, as this one is not for its reader any more. What it says there is nothing for this one. */
class LedElsewhere extends Data.TaggedError("LedElsewhere")<{}> {}

/** Between what wants it and the page. */
export class Rereading extends Context.Service<
  Rereading,
  {
    /** The page says it once its scripts have begun. One that says nothing can only be loaded as a whole. */
    readonly taking: Ref.Ref<Option.Option<Taking>>;
    /** Takes what the page at an address says. One waits for the other, so that the last is what counts. */
    readonly take: (
      address: string,
    ) => Effect.Effect<
      void,
      Cause.NoSuchElementError | HttpClientError.HttpClientError | LedElsewhere | Schema.SchemaError
    >;
  }
>()("wsctl/components/Rereading") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const taking = yield* Ref.make(Option.none<Taking>());
      const turn = yield* Semaphore.make(1);
      return {
        taking,
        take: (address) =>
          turn.withPermit(
            Effect.gen(function* () {
              const shown = yield* Effect.fromOption(yield* Ref.get(taking));
              const asked = new URL(address, window.location.href);
              const response = yield* Effect.filterOrFail(
                client.get(asked),
                ({ url }) => new URL(url).pathname === asked.pathname,
                () => new LedElsewhere(),
              );
              yield* shown(new DOMParser().parseFromString(yield* response.text, "text/html"));
            }),
          ),
      };
    }),
  ).pipe(Layer.provide(FetchHttpClient.layer));
}

/** What a page is made of for its reader, and how it is made again for one who reads it in another way from now on. */
export const readerOf = <Visit, Encoded, Made>(
  schema: Schema.Codec<Visit, Encoded>,
  visit: Visit,
  madeFor: (visit: Visit) => Effect.Effect<Made>,
) =>
  Effect.gen(function* () {
    const made = yield* Ref.make(yield* madeFor(visit));
    return {
      /** What it is made of now. */
      made: Ref.get(made),
      /** Has the page shown again whenever that has changed. */
      showing: Effect.fnUntraced(function* <R>(show: Effect.Effect<void, never, R>) {
        const { taking } = yield* Rereading;
        const context = yield* Effect.context<R>();
        const taken: Taking = (page) =>
          embeddedIn(page, "visit", schema).pipe(
            Effect.flatMap(madeFor),
            Effect.flatMap((next) => Ref.set(made, next)),
            Effect.andThen(Effect.provideContext(show, context)),
          );
        yield* Ref.set(taking, Option.some(taken));
      }),
    };
  });

/**
 * Has the page say what the server now says of its reader. If that cannot be had, it stays as it is. If its reader was
 * signed out meanwhile, that is said as after any other answer which says so.
 */
export class Reread extends Command.Service<Reread>()("Reread", {}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { take } = yield* Rereading;
      const standing = yield* SessionStanding;
      return () =>
        Effect.suspend(() => take(window.location.href)).pipe(
          Effect.catchTag("LedElsewhere", () => SubscriptionRef.set(standing, "over")),
          Effect.ignore,
        );
    }),
  );
}

/**
 * Chooses something for all pages from this one on. A question names the country and the currency that it is about, but not
 * the language of its answer, so that all of them are asked again in another one.
 */
export class Choose extends Command.Service<Choose>()("Choose", {
  args: { choice: Lasting, value: Schema.String },
  invalidates: ({ choice }) => (choice === "language" ? invalidating : []),
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const router = yield* Router.Router;
      const { take } = yield* Rereading;
      return Effect.fnUntraced(function* ({ choice, value }) {
        // The address of the window also says in which account it is.
        const address = choosing(window.location.href, choice, value);
        // What a newer version says may be nothing that this one can read. Then the page is loaded as a whole.
        yield* Effect.catch(take(address), () => router.load(address));
        // A link may have brought them here with another choice, which would hold again once the page is loaded.
        const { url } = router.location();
        const plain = withoutChoice(url, choice);
        if (plain !== url) yield* router.navigate(plain, { replace: true });
      });
    }),
  );
}
