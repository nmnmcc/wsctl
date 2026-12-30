/** What somebody hears of numbers that others see as bars. */
import { layer } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";

import { type Bar, Columns } from "#components/Chart";
import { Words } from "#components/Words";

import { reader } from "../support/reader.ts";

const Kind = Schema.Literals(["different", "alike", "single"]);

const bar = (label: string, value: number): Bar => ({ label, value, written: `€${value}` });
const bars: Readonly<Record<typeof Kind.Type, ReadonlyArray<Bar>>> = {
  different: [bar("Jan", 20), bar("Feb", 5), bar("Mar", 90)],
  alike: [bar("Jan", 20), bar("Feb", 20)],
  single: [bar("Jan", 20)],
};

const Payments = Component.provide(
  Html.component({
    name: "Payments",
    props: Schema.Struct({ kind: Kind }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => h.main(Columns(h, h.reads.words, "Zahlungen in EUR", bars[h.props.kind])),
  }),
  [{ provider: Words, props: () => reader }],
);

const chart = HtmlLocator.role("figure", { name: "Zahlungen in EUR" });

layer(TestHost.layer(), { buildPerTest: true })("A chart", (it) => {
  const said = [
    { kind: "different", text: "Niedrigster Wert €5 \\(Feb\\), höchster Wert €90 \\(Mar\\)" },
    { kind: "alike", text: "Überall gleich: €20" },
  ] as const;
  for (const { kind, text } of said) {
    it.effect(`has a name, and says in one sentence what its numbers come to if they are ${kind}`, () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Payments, { kind });
        yield* play.expect(chart).toHaveText(new RegExp(text, "u"));
      }),
    );
  }

  it.effect("says nothing more of a single number", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Payments, { kind: "single" });
      yield* play.expect(chart).toHaveText("Zahlungen in EURJan€20");
    }),
  );
});
