/**
 * What somebody reads who has to show once more who they are: what they have pressed just before. And what they are told
 * once it is done, also if they do not see the page.
 */
import { layer } from "@effect/vitest";
import { Array, Effect, Layer, Schema, Struct } from "effect";
import { Command, Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import * as Action from "#components/Action";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Telling } from "#components/Frame";
import { Front } from "#components/Front";
import * as GoingOn from "#components/GoingOn";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Around } from "#components/Place";
import { Purpose } from "#components/Purpose";
import { Rights } from "#components/Rights";
import * as Toggle from "#components/Toggle";
import { Undo } from "#components/Undo";
import { Words } from "#components/Words";

import { frames, reader, router } from "../support/reader.ts";

class Do extends Command.Service<Do>()("test/Do", { args: {}, success: Schema.Void, error: Failure }) {}

const once = { command: Do, args: () => ({}) };
const Button = Action.make("Button", Schema.Null, once);
const Menu = More.make("Menu", Schema.Null, { lock: More.doing(once), erase: More.doing(once) });
const Renewal = Toggle.make("Renewal", Schema.Null, () => Do.make({}));
const Called = Schema.Struct({ name: Schema.NonEmptyString });
const Calling = Form.make("Calling", { ...once, input: Called, names: Struct.get("name") });

const Read = Html.component({
  name: "Read",
  model: Schema.Null,
  message: Schema.Never,
  reads: { purpose: Purpose },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => h.output(`${h.reads.purpose.pursued.operation}, ${h.reads.purpose.pursued.object}`),
});

const Everything = Component.provide(
  Html.component({
    name: "Everything",
    props: Schema.Struct({ title: Schema.NullOr(Schema.String) }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { words } = h.reads;
      const calling = (key: string) =>
        Calling(h, {
          key,
          props: { success: null, initial: { name: key }, subject: null },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(fields.text(fields.cell("name"), { label: key }), fields.submit(`Call ${key}`));
          },
        });
      return Telling(h, words, null, () =>
        h.main(
          Button(h, { key: "plain", props: { subject: null, label: "Connect", object: "Aoi ID" } }),
          Button(h, {
            key: "asked",
            props: { subject: null, label: "Remove", doubt: { question: "Remove Mara Weber?" } },
          }),
          Button(h, { key: "line", props: { subject: null, label: "Cancel request", look: "text" } }),
          Button(h, { key: "codes", props: { subject: null, label: "Email codes", isOn: true } }),
          Button(h, {
            key: "plugin",
            props: { subject: null, label: "Stripe", isOn: true, doubt: { question: "Turn off Stripe" } },
          }),
          ...Array.map([true, false], (isOn) =>
            Renewal(h, {
              key: `${isOn}`,
              props: {
                subject: null,
                id: `${isOn}`,
                isOn,
                label: isOn ? "Auto-renewal" : "Transfer lock",
                about: "example.org",
                told: { on: "On", off: "Off" },
              },
            }),
          ),
          Menu(h, {
            props: {
              subject: null,
              about: "Work laptop",
              entries: [
                { name: "lock", label: "Lock", icon: "lock" },
                { name: "erase", label: "Erase", icon: "delete", isBad: true },
              ],
              shown: 2,
            },
          }),
          calling("alone"),
          Page(h, {
            props: { title: "Settings" },
            view: () => h.div(calling("page"), Button(h, { props: { subject: null, label: "Try" } })),
          }),
          Front(h, { props: { name: "do", title: h.props.title }, slots: { form: calling("front") } }),
          Read(h, {}),
        ),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, Around, GoingOn.layer, Undo.layer],
);

const services = Layer.mergeAll(
  frames,
  Do.toLayer(() => Effect.void),
  router,
).pipe(Layer.provideMerge(TestHost.layer()));

const button = (name: string) => HtmlLocator.role("button", { name });
const read = Locator.tag("output");
/** What is said to those who do not see the page, and what everybody sees for a moment. */
const heard = Locator.className("unseen");
const seen = (said: string) => Locator.inside(Locator.className("toast"), Locator.text(said));

layer(services, { buildPerTest: true })("What somebody has asked for", (test) => {
  test.effect("is what they pressed, and about what", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Everything, { title: null });
      yield* play.click(button("Connect: Aoi ID"));
      yield* play.expect(read).toHaveText("Connect, Aoi ID");
      yield* play.click(button("Remove"));
      yield* play.click(Locator.inside(HtmlLocator.role("alertdialog"), button("Remove")));
      yield* play.expect(read).toHaveText("Remove Mara Weber?, null");
      yield* play.click(button("Lock"));
      yield* play.expect(read).toHaveText("Lock, Work laptop");
      // What does not say itself what it is about is about the page.
      yield* play.click(button("Try"));
      yield* play.expect(read).toHaveText("Try, Settings");
      yield* play.click(button("Call page"));
      yield* play.expect(read).toHaveText("Settings, page");
      yield* play.click(button("Call alone"));
      yield* play.expect(read).toHaveText("null, alone");
    }),
  );

  test.effect("says of a switch whether it goes on or off", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Everything, { title: null });
      yield* play.click(HtmlLocator.role("switch", { name: /^Auto-renewal/u }));
      yield* play.expect(read).toHaveText("„Auto-renewal“ ausschalten, example.org");
      yield* play.click(HtmlLocator.role("switch", { name: /^Transfer lock/u }));
      yield* play.expect(read).toHaveText("„Transfer lock“ einschalten, example.org");
      yield* play.click(HtmlLocator.role("switch", { name: "Email codes" }));
      yield* play.expect(read).toHaveText("„Email codes“ ausschalten, null");
    }),
  );

  test.effect("is asked about with what the button does, and not with the name of what it switches", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Everything, { title: null });
      yield* play.click(HtmlLocator.role("switch", { name: "Stripe" }));
      yield* play.click(Locator.inside(HtmlLocator.role("alertdialog"), button("Ausschalten")));
      yield* play.expect(read).toHaveText("Turn off Stripe, null");
    }),
  );

  test.effect("is heard once it is done, where only the page shows it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Everything, { title: null });
      yield* play.click(button("Connect: Aoi ID"));
      yield* play.expect(heard).toHaveText("Erledigt: Connect");
      yield* play.click(button("Lock"));
      yield* play.expect(heard).toHaveText("Erledigt: Lock");
      yield* play.expect(Locator.className("toast")).toBeAbsent();
    }),
  );

  test.effect("is told to everybody where the button goes away with its line", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Everything, { title: null });
      yield* play.click(button("Cancel request"));
      yield* play.expect(seen("Erledigt: Cancel request")).toExist();
      yield* play.click(button("Erase"));
      yield* play.expect(seen("Erledigt: Erase")).toExist();
    }),
  );

  test.effect("has the title of the form in front of the page", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Everything, { title: "Add member" });
      yield* play.click(button("Call front"));
      yield* play.expect(read).toHaveText("Add member, front");
    }),
  );
});
