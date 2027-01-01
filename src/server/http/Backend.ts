/** The API as one effect, which the server calls for requests from outside, and for the pages it renders. */
import { Array, Context, Deferred, Effect, Function, Layer, Logger, Number, Ref, Scope, Struct } from "effect";
import {
  Headers,
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServerError,
  HttpServerRequest,
  HttpServerResponse,
  Multipart,
} from "effect/http";
import { HttpApi } from "effect/http-api";

import { Api as Contract } from "#domain/api/Api";
import { openapiPath } from "#domain/api/StaffSide";

import { discreet } from "../LogLines.ts";
import { Site } from "../Site.ts";
import * as Api from "./Api.ts";
import * as Exemplary from "./Exemplary.ts";
import * as Gateways from "./Gateways.ts";
import * as MailConsent from "./MailConsent.ts";
import * as MethodLinks from "./MethodLinks.ts";
import * as PaymentLinks from "./PaymentLinks.ts";
import * as Protocol from "./Protocol.ts";
import * as Unchanged from "./Unchanged.ts";

/** What comes with each request. */
type Requested = HttpServerRequest.HttpServerRequest | Scope.Scope;

/**
 * What others than the pages and programs call has no part in the contract.
 * So each of these answers itself whatever can go wrong, apart from a request
 * that cannot be read.
 */
const besides = [
  ...Gateways.routes,
  ...PaymentLinks.routes,
  ...MethodLinks.routes,
  MailConsent.route,
] satisfies ReadonlyArray<HttpRouter.Route<HttpServerError.HttpServerError, unknown>>;

const contracted = Array.empty<Protocol.Known>();
HttpApi.reflect(Contract, {
  onGroup: Function.constVoid,
  onEndpoint: ({ endpoint }) => void contracted.push(endpoint),
});

/** The description of the contract is no part of it either. */
const stranger = Protocol.strangers([...contracted, ...besides, { method: "GET", path: openapiPath }]);

type Answering<E, R> = Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>;

/** Asks somebody else what there is no call for here. */
const orElse =
  <E2, R2>(other: Answering<E2, R2>) =>
  <E, R>(answer: Answering<E, R>) =>
    Effect.catchIf(
      answer,
      (error) => HttpServerError.isHttpServerError(error) && error.reason._tag === "RouteNotFound",
      () => other,
    );

const api = HttpRouter.toHttpEffect(Layer.merge(Api.layer, HttpRouter.addAll(besides))).pipe(
  Effect.provideService(HttpRouter.RouterConfig, Protocol.routing),
  Effect.map(orElse(stranger)),
);
type Answer = Effect.Success<typeof api>;

/**
 * Most of what the API answers is about one reader. So no browser and nothing on the way keeps an answer, unless it
 * says itself for how long it may be kept.
 */
const unkept = (response: HttpServerResponse.HttpServerResponse) =>
  response.headers["cache-control"] === undefined
    ? HttpServerResponse.setHeader(response, "cache-control", "no-store")
    : response;

export class Backend extends Context.Service<
  Backend,
  { readonly answer: Effect.Effect<Effect.Success<Answer>, Effect.Error<Answer>, Requested> }
>()("wsctl/server/http/Backend") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const known = yield* api;
      const made = Effect.flatMap(known, (response) => Unchanged.versioned(unkept(response)));
      const services = yield* Effect.context<Exclude<Effect.Services<typeof made>, Requested>>();
      // Whatever has a name in a form is a file, also one of JSON.
      const answer = Effect.updateContext(made, (request: Context.Context<Requested>) =>
        Context.merge(services, request),
      ).pipe(Effect.provideService(Multipart.FieldMimeTypes, []));
      return Backend.of({ answer: Effect.provideService(answer, Unchanged.Answering, Effect.orDie(answer)) });
    }),
  );
}

/** The status of `Refused`. */
const refused = 409;

/**
 * Whether a page is a picture of what a customer sees who does not exist. What only customers can ask is answered with
 * examples then, and all else as it is.
 */
export const IsPicture = Context.Reference<boolean>("wsctl/server/http/Backend/IsPicture", {
  defaultValue: () => false,
});

/** Who looks at a page, and what came of what the page asked for them. */
class Visitor extends Context.Service<
  Visitor,
  {
    readonly request: HttpServerRequest.HttpServerRequest;
    readonly scope: Scope.Scope;
    /** Who writes down what comes of what the page asks for, as of any other request. */
    readonly loggers: ReadonlySet<Logger.Logger<unknown, void>>;
    /**
     * The highest status of all answers, which is that of the page for which
     * they were asked. What the rules do not allow at the moment, such as a
     * change of a service that is not paid for, does not count: the page
     * says so, and nothing is wrong with it.
     */
    readonly status: Ref.Ref<number>;
    /** What the page has asked and not heard yet. */
    readonly open: Ref.Ref<Questions>;
  }
>()("wsctl/server/http/Visitor") {}

interface Questions {
  readonly count: number;
  readonly allAnswered: Deferred.Deferred<void>;
}

const none = Effect.map(Deferred.make<void>(), (allAnswered): Questions => ({ count: 0, allAnswered }));

/**
 * Holds back the answer to a question until all others are answered that the
 * page asked meanwhile. It would be drawn anew for each of them, and only
 * the last time counts.
 */
const together =
  (open: Ref.Ref<Questions>) =>
  <A, E, R>(question: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const { allAnswered } = yield* Ref.updateAndGet(open, ({ count, ...rest }) => ({ ...rest, count: count + 1 }));
      const next = yield* none;
      const answered = Ref.modify(open, ({ count, ...rest }): readonly [boolean, Questions] =>
        count === 1 ? [true, next] : [false, { ...rest, count: count - 1 }],
      ).pipe(Effect.flatMap((isLast) => Effect.when(Deferred.succeed(allAnswered, undefined), Effect.succeed(isLast))));
      const answer = yield* Effect.ensuring(question, answered);
      yield* Deferred.await(allAnswered);
      return answer;
    });

/**
 * Calls the API in the name of whoever looks at the page that asks: with
 * their cookies, and from where they are. It only reads, so that what an
 * answer would change in the browser is not passed on.
 *
 * There is one for all pages, as it takes long to make what calls through it.
 * So it finds out who asks with every question. Where nobody does, there is
 * no answer.
 */
export const client = Effect.gen(function* () {
  const { answer } = yield* Backend;
  const example = orElse(answer)(yield* Exemplary.answers);
  const { url } = yield* Site;
  return HttpClient.make((request) =>
    Effect.gen(function* () {
      const visitor = yield* Effect.flatMap(Effect.serviceOption(Visitor), Effect.fromOption);
      const asked = HttpServerRequest.fromClientRequest(request).modify({
        remoteAddress: visitor.request.remoteAddress,
        headers: Headers.merge(
          request.headers,
          // Pages only ask here, some questions with a body. None can be led to do something from another site.
          Headers.fromInput({
            ...Struct.pick(visitor.request.headers, ["cookie", "user-agent"]),
            "sec-fetch-site": "same-origin",
          }),
        ),
      });
      const response = yield* ((yield* IsPicture) ? example : answer).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, asked),
        Effect.provideService(Scope.Scope, visitor.scope),
        Effect.provideService(Logger.CurrentLoggers, visitor.loggers),
        together(visitor.open),
      );
      if (response.status !== refused) yield* Ref.update(visitor.status, Number.max(response.status));
      return HttpServerResponse.toClientResponse(response, { request });
    }).pipe(Effect.orDie),
  ).pipe(
    HttpClient.mapRequest(HttpClientRequest.prependUrl(url.origin)),
    HttpClient.tapError((error) => Effect.logError("A page could not ask the API", error)),
  );
});

/** Makes a page for whoever made the request, and says what status the page has. */
export const inTheNameOf = Effect.fnUntraced(function* <A, E, R>(
  request: HttpServerRequest.HttpServerRequest,
  page: Effect.Effect<A, E, R>,
) {
  const visitor = {
    request,
    scope: yield* Scope.Scope,
    loggers: yield* Logger.CurrentLoggers,
    status: yield* Ref.make(200),
    open: yield* Ref.make(yield* none),
  };
  const made = yield* page.pipe(
    Effect.provideService(Visitor, visitor),
    Effect.provideService(Logger.CurrentLoggers, new Set([discreet([...visitor.loggers])])),
  );
  return { made, status: yield* Ref.get(visitor.status) };
});
