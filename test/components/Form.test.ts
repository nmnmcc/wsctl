import { assert, it, layer } from "@effect/vitest";
import { assertNone } from "@effect/vitest/utils";
import { Array, Context, Deferred, Effect, Latch, Layer, Option, Redacted, Ref, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlServer } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";

import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { framing, Telling } from "#components/Frame";
import { Rights } from "#components/Rights";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { gathered } from "#domain/Completed";
import { Refused } from "#domain/Errors";
import type { Permission } from "#domain/Permission";
import { expects, noNumber, unreadableNumber } from "#domain/Problem";
import { Line, OptionalLine, WebAddress } from "#domain/Text";
import { TranslatedBody, TranslatedLine } from "#domain/Translated";
import { shared } from "#localization/catalogs/de/shared";

import { euro, reader, router } from "../support/reader.ts";

const Fee = Schema.Struct({ name: Line, price: Amount.Positive, aliases: Schema.Array(Line) });

class AddFee extends Command.Service<AddFee>()("test/AddFee", {
  args: { fee: Fee },
  success: Schema.String,
  error: Failure,
}) {}

const adding = { input: Fee, command: AddFee, args: (fee: typeof Fee.Type) => ({ fee }) };
const FeeForm = Form.make("FeeForm", adding);
/** The same for a fee that is there already. */
const FeeRecord = Form.about("FeeRecord", Schema.Null, adding);

const Password = Schema.Struct({ password: Schema.Redacted(Line) });

class ChoosePassword extends Command.Service<ChoosePassword>()("test/ChoosePassword", {
  args: Password,
  success: Schema.Void,
  error: Failure,
}) {}

const PasswordForm = Form.make("PasswordForm", {
  input: Password,
  command: ChoosePassword,
  args: (password) => password,
});

const feePage = (Shown: typeof FeeForm) =>
  Component.provide(
    Html.component({
      name: "FeePage",
      props: Schema.Struct({ initial: Schema.toEncoded(Fee) }),
      /** What the fee is called by now, also besides, if someone else has changed that. */
      model: Schema.Struct({ name: Schema.NullOr(Schema.String) }),
      message: UiSchema.TaggedEnum({ Renamed: { name: Schema.String } }),
      reads: { words: Words },
    }).make({
      init: () => ({ name: null }),
      update: { Renamed: (_, { name: next }) => ({ name: next }) },
      view: (h, { name: called }) => {
        const { words } = h.reads;
        const { initial } = h.props;
        return Telling(h, words, null, () =>
          h.main(
            h.button
              .on("click", { _tag: "Renamed", name: called === null ? "Elsewhere" : "Elsewhere again" })
              .children("Rename"),
            Shown(h, {
              props: {
                subject: null,
                initial: called === null ? initial : { ...initial, name: called, aliases: [called] },
              },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                return fields.form(
                  fields.text(fields.cell("name"), { label: "Name" }),
                  fields.amount(fields.cell("price"), euro, { label: "Preis" }),
                  fields.lines(fields.cell("aliases"), { label: "Weitere Namen" }),
                  fields.save(),
                );
              },
            }),
          ),
        );
      },
    }),
    [{ provider: Words, props: () => reader }, Rights, framing],
  );
const FeePage = feePage(FeeForm);

/** A number that names something rather than counts it. */
const Port = Schema.Struct({ port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })) });

class SetPort extends Command.Service<SetPort>()("test/SetPort", {
  args: Port,
  success: Schema.Void,
  error: Failure,
}) {}

/** The same at once, where the other one waits for something. */
class OpenPort extends Command.Service<OpenPort>()("test/OpenPort", {
  args: Port,
  success: Schema.String,
  error: Failure,
}) {}

const PortForm = Form.about("PortForm", Schema.Null, {
  input: Port,
  command: SetPort,
  otherwise: OpenPort,
  args: (port) => port,
});

/** The form as whoever has some permissions sees it. Without any said, they may do everything. */
const portPage = (granted?: ReadonlyArray<Permission>) =>
  Component.provide(
    Html.component({
      name: "PortPage",
      props: Schema.Struct({}),
      model: Schema.Struct({}),
      message: Schema.Never,
      reads: { words: Words },
    }).make({
      init: () => ({}),
      update: ($) => $.model,
      view: (h) => {
        const { words } = h.reads;
        return Telling(h, words, null, () =>
          h.main(
            PortForm(h, {
              props: { subject: null, initial: { port: 65_535 }, successOtherwise: "Open now" },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                return fields.form(
                  fields.integer(fields.cell("port"), { label: "Port" }),
                  fields.save("main", "Save and open"),
                );
              },
            }),
          ),
        );
      },
    }),
    [
      { provider: Words, props: () => reader },
      {
        provider: Rights,
        props: () => ({ usual: "catalog.change" as const, ...(granted === undefined ? {} : { granted }) }),
      },
      framing,
    ],
  );

const Note = Schema.Struct({ text: Line });

class SaveNote extends Command.Service<SaveNote>()("test/SaveNote", {
  args: Note,
  success: Schema.Void,
  error: Failure,
}) {}

/** What was saved of a note, and whether nothing can be, or nobody hears of it yet. */
class Notes extends Context.Service<
  Notes,
  {
    readonly saved: Ref.Ref<ReadonlyArray<string>>;
    readonly isDown: Ref.Ref<boolean>;
    readonly answers: Latch.Latch;
  }
>()("test/Notes") {
  static readonly layer = Layer.effect(
    Notes,
    Effect.gen(function* () {
      return {
        saved: yield* Ref.make<ReadonlyArray<string>>([]),
        isDown: yield* Ref.make(false),
        answers: yield* Latch.make(true),
      };
    }),
  );
}

const NoteForm = Form.about("NoteForm", Schema.Null, {
  input: Note,
  command: SaveNote,
  args: (note) => note,
  savesItself: true,
});

/** Two parts, of which one can be wrong while the other is right. */
const Card = Schema.Struct({ name: Line, site: Schema.NullOr(WebAddress) });

class SaveCard extends Command.Service<SaveCard>()("test/SaveCard", {
  args: Card,
  success: Schema.Void,
  error: Failure,
}) {}

const CardForm = Form.about("CardForm", Schema.Null, {
  input: Card,
  command: SaveCard,
  args: (card) => card,
  savesItself: true,
});

const CardPage = Component.provide(
  Html.component({
    name: "CardPage",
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
        CardForm(h, {
          props: { subject: null, initial: { name: "Lena", site: null } },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.text(fields.cell("name"), { label: "Name" }),
              fields.optionalText(fields.cell("site"), { label: "Website", type: "url" }),
              fields.save("main"),
            );
          },
        }),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, framing],
);

/** The page gets what the server has when it is asked to look again, or what somebody else has written there. */
const NotePage = Component.provide(
  Html.component({
    name: "NotePage",
    props: Schema.Struct({}),
    model: Schema.Struct({ text: Schema.String }),
    message: UiSchema.TaggedEnum({ Looked: { text: Schema.String } }),
    reads: { words: Words },
  }).make({
    init: () => ({ text: "First" }),
    update: { Looked: (_, { text }) => ({ text }) },
    view: (h, { text }) => {
      const { words } = h.reads;
      const looking = (label: string, next: string) =>
        h.button.on("click", { _tag: "Looked", text: next }).children(label);
      return Telling(h, words, null, () =>
        h.main(
          looking("Look", "Second"),
          looking("Somebody else", "Third"),
          NoteForm(h, {
            props: { subject: null, initial: { text } },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              return fields.form(
                fields.text(fields.cell("text"), { label: "Notiz" }),
                fields.save("main"),
                form.sends(h.button.children("Archive"), { text: "Archived" }),
              );
            },
          }),
        ),
      );
    },
  }),
  [{ provider: Words, props: () => reader }, Rights, framing],
);

const Wait = Schema.TaggedUnion({ None: {}, Days: { days: Schema.Int } });
const noWait: typeof Wait.Encoded = { _tag: "None" };

/** One field of each kind that has to be filled in, and one that need not. */
const Order = Schema.Struct({
  size: Schema.Literals(["small", "large"]),
  /** Somebody may have chosen nothing, as a text knows no list. */
  region: OptionalLine,
  /** What it is decides what else it has. */
  wait: Wait,
  extras: Schema.Array(Schema.Literals(["backup", "monitoring"])),
  days: Schema.Array(Schema.Literals(["monday", "friday"])).check(Schema.isMinLength(1)),
  startsAt: Schema.toType(Schema.DateTimeUtc),
  endsAt: Schema.NullOr(Schema.toType(Schema.DateTimeUtc)),
  isAgreed: Schema.Boolean.check(Schema.makeFilter((isAgreed) => isAgreed, expects("terms_accepted"))),
  isUrgent: Schema.Boolean,
  company: OptionalLine,
  title: TranslatedLine,
  body: TranslatedBody,
  key: Schema.Redacted(Line),
  /** Left out if wsctl makes one up. */
  password: Schema.optionalKey(Schema.Redacted(Line)),
});

class PlaceOrder extends Command.Service<PlaceOrder>()("test/PlaceOrder", {
  args: Order,
  success: Schema.Void,
  error: Failure,
}) {}

/** Whoever fills it in may not have typed the key yet. */
const Begun = Schema.Struct({ ...Order.fields, key: Schema.optionalKey(Order.fields.key) });

const OrderForm = Form.make("OrderForm", {
  input: gathered(Begun, Order),
  command: PlaceOrder,
  args: (order) => order,
});

const OrderPage = Component.provide(
  Html.component({
    name: "OrderPage",
    props: Schema.Struct({}),
    model: Schema.Struct({}),
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) => {
      const { words } = h.reads;
      return Telling(h, words, null, () =>
        h.main(
          OrderForm(h, {
            props: {
              subject: null,
              initial: {
                size: "small",
                region: "",
                wait: noWait,
                extras: [],
                days: ["monday"],
                startsAt: reader.openedAt,
                endsAt: null,
                isAgreed: true,
                isUrgent: false,
                company: "",
                title: {},
                body: { en: "We move you." },
                key: Redacted.make("abc"),
              },
            },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const wait = fields.cell("wait");
              return fields.form(
                fields.select(fields.cell("size"), {
                  label: "Größe",
                  options: [
                    { value: "small", label: "Klein" },
                    { value: "large", label: "Groß" },
                  ],
                }),
                fields.select(fields.cell("region"), {
                  label: "Region",
                  options: [
                    { value: "", label: "Beliebig" },
                    { value: "north", label: "Nord" },
                  ],
                }),
                // A part of a value, which the schema has no name for, and which is never without a choice.
                fields.select(
                  { path: "region-part", value: "inner", set: fields.cell("region").set },
                  {
                    label: "Bezirk",
                    options: [
                      { value: "inner", label: "Innen" },
                      { value: "outer", label: "Außen" },
                    ],
                  },
                ),
                fields.select(
                  {
                    path: `${wait.path}._tag`,
                    value: wait.value._tag,
                    set: (tag) => wait.set(tag === "None" ? noWait : { _tag: tag, days: 1 }),
                  },
                  {
                    label: "Frist",
                    options: [
                      { value: "None", label: "Keine" },
                      { value: "Days", label: "Tage" },
                    ],
                  },
                ),
                fields.checks(fields.cell("extras"), {
                  label: "Extras",
                  options: [{ value: "backup", label: "Sicherung" }],
                }),
                fields.checks(fields.cell("days"), { label: "Tage", options: [{ value: "monday", label: "Montag" }] }),
                fields.moment(fields.cell("startsAt"), { label: "Beginn" }),
                fields.optionalMoment(fields.cell("endsAt"), { label: "Ende" }),
                fields.checkbox(fields.cell("isAgreed"), { label: "Einverstanden" }),
                fields.checkbox(fields.cell("isUrgent"), { label: "Eilig" }),
                // The operator demands it, which no schema knows.
                fields.text(fields.cell("company"), { label: "Firma", isDemanded: true }),
                fields.translated(fields.cell("title"), { label: "Titel" }),
                fields.translated(fields.cell("body"), { label: "Text", rows: 4, markdown: [] }),
                fields.secret(fields.cell("key"), { label: "Schlüssel", isStored: false }),
                fields.secret(fields.cell("password"), { label: "Passwort", isStored: false }),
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

/** Forms as the server sends them: one that is not filled in yet, and one with a secret. */
const Both = Component.provide(
  Html.component({
    name: "Both",
    props: Schema.Struct({}),
    model: Schema.Struct({}),
    message: Schema.Never,
    reads: { words: Words },
  }).make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) =>
      Telling(h, h.reads.words, null, () =>
        h.main(
          FeeForm(h, {
            props: { subject: null, initial: { name: "", price: 0, aliases: ["a setup to finish"] } },
            view: (form) => form.root(h.form).children(),
          }),
          PasswordForm(h, {
            props: { subject: null, initial: { password: Redacted.make("a secret") } },
            view: (form) => form.root(h.form).children(),
          }),
        ),
      ),
  }),
  [{ provider: Words, props: () => reader }, Rights, framing],
);

/** What was sent, and what comes of it. */
class Fees extends Context.Service<
  Fees,
  {
    readonly sent: Ref.Ref<ReadonlyArray<typeof Fee.Type>>;
    readonly answer: Deferred.Deferred<string, Failure>;
  }
>()("test/Fees") {
  static readonly layer = Layer.effect(
    Fees,
    Effect.all({ sent: Ref.make<ReadonlyArray<typeof Fee.Type>>([]), answer: Deferred.make<string, Failure>() }),
  );
}

const clients = Layer.mergeAll(
  AddFee.toLayer(
    Effect.gen(function* () {
      const { answer, sent } = yield* Fees;
      return ({ fee }) => Ref.update(sent, Array.append(fee)).pipe(Effect.andThen(Deferred.await(answer)));
    }),
  ),
  ChoosePassword.toLayer(() => Effect.void),
  SetPort.toLayer(() => Effect.void),
  SaveNote.toLayer(
    Effect.gen(function* () {
      const { answers, isDown, saved } = yield* Notes;
      return ({ text }) =>
        Effect.andThen(
          Effect.andThen(Ref.update(saved, Array.append(text)), answers.await),
          Effect.flatMap(Ref.get(isDown), (isSo) =>
            isSo ? Effect.fail(new Refused({ rule: "profile_incomplete" })) : Effect.void,
          ),
        );
    }),
  ),
  SaveCard.toLayer(
    Effect.gen(function* () {
      const { saved } = yield* Notes;
      return ({ name: called, site }) => Ref.update(saved, Array.append(`${called} ${site?.href}`));
    }),
  ),
  OpenPort.toLayer(() => Effect.succeed("open")),
  PlaceOrder.toLayer(() => Effect.fail(new Refused({ rule: "profile_incomplete" }))),
).pipe(Layer.provideMerge(Fees.layer), Layer.provideMerge(Notes.layer), Layer.provideMerge(router));

const name = HtmlLocator.role("textbox", { name: "Name" });
const price = HtmlLocator.role("textbox", { name: "Preis" });
const save = HtmlLocator.role("button", { name: "Speichern" });

const aliases = HtmlLocator.role("textbox", { name: /Weitere Namen/ });
const rename = HtmlLocator.role("button", { name: "Rename" });
const problem = HtmlLocator.role("alert");

const setup = { name: "Setup", price: 123_450, aliases: [] };
const setupFee = Fee.make({ ...setup, price: Amount.Positive.make(setup.price) });

it("A field of a record that is given nothing is left out, as one that may be missing has no other blank", () => {
  const whole: { readonly name: string; readonly secret?: string | undefined } = { name: "Ada", secret: "typed" };
  const secret = Form.at({ path: "", value: whole, set: (value: typeof whole) => value }, "secret");
  assert.deepStrictEqual(secret.set(undefined), { name: "Ada" });
});

it("An entry is found by its name, which can have dots itself, and there is none for a name that nothing has", () => {
  const whole = { "one.example": 1, "two.example": 2 };
  const cell = { path: "domains", value: whole, set: (value: Readonly<Record<string, number>>) => value };
  const found = Form.entryOf(cell, "two.example");
  assert.deepStrictEqual(
    Option.map(found, ({ path, set }) => [path, set(3)]),
    Option.some(["domains.two.example", { "one.example": 1, "two.example": 3 }]),
  );
  assertNone(Form.entryOf(cell, "example"));
});

layer(clients.pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })("A form", ({ effect }) => {
  effect("says what is wrong once it is sent, and gives nothing away", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FeePage, { initial: { name: "", price: 0, aliases: [] } });
      yield* play.expect(name).toHaveAttribute("aria-invalid", false);
      yield* play.click(save);
      yield* play.expect(name).toHaveAttributes({ "aria-invalid": "true", required: "" });
      yield* play.expect(price).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(aliases).toHaveAttributes({ "aria-invalid": false, required: false });
      // It is right as soon as it is, not when the form is sent again.
      yield* play.type(name, "Setup");
      yield* play.expect(name).toHaveAttribute("aria-invalid", false);
      const { sent } = yield* Fees;
      assert.deepStrictEqual(yield* Ref.get(sent), []);
    }),
  );

  effect("opens with what is there also where its schema does not let that pass, and says so once it is sent", () =>
    Effect.gen(function* () {
      // It may have been put together from several places, or be from before a rule.
      const initial = Form.filled(Fee)({ name: "", price: Amount.Positive.make(1), aliases: ["a", ""] });
      assert.deepStrictEqual(initial, { name: "", price: 1, aliases: ["a", ""] });
      const play = yield* HtmlPlay.make(FeePage, { initial });
      yield* play.click(save);
      yield* play.expect(name).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(aliases).toHaveAttribute("aria-invalid", "true");
    }),
  );

  effect("says what may be left blank, and nothing about the rest", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(OrderPage, {});
      const form = play.expect(Locator.tag("form"));
      const optional = (label: string) => form.toHaveText(new RegExp(`${label}\\(optional\\)`));
      const plain = (label: string) => form.toHaveText(new RegExp(`${label}(?!\\(optional\\))`));
      yield* Effect.forEach(
        [
          "Größe",
          "Region",
          "Bezirk",
          "Frist",
          "Tage",
          "Beginn",
          "Einverstanden",
          "Firma",
          "Titel",
          "Text",
          "Schlüssel",
        ],
        plain,
      );
      yield* Effect.forEach(["Extras", "Ende"], optional);
    }),
  );

  effect("says at the field what the operator demands, once it was refused for that", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(OrderPage, {});
      const company = HtmlLocator.role("textbox", { name: "Firma" });
      const title = HtmlLocator.role("textbox", { name: "Titel" });
      yield* play.expect(company).toHaveAttributes({ "aria-invalid": false, required: "" });
      yield* play.click(save);
      yield* play.expect(title).toHaveAttribute("aria-invalid", "true");
      yield* play.type(title, "Umzug");
      yield* play.expect(title).toHaveAttribute("aria-invalid", false);
      yield* play.click(save);
      yield* play.expect(company).toHaveAttribute("aria-invalid", "true");
      yield* play.type(company, "Aoi");
      yield* play.expect(company).toHaveAttribute("aria-invalid", false);
    }),
  );

  effect("says of a choice as a whole that nothing was chosen, so that the focus finds it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(OrderPage, {});
      const days = HtmlLocator.role("group", { name: "Tage" });
      const monday = HtmlLocator.role("checkbox", { name: "Montag" });
      yield* play.click(monday);
      yield* play.expect(days).toHaveAttribute("aria-invalid", false);
      yield* play.click(save);
      yield* play.expect(days).toHaveAttribute("aria-invalid", "true");
      yield* play.click(monday);
      yield* play.expect(days).toHaveAttribute("aria-invalid", false);
    }),
  );

  effect("says nothing of what was right when somebody tried to send it, until they try again", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(OrderPage, {});
      const days = HtmlLocator.role("group", { name: "Tage" });
      yield* play.click(save);
      yield* play.expect(HtmlLocator.role("textbox", { name: "Titel" })).toHaveAttribute("aria-invalid", "true");
      yield* play.click(HtmlLocator.role("checkbox", { name: "Montag" }));
      yield* play.expect(days).toHaveAttribute("aria-invalid", false);
      yield* play.click(save);
      yield* play.expect(days).toHaveAttribute("aria-invalid", "true");
    }),
  );

  effect("reads an amount as its reader writes it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FeePage, { initial: { name: "Setup", price: 1, aliases: [] } });
      yield* play.expect(price).toHaveValue("0,01");
      yield* play.type(price, "1.234,50");
      yield* play.expect(price).toHaveValue("1.234,50");
      yield* play.click(save);
      const { sent } = yield* Fees;
      assert.deepStrictEqual(yield* Ref.get(sent), [setupFee]);
    }),
  );

  effect("writes a whole number as it is typed, without separators of thousands", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(portPage(), {});
      yield* play.expect(HtmlLocator.role("textbox", { name: "Port" })).toHaveValue("65535");
    }),
  );

  effect("says how much is not saved yet, and takes it back", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(portPage(), {});
      const port = HtmlLocator.role("textbox", { name: "Port" });
      const undo = HtmlLocator.role("button", { name: shared.common.undo });
      yield* play.expect(undo).toBeAbsent();
      yield* play.type(port, "443");
      yield* play.expect(Locator.text("1 Änderung")).toExist();
      yield* play.click(undo);
      yield* play.expect(port).toHaveValue("65535");
      yield* play.expect(undo).toHaveAttribute("aria-disabled", "true");
    }),
  );

  effect("saves itself at once when somebody turns away, and what they have written since the last time as well", () =>
    Effect.gen(function* () {
      const { answers, saved } = yield* Notes;
      const play = yield* HtmlPlay.make(NotePage, {});
      const note = HtmlLocator.role("textbox", { name: "Notiz" });
      yield* play.type(note, "Second");
      yield* answers.close;
      yield* TestHost.setVisible(false);
      yield* TestHost.settle;
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second"]);
      yield* play.type(note, "Third");
      yield* answers.open;
      yield* TestHost.settle;
      yield* TestClock.adjust("1 millis");
      yield* TestHost.settle;
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second", "Third"]);
    }),
  );

  effect("saves itself once somebody stops typing, and leaves alone what stands there", () =>
    Effect.gen(function* () {
      const { saved } = yield* Notes;
      const play = yield* HtmlPlay.make(NotePage, {});
      const note = HtmlLocator.role("textbox", { name: "Notiz" });
      yield* play.type(note, "Sec");
      yield* TestClock.adjust("1 second");
      yield* play.type(note, "Second ");
      yield* TestClock.adjust("1 second");
      assert.deepStrictEqual(yield* Ref.get(saved), []);
      yield* TestClock.adjust("1 second");
      yield* play.expect(Locator.text("1 Änderung")).toBeAbsent();
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second"]);
      // The server has it without the space at the end, after which somebody may go on.
      yield* play.click(HtmlLocator.role("button", { name: "Look" }));
      yield* play.expect(note).toHaveValue("Second ");
      yield* play.click(HtmlLocator.role("button", { name: "Somebody else" }));
      yield* play.expect(note).toHaveValue("Third");
      yield* TestClock.adjust("1 minute");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second"]);
    }),
  );

  effect("goes back to how it was before it saved itself, and takes back nothing of anybody else", () =>
    Effect.gen(function* () {
      const { saved } = yield* Notes;
      const play = yield* HtmlPlay.make(NotePage, {});
      const note = HtmlLocator.role("textbox", { name: "Notiz" });
      const undo = HtmlLocator.role("button", { name: shared.common.undo });
      yield* play.expect(undo).toBeAbsent();
      yield* play.type(note, "Second");
      yield* TestClock.adjust("2 seconds");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second"]);
      yield* play.click(undo);
      yield* play.expect(note).toHaveValue("First");
      yield* play.expect(undo).toHaveAttribute("aria-disabled", "true");
      yield* TestClock.adjust("2 seconds");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second", "First"]);

      // What somebody else has written is how it was from then on.
      const later = yield* HtmlPlay.make(NotePage, {});
      yield* later.click(HtmlLocator.role("button", { name: "Somebody else" }));
      yield* later.type(note, "Fourth");
      yield* TestClock.adjust("2 seconds");
      yield* later.click(undo);
      yield* later.expect(note).toHaveValue("Third");
    }),
  );

  effect("does not save itself while something is wrong, and tries nothing twice", () =>
    Effect.gen(function* () {
      const { isDown, saved } = yield* Notes;
      const play = yield* HtmlPlay.make(NotePage, {});
      const note = HtmlLocator.role("textbox", { name: "Notiz" });
      yield* play.type(note, "");
      yield* TestClock.adjust("1 minute");
      assert.deepStrictEqual(yield* Ref.get(saved), []);
      // It has tried to, so it says what keeps it from that.
      yield* play.expect(note).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(Locator.text("1 Änderung")).toExist();

      yield* Ref.set(isDown, true);
      yield* play.type(note, "Second");
      yield* TestClock.adjust("1 minute");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second"]);
      yield* play.expect(problem).toExist();
      yield* Ref.set(isDown, false);
      yield* play.type(note, "Third");
      yield* TestClock.adjust("2 seconds");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Second", "Third"]);
      yield* play.expect(problem).toBeAbsent();
    }),
  );

  effect("saves what is right by itself while something else is wrong, and says what", () =>
    Effect.gen(function* () {
      const { saved } = yield* Notes;
      const play = yield* HtmlPlay.make(CardPage, {});
      const called = HtmlLocator.role("textbox", { name: "Name" });
      const site = HtmlLocator.role("textbox", { name: "Website" });
      yield* play.type(site, "ftp://lena.example");
      yield* play.type(called, "Lena Hart");
      yield* play.expect(site).toHaveAttribute("aria-invalid", false);
      yield* TestClock.adjust("2 seconds");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Lena Hart undefined"]);
      yield* play.expect(site).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(site).toHaveValue("ftp://lena.example");
      yield* play.expect(Locator.text("1 Änderung")).toExist();
      // It goes on with that once it is right, and has nothing else to send until then.
      yield* TestClock.adjust("1 minute");
      assert.lengthOf(yield* Ref.get(saved), 1);
      yield* play.type(site, "lena.example/about");
      yield* play.expect(site).toHaveAttribute("aria-invalid", false);
      yield* TestClock.adjust("2 seconds");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Lena Hart undefined", "Lena Hart https://lena.example/about"]);
      yield* play.expect(Locator.text("1 Änderung")).toBeAbsent();
    }),
  );

  effect("holds what went along with a button once it was sent, and has nothing left to save", () =>
    Effect.gen(function* () {
      const { saved } = yield* Notes;
      const play = yield* HtmlPlay.make(NotePage, {});
      yield* play.click(HtmlLocator.role("button", { name: "Archive" }));
      yield* play.expect(HtmlLocator.role("textbox", { name: "Notiz" })).toHaveValue("Archived");
      yield* TestClock.adjust("1 minute");
      assert.deepStrictEqual(yield* Ref.get(saved), ["Archived"]);
    }),
  );

  effect("sends the same in another way, by the same rules and with words of its own", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(portPage(), {});
      const port = HtmlLocator.role("textbox", { name: "Port" });
      const open = HtmlLocator.role("button", { name: "Save and open" });
      yield* play.type(port, "0");
      yield* play.click(open);
      yield* play.expect(port).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(Locator.text("Open now")).toBeAbsent();
      yield* play.type(port, "443");
      yield* play.click(open);
      yield* play.expect(Locator.text("Open now")).toExist();
      yield* play.expect(port).toHaveValue("443");
      yield* play.expect(HtmlLocator.role("button", { name: shared.common.undo })).toBeAbsent();
    }),
  );

  effect("shows a record to those who may not change it, and offers them no way to do so", () =>
    Effect.gen(function* () {
      const port = HtmlLocator.role("textbox", { name: "Port" });
      const changing = yield* HtmlPlay.make(portPage(["catalog", "catalog.change"]), {});
      yield* changing.expect(HtmlLocator.role("button")).toHaveCount(2);
      const reading = yield* HtmlPlay.make(portPage(["catalog"]), {});
      yield* reading.expect(port).toHaveValue("65535");
      yield* reading.expect(HtmlLocator.role("button")).toHaveCount(0);
    }),
  );

  effect("keeps what does not read as an amount", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FeePage, { initial: setup });
      yield* play.type(price, "viel");
      yield* play.click(save);
      yield* play.expect(price).toHaveValue("viel");
      yield* play.expect(price).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(Locator.text("Format: 1250,00", { exact: false })).toExist();
    }),
  );

  effect("is sent once, however often someone presses, and tells when it is done", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FeePage, { initial: setup });
      yield* play.click(save);
      yield* play.expect(save).toHaveAttribute("aria-busy", "true");
      yield* play.submit(name);
      const { answer, sent } = yield* Fees;
      assert.deepStrictEqual(yield* Ref.get(sent), [setupFee]);
      yield* play.expect(Locator.text(shared.common.saved, { exact: false })).toBeAbsent();
      yield* Deferred.succeed(answer, "fee");
      yield* play.expect(Locator.text(shared.common.saved)).toExist();
      yield* play.expect(save).toHaveAttribute("aria-busy", false);
    }),
  );

  effect("says why it was refused, and holds what was typed", () =>
    Effect.gen(function* () {
      const { answer } = yield* Fees;
      yield* Deferred.fail(answer, new Refused({ rule: "in_use" }));
      const play = yield* HtmlPlay.make(FeePage, { initial: setup });
      yield* play.type(name, "Setup 2");
      yield* play.click(save);
      yield* play.expect(Locator.inside(problem, Locator.text(shared.rule.in_use))).toExist();
      yield* play.expect(name).toHaveValue("Setup 2");
      yield* play.expect(name).toHaveAttribute("aria-invalid", false);
    }),
  );

  effect("says at a field what was refused because of it, and nowhere else", () =>
    Effect.gen(function* () {
      const { answer } = yield* Fees;
      yield* Deferred.fail(answer, new Refused({ rule: "roles_name_taken" }));
      const play = yield* HtmlPlay.make(FeePage, { initial: setup });
      yield* play.click(save);
      yield* play.expect(name).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(price).toHaveAttribute("aria-invalid", false);
      yield* play.expect(Locator.text(shared.rule.roles_name_taken)).toExist();
      yield* play.expect(problem).toHaveCount(1);
      yield* play.expect(name).toHaveValue("Setup");
      // It says so of what was sent, and of nothing else that stands there later.
      yield* play.type(price, "1,00");
      yield* play.expect(problem).toHaveCount(1);
      yield* play.type(name, "Move");
      yield* play.expect(problem).toBeAbsent();
    }),
  );

  effect("says it at the field that the server names, whatever the rule is about", () =>
    Effect.gen(function* () {
      const { answer } = yield* Fees;
      yield* Deferred.fail(answer, new Refused({ rule: "module_settings_unfit", part: "fee.price" }));
      const play = yield* HtmlPlay.make(FeePage, { initial: setup });
      yield* play.click(save);
      yield* play.expect(price).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(problem).toHaveCount(1);
    }),
  );

  effect("holds everything that is filled in at once, before it is drawn again, whichever fields it was", () =>
    Effect.gen(function* () {
      const root = yield* TestHost.mount(FeePage, { initial: { ...setup, aliases: ["one", "two"] } });
      yield* TestHost.settle;
      Locator.fire(root.get(name), "input", { value: "Move" });
      Locator.fire(root.get(price), "input", { value: "12,30" });
      Locator.fire(root.get(aliases), "input", { value: "one\ntwo\nthree" });
      yield* TestHost.settle;
      Locator.fire(root.get(Locator.tag("form")), "submit");
      yield* TestHost.settle;
      const { sent } = yield* Fees;
      assert.deepStrictEqual(yield* Ref.get(sent), [
        Fee.make({ name: "Move", price: Amount.Positive.make(1230), aliases: ["one", "two", "three"] }),
      ]);
    }),
  );

  effect("follows what it is about until someone types", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FeePage, { initial: setup });
      yield* play.click(rename);
      yield* play.expect(name).toHaveValue("Elsewhere");
      yield* play.type(name, "Here");
      yield* play.click(rename);
      yield* play.expect(name).toHaveValue("Here");
    }),
  );

  effect("follows it further in all that nobody has typed", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FeePage, { initial: setup });
      yield* play.type(price, "5,00");
      yield* play.click(rename);
      yield* play.expect(name).toHaveValue("Elsewhere");
      yield* play.expect(price).toHaveValue("5,00");
      yield* play.click(save);
      const { sent } = yield* Fees;
      assert.deepStrictEqual(yield* Ref.get(sent), [
        Fee.make({ name: "Elsewhere", price: Amount.Positive.make(500), aliases: ["Elsewhere"] }),
      ]);
    }),
  );

  effect(
    "has nothing left to save once it was sent, also if something else of it was changed elsewhere meanwhile",
    () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(feePage(FeeRecord), { initial: setup });
        yield* play.type(price, "5,00");
        yield* play.click(save);
        yield* play.click(rename);
        yield* play.expect(name).toHaveValue("Elsewhere");
        const { answer } = yield* Fees;
        yield* Deferred.succeed(answer, "fee");
        yield* play.expect(save).toHaveAttribute("aria-busy", false);
        yield* play.expect(name).toHaveValue("Elsewhere");
        yield* play.expect(price).toHaveValue("5,00");
        yield* play.expect(Locator.text(/^\d+ Änderung/u)).toBeAbsent();
        // What somebody types from now on is all that is not saved.
        yield* play.type(name, "Here");
        yield* play.expect(Locator.text("1 Änderung")).toExist();
      }),
  );

  effect("still has to save what somebody goes on typing while it is sent", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(feePage(FeeRecord), { initial: setup });
      yield* play.type(price, "5,00");
      yield* play.click(save);
      yield* play.type(price, "6,00");
      yield* play.click(rename);
      const { answer } = yield* Fees;
      yield* Deferred.succeed(answer, "fee");
      yield* play.expect(save).toHaveAttribute("aria-busy", false);
      yield* play.expect(price).toHaveValue("6,00");
      yield* play.expect(name).toHaveValue("Elsewhere");
      yield* play.expect(Locator.text("1 Änderung")).toExist();
    }),
  );

  effect("shows what it holds, and not what was typed before that was changed elsewhere", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FeePage, { initial: { ...setup, aliases: ["one"] } });
      yield* play.type(price, "5,00");
      // It says the same as before in other letters.
      yield* play.type(aliases, "one\n");
      yield* play.expect(aliases).toHaveValue("one\n");
      yield* play.click(rename);
      yield* play.expect(aliases).toHaveValue("Elsewhere");
    }),
  );
});

layer(clients)("A form from the server", ({ effect }) => {
  effect("is there before it is filled in, but its secrets are not", () =>
    Effect.gen(function* () {
      const { state } = yield* HtmlServer.renderToHtml(Both, {});
      const kept = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(state);
      assert.include(kept, "a setup to finish");
      assert.notInclude(kept, "a secret");
    }),
  );

  it.effect("is there again as it was, also with numbers that nobody has written yet", () =>
    Effect.gen(function* () {
      const Held = Form.unfinished(
        Schema.toEncoded(Schema.Struct({ name: Schema.String, prices: Schema.Array(Schema.NullOr(Schema.Finite)) })),
      );
      const held = { name: "NaN", prices: [noNumber, unreadableNumber, null, 12] };
      const Written = Schema.fromJsonString(Schema.toCodecJson(Held));
      const back = yield* Schema.decodeEffect(Written)(yield* Schema.encodeEffect(Written)(held));
      assert.deepStrictEqual(back, held);
    }),
  );
});
