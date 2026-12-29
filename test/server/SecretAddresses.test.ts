/** Whoever reads the log gets in nowhere with it. */
import { assert, layer } from "@effect/vitest";
import {
  Array,
  Context,
  Effect,
  Function,
  Layer,
  Logger,
  Option,
  pipe,
  Predicate,
  Record,
  Redacted,
  References,
  Schema,
  type Scope,
  String,
} from "effect";
import { HttpEffect, HttpMiddleware, HttpRouter, HttpServer, type HttpServerRequest } from "effect/http";
import { HttpApi } from "effect/http-api";

import { CustomerRoute } from "#customer/routes";
import { customerCookie } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { pageKey } from "#domain/SecretAddress";
import { Email } from "#domain/Text";
import { Actor } from "#server/Actor";
import * as Captcha from "#server/Captcha";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import * as Gateways from "#server/http/Gateways";
import * as MethodLinks from "#server/http/MethodLinks";
import * as Pages from "#server/http/Pages";
import * as PaymentLinks from "#server/http/PaymentLinks";
import { routing } from "#server/http/Protocol";
import * as Provider from "#server/http/Provider";
import { discretion } from "#server/Observability";
import { operation } from "#server/Operation";
import * as Sessions from "#server/Sessions";
import { StaffRoute } from "#staff/routes";

import { watching } from "../support/watching.ts";
import * as World from "../support/world.ts";

const services = Layer.merge(Backend.layer, Assets.none).pipe(
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provideMerge(Layer.effectDiscard(World.setRules({}))),
  Layer.provideMerge(World.layer),
);

interface Place {
  readonly method: string;
  readonly path: string;
}

const endpoints = Array.empty<Place>();
HttpApi.reflect(Api, {
  onGroup: Function.constVoid,
  onEndpoint: ({ endpoint: { method, path } }) => void endpoints.push({ method, path }),
});

/** A page is asked for, and a browser without scripts sends its form there. */
const pages = pipe(
  [...Record.values(CustomerRoute.routes), ...Record.values(StaffRoute.routes)],
  Array.flatMap(({ path }) => [
    { method: "GET", path },
    { method: "GET", path: `${path}/` },
    { method: "GET", path: `${path}/more` },
    { method: "POST", path },
  ]),
);

/** By what the log knows a page, and a part of it that fails. */
const keysOf = (path: string) =>
  Array.getSomes([
    Option.map(CustomerRoute.parse(path), (route) => pageKey(route, CustomerRoute.printPath(route))),
    Option.map(StaffRoute.parse(path), (route) => pageKey(route, StaffRoute.printPath(route))),
  ]);

const secret = "hush-hush-hush";
const ada = Email.make("ada@example.com");
const fromHere = Effect.provideService(Actor, { _tag: "Guest", ip: "198.51.100.7" } as const);
const at = (path: string, init: RequestInit = {}) => new Request(`https://my.example${path}`, init);
const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** One as short as a random token, and one as long as what is sealed for a link: who it is for, and until when. */
const secrets = [secret, String.repeat(40)("hush-")];

/** All that wsctl answers, as its server does. */
const serving = Effect.gen(function* () {
  const api = HttpRouter.use((router) => Effect.flatMap(Backend, ({ answer }) => router.add("*", "/api/*", answer)));
  const answer = yield* HttpRouter.toHttpEffect(Layer.mergeAll(Pages.layer, Provider.layer, api)).pipe(
    Effect.provideService(HttpRouter.RouterConfig, routing),
  );
  type Requested = HttpServerRequest.HttpServerRequest | Scope.Scope;
  const context = yield* Effect.context<Exclude<Effect.Services<typeof answer>, Requested>>();
  return HttpEffect.toWebHandler(
    Effect.updateContext(answer, (request: Context.Context<Requested>) => Context.merge(context, request)),
    HttpMiddleware.logger,
  );
});

layer(services)("The log", (test) => {
  test.effect("never says of an address what lets in whoever knows it", () =>
    Effect.gen(function* () {
      const handler = yield* serving;
      const logged = Array.empty<string>();
      const logger = Logger.make(({ fiber }) => {
        const { "http.method": method, "http.url": url } = fiber.getRef(References.CurrentLogAnnotations);
        if (Predicate.isString(method) && Predicate.isString(url)) logged.push(`${method} ${url}`);
      });
      const { all, watched } = watching(logger);
      const logging = yield* Layer.build(watched);

      const places = Array.filter(
        [...endpoints, ...Gateways.routes, ...MethodLinks.routes, ...PaymentLinks.routes, ...pages],
        ({ path }) => String.includes(":token")(path),
      );
      const failed = String.startsWith('["Error"');
      const saidOf = Effect.fnUntraced(function* ({ method, path }: Place, token: string) {
        const shown = pipe(path, String.replace(":token", token), String.replaceAll(/:\w+/gu, "other"));
        logged.length = 0;
        all.length = 0;
        yield* Effect.promise(() => handler(new Request(`https://my.example.com${shown}`, { method }), logging));
        return {
          method,
          path,
          logged: Array.copy(logged),
          said: Array.filter(all, (one) => failed(one) || String.includes(token)(one)),
        };
      });
      const said = yield* Effect.forEach(Array.cartesian(places, secrets), ([place, token]) => saidOf(place, token));
      assert.isAbove(said.length, 100);
      const keys = Array.flatMap(pages, ({ path }) => keysOf(String.replace(":token", secret)(path)));
      assert.isAbove(keys.length, 20);
      assert.deepStrictEqual(Array.filter(keys, String.includes(secret)), []);
      assert.deepStrictEqual(
        Array.filter(said, (one) => one.logged.length !== 1 || one.said.length > 0),
        [],
      );
    }),
  );

  test.effect("never says what was sent with a request", () =>
    Effect.gen(function* () {
      yield* operation(Captcha.save({ kind: "none", places: [], who: "visitors", siteKey: "" }));
      const handler = yield* serving;
      const { all, watched } = watching();
      const logging = yield* Layer.build(Layer.merge(watched, discretion));
      const { person } = yield* World.signUp({ email: ada, password: Redacted.make(secret) }).pipe(fromHere);
      const token = yield* operation(Sessions.begin(person, ["password"]));

      const shown = { cookie: `${customerCookie.key}=${secret}`, authorization: `Bearer ${secret}` };
      const sent = (path: string, body: object, headers: Readonly<Record<string, string>> = {}) =>
        Effect.map(toJson(body), (written) =>
          at(path, {
            method: "POST",
            headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers },
            body: written,
          }),
        );
      const requests = yield* Effect.all([
        ...Array.map(
          [
            at(`/login/with/google?code=${secret}&state=${secret}`),
            at(`/tickets/1?key=${secret}`),
            at(`/login?next=/password/${secret}`),
            at(`/consent?request=${secret}`),
            at("/account", { headers: shown }),
            at("/api/self", { headers: shown }),
            at("/oauth/userinfo", { headers: shown }),
            at(`/oauth/authorize?client_id=${secret}&redirect_uri=${secret}&state=${secret}`),
            at("/oauth/token", {
              method: "POST",
              headers: { authorization: `Basic ${secret}` },
              body: new URLSearchParams({ code: secret, client_secret: secret, code_verifier: secret }),
            }),
          ],
          Effect.succeed,
        ),
        sent("/api/sessions/customer", { email: ada, password: secret }),
        sent("/api/sessions/customer", { email: ada, password: `${secret} wrong` }),
        // Neither of them is what the call expects.
        sent("/api/sessions/customer", { email: 1, password: secret }),
        sent("/api/sessions/customer", { email: ada, password: { of: secret } }),
        sent("/api/password", { token: secret, key: { password: secret }, endsOthers: true }),
        sent(
          "/api/sessions/customer/confirmation",
          { password: secret },
          { cookie: `${customerCookie.key}=${Redacted.value(token)}` },
        ),
      ]);
      const told = yield* Effect.forEach(requests, (request) =>
        Effect.map(
          Effect.promise(() => handler(request, logging)),
          ({ status }) => `${request.method} ${new URL(request.url).pathname} ${status}`,
        ),
      );
      // They have come as far as what looks at the secret.
      assert.deepStrictEqual(Array.takeRight(told, 6), [
        "POST /api/sessions/customer 200",
        "POST /api/sessions/customer 409",
        "POST /api/sessions/customer 400",
        "POST /api/sessions/customer 400",
        "POST /api/password 400",
        "POST /api/sessions/customer/confirmation 200",
      ]);
      assert.isAbove(all.length, requests.length);
      assert.deepStrictEqual(Array.filter(all, String.includes(secret)), []);
      assert.deepStrictEqual(Array.filter(all, String.includes(Redacted.value(token))), []);
    }),
  );
});
