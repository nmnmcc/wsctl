/** Rows of things, and what stands beside their names on a narrow screen. */
import { layer } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Rights } from "#components/Rights";
import { type Column, Table } from "#components/Table";
import { Words } from "#components/Words";

import { reader } from "../support/reader.ts";

const servers = [{ name: "Tokyo 1", state: "On", web: "Up", mail: "Down" }] as const;
type Server = (typeof servers)[number];

const Kind = Schema.Literals(["state", "parts", "both"]);

const columns: Readonly<Record<typeof Kind.Type, ReadonlyArray<Column<Server, string>>>> = {
  state: [
    { name: "Server", cell: ({ name }) => name },
    { name: "Web", cell: ({ web }) => web },
    { name: "State", cell: ({ state }) => state },
  ],
  parts: [
    { name: "Server", cell: ({ name }) => name },
    { name: "Web", isBeside: false, cell: ({ web }) => web },
    { name: "Mail", isBeside: false, cell: ({ mail }) => mail },
  ],
  both: [
    { name: "Server", cell: ({ name }) => name },
    { name: "State", isBeside: true, cell: ({ state }) => state },
    { name: "Mail", isBeside: false, cell: ({ mail }) => mail },
  ],
};

const Servers = Component.provide(
  Html.component({
    name: "Servers",
    props: Schema.Struct({ kind: Kind }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      h.main(
        Table(h, h.reads.words, {
          rows: servers,
          key: ({ name }) => name,
          empty: { add: null },
          columns: columns[h.props.kind],
        }),
      ),
  }),
  [{ provider: Words, props: () => reader }, Rights],
);

layer(TestHost.layer(), { buildPerTest: true })("Beside the name of a row", (it) => {
  const beside = Locator.className("cell-beside");

  it.effect("stands what the last column says, or the one that is chosen for it", () =>
    Effect.forEach(["state", "both"] as const, (kind) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Servers, { kind });
        yield* play.expect(beside).toHaveText("On");
      }).pipe(Effect.scoped),
    ),
  );

  it.effect("stands nothing if the last column is one of several of a kind, whose name one has to read", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Servers, { kind: "parts" });
      yield* play.expect(beside).toBeAbsent();
    }),
  );
});
