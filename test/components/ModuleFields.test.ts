/** What the form for the settings of a plugin says of each of them follows from the schema that the plugin has. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Layer, Predicate, Record, Result, Schema, String } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { framing, Telling } from "#components/Frame";
import { brought, ModuleFields } from "#components/ModuleFields";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import { Refused } from "#domain/Errors";
import { blankSettings, type Field, fieldsOf, ModuleSettings } from "#domain/Modules";
import * as Setting from "#plugin/Setting";

import { reader, router } from "../support/reader.ts";

/** One of each, by the name that the form gives it, as a plugin declares them. */
const settings = Setting.Struct({
  holder: Setting.Line,
  plan: Setting.Line,
  bank: Setting.OptionalLine,
  certificate: Setting.Text,
  server: Setting.Address,
  post: Setting.Host,
  token: Setting.Secret,
  key: Setting.SecretText,
  headers: Schema.optionalKey(Setting.SecretText),
  live: Setting.Flag,
  tries: Setting.when({ setting: "live", is: true, isDemanded: false }, Setting.optional(Setting.Number)),
  retries: Setting.Number,
  limit: Setting.optional(Setting.Number),
  instructions: Setting.Translated,
  mode: Setting.Choice(["slow", "fast"]),
  pause: Setting.when({ setting: "mode", is: "slow", isDemanded: true }, Setting.optional(Setting.Number)),
  burst: Setting.when({ setting: "mode", is: "fast", isDemanded: true }, Setting.optional(Setting.Number)),
  remark: Setting.when({ setting: "mode", is: "slow", isDemanded: false }, Setting.OptionalLine),
  steps: Setting.Percentages,
});
const fields = Array.map(fieldsOf(settings), (field): Field => ({
  ...field,
  // What there is of it is known, as with the packages of a panel.
  ...(field.name === "plan" ? { input: { _tag: "Choice", choices: ["small", "large"] } } : {}),
  label: { en: field.name },
  hint: null,
  choices: {},
}));

const Sent = Schema.Struct({ settings: ModuleSettings });

/** The two fields of a step, by what its group is called. */
const step = (place: string) => {
  const within = HtmlLocator.role("group", { name: place });
  const field = (name: string) => Locator.inside(within, HtmlLocator.role("textbox", { name }));
  return { from: field("Ab"), rate: field("Prozentsatz") };
};

class SaveSettings extends Command.Service<SaveSettings>()("test/SaveSettings", {
  args: Sent,
  success: Schema.Void,
  error: Failure,
}) {}

const SettingsForm = Form.make("SettingsForm", { input: Sent, command: SaveSettings, args: (sent) => sent });

const Message = UiSchema.TaggedEnum({ Sent: { steps: Schema.String } });

const SettingsPage = Component.provide(
  Html.component({
    name: "SettingsPage",
    /** What the operator has written already. */
    props: Schema.Struct({ written: ModuleSettings }),
    /** The steps that were sent. */
    model: Schema.Struct({ steps: Schema.String }),
    message: Message,
    reads: { words: Words },
  }).make({
    init: () => ({ steps: "" }),
    update: { Sent: (_, { steps }) => ({ steps }) },
    view: (h, { steps }) => {
      const { words } = h.reads;
      return Telling(h, words, null, () =>
        h.main(
          h.output(steps),
          SettingsForm(h, {
            props: {
              subject: null,
              initial: { settings: { ...blankSettings(fields), ...h.props.written } },
            },
            onEmit: {
              Sent: ({ values: { settings: sent } }) =>
                Message.Sent({
                  steps: Predicate.isString(sent["steps"]) ? String.replaceAll("\n", "|")(sent["steps"]) : "",
                }),
            },
            view: (form) => {
              const drawn = Fields.of(h, words, form);
              return drawn.form(
                ModuleFields(h, drawn, drawn.cell("settings"), { inputs: brought(words, fields) }),
                drawn.save(),
              );
            },
          }),
        ),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, framing],
);

/** The server demands what the schema of the plugin does, which the page does not have. */
const clients = SaveSettings.toLayer(({ settings: { bank, plan } }) =>
  plan === ""
    ? Effect.fail(new Refused({ rule: "module_settings_incomplete" }))
    : bank === ""
      ? Effect.void
      : Effect.fail(
          new Refused({
            rule: "module_settings_unfit",
            problems: { "settings.bank": { _tag: "NotLike", like: "MI-1234567" } },
          }),
        ),
).pipe(Layer.provideMerge(router));

layer(clients.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })(
  "The settings of a plugin",
  (test) => {
    test.effect("say which of them may be left out, and nothing of the rest", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, { written: {} });
        const form = play.expect(Locator.tag("form"));
        const optional = ["bank", "headers", "limit", "remark"];
        yield* Effect.forEach(optional, (name) => form.toHaveText(new RegExp(`${name}\\(optional\\)`)));
        // A choice always has a value, so it is no question whether that may be left out.
        const others = Array.filterMap(fields, ({ name }) =>
          Array.contains([...optional, "burst", "mode", "tries"], name) ? Result.failVoid : Result.succeed(name),
        );
        assert.lengthOf(others, 12);
        yield* Effect.forEach(others, (name) => form.toHaveText(new RegExp(`${name}(?!\\(optional\\))`)));
      }),
    );

    test.effect("ask for what goes with a switch once it is on, right below it", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, { written: {} });
        const tries = HtmlLocator.role("textbox", { name: "tries" });
        yield* play.expect(tries).toHaveCount(0);
        yield* play.click(HtmlLocator.role("checkbox", { name: "live" }));
        yield* play.expect(tries).toHaveCount(1);
        yield* play.expect(Locator.tag("form")).toHaveText(/remark.*live.*tries/);
      }),
    );

    test.effect("have a line for each step, in the notation of whoever fills it in", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(SettingsPage, { written: { plan: "small", steps: "10 5\n50 7.5" } });
        yield* play.expect(step("steps: Platz 2 von 2").from).toHaveValue("50");
        yield* play.expect(step("steps: Platz 2 von 2").rate).toHaveValue("7,5");
        yield* play.click(HtmlLocator.role("button", { name: "Stufe hinzufügen" }));
        const third = step("steps: Platz 3 von 3");
        yield* play.type(third.from, "100");
        yield* play.type(third.rate, "12,25");
        yield* play.click(HtmlLocator.role("button", { name: "Speichern" }));
        yield* play.expect(Locator.tag("output")).toHaveText("10 5|50 7.5|100 12.25");
      }),
    );

    test.effect("tell that a choice is missing where none was made", () =>
      Effect.gen(function* () {
        const plan = HtmlLocator.role("combobox", { name: "plan" });
        const play = yield* HtmlPlay.make(SettingsPage, { written: { plan: "" } });
        yield* play.expect(plan).toHaveAttribute("aria-invalid", false);
        yield* play.click(HtmlLocator.role("button", { name: "Speichern" }));
        yield* play.expect(plan).toHaveAttribute("aria-invalid", "true");
      }),
    );

    test.effect("show at a setting what the plugin expects there, until it is changed", () =>
      Effect.gen(function* () {
        const bank = HtmlLocator.role("textbox", { name: /^bank/ });
        const wrong = Locator.text("Format: MI-1234567", { exact: false });
        const written = {
          ...Record.fromEntries(
            Array.map(["holder", "plan", "certificate", "post"], (name) => [name, "small"] as const),
          ),
          server: "https://panel.example",
          instructions: { en: "To our bank." },
        };
        const play = yield* HtmlPlay.make(SettingsPage, { written });
        yield* play.type(HtmlLocator.role("textbox", { name: "retries" }), "3");
        yield* play.type(HtmlLocator.role("textbox", { name: "pause" }), "3");
        yield* play.type(HtmlLocator.label("token"), "secret");
        yield* play.type(HtmlLocator.label("key"), "secret");
        yield* play.type(bank, "1234567");
        yield* play.click(HtmlLocator.role("button", { name: "Speichern" }));
        yield* play.expect(bank).toHaveAttribute("aria-invalid", "true");
        yield* play.expect(wrong).toExist();
        yield* play.type(bank, "MI-1234567");
        yield* play.expect(wrong).toBeAbsent();
      }),
    );

    test.effect("need a text in one language, and not in every one", () =>
      Effect.gen(function* () {
        const english = HtmlLocator.role("textbox", { name: "instructions" });
        const none = yield* HtmlPlay.make(SettingsPage, { written: {} });
        yield* none.expect(english).toHaveAttribute("required", "");
        const german = yield* HtmlPlay.make(SettingsPage, { written: { instructions: { de: "An unsere Bank." } } });
        yield* german.expect(english).toHaveAttribute("required", false);
      }),
    );
  },
);
