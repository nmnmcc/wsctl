/** How single values are shown. */
import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Effect, Schema, String } from "effect";
import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { partsOf, Stated } from "#components/Show";

describe("A text in a narrow cell", () => {
  it("goes on in the next line before an amount, which stays whole", () => {
    assert.deepStrictEqual(partsOf("注文 2033435543、￥2,464"), ["注文 2033435543、", "￥2,464"]);
    assert.deepStrictEqual(partsOf("订单 2033435543，¥2,464，已支付"), ["订单 2033435543，", "¥2,464，已支付"]);
  });

  it("goes on in the next line before the ending of a file", () => {
    assert.deepStrictEqual(partsOf("各 20 MB まで：.jpg、.zip"), ["各 20 MB まで：", ".jpg、", ".zip"]);
  });

  it("needs no help where the browser goes on by itself", () => {
    assert.deepStrictEqual(partsOf("Order 9246252439, €96.39, Lena Schmidt"), [
      "Order 9246252439, €96.39, Lena Schmidt",
    ]);
  });
});

/** What a cell says, as the table draws it. */
const Cell = Html.component({
  name: "Cell",
  props: Schema.Struct({ text: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.main(Stated(h, h.props.text)),
});

layer(TestHost.layer(), { buildPerTest: true })("A cell", (test) => {
  test.effect.each([
    ["Nota de crédito CN-1 da fatura INV-5", ["CN-1", "INV-5"]],
    ["2026年12月30日至2027年1月29日", ["2026年12月30日", "2027年1月29日"]],
    ["Starter · toechter.example, INV-5", ["INV-5"]],
    ["Starter, 10,80\u00a0€, dann 1.234,50\u00a0€", ["10,80\u00a0€", "1.234,50\u00a0€"]],
    ["Starter, US$\u00a013,20, CHF\u00a01’234.50", ["US$\u00a013,20", "CHF\u00a01’234.50"]],
    ["Plano de 5 produtos", []],
    ["Starter", []],
  ] as const)("keeps the number of a paper, a day and an amount in one line: %s", ([text, wholes]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Cell, { text });
      yield* play.expect(Locator.tag("main")).toHaveText(String.replaceAll("\u00a0", " ")(text));
      assert.deepStrictEqual(Array.map(play.root.all(Locator.className("whole")), Locator.textOf), [...wholes]);
    }),
  );
});

layer(TestHost.layer(), { buildPerTest: true })("A number with its unit", (test) => {
  test.effect("is not parted in a cell, whoever wrote it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Cell, { text: "Memory: 4 GB · Storage: 80 GB" });
      assert.deepStrictEqual(Array.map(play.root.all(Locator.tag("main")), Locator.textOf), [
        "Memory: 4\u00a0GB · Storage: 80\u00a0GB",
      ]);
    }),
  );
});

layer(TestHost.layer(), { buildPerTest: true })("An address in a narrow cell", (test) => {
  test.effect.each([
    ["Starter · toechter.example, 3 × More storage", ["toechter.example,"]],
    ["toechter.example, toechter.de and 1 more", ["toechter.example,", "toechter.de"]],
  ] as const)("keeps the space beside it out of its box, where a browser shows none: %s", ([text, boxes]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Cell, { text });
      yield* play.expect(Locator.tag("main")).toHaveText(text);
      const found = play.root.all(Locator.className("breaking"));
      assert.deepStrictEqual(Array.map(found, Locator.textOf), [...boxes]);
    }),
  );
});
