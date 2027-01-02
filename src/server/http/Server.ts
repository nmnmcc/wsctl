/**
 * Everything that answers over HTTP: the pages, the API, the files for browsers, and whoever looks whether wsctl is
 * well.
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect listens on a server of Node's.
import { createServer } from "node:http";

import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import { ByteSize, Config, Effect, flow, Layer } from "effect";
import { HttpEffect, HttpIncomingMessage, HttpMiddleware, HttpRouter, HttpServerResponse } from "effect/http";

import { buildHeader } from "#domain/Build";

import { Changes } from "../database/Changes.ts";
import { begin, requests } from "../Measures.ts";
import { inquiry, Office } from "../Operation.ts";
import { Site } from "../Site.ts";
import * as SiteClosings from "../SiteClosings.ts";
import { namedForCustomers, siteView } from "../Surroundings.ts";
import * as Variables from "../Variables.ts";
import * as Answers from "./Answers.ts";
import * as Assets from "./Assets.ts";
import { Backend } from "./Backend.ts";
import * as Blocking from "./Blocking.ts";
import * as Catalogs from "./Catalogs.ts";
import * as Contract from "./Contract.ts";
import * as Keeping from "./Keeping.ts";
import { nobody, policy } from "./Policy.ts";
import { routing, traced } from "./Protocol.ts";

/** What every page is made of. Without it there is not even one on which staff could sign in. */
const foundation = inquiry(
  Effect.gen(function* () {
    const { settings } = yield* Office;
    return yield* siteView(settings, yield* namedForCustomers(null), SiteClosings.open);
  }),
);

/** Says whether wsctl can work: whether its database answers, and whether pages can be made of what is in there. */
const health = HttpRouter.add(
  "GET",
  "/healthz",
  foundation.pipe(
    Effect.as(HttpServerResponse.text("ok")),
    Effect.catchCause((cause) =>
      Effect.as(Effect.logError("No page can be made", cause), HttpServerResponse.empty({ status: 503 })),
    ),
  ),
);

/** Headers with which browsers protect people. An answer that says otherwise for itself keeps its own. */
const guarded = HttpRouter.middleware(
  Effect.gen(function* () {
    const { build, vite } = yield* Assets.Assets;
    const { url } = yield* Site;
    const headers = {
      // Pages say for themselves what they may load more.
      "content-security-policy": policy(vite, nobody),
      "cross-origin-opener-policy": "same-origin",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-content-type-options": "nosniff",
      ...(url.protocol === "https:" ? { "strict-transport-security": "max-age=31536000" } : {}),
      ...(build === null ? {} : { [buildHeader]: build }),
    };
    return (httpEffect) =>
      Effect.map(httpEffect, (response) =>
        HttpServerResponse.setHeaders(response, { ...headers, ...response.headers }),
      );
  }),
).layer;

/** Nothing that people write is longer. Files have a limit of their own. */
const largestBody = Layer.succeed(HttpIncomingMessage.MaxBodySize, ByteSize.mebibytes(2));

const here = NodeHttpServer.layerConfig(createServer, {
  host: Variables.host.config,
  port: Variables.port.config,
  /** In bytes. What browsers send there are keys and the way of a mouse. */
  websocket: Config.succeed({ maxPayload: 1024 * 1024 }),
  /** How long requests may take that are not answered when wsctl ends. */
  gracefulShutdownTimeout: Config.succeed("10 seconds"),
});

/** In bytes. What fits into a few packets arrives no sooner if it is smaller. */
const worthCompressing = 4096;

const compressed = HttpRouter.middleware(HttpMiddleware.compression({ minSize: worthCompressing }), { global: true });

/** Measures how long everyone waits for an answer. */
const timed = HttpMiddleware.make((httpEffect) =>
  Effect.flatMap(begin(requests), (end) =>
    Effect.andThen(
      HttpEffect.appendPreResponseHandler(({ method }, response) =>
        Effect.as(end({ "http.request.method": method, "http.response.status_code": `${response.status}` }), response),
      ),
      httpEffect,
    ),
  ),
);

/**
 * What every page loads is only in the log if it was not there. Otherwise nine lines of ten would tell of scripts and
 * styles, and hide the rest.
 */
const inSilence = HttpRouter.middleware((httpEffect) =>
  httpEffect.pipe(
    Effect.filterOrElse(
      ({ status }) => status >= 400,
      (response) => HttpMiddleware.withLoggerDisabled(Effect.succeed(response)),
    ),
    // Whoever goes on to the next page waits for no more of them.
    Effect.onInterrupt(() => HttpMiddleware.withLoggerDisabled(Effect.void)),
  ),
).layer;

const others = Layer.mergeAll(
  health,
  Assets.files.pipe(Layer.provide(inSilence)),
  Catalogs.files.pipe(Layer.provide(inSilence)),
  Contract.layer.pipe(Layer.provide(Blocking.layer)),
);

const routes = Answers.below(Layer.merge(Answers.layer, others).pipe(Layer.provide(guarded))).pipe(
  Layer.provide(compressed),
);

export const layer = Layer.unwrap(
  Effect.map(Variables.trustedProxies.config, (trustedProxies) =>
    HttpRouter.serve(routes, {
      routerConfig: routing,
      middleware: flow(HttpMiddleware.xForwardedHeaders({ trustedProxies }), timed, traced),
    }),
  ),
).pipe(
  Layer.provide([Keeping.platform, largestBody]),
  Layer.provide(Layer.provideMerge(Catalogs.layer, Assets.Assets.layer)),
  Layer.provide([here, Backend.layer, Changes.layer]),
  Layer.provide(NodeHttpServer.layerHttpServices),
);
