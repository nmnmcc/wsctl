/** Who reads which text before something goes out to customers of several languages. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Layer, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import { TranslatedNotes } from "#domain/Translated";
import { texts } from "#localization/catalogs/de/staff/index";
import { ReadIn } from "#staff/ReadIn";

import { reader, router } from "../support/reader.ts";

/** What two readers of German and one of French get from an operator whose own language is English. */
const Readers = Component.provide(
  Html.component({
    name: "Readers",
    props: Schema.Struct({ parts: Schema.Array(TranslatedNotes) }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      h.main(
        ReadIn(h, h.reads.words, texts, h.props.parts, [
          { language: "de", count: 2 },
          { language: "fr", count: 1 },
        ]),
      ),
  }),
  [
    { provider: Words, props: () => reader },
    { provider: Rights, props: () => ({}) },
  ],
);

layer(router.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })("A text", (test) => {
  const rowsOf = Effect.fnUntraced(function* (parts: ReadonlyArray<typeof TranslatedNotes.Type>) {
    const play = yield* HtmlPlay.make(Readers, { parts });
    return Array.map(play.root.all(Locator.tag("tr")), Locator.textOf).slice(1);
  });

  test.effect("is read by whom it is written for, and by the others in the language of the house", () =>
    Effect.gen(function* () {
      const german = { en: "Outage", de: "Störung" };
      assert.deepStrictEqual(yield* rowsOf([german]), ["EnglishFrançais 11", "DeutschDeutsch 22"]);
    }),
  );

  test.effect("is only for those in whose language all of it is", () =>
    Effect.gen(function* () {
      const [first, ...others] = yield* rowsOf([{ en: "Outage", de: "Störung" }, { en: "We look into it." }]);
      assert.strictEqual(first, "EnglishDeutsch 2 und Français 13");
      assert.deepStrictEqual(others, []);
    }),
  );
});
