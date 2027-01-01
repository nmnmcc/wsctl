/**
 * The Flow Service, by which programs hand files to an approved platform, as the standard XP Z12-013 describes it for all of
 * them. A file becomes a flow there. The platform looks at it later, and says of it whether it has taken it.
 *
 * @see https://fnfe-mpe.org/ressources/
 */
import { Failure, Http } from "@nmnmcc/wsctl/plugin";
import { Array, Data, Duration, Effect, Number, Option, pipe, type Redacted, Schema, String } from "effect";
import { Digest } from "effect/crypto";
import { type HttpClient, HttpClientRequest } from "effect/http";

/** The platform wants no more requests for so long. */
export class Busy extends Data.TaggedError("Busy")<{ readonly pause: Duration.Duration }> {}

/** Where a platform is, and by what it lets a company in. */
export interface Access {
  readonly flows: URL;
  readonly tokens: URL;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly organization: string;
}

/** What is told of a file besides itself. */
export interface Told {
  readonly name: string;
  /** Finds the flow again, also if nobody has heard what it is called there. */
  readonly trackingId: string;
  /** What the invoice is for the reform. */
  readonly rule: string;
}

/** The name of a flow. It becomes a part of an address. */
const FlowId = Schema.String.check(Schema.isPattern(/^(?!\.{1,2}$)[!-~]{1,200}$/u));

const Said = Schema.optional(Schema.NullOr(Schema.String));

const Detail = Schema.Struct({ level: Schema.String, item: Said, reasonCode: Schema.String, reasonMessage: Said });

const Flow = Schema.Struct({
  flowId: FlowId,
  trackingId: Said,
  flowSyntax: Said,
  acknowledgement: Schema.Struct({
    status: Schema.Literals(["Pending", "Ok", "Error"]),
    details: Schema.optional(Schema.NullOr(Schema.Array(Detail))),
  }),
});
export type Flow = typeof Flow.Type;

const Named = Schema.Struct({ flowId: FlowId });
const Found = Schema.Struct({ results: Schema.optional(Schema.NullOr(Schema.Array(Flow))) });
const Problem = Schema.Struct({ errorCode: Schema.String, errorMessage: Said, details: Said });

/** Not every platform says how long a token is valid. One that does not gets a new one asked for each time. */
const Granted = Schema.Struct({ ...Http.Access.fields, expires_in: Schema.optional(Schema.Finite) });
const Denied = Schema.Struct({ error: Schema.String, error_description: Said });

const encoded = (value: Schema.Json) => Effect.orDie(Schema.encodeEffect(Schema.fromJsonString(Schema.Json))(value));

/** The longest reason that is passed on. */
const longest = 1000;

/** A code with what is said of it. */
const wordsOf = (code: string, ...told: ReadonlyArray<string | null | undefined>) =>
  pipe(
    told,
    Array.filter((text) => typeof text === "string"),
    Array.map(String.trim),
    Array.filter(String.isNonEmpty),
    Array.join(" "),
    (words) => String.slice(0, longest)(words === "" ? code : `${code}: ${words}`),
  );

/** Why the platform has not taken a file, in its words with its codes. */
export const reasonsOf = ({ acknowledgement: { details } }: Flow) => {
  const all = details ?? [];
  const errors = Array.filter(all, ({ level }) => level === "Error");
  return Array.isReadonlyArrayEmpty(errors) ? all : errors;
};
export const wordsIn = (flow: Flow) =>
  pipe(
    reasonsOf(flow),
    Array.map(({ item, reasonCode, reasonMessage }) =>
      wordsOf(reasonCode, reasonMessage, item == null || item === "" ? "" : `(${item})`),
    ),
    Array.join("\n"),
    String.slice(0, longest),
  );

const problemIn = (answer: Http.Answer) =>
  Effect.map(Http.json(Problem)(answer), ({ details, errorCode, errorMessage }) =>
    wordsOf(errorCode, errorMessage, details),
  );

/** What an answer says that is not the wanted one. What is wrong with the way in has nothing to do with what was asked. */
const explained = (answer: Http.Answer) =>
  Effect.flatMap(
    Effect.orElseSucceed(problemIn(answer), () => `The answer has the status ${answer.status}.`),
    (told) =>
      answer.status >= 500 || answer.status === 401 || answer.status === 403
        ? Failure.unreachable(told)
        : Failure.refused(told),
  );

const read =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Http.Answer) =>
    Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer);

/** With these the platform refuses a file as soon as it comes. */
const isRefusal = ({ status }: Http.Answer) => Array.contains([400, 413, 422], status);
/** With these it says that it has no flow of a name, or that it never gives such names. */
const isUnknown = ({ status }: Http.Answer) => Array.contains([400, 404, 410], status);

/** So many seconds a platform rests if it does not say how long. */
const usualPause = 60;

const pauseOf = ({ headers }: Http.Answer) =>
  Duration.seconds(
    pipe(
      Number.parse(headers["retry-after"] ?? ""),
      Option.map(Number.clamp({ minimum: 1, maximum: 86_400 })),
      Option.getOrElse(() => usualPause),
    ),
  );

/** Asks for a token of the company. */
const grantWith = (client: HttpClient.HttpClient) => (access: Access) =>
  Effect.gen(function* () {
    const answer = yield* Http.exchange(
      client,
      HttpClientRequest.post(access.tokens).pipe(
        HttpClientRequest.basicAuth(access.clientId, access.clientSecret),
        HttpClientRequest.acceptJson,
        HttpClientRequest.bodyUrlParams({ grant_type: "client_credentials" }),
      ),
    );
    if (Http.isSuccess(answer)) {
      const { access_token, expires_in = 0 } = yield* Http.json(Granted)(answer);
      return { access_token, expires_in };
    }
    const { error, error_description: words } = yield* Http.json(Denied)(answer);
    const told = wordsOf(error, words);
    return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(told) : Failure.refused(told);
  });

/** What came of a file that was sent: its name there, or why the platform does not even look at it. */
export type Handed =
  | { readonly _tag: "Taken"; readonly flowId: string }
  | { readonly _tag: "Refused"; readonly words: string };

export const connect = Effect.fnUntraced(function* (access: Access) {
  const { verifying: client } = yield* Http.Http;
  const { digestHex } = yield* Digest.Digest;
  const authorized = yield* Http.authorized(client, grantWith(client));
  const base = String.replace(/\/+$/u, "")(access.flows.href);

  const send = Effect.fnUntraced(function* (
    method: typeof HttpClientRequest.get,
    path: string,
    shape: (request: HttpClientRequest.HttpClientRequest) => HttpClientRequest.HttpClientRequest = (request) => request,
  ) {
    const request = method(`${base}/v1/${path}`).pipe(HttpClientRequest.acceptJson, shape);
    const answer = yield* authorized(
      access,
      access.organization === ""
        ? request
        : HttpClientRequest.setHeader(request, "Organization-Id", access.organization),
    );
    return answer.status === 429 ? yield* new Busy({ pause: pauseOf(answer) }) : answer;
  });

  return {
    /** The flows that were made of a file by the name that wsctl gave it. */
    find: (trackingId: string) =>
      send(
        HttpClientRequest.post,
        "flows/search",
        HttpClientRequest.bodyJsonUnsafe({ limit: 100, where: { trackingId } }),
      ).pipe(
        Effect.flatMap(read(Found)),
        // What is said of an invoice later is a flow as well, in a form of its own.
        Effect.map(({ results }) =>
          Array.filter(results ?? [], (flow) => flow.trackingId === trackingId && flow.flowSyntax === "UBL"),
        ),
      ),
    /** A flow, or nothing if the platform does not know it. */
    get: Effect.fnUntraced(function* (flowId: string) {
      const answer = yield* send(HttpClientRequest.get, `flows/${encodeURIComponent(flowId)}?docType=Metadata`);
      return isUnknown(answer) ? null : yield* read(Flow)(answer);
    }),
    /** Sends a file. */
    hand: Effect.fnUntraced(function* (content: string, { name, rule, trackingId }: Told) {
      const bytes = new TextEncoder().encode(content);
      const flowInfo = yield* encoded({
        name,
        flowSyntax: "UBL",
        flowProfile: "CIUS",
        processingRule: rule,
        trackingId,
        sha256: yield* digestHex(Digest.sha256, bytes),
      });
      const answer = yield* send(
        HttpClientRequest.post,
        "flows",
        HttpClientRequest.bodyFormDataRecord({
          flowInfo: new File([flowInfo], "flowInfo.json", { type: "application/json" }),
          file: new File([bytes], name, { type: "application/xml" }),
        }),
      );
      if (isRefusal(answer)) return { _tag: "Refused", words: yield* problemIn(answer) } satisfies Handed;
      const { flowId } = yield* read(Named)(answer);
      return { _tag: "Taken", flowId } satisfies Handed;
    }),
  };
});
