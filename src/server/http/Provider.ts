/**
 * Where other programs of the operator speak OpenID Connect with wsctl: what they
 * learn of it from its address, where they send people, to sign in and to sign
 * out, and where they change codes for tokens, renew and end these, and ask who
 * someone is.
 */
import { Effect, Layer, Option, Predicate, Record, Redacted, Result, String } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse, UrlParams } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { customerCookie } from "#domain/api/Access";

import * as Applications from "../Applications.ts";
import * as Sessions from "../Sessions.ts";
import * as SigningKeys from "../SigningKeys.ts";

/** Nobody keeps what is told here, neither the program nor anyone in between. */
const unkept = { "cache-control": "no-store", pragma: "no-cache" };

/** For the script on the page of a program too, as nothing here depends on what the browser keeps of wsctl. */
const forScripts = { "access-control-allow-origin": "*" };

const answer = (body: unknown, status = 200, headers: Readonly<Record<string, string>> = {}) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: { ...unkept, ...forScripts, ...headers } });

/** What anyone may read. */
const open = (body: unknown) => HttpServerResponse.jsonUnsafe(body, { headers: forScripts });

/** What a browser asks before it lets a script send a token along. */
const permitted = HttpServerResponse.empty({
  status: 204,
  headers: {
    ...forScripts,
    "access-control-allow-methods": "GET, POST",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "7200",
  },
});

const formType = "application/x-www-form-urlencoded";

const isForm = ({ headers }: HttpServerRequest.HttpServerRequest) =>
  String.startsWith(formType)(String.toLowerCase(headers["content-type"] ?? ""));

/** The fields of a form. One that is sent twice counts as not sent. */
const formOf = (request: HttpServerRequest.HttpServerRequest) =>
  Effect.map(
    Effect.orElseSucceed(request.urlParamsBody, () => UrlParams.empty),
    (params) => Record.filter(UrlParams.toRecord(params), Predicate.isString),
  );

/** What a program has its visitor send along, whichever way it has them come. */
const sentAlong = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  return request.method === "POST"
    ? yield* formOf(request)
    : Record.filter(yield* HttpServerRequest.ParsedSearchParams, Predicate.isString);
});

const onward = (url: URL) => HttpServerResponse.redirect(url, { status: 303, headers: unkept });

const authorize = Effect.gen(function* () {
  const parameters = yield* sentAlong;
  const session = yield* HttpApiBuilder.securityDecode(customerCookie);
  const person = Option.getOrNull(yield* Sessions.userOf(session));
  const { url } = yield* Applications.authorize(parameters, person, yield* Sessions.shownAt(session));
  return onward(url);
});

/** Whoever is there is asked on the page, so nothing has to be known of them here. */
const signOut = Effect.map(Effect.flatMap(sentAlong, Applications.partingFor), onward);

/** What a program is told that has asked for something with a form, and has shown which one it is. */
const told = <A, E, R>(
  ask: (
    fields: Readonly<Record<string, string>>,
    authorization: string | undefined,
  ) => Effect.Effect<Result.Result<A, Applications.Wrong>, E, R>,
) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (!isForm(request)) {
      const wrong: Applications.Wrong = { error: "invalid_request", error_description: `Send a form as ${formType}.` };
      return answer(wrong, 400);
    }
    const { authorization } = request.headers;
    const outcome = yield* ask(yield* formOf(request), authorization);
    return Result.match(outcome, {
      onSuccess: (body) => answer(body),
      onFailure: (wrong) =>
        wrong.error === "invalid_client"
          ? answer(wrong, 401, authorization === undefined ? {} : { "www-authenticate": 'Basic realm="wsctl"' })
          : answer(wrong, 400),
    });
  });

const userinfo = Effect.gen(function* () {
  const { headers } = yield* HttpServerRequest.HttpServerRequest;
  const [scheme, shown = ""] = String.split(" ")(headers["authorization"] ?? "");
  const claims =
    String.toLowerCase(scheme) === "bearer" && shown !== ""
      ? yield* Applications.userinfo(Redacted.make(shown))
      : Option.none();
  return Option.match(claims, {
    onNone: () => {
      const wrong: Applications.Wrong = {
        error: "invalid_token",
        error_description:
          "The access_token belongs in the header Authorization as Bearer. There is none, or it has ended.",
      };
      const { error, error_description } = wrong;
      return answer(wrong, 401, {
        "www-authenticate": `Bearer error="${error}", error_description="${error_description}"`,
      });
    },
    onSome: (body) => answer(body),
  });
});

const { paths } = Applications;

export const layer = Layer.mergeAll(
  HttpRouter.add("GET", `/${paths.discovery}`, Effect.map(Applications.discovery, open)),
  HttpRouter.add("GET", `/${paths.keys}`, Effect.map(SigningKeys.published, open)),
  HttpRouter.add("GET", `/${paths.authorize}`, authorize),
  HttpRouter.add("POST", `/${paths.authorize}`, authorize),
  HttpRouter.add("GET", `/${paths.signOut}`, signOut),
  HttpRouter.add("POST", `/${paths.signOut}`, signOut),
  HttpRouter.add("POST", `/${paths.token}`, told(Applications.exchange)),
  HttpRouter.add("OPTIONS", `/${paths.token}`, permitted),
  HttpRouter.add("POST", `/${paths.revoke}`, told(Applications.revoke)),
  HttpRouter.add("OPTIONS", `/${paths.revoke}`, permitted),
  HttpRouter.add("GET", `/${paths.userinfo}`, userinfo),
  HttpRouter.add("POST", `/${paths.userinfo}`, userinfo),
  HttpRouter.add("OPTIONS", `/${paths.userinfo}`, permitted),
);
