/**
 * How drivers speak HTTP. Every request goes through `exchange`, so that all
 * of them end in time, no answer fills the memory, and no failure repeats an
 * address or a header, which may hold a secret.
 */
import { Context, Effect, Exit, Function, Option, Result, Schema, type Scope, Stream, String } from "effect";
import {
  type Headers,
  HttpClient,
  type HttpClientError,
  type HttpClientRequest,
  type HttpClientResponse,
} from "effect/http";

import { Fingerprint } from "#domain/Servers";
import type { HostName } from "#domain/Text";

import { calls, measured } from "../Measures.ts";
import * as Outages from "../Outages.ts";
import { ModuleError, undocumented, unreachable } from "./ModuleError.ts";

/**
 * Clients that know whom they speak to. One demands a valid certificate. The
 * others are for panels whose certificate is not valid, such as one that they
 * signed themselves: each takes only the certificate that staff trust, and
 * none while there is none. `outward` is for addresses that someone typed in,
 * and never goes to a server that is visited. They share no connection.
 */
export class Http extends Context.Service<
  Http,
  {
    readonly verifying: HttpClient.HttpClient;
    readonly pinned: (certificate: Fingerprint | null) => HttpClient.HttpClient;
    readonly outward: HttpClient.HttpClient;
  }
>()("wsctl/server/modules/Http") {}

/**
 * The host of a server that staff have set up, while a panel is asked about
 * it. Such a server is reached wherever it is, also in the network of the
 * operator, and every other address only where `Reach` admits.
 */
export const Visited = Context.Reference<HostName | null>("wsctl/server/modules/Visited", { defaultValue: () => null });

/** The client for a server, by whether its certificate has to be valid and else which one is trusted. */
export const clientFor = (
  { pinned, verifying }: Http["Service"],
  { fingerprint, verified }: { readonly verified: boolean; readonly fingerprint: Fingerprint | null },
): HttpClient.HttpClient => (verified ? verifying : pinned(fingerprint));

/** What a connection that met another certificate than the one that is trusted fails with, by its `code`. */
export const untrusted = "ERR_UNTRUSTED_CERTIFICATE";

/** That failure, with the certificate that the server showed, if it showed one. */
const Untrusted = Schema.Struct({ code: Schema.Literal(untrusted), certificate: Fingerprint });

export interface Answer {
  readonly status: number;
  readonly headers: Headers.Headers;
  readonly text: string;
}

/** In bytes. No answer that is understood here comes near it. */
const largest = 8 * 1024 * 1024;

/** What the usual codes of Node.js mean. It uses them for whatever went wrong between two machines. */
const meanings: Readonly<Record<string, string>> = {
  ECONNREFUSED: "refuses the connection",
  ECONNRESET: "has closed the connection",
  UND_ERR_SOCKET: "has closed the connection",
  EAI_AGAIN: "could not be looked up",
  ENOTFOUND: "is not known",
  EHOSTUNREACH: "cannot be reached",
  ENETUNREACH: "cannot be reached",
  ETIMEDOUT: "does not answer",
  UND_ERR_CONNECT_TIMEOUT: "does not answer",
  UND_ERR_HEADERS_TIMEOUT: "does not answer in time",
  UND_ERR_BODY_TIMEOUT: "does not answer in time",
  CERT_HAS_EXPIRED: "shows a certificate that has expired",
  DEPTH_ZERO_SELF_SIGNED_CERT: "shows a certificate that it has signed itself",
  ERR_TLS_CERT_ALTNAME_INVALID: "shows a certificate for another name",
};

/** The host of an address. The rest of it may hold a secret. */
const hostOf = (url: string): string => URL.parse(url)?.host ?? "";

/** Why a host was not reached, in words, with the code by which one finds more. The message of the cause may hold a secret. */
const failureAt = (host: string, cause: unknown): string => {
  const known = Option.getOrNull(Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }))(cause));
  if (known === null) return `The connection to ${host} failed.`;
  const { code } = known;
  return `${host} ${meanings[code] ?? "could not be asked"} (${code}).`;
};

/** Measures a call. Of its address only the host is told, as the rest may hold a secret. */
const observed = <A extends Pick<Answer, "status">, R>(
  call: Effect.Effect<A, ModuleError, R>,
  _: unknown,
  { method, url }: HttpClientRequest.HttpClientRequest,
) => {
  const host = hostOf(url);
  return call.pipe(
    Effect.tap(({ status }) => Effect.annotateCurrentSpan("http.response.status_code", status)),
    Effect.provideService(HttpClient.TracerDisabledWhen, Function.constTrue),
    measured(calls, (exit) => ({ host, answered: Exit.isSuccess(exit) ? "yes" : "no" })),
    Outages.watched(host),
    (observing) =>
      Effect.andThen(Effect.annotateCurrentSpan({ "http.request.method": method, "server.address": host }), observing),
  );
};

/** Waits a minute at most, and says why there was no answer. */
const timely = <A, R>(
  effect: Effect.Effect<A, HttpClientError.HttpClientError | ModuleError, R>,
): Effect.Effect<A, ModuleError, R> =>
  effect.pipe(
    Effect.timeout("60 seconds"),
    Effect.catchTags({
      TimeoutError: () => unreachable("There was no answer within a minute."),
      HttpClientError: ({ reason }) =>
        Option.match(Schema.decodeUnknownOption(Untrusted)(reason.cause), {
          onNone: () => unreachable(failureAt(hostOf(reason.request.url), reason.cause)),
          onSome: ({ certificate }) =>
            Effect.fail(
              new ModuleError({
                reason: "Unreachable",
                detail: `The server shows a certificate that is not trusted, with the SHA-256 fingerprint ${certificate}.`,
                certificate,
              }),
            ),
        }),
    }),
  );

/** Breaks an answer off once it has brought more than so many bytes, so that none fills the memory of whoever keeps it. */
export const atMost =
  (bytes: number) =>
  <E, R>(pieces: Stream.Stream<Uint8Array, E, R>): Stream.Stream<Uint8Array, E | ModuleError, R> =>
    Stream.mapAccumEffect(pieces, Function.constant(0), (read, piece) =>
      read + piece.length > bytes
        ? unreachable("The answer is too long.")
        : Effect.succeed([read + piece.length, [piece]]),
    );

/** Reads an answer as a whole. One without a body, such as `204 No Content`, says nothing. */
const textOf = (response: HttpClientResponse.HttpClientResponse) =>
  Effect.map(
    response.stream.pipe(
      Stream.catchReason("HttpClientError", "EmptyBodyError", () => Stream.empty),
      atMost(largest),
      Stream.decodeText,
      Stream.mkString,
    ),
    (text): Answer => ({ status: response.status, headers: response.headers, text }),
  );

/** Sends a request and reads the whole answer, whatever its status: many systems explain errors in the body. */
export const exchange = Effect.fn("Http.exchange", { kind: "client" })(
  function* (client: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) {
    return yield* textOf(yield* client.execute(request));
  },
  timely,
  observed,
);

/** Sends a request and reads nothing but the status of the answer. The client lets go of the rest, however long that is. */
export const glance = Effect.fn("Http.glance", { kind: "client" })(
  function* (
    client: HttpClient.HttpClient.With<HttpClientError.HttpClientError, Scope.Scope>,
    request: HttpClientRequest.HttpClientRequest,
  ) {
    const { status } = yield* client.execute(request);
    return { status };
  },
  Effect.scoped,
  timely,
  observed,
);

/**
 * Sends a request for something that is too large to be read at once, such as
 * a file. A successful answer comes as a stream of what it brings, and any
 * other is read like those of `exchange`. Whoever keeps what the stream
 * brings takes it `atMost` so long.
 */
export const opened = Effect.fn("Http.opened", { kind: "client" })(function* (
  client: HttpClient.HttpClient,
  request: HttpClientRequest.HttpClientRequest,
) {
  const response = yield* observed(timely(client.execute(request)), client, request);
  return isSuccess(response)
    ? Result.succeed(
        Stream.mapError(
          response.stream,
          () => new ModuleError({ reason: "Unreachable", detail: "The answer broke off." }),
        ),
      )
    : Result.fail(yield* timely(textOf(response)));
});

export const isSuccess = ({ status }: Pick<Answer, "status">): boolean => status >= 200 && status < 300;

/** The type of an answer in one word. It comes from outside, so only what looks like one is told. */
const typeOf = ({ headers }: Pick<Answer, "headers">): string | null =>
  /^[a-z]+\/[\w.+-]{1,60}/i.exec(headers["content-type"] ?? "")?.[0] ?? null;

/** How a text is seen to have a form, whatever type it came with: many systems call their JSON a page or plain text. */
const hasForm = {
  JSON: (text: string) => Option.isSome(Schema.decodeOption(Schema.fromJsonString(Schema.Unknown))(text)),
  XML: (text: string) => /^\s*<(?!html|!doctype\s+html)/i.test(text),
} as const;

/**
 * Says what is wrong with an answer that could not be read, and where to look. What has another form than the API mostly
 * comes from a website or a page for signing in, which is at the address or the port in place of it.
 */
export const unreadable =
  (form: keyof typeof hasForm) =>
  (answer: Answer): Effect.Effect<never, ModuleError> => {
    const { status, text } = answer;
    const type = typeOf(answer);
    const isTyped = type !== null && String.endsWith(String.toLowerCase(form))(String.toLowerCase(type));
    if (!isTyped && !hasForm[form](text)) {
      return unreachable(
        `Expected ${form} from an API and got ${type ?? "an answer without a type"} with status ${status}. Check the host name and the port, and what answers there.`,
      );
    }
    return isSuccess(answer) ? undocumented : unreachable(`The API answered with status ${status}.`);
  };

/** Reads an answer in JSON. */
export const json =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Answer): Effect.Effect<S["Type"], ModuleError, S["DecodingServices"]> =>
    Effect.catch(Schema.decodeEffect(Schema.fromJsonString(schema))(answer.text), () => unreadable("JSON")(answer));
