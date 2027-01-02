/** What somebody did in a form is taken back one step after the other, and an entry of a list keeps the focus where it goes. */
import { layer } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Telling } from "#components/Frame";
import * as GoingOn from "#components/GoingOn";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import { shared } from "#localization/catalogs/de/shared";

import { reader, router } from "../support/reader.ts";

const { common } = shared;

const Route = Schema.Struct({ name: Schema.String, stops: Schema.Array(Schema.Struct({ place: Schema.String })) });

class SaveRoute extends Command.Service<SaveRoute>()("test/SaveRoute", {
  args: Route,
  success: Schema.Void,
  error: Failure,
}) {}

const RouteForm = Form.about("RouteForm", Schema.Null, { input: Route, command: SaveRoute, args: (route) => route });

const RoutePage = Component.provide(
  Html.component({
    name: "RoutePage",
    props: Schema.Struct({}),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { words } = h.reads;
      return Telling(h, words, null, () =>
        h.main(
          RouteForm(h, {
            props: {
              subject: null,
              initial: { name: "Nord", stops: [{ place: "Aachen" }, { place: "Bonn" }, { place: "Celle" }] },
            },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                fields.text(fields.cell("name"), { label: "Name" }),
                fields.entries(fields.cell("stops"), {
                  label: "Halte",
                  add: "Weiterer Halt",
                  blank: { place: "" },
                  isOrdered: true,
                  named: ({ place }) => place,
                  entry: (stop) => fields.text(Form.at(stop, "place"), { label: "Ort" }),
                }),
                fields.save(),
              );
            },
          }),
        ),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, GoingOn.layer],
);

const button = (name: string) => HtmlLocator.role("button", { name });
const up = (place: string) => button(common.about(common.moveUp, place));
const undo = button(common.undo);
const redo = button(common.redo);
const name = HtmlLocator.role("textbox", { name: "Name" });
const stops = HtmlLocator.role("textbox", { name: "Ort" });
/** The one that is drawn at a place, counted from one. */
const stop = (place: number, all: number) =>
  Locator.inside(HtmlLocator.role("group", { name: `Halte: Platz ${place} von ${all}` }), stops);

const clients = SaveRoute.toLayer(() => Effect.void);

layer(router.pipe(Layer.provideMerge(Layer.mergeAll(TestHost.layer(), clients))), { buildPerTest: true })(
  "A form",
  (test) => {
    test.effect("takes back what was done last, and nothing else", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutePage, {});
        yield* play.type(name, "S");
        yield* play.type(name, "Süd");
        yield* play.click(button("Weiterer Halt"));
        yield* play.type(stop(4, 4), "Dortmund");
        yield* play.click(button("Weiterer Halt"));
        // The name, and each stop that came.
        yield* play.expect(Locator.text("3 Änderungen")).toExist();
        yield* play.click(undo);
        yield* play.click(button(common.about(common.takeOut, "Aachen")));
        yield* play.expect(stops).toHaveCount(3);

        yield* play.click(undo);
        yield* play.expect(stops).toHaveCount(4);
        yield* play.expect(stop(1, 4)).toHaveValue("Aachen");
        yield* play.expect(stop(4, 4)).toHaveValue("Dortmund");
        yield* play.expect(name).toHaveValue("Süd");

        yield* play.click(undo);
        yield* play.expect(stop(4, 4)).toHaveValue("");
        yield* play.click(undo);
        yield* play.expect(stops).toHaveCount(3);
        yield* play.expect(name).toHaveValue("Süd");
        yield* play.click(undo);
        yield* play.expect(name).toHaveValue("Nord");
      }),
    );

    test.effect("does again what was taken back, until something else is done", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutePage, {});
        yield* play.expect(redo).toBeAbsent();
        yield* play.type(name, "Süd");
        yield* play.expect(redo).toHaveAttribute("aria-disabled", "true");
        yield* play.click(undo);
        yield* play.expect(undo).toHaveAttribute("aria-disabled", "true");
        yield* play.focus(redo);
        yield* play.click(redo);
        yield* play.expect(name).toHaveValue("Süd");
        yield* play.expect(redo).toHaveAttribute("aria-disabled", "true");
        yield* play.expect(redo).toBeFocused();

        yield* play.click(undo);
        yield* play.type(name, "West");
        yield* play.expect(redo).toHaveAttribute("aria-disabled", "true");
      }),
    );

    test.effect("moves the focus along with an entry, and says where it is now", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RoutePage, {});
        yield* play.focus(up("Celle"));
        yield* play.click(up("Celle"));
        yield* play.expect(up("Celle")).toBeFocused();
        yield* play.expect(Locator.text("Celle: Platz 2 von 3")).toExist();
        yield* play.click(up("Celle"));
        yield* play.expect(stop(1, 3)).toHaveValue("Celle");
        yield* play.expect(stop(2, 3)).toHaveValue("Aachen");
        yield* play.expect(up("Celle")).toBeFocused();
        yield* play.expect(Locator.text("Celle: Platz 1 von 3")).toExist();
        yield* play.expect(Locator.text("Celle: Platz 2 von 3")).toBeAbsent();
      }),
    );
  },
);
