/** In a list beside what is open of it, somebody goes on to the next one, also when the one that was open has left it. */
import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Effect, Layer, Option, Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";

import { Telling } from "#components/Frame";
import * as GoingOn from "#components/GoingOn";
import { nextAfter, Panes, standingOf, turnedBy, withStanding } from "#components/Panes";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";

import { reader, router } from "../support/reader.ts";

const entries = [{ id: "a" }, { id: "b" }, { id: "c" }];
const nobody = Option.none();

/** Does something with the entry that is open, and knows for which ones it has done so. */
const Work = Html.component({
  name: "Work",
  props: Schema.Struct({ open: Schema.String, label: Schema.String }),
  model: Schema.Array(Schema.String),
  message: UiSchema.TaggedEnum({ Pressed: {} }),
}).make({
  init: () => [],
  update: { Pressed: ($) => [...$.model, $.props.open] },
  view: (h, done) => h.button.on("click", { _tag: "Pressed" }).children(`${h.props.label}: ${Array.join(done, " ")}`),
});

const Page = Component.provide(
  Html.component({
    name: "Page",
    model: Schema.UndefinedOr(Schema.String),
    message: UiSchema.TaggedEnum({ Opened: { id: Schema.String } }),
    reads: { words: Words },
  }).make({
    init: () => undefined,
    update: { Opened: (_, { id }) => id },
    view: (h, opened) => {
      const open = opened ?? "a";
      return Telling(h, h.reads.words, null, () =>
        Panes(h, {
          open,
          called: null,
          isOffered: opened === undefined,
          back: { label: "Liste", href: "" },
          list: () =>
            h.div.children(
              ...Array.map(entries, ({ id }) => h.button.on("click", { _tag: "Opened", id }).children(`Zu ${id}`)),
            ),
          entry: h.div.children(
            Work(h, { props: { open, label: "Alle" } }),
            Work(h, { key: open, props: { open, label: "Einer" } }),
          ),
        }),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, GoingOn.layer],
);

layer(router.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })("What is open", (test) => {
  test.effect("keeps what somebody has begun in it as they open it or another one, except for what has its key", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Page, {});
      const all = HtmlLocator.role("button", { name: /^Alle/u });
      const one = HtmlLocator.role("button", { name: /^Einer/u });
      const to = (id: string) => play.click(HtmlLocator.role("button", { name: `Zu ${id}` }));
      yield* play.click(all);
      yield* play.click(one);
      yield* to("a");
      yield* play.expect(all).toHaveText("Alle: a");
      yield* play.expect(one).toHaveText("Einer: a");
      yield* to("b");
      yield* play.click(all);
      yield* play.expect(all).toHaveText("Alle: a b");
      yield* play.expect(one).toHaveText("Einer:");
    }),
  );
});

describe("A list beside what is open of it", () => {
  it("leads to the next one and back, and stops at its ends", () => {
    assert.deepStrictEqual(turnedBy(entries, "a", 1), Option.some({ id: "b" }));
    assert.deepStrictEqual(turnedBy(entries, "c", -1), Option.some({ id: "b" }));
    assert.deepStrictEqual(turnedBy(entries, "c", 1), nobody);
    assert.deepStrictEqual(turnedBy(entries, "a", -1), nobody);
  });

  it("begins at the top once the one that was open is not in it any more", () => {
    assert.deepStrictEqual(turnedBy(entries, "gone", 1), Option.some({ id: "a" }));
    assert.deepStrictEqual(turnedBy([], "gone", 1), nobody);
  });

  it("keeps the place of the one that is open and has left it, until another one is open", () => {
    const stood = Option.getOrNull(standingOf(entries, "b"));
    const left = [{ id: "a" }, { id: "c" }, { id: "d" }];
    const kept = withStanding(left, "b", stood);
    assert.deepStrictEqual(kept, [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]);
    assert.deepStrictEqual(turnedBy(kept, "b", 1), Option.some({ id: "c" }));
    assert.deepStrictEqual(withStanding(left, "c", stood), left);
    assert.deepStrictEqual(withStanding(entries, "b", stood), entries, "it is not there twice");
    assert.deepStrictEqual(withStanding([], "b", stood), [{ id: "b" }]);
    assert.isNull(Option.getOrNull(standingOf(entries, "gone")));
  });

  it("knows with which one to go on: the one after it, or before the last one", () => {
    assert.deepStrictEqual(nextAfter(entries, "a"), Option.some({ id: "b" }));
    assert.deepStrictEqual(nextAfter(entries, "c"), Option.some({ id: "b" }));
    assert.deepStrictEqual(nextAfter([{ id: "a" }], "a"), nobody);
    assert.deepStrictEqual(nextAfter(entries, undefined), nobody);
  });
});
