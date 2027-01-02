/**
 * How drivers speak HTTP. Every request goes through `exchange`, so that all
 * of them end in time, no answer fills the memory, and no failure repeats an
 * address or a header, which may hold a secret.
 */
import {
  Array,
  ByteSize,
  Context,
  Effect,
  Exit,
  Function,
  Option,
  type Redacted,
  Result,
  Schema,
  type Scope,
  Stream,
  String,
  Struct,
} from "effect";
import {
  type Headers,
  HttpClient,
  type HttpClientError,
  type HttpClientRequest,
  type HttpClientResponse,
} from "effect/http";

import { Fingerprint } from "#domain/Servers";
import type { HostName } from "#domain/Text";
import { type Unanswered, unanswered } from "#domain/Unanswered";

import packageJson from "../../../package.json" with { type: "json" };
import { calls, measured } from "../Measures.ts";
import * as Outages from "../Outages.ts";
import { ModuleError, undocumented, unreachable } from "./ModuleError.ts";

/** How wsctl names itself to a service that wants to know which program asks, with the address of its website. */
export const agent = `wsctl/${packageJson.version} (${packageJson.homepage})`;

/** By what a company proves who it is: a certificate and its private key, both in PEM. */
export interface Identity {
  readonly certificate: string;
  readonly key: Redacted.Redacted;
}

/**
 * Clients that know whom they speak to. One demands a valid certificate, and
 * `identified` does so as well and shows one of its own, for authorities that
 * know by it who asks. The others are for panels whose certificate is not valid, such as one that they
 * signed themselves: each takes only the certificate that staff trust, and
 * none while there is none. `outward` is for addresses that someone typed in,
 * and never goes to a server that is visited. They share no connection.
 */
export class Http extends Context.Service<
  Http,
  {
    readonly verifying: HttpClient.HttpClient;
    readonly identified: (identity: Identity) => Effect.Effect<HttpClient.HttpClient, ModuleError>;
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

/** What the usual codes of Node.js mean. It uses them for whatever went wrong between two machines. */
const meanings = {
  ECONNREFUSED: "refuses",
  ECONNRESET: "closes",
  UND_ERR_SOCKET: "closes",
  EAI_AGAIN: "notLookedUp",
  ENOTFOUND: "unknown",
  EHOSTUNREACH: "outOfReach",
  ENETUNREACH: "outOfReach",
  ETIMEDOUT: "silent",
  UND_ERR_CONNECT_TIMEOUT: "silent",
  UND_ERR_HEADERS_TIMEOUT: "slow",
  UND_ERR_BODY_TIMEOUT: "slow",
  CERT_HAS_EXPIRED: "expired",
  DEPTH_ZERO_SELF_SIGNED_CERT: "selfSigned",
  SELF_SIGNED_CERT_IN_CHAIN: "selfSigned",
  ERR_TLS_CERT_ALTNAME_INVALID: "otherName",
  UNABLE_TO_GET_ISSUER_CERT: "otherIssuer",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "otherIssuer",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "otherIssuer",
  ERR_SSL_WRONG_VERSION_NUMBER: "withoutTls",
  ERR_SSL_PACKET_LENGTH_TOO_LONG: "withoutTls",
} as const satisfies Readonly<Record<string, Unanswered>>;
const isKnown = Schema.is(Schema.Literals(Struct.keys(meanings)));

/** The host of an address. The rest of it may hold a secret. */
const hostOf = (url: string): string => URL.parse(url)?.host ?? "";

/** What one of the codes means at a host, with the code itself, by which one finds more. */
export const meaningAt = (host: string, code: string): string =>
  unanswered(isKnown(code) ? meanings[code] : "notAsked", { host, code });

/** Why a host was not reached, in words. The message of the cause may hold a secret. */
export const failureAt = (host: string, cause: unknown): string =>
  Option.match(Schema.decodeUnknownOption(Schema.Struct({ code: Schema.String }))(cause), {
    onNone: () => unanswered("disconnected", { host }),
    onSome: ({ code }) => meaningAt(host, code),
  });

/** The same of a library that has put the code into a message without secrets, which stays as it is where no code is in it. */
export const failureIn = (host: string, message: string): string =>
  Option.match(Array.findFirst(String.split(/[^A-Z_]+/u)(message), isKnown), {
    onNone: () => message,
    onSome: (code) => meaningAt(host, code),
  });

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
      TimeoutError: () => unreachable(unanswered("late", { seconds: "60" })),
      HttpClientError: ({ reason }) =>
        Option.match(Schema.decodeUnknownOption(Untrusted)(reason.cause), {
          onNone: () => unreachable(failureAt(hostOf(reason.request.url), reason.cause)),
          onSome: ({ certificate }) =>
            Effect.fail(
              new ModuleError({
                reason: "Unreachable",
                detail: unanswered("untrusted", { fingerprint: certificate }),
                certificate,
              }),
            ),
        }),
    }),
  );

/** Ends an answer that is longer than whoever keeps it takes, so that none fills the memory. */
export const limited = <E, R>(
  pieces: Stream.Stream<Uint8Array, E, R>,
  largest: ByteSize.ByteSize,
): Stream.Stream<Uint8Array, E | ModuleError, R> =>
  Stream.limitBytes<E | ModuleError, R>(pieces, largest, () => Stream.fromEffect(unreachable(unanswered("tooLong"))));

/** No answer that is understood here comes near it. */
const largestText = ByteSize.mebibytes(8);

/** Reads an answer as a whole. One without a body, such as `204 No Content`, says nothing. */
const textOf = (response: HttpClientResponse.HttpClientResponse) =>
  Effect.map(
    limited(
      Stream.catchReason(response.stream, "HttpClientError", "EmptyBodyError", () => Stream.empty),
      largestText,
    ).pipe(Stream.decodeText, Stream.mkString),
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

/** An answer to one question too many says how long to wait, or else a minute is enough for most. */
const isTooMany = ({ status }: Answer): boolean => status === 429;
const waitOf = ({ headers }: Answer): `${number} seconds` =>
  `${Number(headers["retry-after"] ?? Number.NaN) || 60} seconds`;

/**
 * Like `exchange`, for whoever has many questions and all the time that they take: whenever the other side says that it was
 * asked too often, it is asked again as soon as it allows that.
 */
export const patiently = (client: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
  exchange(client, request).pipe(
    Effect.tap((answer) => (isTooMany(answer) ? Effect.sleep(waitOf(answer)) : Effect.void)),
    Effect.repeat({ while: isTooMany }),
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
 * brings takes it `limited`.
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
          () => new ModuleError({ reason: "Unreachable", detail: unanswered("brokeOff") }),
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
      const got = { form, status: `${status}` };
      return unreachable(type === null ? unanswered("withoutType", got) : unanswered("otherForm", { ...got, type }));
    }
    return isSuccess(answer) ? undocumented : unreachable(unanswered("statusOfApi", { status: `${status}` }));
  };

/**
 * An address that another system gives for a person to follow. Only the web is meant: an address can also hold a script,
 * and whoever writes into a website of a customer says some of them.
 */
export const Link = Schema.URLFromString.check(
  Schema.makeFilter(({ protocol }) => protocol === "https:" || protocol === "http:", { expected: "a web address" }),
);

/** Reads an answer in JSON. */
export const json =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Answer): Effect.Effect<S["Type"], ModuleError, S["DecodingServices"]> =>
    Effect.catch(Schema.decodeEffect(Schema.fromJsonString(schema))(answer.text), () => unreadable("JSON")(answer));
