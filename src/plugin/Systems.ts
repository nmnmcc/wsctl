/**
 * Other systems, played by functions: what a module sends them, and what they
 * answer.
 *
 * @since 0.1.0
 */
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { Array, Clock, Context, Effect, Layer, Ref, Result, Schema, Stream, String, Struct } from "effect";
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http";
import { RateLimiter } from "effect/persistence";

import { unanswered } from "#domain/Unanswered";
import type { Database } from "#server/database/Database";
import { Http } from "#server/modules/Http";
import { type Letter, type Mail, Mailbox, none } from "#server/modules/Mailbox";
import { type ModuleError, unreachable } from "#server/modules/ModuleError";
import { type Listener, none as noWires, Wires } from "#server/modules/Wires";

import type { Services } from "./Kinds.ts";

/**
 * A request as the other system received it.
 *
 * @since 0.1.0
 */
export interface Received {
  readonly method: string;
  /** With the parameters of the request. */
  readonly url: URL;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: string;
  /** Whether the certificate of the system had to be valid. */
  readonly isVerified: boolean;
  /** Whether it came by the way for addresses that someone typed in. */
  readonly isGuarded: boolean;
  /** Where it need not be, the certificate that was trusted. */
  readonly pinned: string | null;
  /** The certificate in PEM by which the module showed who it is, if it did. */
  readonly shown: string | null;
}

/**
 * What the other system answers.
 *
 * @since 0.1.0
 */
export interface Reply {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  /** Nothing, for a status that has no content. */
  readonly body: string | null;
}

/** A form is read as it goes over the wire, with the files in it. */
const bodyOf = ({ body }: HttpClientRequest.HttpClientRequest): Effect.Effect<string> => {
  if (body._tag === "Uint8Array") return Effect.succeed(new TextDecoder().decode(body.body));
  if (body._tag === "FormData") return Effect.promise(() => new Response(body.formData).text());
  return Effect.succeed("");
};

/**
 * The clients that modules speak through, led to `answer`, and what they have
 * sent so far. `answer` may be an effect, such as a fake of the provider that
 * keeps what it was told.
 *
 * @since 0.1.0
 */
export const simulate = (answer: (received: Received) => Reply | Effect.Effect<Reply>) =>
  Effect.map(Ref.make<ReadonlyArray<Received>>([]), (log) => {
    const clientOf = ({
      isVerified = true,
      isGuarded = false,
      pinned = null,
      shown = null,
    }: {
      readonly isVerified?: boolean;
      readonly isGuarded?: boolean;
      readonly pinned?: string | null;
      readonly shown?: string | null;
    }) =>
      HttpClient.make((request, url) =>
        Effect.gen(function* () {
          const received = {
            method: request.method,
            url,
            headers: request.headers,
            body: yield* bodyOf(request),
            isVerified,
            isGuarded,
            pinned,
            shown,
          } satisfies Received;
          yield* Ref.update(log, (before) => [...before, received]);
          const given = answer(received);
          const { status = 200, headers = {}, body } = Effect.isEffect(given) ? yield* given : given;
          return HttpClientResponse.fromWeb(request, new Response(body, { status, headers }));
        }),
      );
    return {
      http: Layer.succeed(
        Http,
        Http.of({
          verifying: clientOf({}),
          identified: ({ certificate }) => Effect.succeed(clientOf({ shown: certificate })),
          pinned: (certificate) => clientOf({ isVerified: false, pinned: certificate }),
          outward: clientOf({ isGuarded: true }),
        }),
      ),
      received: Ref.get(log),
    };
  });

/**
 * The mailbox of an operator, in which lies what `answer` says that a letter
 * brings, and what a test has `arrive` there. `answer` may fail, as a mail
 * server does that does not take a letter, and `sent` are all letters with which it was
 * tried. When a mail has arrived is not known, so that `read` finds it on every day.
 *
 * @since 0.1.0
 */
export const correspond = (
  answer: (letter: Letter) => Effect.Effect<ReadonlyArray<Mail>, ModuleError> = () => Effect.succeed([]),
) =>
  Effect.gen(function* () {
    const mails = yield* Ref.make<ReadonlyArray<Mail>>([]);
    const letters = yield* Ref.make<ReadonlyArray<Letter>>([]);
    const arrive = (...arriving: ReadonlyArray<Mail>) => Ref.update(mails, (before) => [...arriving, ...before]);
    return {
      mailbox: Layer.succeed(
        Mailbox,
        Mailbox.of({
          check: () => Effect.void,
          send: (_, letter) =>
            Effect.gen(function* () {
              yield* Ref.update(letters, (before) => [...before, letter]);
              yield* arrive(...(yield* answer(letter)));
            }),
          read: (_, { among }) =>
            Stream.fromIterableEffect(Ref.get(mails)).pipe(
              Stream.filter(({ headers }) =>
                Array.some(among, ({ contains, header }) =>
                  Array.some(
                    headers,
                    ({ name, value }) =>
                      name === String.toLowerCase(header) &&
                      String.includes(String.toLowerCase(contains))(String.toLowerCase(value)),
                  ),
                ),
              ),
            ),
        }),
      ),
      sent: Ref.get(letters),
      arrive,
    };
  });

/**
 * A server of `converse`.
 *
 * @since 0.1.0
 */
export interface Speaker {
  /** What it says by itself to whoever has connected. */
  readonly greeting: Uint8Array;
  /** What it says to what the module sends at once. */
  readonly answer: (sent: Uint8Array) => Effect.Effect<Uint8Array, ModuleError>;
}

/**
 * The servers at the other end of wires, each of which is what `connect` says
 * for where the module goes, if it does not fail as one does that does not
 * answer. A server that has nothing more to say has closed the connection, so
 * that whoever waits for more learns that the answer broke off.
 *
 * @since 0.1.0
 */
export const converse = (connect: (listener: Listener) => Effect.Effect<Speaker, ModuleError>): Layer.Layer<Wires> =>
  Layer.succeed(
    Wires,
    Wires.of({
      open: Effect.fnUntraced(function* (listener) {
        const { answer, greeting } = yield* connect(listener);
        const said = yield* Ref.make(greeting);
        return {
          send: (bytes) =>
            Effect.flatMap(answer(bytes), (more) => Ref.update(said, (before) => new Uint8Array([...before, ...more]))),
          receive: (length) =>
            Effect.flatMap(Ref.get(said), (waiting) =>
              waiting.length < length
                ? unreachable(unanswered("brokeOff"))
                : Effect.as(Ref.set(said, waiting.slice(length)), waiting.slice(0, length)),
            ),
        };
      }),
    }),
  );

/**
 * It counts by the clock of whoever asks. What it can forget it looks for once a minute by the real one, as a test that
 * skips years would otherwise wait for every minute of them.
 */
const limiter = Layer.effectContext(
  Effect.provideService(
    Layer.build(Layer.provide(RateLimiter.layer, RateLimiter.layerStoreMemory)),
    Clock.Clock,
    Context.get(Context.empty(), Clock.Clock),
  ),
);

/**
 * The services that wsctl gives a module, but the database: the clients of
 * `simulate`, the mailbox of `correspond` or one whose servers do not answer,
 * the wires of `converse` or some at whose end nobody answers, the
 * cryptography of Node.js, and a limiter that has counted nothing yet.
 *
 * @since 0.1.0
 */
export const services = <E, R>(
  http: Layer.Layer<Http, E, R>,
  mailbox: Layer.Layer<Mailbox> = none,
  wires: Layer.Layer<Wires> = noWires,
): Layer.Layer<Exclude<Services, Database>, E, R> => Layer.mergeAll(http, mailbox, wires, NodeCrypto.layer, limiter);

/**
 * An answer of 200 with a body.
 *
 * @since 0.1.0
 */
export const ok = (body: string): Reply => ({ body });

const Body = Schema.fromJsonString(Schema.Json);

/**
 * An answer in JSON.
 *
 * @since 0.1.0
 */
export const json = (body: Schema.Json, status = 200): Reply => ({
  status,
  body: Result.getOrThrow(Schema.encodeResult(Body)(body)),
});

/**
 * What requests said in JSON.
 *
 * @since 0.1.0
 */
export const bodiesOf = (received: ReadonlyArray<Received>) =>
  Effect.orDie(Effect.forEach(received, ({ body }) => Schema.decodeEffect(Body)(body)));

/**
 * Why something was not done.
 *
 * @since 0.1.0
 */
export const failureOf = <A, R>(attempt: Effect.Effect<A, ModuleError, R>) =>
  Effect.map(Effect.flip(attempt), Struct.pick(["reason", "detail"]));
