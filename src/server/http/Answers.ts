/** What wsctl answers to whoever asks over HTTP, whatever listens for them: the pages and the API. */
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";

import { KeyUses } from "../KeyUses.ts";
import { Site } from "../Site.ts";
import { Tallies } from "../Tallies.ts";
import * as Attending from "./Attending.ts";
import { Backend } from "./Backend.ts";
import * as Blocking from "./Blocking.ts";
import * as Consoles from "./Consoles.ts";
import * as Counting from "./Counting.ts";
import * as Faults from "./Faults.ts";
import * as Keeping from "./Keeping.ts";
import * as Look from "./Look.ts";
import * as Naming from "./Naming.ts";
import * as Others from "./Others.ts";
import * as Pages from "./Pages.ts";
import * as Panels from "./Panels.ts";
import * as Provider from "./Provider.ts";
import * as Pushes from "./Pushes.ts";
import * as Robots from "./Robots.ts";
import * as Websites from "./Websites.ts";

/** The API is one effect, which also answers the pages while they are rendered. */
const api = HttpRouter.use((router) => Effect.flatMap(Backend, ({ answer }) => router.add("*", "/api/*", answer)));

/** What is made from the database is kept for as long as that does not change. */
const kept = <A, E, R>(routes: Layer.Layer<A, E, R>) =>
  routes.pipe(Layer.provide(Keeping.layer), Layer.provide(Counting.layer), Layer.provide(Blocking.layer));

export const layer = Layer.mergeAll(
  // Other websites get to the API and to nothing else, so that nobody is there for them anywhere else.
  kept(api).pipe(Layer.provide(Websites.shared)),
  kept(Layer.merge(Pages.layer, Robots.layer)),
  // What programs are told about people is never kept for others.
  Layer.mergeAll(Provider.layer, Panels.layer, Consoles.layer).pipe(Layer.provide(Blocking.layer)),
  Look.layer,
  Others.layer,
  Pushes.layer,
  Websites.layer,
  Tallies.writing,
).pipe(Layer.provide([Attending.layer, KeyUses.layer, Naming.layer]), Layer.provide(Faults.layer));

/** Puts routes below the path that the installation has on its host. */
export const below = Layer.provide(
  Layer.effect(
    HttpRouter.HttpRouter,
    Effect.map(Effect.all([HttpRouter.HttpRouter, Site]), ([router, { url }]) => router.prefixed(url.pathname)),
  ),
);
