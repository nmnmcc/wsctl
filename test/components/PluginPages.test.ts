/** What a plugin answers to what somebody does on its page, played with a plugin that offers it only as long as it can. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Latch, Layer, Number, Redacted, Ref, Schema } from "effect";
import { Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { framing, Telling } from "#components/Frame";
import { Ways } from "#components/Missing";
import { Around } from "#components/Place";
import { askedFor, Brought, doneBy, Placed, ReadPluginPage } from "#components/PluginPages";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import { RecordId } from "#domain/Matter";
import { fieldsOf, ModuleName } from "#domain/Modules";
import type { PluginDeed } from "#domain/PluginPages";
import { shared } from "#localization/catalogs/de/shared";
import * as Setting from "#plugin/Setting";
import { StaffRoute } from "#staff/routes";

import { frames, reader } from "../support/reader.ts";

const deed = (name: string, label: string): PluginDeed => ({
  name: ModuleName.make(name),
  label: { en: label },
  hint: null,
  isGrave: false,
  fields: [],
  answers: { _tag: "Secret", label: { en: "Voucher" } },
});
const fields = Array.map(fieldsOf(Setting.Struct({ gift: Setting.Flag })), (field) => ({
  ...field,
  label: { en: "As a gift" },
  hint: null,
  choices: {},
}));
const visit = ModuleName.make("visit");
const deeds: ReadonlyArray<PluginDeed> = [
  { ...deed("redeem", "Redeem"), fields },
  deed("show", "Show"),
  { ...deed(visit, "Visit"), answers: { _tag: "Link" } },
];

/** What the plugin does: as much as is left, and not before a test lets it. */
class Shop extends Context.Service<Shop, { readonly left: Ref.Ref<number>; readonly isOpen: Latch.Latch }>()(
  "test/Shop",
) {
  static readonly layer = Layer.effect(this, Effect.all({ left: Ref.make(1), isOpen: Latch.make(true) }));
}

const reading = ReadPluginPage.toLayer(
  Effect.map(
    Shop,
    ({ left }) =>
      ({ about }) =>
        Effect.map(Ref.get(left), (some) => {
          const names = some > 0 ? Array.map(deeds, ({ name }) => name) : [];
          return {
            // A section that has nothing to say any more is not there.
            parts:
              some === 0 && about !== null
                ? []
                : [
                    {
                      _tag: "Table" as const,
                      name: "rewards",
                      title: null,
                      columns: [{ name: "reward", label: { en: "Reward" }, kind: "Text" as const }],
                      rows: [{ id: "mug", cells: [{ _tag: "Text" as const, value: "Mug" }], deeds: names }],
                      isComplete: true,
                    },
                  ],
            deeds,
            offered: [],
          };
        }),
  ),
);

const doing = doneBy(
  Effect.map(
    Shop,
    ({ isOpen, left }) =>
      ({ deed: name }) =>
        Effect.gen(function* () {
          yield* isOpen.await;
          yield* Ref.update(left, Number.decrement);
          return name === visit
            ? { secret: null, link: "/services" }
            : { secret: Redacted.make("CODE-42"), link: null };
        }),
  ),
);

const Surface = Component.provide(
  Html.component({
    name: "Surface",
    props: Placed,
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words, rights: Rights },
    queries: { content: { query: ReadPluginPage, args: ({ props }) => askedFor(props) } },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      Brought(
        h,
        { rights: h.reads.rights, words: h.reads.words, site: reader.site, hrefOf: () => null },
        h.props,
        h.queries.content,
      ),
  }),
  [reading, doing],
);

const Site = Component.provide(
  Html.component({
    name: "Site",
    props: Schema.Struct({ about: Placed.fields.about }),
    model: Schema.Struct({ route: StaffRoute }),
    message: UiSchema.TaggedEnum({ Moved: { route: StaffRoute } }),
    reads: { words: Words },
  }).make({
    init: () => ({ route: StaffRoute.PluginPage({ params: { name: "loyalty:shop" }, search: {} }) }),
    update: { Moved: (_, { route }) => ({ route }) },
    subscriptions: ({ model }) => [
      Router.subscription(StaffRoute, model.route, (route) => ({ _tag: "Moved" as const, route })),
    ],
    view: (h, { route }) => {
      const { about } = h.props;
      return Telling(h, h.reads.words, null, () =>
        h.main(
          route._tag === "PluginPage" &&
            Surface(h, {
              props: {
                page: {
                  name: "loyalty:shop",
                  on: about === null ? null : "Customer",
                  area: null,
                  title: { en: "Rewards" },
                  about: { en: "What points are good for" },
                },
                about,
                at: StaffRoute.print(route),
                front: route.search.plugin,
              },
            }),
        ),
      );
    },
  }),
  [
    { provider: Words, props: () => reader },
    Rights,
    Around,
    { provider: Ways, props: () => ({ path: "/", about: null, links: [], search: null }) },
    framing,
  ],
);

const history = Router.memoryHistory(StaffRoute.Queue.href());
const services = Layer.mergeAll(frames, Router.memory({ routes: StaffRoute, history })).pipe(
  Layer.provideMerge(Shop.layer),
);
const go = (search: { readonly plugin?: string }) =>
  Effect.andThen(
    Router.Router.use((routing) =>
      routing.navigate(StaffRoute.PluginPage.href({ params: { name: "loyalty:shop" }, search })),
    ),
    TestHost.settle,
  );
const begin = (about: RecordId | null) => Effect.andThen(go({}), HtmlPlay.make(Site, { about }));
const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const code = Locator.text("CODE-42");
const closing = Locator.and(button(shared.common.close), Locator.className("button-main"));

layer(services.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })(
  "What a plugin answers once",
  ({ effect }) => {
    for (const [where, about] of [
      ["on its page", null],
      ["in a section, which goes away", RecordId.make("01a2a930-d446-784c-814f-d8efe3ea89df")],
    ] as const) {
      effect(`stays until somebody closes it, although it cannot be done again, ${where}`, () =>
        Effect.gen(function* () {
          const play = yield* begin(about);
          yield* go({ plugin: "loyalty:shop/redeem/mug" });
          yield* play.click(button("Redeem"));
          assert.strictEqual(yield* Effect.flatMap(Shop, ({ left }) => Ref.get(left)), 0);
          yield* play.expect(code).toExist();
          yield* play.click(closing);
          yield* play.expect(code).toBeAbsent();
        }),
      );
    }

    effect("is told at once where nothing is filled in", () =>
      Effect.gen(function* () {
        const play = yield* begin(null);
        yield* play.click(button(/^Show/u));
        yield* play.expect(code).toExist();
      }),
    );

    effect("is told also to whoever has closed the form before it was there", () =>
      Effect.gen(function* () {
        const { isOpen } = yield* Shop;
        const play = yield* begin(null);
        yield* go({ plugin: "loyalty:shop/redeem/mug" });
        yield* isOpen.close;
        yield* play.click(button("Redeem"));
        yield* go({});
        yield* play.expect(code).toBeAbsent();
        yield* isOpen.open;
        yield* TestHost.settle;
        yield* play.expect(code).toExist();
      }),
    );

    effect("is a page to go to if it is a link", () =>
      Effect.gen(function* () {
        const play = yield* begin(null);
        yield* play.click(button(/^Visit/u));
        assert.deepStrictEqual(history.loaded(), ["https://billing.example/services"]);
      }),
    );
  },
);
