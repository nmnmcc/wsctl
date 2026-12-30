/** What stands below a list for staff, however long it is. */
import { layer } from "@effect/vitest";
import { Array, Effect, Layer, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Words } from "#components/Words";
import { pageOf } from "#domain/Page";
import { mostInView } from "#domain/SavedViews";
import { texts } from "#localization/catalogs/de/staff/index";
import { clients } from "#staff/Client";
import { countOf, Pager } from "#staff/Pager";
import { Texts } from "#staff/Texts";

import { reader, router } from "../support/reader.ts";

const each = 50;
const all = Array.makeBy(60, (index) => ({ id: `${index}` }));

const ListPage = Component.provide(
  Html.component({
    name: "ListPage",
    props: Schema.Struct({
      before: Schema.optionalKey(Schema.String),
      size: Schema.Int,
      /** What a view of the list says that it has. */
      said: Schema.NullOr(Schema.String),
    }),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { before, said, size } = h.props;
      const entries = Array.take(all, size);
      return h.main(
        Pager(
          h,
          before,
          pageOf(entries, { limit: each }),
          (more) => `/list${more.before === undefined ? "" : `?before=${more.before}`}`,
          said === null
            ? { asked: { _tag: "Projects", filter: {} } }
            : {
                all: countOf([
                  { count: "1", isCurrent: false },
                  { count: said, isCurrent: true },
                ]),
              },
        ),
      );
    },
  }),
  [
    { provider: Words, props: () => reader },
    { provider: Texts, props: () => ({ texts }) },
  ],
);

/** A server that counts more than a view has. */
const server = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, Response.json({ count: mostInView + 1 }))),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://billing.example"))),
);

const setting = router.pipe(Layer.provideMerge(TestHost.layer()), Layer.provideMerge(Layer.provide(clients, server)));

layer(setting, { buildPerTest: true })("The end of a list for staff", (test) => {
  test.effect("says how many entries there are, also where all of them are in sight", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { size: 7, said: null });
      yield* play.expect(Locator.text("1–7 von 7")).toHaveCount(1);
      yield* play.expect(HtmlLocator.role("link")).toHaveCount(0);
    }),
  );

  test.effect("is not there without entries", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { size: 0, said: "0" });
      yield* play.expect(HtmlLocator.role("navigation")).toHaveCount(0);
    }),
  );

  test.effect("takes the number from the view that the list shows", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { size: 60, said: "312" });
      yield* play.expect(Locator.text("1–50 von 312")).toHaveCount(1);
    }),
  );

  test.effect("has the entries counted where no view does, as far as they are counted at all", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { size: 60, said: null });
      yield* play.expect(Locator.text("1–50 von 1.000+")).toHaveCount(1);
    }),
  );
});
