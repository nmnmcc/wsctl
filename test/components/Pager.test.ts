/** How somebody goes through a list in parts, forward and back. */
import { layer } from "@effect/vitest";
import { Array, Effect, Layer, Number, Option, Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Button } from "#components/Button";
import { Pager } from "#components/Pager";
import { Words } from "#components/Words";

import { reader, router } from "../support/reader.ts";

const each = 50;
const all = Array.makeBy(120, (index) => ({ id: `${index}` }));

/** What the address of the list says. */
const Place = Schema.Struct({
  search: Schema.String,
  before: Schema.optionalKey(Schema.String),
  /** The part of another list on the page. */
  other: Schema.optionalKey(Schema.String),
});
const Message = UiSchema.TaggedEnum({ Went: { place: Place } });

/** Where one can go: to a part of the list, or to what somebody looks for, which begins with its first part. */
const places = [
  { label: "A", place: { search: "" } },
  { label: "B", place: { search: "", before: "49" } },
  { label: "C", place: { search: "", before: "99" } },
  { label: "D", place: { search: "ada" } },
  { label: "E", place: { search: "", before: "49", other: "7" } },
];

const addressOf = ({ before, other, search }: typeof Place.Type) =>
  `/list?search=${search}${other === undefined ? "" : `&other=${other}`}${before === undefined ? "" : `&before=${before}`}`;

const ListPage = Component.provide(
  Html.component({
    name: "ListPage",
    props: Place,
    model: Place,
    message: Message,
  }).make({
    init: ($) => $.props,
    update: { Went: (_, { place }) => place },
    view: (h, { before, ...rest }) => {
      const left = Option.match(
        Array.findFirstIndex(all, ({ id }) => id === before),
        { onNone: () => all, onSome: (index) => Array.drop(all, Number.increment(index)) },
      );
      return h.main(
        ...Array.map(places, ({ label, place }) =>
          Button(h, { label, look: "side", onPress: Message.Went({ place }) }).key(label),
        ),
        Pager(h, before, { entries: Array.take(left, each), isLast: left.length <= each }, (more) =>
          addressOf({ ...rest, ...more }),
        ),
      );
    },
  }),
  [{ provider: Words, props: () => reader }],
);

const link = (name: string) => HtmlLocator.role("link", { name });
const go = (name: string) => HtmlLocator.role("button", { name });

layer(router.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })("A list in parts", (test) => {
  test.effect("says which entries are there, and leads one part on and one back", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { search: "" });
      yield* play.expect(Locator.text("1–50")).toHaveCount(1);
      yield* play.expect(link("Nächste Seite")).toHaveAttribute("href", addressOf({ search: "", before: "49" }));
      yield* play.click(go("B"));
      yield* play.expect(Locator.text("51–100")).toHaveCount(1);
      yield* play.click(go("C"));
      yield* play.expect(Locator.text("101–120 von 120")).toHaveCount(1);
      yield* play.expect(link("Vorherige Seite")).toHaveAttribute("href", addressOf({ search: "", before: "49" }));
      yield* play.click(go("B"));
      yield* play.expect(Locator.text("51–100")).toHaveCount(1);
      yield* play.expect(link("Vorherige Seite")).toHaveAttribute("href", addressOf({ search: "" }));
    }),
  );

  test.effect("knows its place also after a way back over several parts", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { search: "" });
      yield* play.click(go("B"));
      yield* play.click(go("C"));
      yield* play.click(go("A"));
      yield* play.expect(Locator.text("1–50")).toHaveCount(1);
      yield* play.expect(link("Vorherige Seite")).toHaveCount(0);
    }),
  );

  test.effect("does not say where it is for whoever comes by a link, and leads to the first part", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { search: "", before: "49" });
      yield* play.expect(Locator.text("51–100")).toHaveCount(0);
      yield* play.expect(link("Erste Seite")).toHaveAttribute("href", addressOf({ search: "" }));
    }),
  );

  test.effect("begins anew when somebody looks for something", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { search: "" });
      yield* play.click(go("B"));
      yield* play.click(go("D"));
      yield* play.expect(Locator.text("1–50")).toHaveCount(1);
      yield* play.expect(link("Vorherige Seite")).toHaveCount(0);
      yield* play.expect(link("Nächste Seite")).toHaveAttribute("href", addressOf({ search: "ada", before: "49" }));
    }),
  );

  test.effect("keeps its place while somebody goes through another list on the page", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListPage, { search: "" });
      yield* play.click(go("B"));
      yield* play.click(go("E"));
      yield* play.expect(Locator.text("51–100")).toHaveCount(1);
      yield* play.expect(link("Vorherige Seite")).toHaveAttribute("href", addressOf({ search: "", other: "7" }));
      yield* play
        .expect(link("Nächste Seite"))
        .toHaveAttribute("href", addressOf({ search: "", other: "7", before: "99" }));
    }),
  );
});
