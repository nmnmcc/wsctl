/**
 * Has a program change something only if it is still as the program has read it. Every answer in JSON has a version, in the
 * header `ETag`. A call that changes something takes it in the header `If-Match`, and what it is about is read again for
 * that. This happens as the call begins, before another system is asked for anything, and once more in the transaction of
 * its first change. That one sees the database as it is at one moment, and begins anew if somebody else changes the same.
 */
import {
  Array,
  Context,
  Effect,
  Function,
  Iterable,
  MutableHashMap,
  MutableRef,
  Option,
  Schema,
  Scope,
  String,
  Struct,
  type Types,
} from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClientRequest, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApi, type HttpApiEndpoint, HttpApiError, HttpApiSchema } from "effect/http-api";
import { SqlClient } from "effect/sql";

import { CustomerAccess, Momentary, StaffAccess, UserAccess, VisitorAccess } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { Outdated } from "#domain/Errors";

import { alone } from "../database/Changes.ts";
import { Claim, unclaimed } from "../Operation.ts";
import { Site } from "../Site.ts";

const header = "if-match";

const changing = ["PUT", "PATCH", "DELETE"];

/** They all look at the header. */
const doors: ReadonlyArray<string> = [StaffAccess.key, CustomerAccess.key, UserAccess.key, VisitorAccess.key];

/** What can be read in JSON, by its address, and whether two answers are alike as long as nothing changes, whoever asks. */
const readable = MutableHashMap.empty<string, boolean>();
HttpApi.reflect(Api, {
  onGroup: Function.constVoid,
  onEndpoint: ({ endpoint: { method, path, query }, mergedAnnotations, successes }) => {
    const isJson = Array.some(
      successes.get(200) ?? [],
      (schema) => HttpApiSchema.getResponseEncodingSchema(schema)._tag === "Json",
    );
    if (method === "GET" && isJson) {
      // What takes a query has only what it was asked for.
      MutableHashMap.set(readable, path, query === undefined && !Context.get(mergedAnnotations, Momentary));
    }
  },
});

const above = (address: string): string => String.replace(/\/[^/]*$/u, "")(address);

const nearest = (path: string): Option.Option<string> =>
  path === ""
    ? Option.none()
    : Option.match(MutableHashMap.get(readable, path), {
        onNone: () => nearest(above(path)),
        onSome: (isComparable) => (isComparable ? Option.some(path) : Option.none()),
      });

/**
 * Where that can be read which a call changes: at its own address, or at the nearest above, such as a product for the status
 * of it. There is none if two answers of that cannot be compared.
 */
export const readAt = ({ method, middlewares, path }: HttpApiEndpoint.Top): Option.Option<string> =>
  Array.contains(changing, method) && Iterable.some(middlewares, ({ key }) => Array.contains(doors, key))
    ? nearest(path)
    : Option.none();

const isOutdated = Schema.is(Outdated);

const badVersion = (message: string) =>
  new HttpApiError.BadRequestProblem({
    detail: "The header If-Match cannot be used like this.",
    errors: [{ path: ["headers", header], message }],
  });

/** Refuses a version where it cannot be compared. Whoever sends one relies on that. */
export const heeded = Effect.fnUntraced(function* (endpoint: HttpApiEndpoint.Top) {
  const { headers } = yield* HttpServerRequest.HttpServerRequest;
  if (headers[header] !== undefined && Option.isNone(readAt(endpoint))) {
    return yield* badVersion("wsctl cannot compare a version for this call. Leave the header out.");
  }
  return undefined;
});

/** Gives an answer in JSON its version, by which it is known again. */
export const versioned = Effect.fnUntraced(function* (response: HttpServerResponse.HttpServerResponse) {
  const { method } = yield* HttpServerRequest.HttpServerRequest;
  const { body, status } = response;
  if (method !== "GET" || status !== 200 || body._tag !== "Uint8Array" || body.contentType !== "application/json") {
    return response;
  }
  const { digest } = yield* Digest.Digest;
  const version = Base64Url.encode(yield* Effect.orDie(digest(Digest.sha256, body.body)));
  return HttpServerResponse.setHeader(response, "etag", `"${version}"`);
});

/** Answers a request as the API does. */
export const Answering = Context.Reference<
  Effect.Effect<HttpServerResponse.HttpServerResponse, never, HttpServerRequest.HttpServerRequest | Scope.Scope>
>("wsctl/server/http/Unchanged/Answering", { defaultValue: () => Effect.die(new Error("Nobody answers.")) });

/** The version that something has now, for whoever asks for this call, and whether the database alone says so. */
const versionAt = Effect.fnUntraced(function* (address: string) {
  const { headers, remoteAddress } = yield* HttpServerRequest.HttpServerRequest;
  const { url } = yield* Site;
  const asking = HttpServerRequest.fromClientRequest(
    HttpClientRequest.get(new URL(address, url.origin), {
      headers: Struct.omit(headers, [header, "idempotency-key", "content-type", "content-length", "transfer-encoding"]),
    }),
  ).modify({ remoteAddress });
  const [answer, isAlone] = yield* alone(
    Effect.flatten(Answering).pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, asking),
      Effect.provideService(Claim, unclaimed),
    ),
  );
  return { version: Option.fromUndefinedOr(answer.headers["etag"]), isAlone };
});

/** The versions that the header names. What compresses an answer on its way marks its version as a weak one. */
const versionsIn = (sent: string): ReadonlyArray<string> =>
  Array.map(Array.fromIterable(String.matchAll(/"[\x21\x23-\x7E]*"/gu)(sent)), ([version]) => version);

/** Runs a call unless somebody has changed what it is about since whoever calls has read it. */
export const unlessChanged = Effect.map(
  Site,
  (site) =>
    <R>(
      endpoint: HttpApiEndpoint.Top,
      httpEffect: Effect.Effect<HttpServerResponse.HttpServerResponse, Types.unhandled, R>,
    ) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const { headers, url } = request;
        const sent = headers[header];
        const place = readAt(endpoint);
        if (sent === undefined || Option.isNone(place)) return yield* httpEffect;

        const versions = versionsIn(sent);
        const isAny = String.trim(sent) === "*";
        if (!isAny && Array.isReadonlyArrayEmpty(versions)) {
          return yield* badVersion("A version stands between quotation marks, as the header ETag has it.");
        }
        const further = String.split("/")(endpoint.path).length - String.split("/")(place.value).length;
        const [path] = String.split("?")(url);
        const address = further === 0 ? path : Array.reduce(Array.range(1, further), path, above);
        const seen = versionAt(address).pipe(
          Effect.provideService(Site, site),
          Effect.provideService(HttpServerRequest.HttpServerRequest, request),
          Effect.provideService(Scope.Scope, yield* Scope.Scope),
        );
        const isAsRead = (version: Option.Option<string>) =>
          Option.exists(version, (now) => isAny || Array.contains(versions, now));

        const { isAlone, version } = yield* seen;
        if (!isAsRead(version)) return yield* new Outdated();

        const claim = yield* Claim;
        // What another system says cannot be compared again, as by then it may have done what the call is for.
        const isCertain = MutableRef.make(!isAlone);
        return yield* httpEffect.pipe(
          Effect.provideService(Claim, {
            begun: Effect.gen(function* () {
              yield* claim.begun;
              if (MutableRef.get(isCertain) || isAsRead((yield* seen).version)) return undefined;
              return yield* Effect.die(new Outdated());
            }),
            ended: Effect.andThen(
              claim.ended,
              Effect.sync(() => void MutableRef.set(isCertain, true)),
            ),
          }),
          Effect.provideService(SqlClient.BeginTransaction, "BEGIN ISOLATION LEVEL REPEATABLE READ"),
          Effect.catchDefect((defect) => (isOutdated(defect) ? Effect.fail(defect) : Effect.die(defect))),
        );
      }),
);
