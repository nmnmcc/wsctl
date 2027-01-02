/** Products are chosen below the groups of the store, and are one choice nevertheless. */
import { layer } from "@effect/vitest";
import { Array, Effect, Layer, Option, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";

import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { framing, Telling } from "#components/Frame";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import { DownloadAccess } from "#domain/Downloads";
import { ProductGroupId, ProductId } from "#domain/Ids";
import { ProductGroupEntry } from "#domain/ProductGroups";
import { Place, ProductEntry } from "#domain/Products";
import { texts } from "#localization/catalogs/de/staff/index";
import { exampleOf } from "#server/http/Examples";
import { ProductChecks } from "#staff/pages/catalog/Parts";

import { reader, router } from "../support/reader.ts";

const { Owners } = DownloadAccess.cases;

class Save extends Command.Service<Save>()("test/Save", {
  args: Owners,
  success: Schema.Void,
  error: Failure,
}) {}

const OwnersForm = Form.make("OwnersForm", { input: Owners, command: Save, args: (owners) => owners });

const exampleIn = <S extends Schema.ConstraintCodec<unknown, unknown>>(schema: S) =>
  Option.getOrThrow(Option.flatMap(exampleOf(schema), Schema.decodeUnknownOption(Schema.toCodecJson(schema))));
const numbered = (number: number) => `0198f000-0000-7000-8000-00000000000${number}`;
const groups = Array.map([1, 2], (number) => ({
  ...exampleIn(ProductGroupEntry),
  id: ProductGroupId.make(numbered(number)),
  name: { de: `Gruppe ${number}` },
}));
const products = Array.map(groups, ({ id: groupId }, index) => ({
  ...exampleIn(ProductEntry),
  id: ProductId.make(numbered(index + 3)),
  name: { de: `Produkt ${index + 1}` },
  place: { ...exampleIn(Place), groupId },
  status: "listed" as const,
}));

const OwnersPage = Component.provide(
  Html.component({
    name: "OwnersPage",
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
          OwnersForm(h, {
            props: { subject: null, initial: { _tag: "Owners", products: [] } },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                ProductChecks(h, words, texts, fields, fields.cell("products"), { groups, products }, { label: "Wer" }),
                fields.submit("Speichern"),
              );
            },
          }),
        ),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, framing],
);

layer(router.pipe(Layer.provideMerge(Layer.succeed(Save, () => Effect.void)), Layer.provideMerge(TestHost.layer())), {
  buildPerTest: true,
})("A choice of products", (test) => {
  test.effect("says once that nothing is chosen, however many groups they stand in", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(OwnersPage, {});
      const wrong = play.expect(HtmlLocator.role("alert"));
      yield* play.expect(HtmlLocator.role("checkbox")).toHaveCount(2);
      yield* play.click(HtmlLocator.role("button", { name: "Speichern" }));
      yield* wrong.toHaveCount(1);
      yield* play.click(HtmlLocator.role("checkbox", { name: "Produkt 2" }));
      yield* wrong.toHaveCount(0);
    }),
  );
});
