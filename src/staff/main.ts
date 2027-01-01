/** The script of the pages for staff. */
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserRouter, HtmlHydrate } from "effect/ui/html";

import { catalogOf } from "#components/Catalog";
import { Confirmer } from "#components/Confirming";
import { PictureRoute } from "#components/Pictures";
import { RegistrarClient } from "#components/RegistrarClient";
import { readerOf, Rereading } from "#components/Rereading";
import { SessionStanding } from "#components/SessionOver";
import { SharedClient } from "#components/SharedClient";
import { baseOf, container, embedded, http, logging, orStuck, takeOver, unattended } from "#components/Start";
import { storage } from "#components/Storage";
import { CustomerRoute } from "#customer/routes";
import { StaffVisit } from "#domain/Site";

import { App } from "./App.ts";
import { clients as sideClients, sendingKeys } from "./Client.ts";
import { Connection } from "./Connection.ts";
import { Outbox } from "./Outbox.ts";
import { Pad } from "./Pad.ts";
import { pages } from "./Pages.ts";
import { StaffRoute } from "./routes.ts";
import { load } from "./Texts.ts";

import "../style/index.css";

const page = Effect.gen(function* () {
  const visit = yield* embedded("visit", StaffVisit);
  const base = baseOf(visit.site);
  // Some links lead to the other side.
  yield* Effect.sync(() => {
    CustomerRoute.setBase(base);
    PictureRoute.setBase(base);
  });

  const { made, showing } = yield* readerOf(StaffVisit, visit, (seen) =>
    Effect.map(catalogOf(load, seen), (catalog) => ({ visit: seen, ...catalog })),
  );
  const taken = Effect.gen(function* () {
    const state = yield* embedded("state", Schema.Record(Schema.String, Schema.Unknown));
    const props = Effect.zipWith(Router.props(StaffRoute), made, (own, seen) => ({ ...own, ...seen }));
    const { route } = yield* props;
    const hydrated = HtmlHydrate.hydrateEffect(App, props, yield* container, state).pipe(
      Effect.tap((root) => showing(Effect.map(props, (next) => root.setProps(next)))),
    );
    yield* takeOver(pages, route, hydrated);
    // What is unsent is listed there, and nobody could load it once the server is away.
    yield* Effect.sync(() => void pages.Queue.preload());
  });
  const attentive = Layer.effect(
    HttpClient.HttpClient,
    Effect.zipWith(HttpClient.HttpClient, Connection, (client, { hearing }) => sendingKeys(hearing(client))),
  ).pipe(
    Layer.provide(
      http(
        base,
        Effect.map(made, ({ shared }) => shared.common),
      ),
    ),
  );
  const clients = Layer.merge(Outbox.layer, Pad.layer).pipe(
    Layer.provideMerge(
      Layer.mergeAll(sideClients, RegistrarClient.forStaff, SharedClient.layer).pipe(Layer.provide(attentive)),
    ),
    Layer.provideMerge(
      Layer.mergeAll(Confirmer.layer, SessionStanding.layer, Rereading.layer, Connection.layer, unattended),
    ),
    Layer.provide(storage),
  );
  return Layer.effectDiscard(taken).pipe(
    Layer.provide([BrowserRouter.layer({ routes: StaffRoute, base }), clients, storage, FetchHttpClient.layer]),
  );
});

Layer.unwrap(page).pipe(Layer.provide(logging), Layer.launch, orStuck, Effect.runFork);
