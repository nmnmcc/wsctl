/** The script of the pages for customers. */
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
import { CustomerVisit } from "#domain/Site";
import { StaffRoute } from "#staff/routes";

import { App } from "./App.ts";
import { introducing } from "./CameFrom.ts";
import { clients as sideClients } from "./Client.ts";
import { pages } from "./Pages.ts";
import { CustomerRoute } from "./routes.ts";
import { keeping, saying } from "./Tab.ts";
import { load, reworded } from "./Texts.ts";

import "../style/index.css";

const page = Effect.gen(function* () {
  const visit = yield* embedded("visit", CustomerVisit);
  const base = baseOf(visit.site);
  // Some links lead to the other side.
  yield* Effect.sync(() => {
    StaffRoute.setBase(base);
    PictureRoute.setBase(base);
  });
  const introduce = yield* introducing;
  yield* keeping(visit);

  const { made, showing } = yield* readerOf(CustomerVisit, visit, (seen) =>
    Effect.map(catalogOf(load, seen), (catalog) => ({ visit: seen, ...reworded(seen, catalog) })),
  );
  const taken = Effect.gen(function* () {
    const state = yield* embedded("state", Schema.Record(Schema.String, Schema.Unknown));
    const props = Effect.zipWith(Router.props(CustomerRoute), made, (own, seen) => ({ ...own, ...seen }));
    const { route } = yield* props;
    const hydrated = HtmlHydrate.hydrateEffect(App, props, yield* container, state).pipe(
      Effect.tap((root) => showing(Effect.map(props, (next) => root.setProps(next)))),
    );
    yield* takeOver(pages, route, hydrated);
  });
  const clients = Layer.mergeAll(sideClients, RegistrarClient.forCustomers, SharedClient.layer).pipe(
    Layer.provide(
      Layer.effect(
        HttpClient.HttpClient,
        Effect.map(HttpClient.HttpClient, visit.person === null ? introduce : saying(visit)),
      ),
    ),
    Layer.provide(
      http(
        base,
        Effect.map(made, ({ shared }) => shared.common),
      ),
    ),
    Layer.provideMerge(Layer.mergeAll(Confirmer.layer, SessionStanding.layer, Rereading.layer, unattended)),
  );
  return Layer.effectDiscard(taken).pipe(
    Layer.provide([BrowserRouter.layer({ routes: CustomerRoute, base }), clients, storage, FetchHttpClient.layer]),
  );
});

Layer.unwrap(page).pipe(Layer.provide(logging), Layer.launch, orStuck, Effect.runFork);
