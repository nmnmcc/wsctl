/**
 * How the API answers what it does not do. A denial gets its text in the
 * language of whoever asked, a request that is wrong by itself hears what
 * would be right, and a mistake of wsctl has a code with which the log is
 * found.
 */
import {
  Array,
  Cause,
  Context,
  DateTime,
  Duration,
  Effect,
  ErrorReporter,
  Function,
  Iterable,
  Layer,
  Match,
  Option,
  pipe,
  Predicate,
  Record,
  Redacted,
  Result,
  Schema,
  SchemaAST,
  SchemaIssue,
  String,
  Struct,
  type Types,
} from "effect";
import { Digest } from "effect/crypto";
import {
  FindMyWay,
  HttpEffect,
  HttpMethod,
  HttpMiddleware,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
  HttpTraceContext,
} from "effect/http";
import { type HttpApiEndpoint, HttpApiError } from "effect/http-api";

import type { Realm } from "#domain/Access";
import { accountInAddress, customerCookie, StaffIdentity } from "#domain/api/Access";
import {
  exactly,
  NoSuchCall,
  Protocol,
  TooLarge,
  Unavailable,
  WrongMediaType,
  WrongMethod,
} from "#domain/api/Protocol";
import { openapiPath } from "#domain/api/StaffSide";
import { Denial } from "#domain/Errors";
import { codeOf } from "#domain/Mistakes";
import { deviceOf } from "#domain/Sessions";
import { addressIn } from "#domain/Site";
import { denialText } from "#localization/Refusals";

import { Database, silenceIn } from "../database/Database.ts";
import * as Mistakes from "../Mistakes.ts";
import { begun } from "../Occasion.ts";
import { office } from "../Operation.ts";
import { answeringTo } from "../Sent.ts";
import { Site } from "../Site.ts";
import { catalogFor, readableByCustomers, wordingFor } from "../Wording.ts";
import { languageOf, readingOf } from "./Reader.ts";
import { heeded } from "./Unchanged.ts";
import { address } from "./Whence.ts";

/** Whether only staff may call it. */
const isOfStaff = ({ middlewares }: HttpApiEndpoint.Top) =>
  Iterable.some(middlewares, ({ key }) => key === StaffIdentity.key);

export const isDenial = Schema.is(Denial);
const encodeDenial = Schema.encodeEffect(Denial);
const decodeDenial = Schema.decodeEffect(Denial);

/** The words for whoever sends a request. */
export const wordsFor = (request: HttpServerRequest.HttpServerRequest) =>
  Effect.gen(function* () {
    const { settings } = yield* office;
    return yield* wordingFor(readingOf(request, settings, yield* readableByCustomers(settings), null), settings);
  });

/** Adds a header to the answer, whatever writes it. */
const alongside = (headers: Readonly<Record<string, string>>) =>
  HttpEffect.appendPreResponseHandler((_, response) =>
    Effect.succeed(HttpServerResponse.setHeaders(response, headers)),
  );

/** What programs go by, and no person sees: when to try again, and what a program has to show. */
const headersOf = (denial: Denial, endpoint: HttpApiEndpoint.Top, now: DateTime.Utc) =>
  Match.value(denial).pipe(
    Match.tag("TooMany", ({ limit, policy, seconds, until }) => {
      const wait = `${Math.max(1, Math.ceil(Duration.toSeconds(DateTime.distance(now, until))))}`;
      return {
        "retry-after": wait,
        "ratelimit-policy": `"${policy}";q=${limit};w=${seconds}`,
        ratelimit: `"${policy}";a=0;w=${wait}`,
      };
    }),
    Match.tag("Unauthorized", () => (isOfStaff(endpoint) ? { "www-authenticate": "Bearer" } : {})),
    Match.orElse(() => ({})),
  );

const isDeclared = (error: unknown): error is Types.unhandled => isDenial(error);

/** Fails with a denial that the call has declared, as one like it has come of the call itself. */
export const denying = (denial: Denial): Effect.Effect<never, Types.unhandled> =>
  isDeclared(denial) ? Effect.fail(denial) : Effect.die(denial);

const denied = Effect.fnUntraced(function* (denial: Denial, endpoint: HttpApiEndpoint.Top) {
  const message = denialText(denial, yield* wordsFor(yield* HttpServerRequest.HttpServerRequest));
  yield* alongside(headersOf(denial, endpoint, yield* DateTime.now));
  const spoken = yield* encodeDenial(denial).pipe(
    Effect.flatMap((fields) => decodeDenial({ ...fields, message })),
    Effect.orDie,
  );
  return yield* denying(spoken);
});

/** Everything that is wrong is only looked for in what is not longer, in characters, as each item of a list could be. */
const readable = 64 * 1024;
/** So many problems are told of at most. */
const told = 100;

/** Whoever has sent a name that is not known learns which ones are. */
const problemsOf = SchemaIssue.makeFormatterStandardSchemaV1({
  leafHook: (issue) =>
    issue._tag === "UnexpectedKey" && SchemaAST.isObjects(issue.ast)
      ? `Unknown. Known are ${Array.join(Array.map(issue.ast.propertySignatures, Function.flow(Struct.get("name"), globalThis.String)), ", ")}`
      : SchemaIssue.defaultLeafHook(issue),
});

const json = "application/json";

/** What a text says, if it is JSON. */
const jsonIn = <E>(text: Effect.Effect<string, E>): Effect.Effect<unknown> =>
  Effect.orElseSucceed(Effect.flatMap(text, Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))), () => null);

/** All that is wrong with a body in JSON. The error that it was refused with only has the first problem. */
const allOf = Effect.fnUntraced(function* (error: HttpApiError.HttpApiSchemaError, { payload }: HttpApiEndpoint.Top) {
  const taken = payload.get(json);
  if (error.kind !== "Payload" || taken === undefined) return error.cause.issue;
  const { text } = yield* HttpServerRequest.HttpServerRequest;
  const body = yield* text;
  if (body.length > readable) return error.cause.issue;
  const schema = Schema.make<Schema.Codec<unknown>>(Schema.Union(taken.schemas).ast);
  return yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(body).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema, { ...exactly, errors: "all" })),
    Effect.match({ onFailure: ({ issue }) => issue, onSuccess: () => error.cause.issue }),
  );
});

const keyOf = (segment: PropertyKey | { readonly key: PropertyKey }) => {
  const key = Predicate.isObject(segment) ? segment.key : segment;
  return Predicate.isNumber(key) ? key : `${Predicate.isSymbol(key) ? key.description : key}`;
};

type Misfits = NonNullable<HttpApiError.BadRequestProblem["errors"]>;

/** Whoever reads only the text learns what to begin with. */
const refusal = (errors: Misfits) => {
  const said = Array.map(
    errors,
    ({ message, path }) => `${Array.join(Array.map(path, globalThis.String), ".")}: ${message}`,
  );
  const more = said.length > 1 ? ` (and ${said.length - 1} more)` : "";
  return new HttpApiError.BadRequestProblem({
    detail: `The request does not fit its schema. ${Array.join(Array.take(said, 1), "")}${more}`,
    errors,
  });
};

/** Says of a request that does not fit its schema where it does not, beginning with the part of the request. */
const misfit = (error: HttpApiError.HttpApiSchemaError, endpoint: HttpApiEndpoint.Top) =>
  Effect.gen(function* () {
    const { issues } = problemsOf(yield* Effect.orElseSucceed(allOf(error, endpoint), () => error.cause.issue));
    const placed = Array.map(issues, ({ message, path = [] }) => ({
      path: [String.toLowerCase(error.kind), ...Array.map(path, keyOf)],
      message,
    }));
    // What has several forms fits none of them, and is one place all the same.
    const places = Record.values(
      Array.groupBy(placed, ({ path }) => Array.join(Array.map(path, globalThis.String), ".")),
    );
    return yield* refusal(
      Array.map(Array.take(places, told), (each) => ({
        path: Array.headNonEmpty(each).path,
        message: Array.join(Array.dedupe(Array.map(each, Struct.get("message"))), ". "),
      })),
    );
  });

/** How programs write that they have nothing to say. */
const nothing = /^\s*(\{\s*\}|\[\s*\]|null)?\s*$/;

/** What was sent to a call that takes nothing of the kind, so that it has no schema by which it could be refused. */
const strays = Effect.fnUntraced(function* ({ payload, query }: HttpApiEndpoint.Top) {
  const { method, text } = yield* HttpServerRequest.HttpServerRequest;
  const names = query === undefined ? Record.keys(yield* HttpServerRequest.ParsedSearchParams) : [];
  const isMute = payload.size > 0 || !HttpMethod.hasBody(method) || nothing.test(yield* Effect.orDie(text));
  return [
    ...Array.map(names, (name) => ({ path: ["query", name], message: "This call takes no query" })),
    ...(isMute ? [] : [{ path: ["payload"], message: "This call takes no body" }]),
  ] satisfies Misfits;
});

/** Tells who sent something in another format in which ones the call reads it. */
const unread = ({ payload }: HttpApiEndpoint.Top) => {
  const formats = Array.fromIterable(payload.keys());
  return Effect.andThen(
    alongside({ accept: Array.join(formats, ", ") }),
    Effect.fail(new WrongMediaType({ detail: `Send the header Content-Type: ${Array.join(formats, " or ")}` })),
  );
};

/**
 * How every router reads an address. What is sealed into a link is longer than what a router takes from a path by
 * itself, and a page whose secret it does not take is found as any other page, whose address the log says.
 */
export const routing = { maxParamLength: 1000 };

/**
 * Tells whoever asked the trace of their request, by which others who take part in it, and the log, know it. The logs of
 * the staff do not go by that: whoever asks can name one that somebody else has.
 */
export const traced = HttpMiddleware.make((httpEffect) =>
  Effect.gen(function* () {
    const span = yield* Effect.currentSpan;
    yield* alongside(Struct.pick(HttpTraceContext.toHeaders(span), ["traceparent"]));
    return yield* begun(httpEffect);
  }),
);

/**
 * Logs a mistake of wsctl under a code, and says to whoever asked what they
 * can do about it. Staff find it under the code. The texts
 * are not those of the operator, as the database may be what does not work.
 */
export const apology = Effect.fnUntraced(function* (cause: Cause.Cause<unknown>, realm: Realm) {
  const { traceId } = yield* Effect.orDie(Effect.currentSpan);
  const { cookies, headers, method, originalUrl } = yield* HttpServerRequest.HttpServerRequest;
  const code = codeOf(traceId);
  yield* Effect.annotateLogs(Effect.logError("A request failed", cause), { code });
  yield* Mistakes.note(traceId, {
    method,
    address: originalUrl,
    device: deviceOf(headers["user-agent"] ?? ""),
    ip: yield* address,
    // Staff can be signed in as a customer in the same browser, who has nothing to do with it.
    token: realm === "staff" ? Redacted.make("") : Redacted.make(cookies[customerCookie.key] ?? ""),
  });
  const language = languageOf(yield* HttpServerRequest.HttpServerRequest, "en");
  const { messages } = yield* catalogFor(language, "en");
  return { code, language, text: messages.denial.broken(code) };
}, Effect.withSpan("mistake"));

/** In seconds. Whatever is away for longer is asked for again as often. */
const pause = 60;

/**
 * Says that nothing can be done as long as the database is away. That is no mistake of wsctl, and there is nothing to
 * find under a code: the log says what is away.
 */
export const unavailable = Effect.fnUntraced(function* (cause: Cause.Cause<unknown>) {
  yield* Effect.logError("A request could not be answered", cause);
  yield* alongside({ "retry-after": `${pause}` });
  const language = languageOf(yield* HttpServerRequest.HttpServerRequest, "en");
  const { messages } = yield* catalogFor(language, "en");
  return new Unavailable({ detail: messages.denial.unavailable });
});

const broken = Effect.fnUntraced(function* (cause: Cause.Cause<unknown>, endpoint: HttpApiEndpoint.Top) {
  const { code: instance, text: detail } = yield* apology(cause, isOfStaff(endpoint) ? "staff" : "customer");
  return yield* new HttpApiError.InternalServerErrorProblem({ instance, detail });
});

/** Whether a failure has an answer of its own: an error that the contract has, or one that was given as an answer. */
export const isAnswered = (cause: Cause.Cause<unknown>): boolean =>
  Result.match(Cause.findDefect(cause), {
    onFailure: () => Option.isSome(Cause.findErrorOption(cause)),
    onSuccess: HttpServerResponse.isHttpServerResponse,
  });

const silent = HttpServerResponse.empty({ status: 500 });

/**
 * What comes of a mistake, which is all that is no error of the contract. Some are of who sent the request, such as a
 * body without an end, and say so by themselves.
 */
const failed = Effect.fnUntraced(function* <E>(cause: Cause.Cause<E>, endpoint: HttpApiEndpoint.Top) {
  if (isAnswered(cause)) return yield* Effect.failCause(cause);
  if (Option.isSome(silenceIn(cause))) return yield* yield* unavailable(cause);
  const mistake = Result.getOrElse(Cause.findDefect(cause), () => Cause.squash(cause));
  const response = yield* HttpServerRespondable.toResponseOrElseDefect(mistake, silent);
  if (response.status === 413) return yield* new TooLarge();
  return response.status < 500 ? response : yield* broken(cause, endpoint);
});

/**
 * The parameters in the address of a call, without the one that says of which account it is. That was read before (`Naming.ts`),
 * and may stand in every address but those for staff, who say in the path whom they mean.
 */
const withoutAccount = <A, E, R>(httpEffect: Effect.Effect<A, E, R>, endpoint: HttpApiEndpoint.Top) =>
  isOfStaff(endpoint)
    ? httpEffect
    : Effect.updateService(httpEffect, HttpServerRequest.ParsedSearchParams, Struct.omit([accountInAddress]));

export const layer = Layer.effect(
  Protocol,
  Effect.map(
    Effect.map(Effect.context<Database | Digest.Digest>(), Context.pick(Database, Digest.Digest)),
    (services) =>
      (httpEffect, { endpoint }) =>
        Effect.gen(function* () {
          const stray = yield* strays(endpoint);
          if (Array.isReadonlyArrayNonEmpty(stray)) return yield* refusal(Array.take(stray, told));
          yield* heeded(endpoint);
          const { text } = yield* HttpServerRequest.HttpServerRequest;
          const response = yield* answeringTo(endpoint.payload.has(json) ? jsonIn(text) : Effect.succeed(null))(
            httpEffect,
          );
          if (response.status === 415) return yield* unread(endpoint);
          return response.status === 413 ? yield* new TooLarge() : response;
        }).pipe(
          (answered) => withoutAccount(answered, endpoint),
          Effect.catch((error) =>
            Effect.gen(function* () {
              if (isDenial(error)) return yield* denied(error, endpoint);
              if (!HttpApiError.HttpApiSchemaError.is(error)) return yield* Effect.fail(error);
              return yield* ErrorReporter.isIgnored(error) ? misfit(error, endpoint) : Effect.die(error);
            }),
          ),
          Effect.catchCause((cause) => failed(cause, endpoint)),
          Effect.provideContext(services),
        ),
  ),
);

const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** A call that there is. */
export interface Known {
  readonly method: string;
  readonly path: string;
}

/** Answers what no call is there for: whether nothing has this address, or only this method is wrong. */
export const strangers = (known: Iterable<Known>) => {
  const router = FindMyWay.make<string>();
  for (const { method, path } of known) router.on(method, `/${String.slice(1)(path)}`, method);
  return Effect.gen(function* () {
    const { method, url } = yield* HttpServerRequest.HttpServerRequest;
    const others = pipe(
      methods,
      Array.filter((other) => router.find(other, url) !== undefined),
      Array.flatMap((other) => (other === "GET" ? [other, "HEAD"] : [other])),
    );
    if (Array.isReadonlyArrayEmpty(others)) {
      const { url: site } = yield* Site;
      const detail = `There is no such call. ${addressIn({ url: site.href }, openapiPath)} describes all that there are.`;
      return yield* HttpServerRespondable.toResponse(new NoSuchCall({ detail }));
    }
    const allow = Array.join(others, ", ");
    const answer = yield* HttpServerRespondable.toResponse(
      new WrongMethod({ detail: `This address does not take ${method}, but ${allow}.` }),
    );
    return HttpServerResponse.setHeader(answer, "allow", allow);
  });
};
