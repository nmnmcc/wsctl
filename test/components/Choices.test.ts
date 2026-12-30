import { layer } from "@effect/vitest";
import { Effect, Layer, Schema } from "effect";
import { Command, Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";

import { ChoiceField, Settings, settingsOf } from "#components/Choices";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Telling } from "#components/Frame";
import * as GoingOn from "#components/GoingOn";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { OptionId, OptionValueId } from "#domain/Ids";
import type { ServiceOption } from "#domain/Upgrades";

import { euro, reader, router } from "../support/reader.ts";

const Chosen = Schema.Struct({ settings: Settings });

class Choose extends Command.Service<Choose>()("test/Choose", {
  args: Chosen,
  success: Schema.Void,
  error: Failure,
}) {}

const ChoiceForm = Form.make("ChoiceForm", { input: Chosen, command: Choose, args: (chosen) => chosen });

const only = OptionValueId.make("0198f000-0000-7000-8000-000000000002");
/** In steps of two up to eight, of which a service has eleven from a time when that was possible. */
const addresses: ServiceOption = {
  id: OptionId.make("0198f000-0000-7000-8000-000000000001"),
  name: { en: "IPv4 addresses", de: "IPv4-Adressen" },
  kind: "quantity",
  minimum: 0,
  maximum: 8,
  step: 2,
  unit: {},
  values: [{ id: only, name: {}, price: { amount: Amount.zero, currency: euro } }],
};
const had = [{ value: only, quantity: 11 }];

const ChoicePage = Component.provide(
  Html.component({
    name: "ChoicePage",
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
          ChoiceForm(h, {
            props: { subject: null, initial: { settings: settingsOf([addresses], had) } },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(ChoiceField(words, fields, fields.cell("settings"), had, addresses));
            },
          }),
        ),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, GoingOn.layer],
);

layer(router.pipe(Layer.provideMerge(Layer.succeed(Choose, () => Effect.void)), Layer.provideMerge(TestHost.layer())), {
  buildPerTest: true,
})("How many there are to be of an option", (test) => {
  test.effect("says at its field when that is out of the range, and says nothing of what a service has already", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ChoicePage, {});
      const count = HtmlLocator.role("textbox", { name: "IPv4-Adressen" });
      const wrong = play.expect(HtmlLocator.role("alert"));
      yield* wrong.toHaveCount(0);
      for (const [typed, isWrong] of [
        ["9", true],
        ["8", false],
        ["3", true],
        ["", false],
        ["11", false],
      ] as const) {
        yield* play.type(count, typed);
        yield* wrong.toHaveCount(isWrong ? 1 : 0);
        yield* play.expect(count).toHaveAttribute("aria-invalid", isWrong && "true");
      }
    }),
  );
});
