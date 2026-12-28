/** wsctl answers for months without a break. So what is made for one answer has to go with it. */
import { assert, layer } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest } from "effect/http";
import { TestClock } from "effect/testing";

import { CustomerRoute } from "#customer/routes";
import { Changes } from "#server/database/Changes";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import * as Keeping from "#server/http/Keeping";
import * as Pages from "#server/http/Pages";
import { operation } from "#server/Operation";
import * as Sessions from "#server/Sessions";
import { StaffRoute } from "#staff/routes";

import { cookieOf, origin } from "../support/calls.ts";
import { addAdmin } from "../support/desk.ts";
import { objectsOf } from "../support/held.ts";
import * as World from "../support/world.ts";

const services = Layer.merge(Backend.layer, Assets.none).pipe(
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provideMerge(Changes.layer),
  // As long as nobody has set it up, the site is closed.
  Layer.provideMerge(Layer.effectDiscard(World.setRules({}))),
  Layer.provideMerge(World.layer),
);

const requestOf = (path: string, headers: Readonly<Record<string, string>> = {}) =>
  HttpServerRequest.fromWeb(new Request(new URL(path, origin), { headers }));

layer(services)("A page", (test) => {
  test.effect("is all that is left of whoever asked for it", () =>
    Effect.gen(function* () {
      const answer = yield* HttpRouter.toHttpEffect(Pages.layer.pipe(Layer.provide(Keeping.layer)));
      yield* World.addProduct({ prices: { monthly: 500 } });
      const { id } = yield* World.addCustomer();
      const token = yield* operation(Sessions.begin({ _tag: "Admin", id: yield* addAdmin("Ada") }, ["password"]));
      const pages = [
        CustomerRoute.Store.href(),
        CustomerRoute.SignIn.href(),
        StaffRoute.Queue.href(),
        StaffRoute.Customers.href(),
        StaffRoute.Customer.href({ params: { id } }),
        StaffRoute.Products.href(),
      ];
      const round = Effect.forEach(pages, (path) =>
        answer.pipe(
          Effect.provideService(
            HttpServerRequest.HttpServerRequest,
            requestOf(path, { "accept-language": "en", cookie: cookieOf("staff", token) }),
          ),
          Effect.scoped,
          Effect.map(({ status }) => assert.strictEqual(status, 200, path)),
        ),
      ).pipe(
        // Then each is made anew.
        Effect.andThen(TestClock.adjust("2 minutes")),
      );
      const requests = objectsOf(requestOf("/").constructor);
      const before = yield* requests;
      yield* Effect.repeat(round, { times: 9 });
      // The last of them may still be on their way out. If a single page were kept, there would be ten.
      assert.isBelow((yield* requests) - before, pages.length);
    }),
  );
});
