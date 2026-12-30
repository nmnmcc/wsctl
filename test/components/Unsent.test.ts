import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Latch, Layer, Schema, String } from "effect";
import { KeyValueStore } from "effect/persistence";
import { TestClock } from "effect/testing";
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
import { untilItEnds, UntilClosed } from "#components/Storage";
import * as Unsent from "#components/Unsent";
import { Words } from "#components/Words";
import { Line } from "#domain/Text";

import { reader, router } from "../support/reader.ts";

const Message = Schema.Struct({ subject: Schema.String, place: Schema.String, message: Line });

class Send extends Command.Service<Send>()("test/Send", { args: Message, success: Schema.Void, error: Failure }) {}

const MessageForm = Form.make("MessageForm", {
  input: Message,
  command: Send,
  args: (message: typeof Message.Type) => message,
  isOnceOnly: true,
  keeps: (whole) => [Form.at(whole, "place"), Form.at(whole, "message")],
});

/** A page of somebody, with a form that has a name. */
const Page = Component.provide(
  Html.component({
    name: "Page",
    props: Schema.Struct({ owner: Schema.NullOr(Schema.String), form: Schema.String }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words, unsent: Unsent.Unsent },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { unsent, words } = h.reads;
      return Telling(h, words, null, () =>
        MessageForm(h, {
          props: {
            subject: null,
            initial: { subject: "", place: "Tokio", message: "" },
            kept: Unsent.keptOf(unsent, h.props.form),
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.text(fields.cell("subject"), { label: "Betreff" }),
              fields.text(fields.cell("place"), { label: "Ort" }),
              fields.text(fields.cell("message"), { label: "Nachricht" }),
              fields.submit("Senden"),
            );
          },
        }),
      );
    },
  }),
  [
    { provider: Words, props: () => reader },
    Rights,
    GoingOn.layer,
    { provider: Unsent.Unsent, props: ({ owner }) => ({ owner }) },
    Unsent.layer,
  ],
);

const Buying = Schema.Struct({ place: Schema.String, street: Schema.optionalKey(Schema.String) });

/** A form that asks a company for more. */
const BuyerForm = Form.make("BuyerForm", {
  input: Buying,
  command: Send,
  args: ({ place: subject }: typeof Buying.Type) => ({ subject, place: subject, message: Line.make(subject) }),
  keeps: (whole) => [
    Form.at(whole, "place"),
    ...(whole.value.street === undefined
      ? []
      : [
          {
            ...Form.at(whole, "place"),
            path: "street",
            value: whole.value.street,
            set: (street: string) => ({ ...whole.value, street }),
          },
        ]),
  ],
});
const Buyer = Component.provide(
  Html.component({
    name: "Buyer",
    props: Schema.Struct({ isCompany: Schema.Boolean }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words, unsent: Unsent.Unsent },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { unsent, words } = h.reads;
      return Telling(h, words, null, () =>
        BuyerForm(h, {
          props: {
            subject: null,
            initial: { place: "", ...(h.props.isCompany ? { street: "" } : {}) },
            kept: Unsent.keptOf(unsent, "buyer"),
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { value } = form.whole;
            return fields.form(
              fields.text(fields.cell("place"), { label: "Ort" }),
              value.street !== undefined &&
                fields.text(
                  { path: "street", value: value.street, set: (written) => ({ ...value, street: written }) },
                  { label: "Straße" },
                ),
              fields.submit("Senden"),
            );
          },
        }),
      );
    },
  }),
  [
    { provider: Words, props: () => reader },
    Rights,
    GoingOn.layer,
    { provider: Unsent.Unsent, props: () => ({ owner: null }) },
    Unsent.layer,
  ],
);

const subject = HtmlLocator.role("textbox", { name: "Betreff" });
const place = HtmlLocator.role("textbox", { name: "Ort" });
const message = HtmlLocator.role("textbox", { name: "Nachricht" });
const street = HtmlLocator.role("textbox", { name: "Straße" });
const send = HtmlLocator.role("button", { name: "Senden" });

/** The page as somebody finds it who comes to it. */
const come = (owner: string | null, form = "1") => HtmlPlay.make(Page, { owner, form });

/** What stands in a field of a page that was mounted. */
const valueOf = (root: Pick<Effect.Success<ReturnType<typeof TestHost.mount>>, "get">, field: Locator.Locator) =>
  HtmlLocator.value(root.get(field));

/** Nothing arrives until it is open. */
class Post extends Context.Service<Post, Latch.Latch>()("test/Post") {
  static readonly layer = Layer.effect(this, Latch.make(true));
}

const services = Layer.merge(
  Send.toLayer(
    Effect.map(
      Post,
      ({ await: open }) =>
        () =>
          open,
    ),
  ),
  router,
).pipe(Layer.provideMerge(Post.layer));
const inBrowser = <E>(storage: Layer.Layer<KeyValueStore.KeyValueStore | UntilClosed, E>) =>
  services.pipe(Layer.provideMerge(storage), Layer.provideMerge(TestHost.layer()));

/** Whether the browser has anything of anybody. */
const isEmpty = Effect.gen(function* () {
  const stores = [yield* KeyValueStore.KeyValueStore, yield* UntilClosed];
  return Array.every(yield* Effect.all(Array.map(stores, (store) => store.isEmpty)), (is) => is);
});

layer(inBrowser(untilItEnds), { buildPerTest: true })("A text that was not sent", ({ effect }) => {
  effect("is there again for whoever wrote it, in the form in which they did, until they send it", () =>
    Effect.gen(function* () {
      const play = yield* come("ada");
      yield* play.type(subject, "Umzug");
      yield* play.type(message, "Wann ziehen wir");

      const again = yield* come("ada");
      yield* again.expect(message).toHaveValue("Wann ziehen wir");
      // Only what the form names is kept, as others may hold a secret.
      yield* again.expect(subject).toHaveValue("");
      yield* (yield* come("ada", "2")).expect(message).toHaveValue("");

      yield* again.type(message, "Wann ziehen wir um?");
      yield* again.click(send);
      yield* again.expect(message).toHaveValue("");
      yield* (yield* come("ada")).expect(message).toHaveValue("");
    }),
  );

  effect("is still there if it was written while the form was on its way", () =>
    Effect.gen(function* () {
      const post = yield* Post;
      yield* post.close;
      const play = yield* come("ada");
      yield* play.type(subject, "Umzug");
      yield* play.type(message, "Wann ziehen wir um?");
      yield* play.click(send);
      yield* play.type(message, "Wann ziehen wir um? Und wohin?");
      yield* post.open;
      yield* TestHost.settle;
      yield* play.expect(message).toHaveValue("Wann ziehen wir um? Und wohin?");
      yield* play.expect(subject).toHaveValue("");
      yield* (yield* come("ada")).expect(message).toHaveValue("Wann ziehen wir um? Und wohin?");
    }),
  );

  effect("is gone with the form that was sent, also of a field that this does not have any more", () =>
    Effect.gen(function* () {
      const play = yield* come("ada");
      yield* play.type(message, "Hallo");
      const store = yield* KeyValueStore.KeyValueStore;
      const kept = yield* store.get("wsctl-unsent");
      yield* store.set("wsctl-unsent", String.replace('"message":', '"gone":"Unter uns","message":')(kept ?? ""));
      const again = yield* come("ada");
      yield* again.type(message, "Hallo zusammen");
      assert.include(yield* store.get("wsctl-unsent"), "Unter uns");
      yield* again.click(send);
      assert.notInclude(yield* store.get("wsctl-unsent"), "Unter uns");
    }),
  );

  effect("is not given up for what is written elsewhere, however much that is", () =>
    Effect.gen(function* () {
      yield* (yield* come("ada")).type(message, "Unter uns");
      yield* Effect.forEach(
        Array.range(2, 30),
        (form) => Effect.flatMap(come("ada", `${form}`), (play) => play.type(message, "Noch etwas")),
        { discard: true },
      );
      yield* (yield* come("ada")).expect(message).toHaveValue("Unter uns");
    }),
  );

  effect("is gone once somebody else comes to the same browser", () =>
    Effect.gen(function* () {
      const play = yield* come("ada");
      yield* play.type(message, "Unter uns");
      yield* (yield* come("bob")).expect(message).toHaveValue("");
      yield* (yield* come("ada")).expect(message).toHaveValue("");
    }),
  );

  effect("is gone once its writer has signed out, and a page that is still open brings nothing back", () =>
    Effect.gen(function* () {
      const play = yield* come("ada");
      yield* play.type(message, "Unter uns");
      yield* yield* Unsent.forgetting;
      assert.isTrue(yield* isEmpty);
      yield* play.type(message, "Unter uns gesagt");
      assert.isTrue(yield* isEmpty);
      yield* (yield* come("ada")).expect(message).toHaveValue("");
    }),
  );

  effect("of a stranger is there until the window is closed, or somebody signs in", () =>
    Effect.gen(function* () {
      const stranger = yield* come(null);
      yield* stranger.type(message, "Wer bin ich?");
      yield* (yield* come(null)).expect(message).toHaveValue("Wer bin ich?");
      assert.isTrue(yield* KeyValueStore.KeyValueStore.use((store) => store.isEmpty), "nothing outlasts the window");

      yield* (yield* come("ada")).expect(message).toHaveValue("");
      yield* (yield* come(null)).expect(message).toHaveValue("");
    }),
  );

  effect("has its place back once the form has one for it, as where only a company is asked for something", () =>
    Effect.gen(function* () {
      const first = yield* TestHost.mount(Buyer, { isCompany: true });
      yield* TestHost.settle;
      Locator.fire(first.get(street), "input", { value: "Marktplatz 9" });
      yield* TestHost.settle;

      const again = yield* TestHost.mount(Buyer, { isCompany: false });
      yield* TestHost.settle;
      Locator.fire(again.get(place), "input", { value: "Kyoto" });
      yield* TestHost.settle;
      again.setProps({ isCompany: true });
      yield* TestHost.settle;
      assert.deepStrictEqual([valueOf(again, place), valueOf(again, street)], ["Kyoto", "Marktplatz 9"]);
    }),
  );

  effect("is not kept if it is as it was", () =>
    Effect.gen(function* () {
      const play = yield* come("ada");
      yield* play.type(message, "Doch nicht");
      yield* play.type(message, "");
      yield* (yield* come("ada")).expect(message).toHaveValue("");
    }),
  );
});

/** A browser that needs a second to say what it has. */
const slow = Layer.effect(
  KeyValueStore.KeyValueStore,
  KeyValueStore.KeyValueStore.useSync((store) => ({
    ...store,
    get: (key: string) => Effect.delay(store.get(key), "1 second"),
  })),
).pipe(Layer.provide(KeyValueStore.layerMemory));

layer(inBrowser(Layer.merge(slow, UntilClosed.in(Layer.fresh(slow)))), { buildPerTest: true })(
  "A browser that takes its time",
  ({ effect }) => {
    effect("keeps also what was written before it has said what it has", () =>
      Effect.gen(function* () {
        const root = yield* TestHost.mount(Page, { owner: "ada", form: "1" });
        Locator.fire(root.get(message), "input", { value: "Wann ziehen wir um?" });
        // It says what it has, and then puts away what was written.
        yield* Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), TestHost.settle), { times: 2 });
        const store = yield* KeyValueStore.KeyValueStore;
        const [found] = yield* Effect.all([store.get("wsctl-unsent"), TestClock.adjust("1 second")], {
          concurrency: 2,
        });
        assert.include(found, "Wann ziehen wir um?");
      }),
    );

    effect("has what else was kept of a form come back although somebody goes on writing in it before", () =>
      Effect.gen(function* () {
        const passes = Effect.repeat(Effect.andThen(TestClock.adjust("1 second"), TestHost.settle), { times: 2 });
        const mounted = TestHost.mount(Page, { owner: "ada", form: "1" });
        const first = yield* mounted;
        Locator.fire(first.get(place), "input", { value: "Kyoto" });
        Locator.fire(first.get(message), "input", { value: "Wann" });
        yield* passes;

        const again = yield* mounted;
        Locator.fire(again.get(message), "input", { value: "Wann ziehen wir um?" });
        yield* passes;
        assert.deepStrictEqual([valueOf(again, place), valueOf(again, message)], ["Kyoto", "Wann ziehen wir um?"]);
        const last = yield* mounted;
        yield* passes;
        assert.deepStrictEqual([valueOf(last, place), valueOf(last, message)], ["Kyoto", "Wann ziehen wir um?"]);
      }),
    );
  },
);

const full = new KeyValueStore.KeyValueStoreError({ message: "The browser keeps nothing", method: "set" });

const refusing = Layer.succeed(
  KeyValueStore.KeyValueStore,
  KeyValueStore.makeStringOnly({
    get: () => Effect.fail(full),
    set: () => Effect.fail(full),
    remove: () => Effect.fail(full),
    clear: Effect.fail(full),
    keys: Effect.fail(full),
    size: Effect.fail(full),
  }),
);

layer(inBrowser(Layer.merge(refusing, UntilClosed.in(refusing))))("A browser that keeps nothing", ({ effect }) => {
  effect("still lets one write and send", () =>
    Effect.gen(function* () {
      const play = yield* come("ada");
      yield* play.type(message, "Hallo");
      yield* play.expect(message).toHaveValue("Hallo");
      yield* play.click(send);
      yield* play.expect(message).toHaveValue("");
    }),
  );
});
