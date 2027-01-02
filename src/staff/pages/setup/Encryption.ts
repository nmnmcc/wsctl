/**
 * For which key backups are sealed. Whoever chooses one shows that they have its private half, without which nobody opens a
 * backup, and can show that again at any time. wsctl never learns it: it is used in this browser, or with `age` on another
 * computer, and only what it has opened goes to the server.
 */
import { Array, Effect, Redacted, Schema, String, Struct } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Copyable } from "#components/Copyable";
import { changing } from "#components/Everything";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close } from "#components/Front";
import { saveFile } from "#components/Saving";
import { Facts, Moment } from "#components/Show";
import { Unfold } from "#components/Unfold";
import { Words } from "#components/Words";
import { beginningOf, privateKeysIn, Recipient, Seal, SealProof } from "#domain/Backups";
import { Refused } from "#domain/Errors";
import { Secret } from "#domain/Modules";

import { commands, StaffClient } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

const group = "backups";

/** As the guide calls the file with the private key. */
const keyFile = "backup-key.txt";

/** What makes keys and opens something is large, and only loaded for that. */
const loading = Effect.promise(() => import("age-encryption"));
const wrong = new Refused({ rule: "private_key_wrong" });
const noKey = Redacted.make("");

/** Finds the key that somebody has to show among those that they have entered, or takes the first if it can be any. */
const keyIn = Effect.fnUntraced(function* (entered: Redacted.Redacted, expected: string | null) {
  const { identityToRecipient } = yield* loading;
  const keys = yield* Effect.forEach(privateKeysIn(Redacted.value(entered)), (identity) =>
    Effect.tryPromise({ try: () => identityToRecipient(Redacted.value(identity)), catch: () => wrong }).pipe(
      Effect.map((recipient) => ({ identity, recipient })),
      Effect.option,
    ),
  );
  return yield* Effect.mapError(
    Effect.fromOption(
      Array.findFirst(Array.getSomes(keys), ({ recipient }) => expected === null || recipient === expected),
    ),
    () => wrong,
  );
});

/** Opens a text that the server has sealed. */
const opened = Effect.fnUntraced(function* (sealed: string, identity: Redacted.Redacted) {
  const { armor, Decrypter } = yield* loading;
  return yield* Effect.tryPromise({
    try: () => {
      const decrypter = new Decrypter();
      decrypter.addIdentity(Redacted.value(identity));
      return decrypter.decrypt(armor.decode(sealed), "text");
    },
    catch: () => wrong,
  });
});

/** Opens a challenge with a private key and sends back what was in it. The key itself stays here. */
class ShowKey extends Command.Service<ShowKey>()("staff/ShowKey", {
  args: { privateKey: Schema.Redacted(Schema.String), expected: Schema.NullOr(Schema.String) },
  success: Schema.Void,
  error: Failure,
  ...changing,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.service(StaffClient),
      ({ backups }) =>
        ({ expected, privateKey }) =>
          Effect.gen(function* () {
            const { identity, recipient } = yield* keyIn(privateKey, expected);
            const { sealed } = yield* backups.challengeSeal({ payload: { recipient } });
            const answer = String.trim(yield* opened(sealed, identity));
            yield* backups.sealBackups({ payload: { recipient, answer } });
          }).pipe(HttpApiClientError.wrap),
    ),
  );
}
class ChallengeSeal extends UiHttpApi.CommandService<ChallengeSeal>()("staff/ChallengeSeal", {
  ...commands,
  group,
  endpoint: "challengeSeal",
  invalidates: () => [],
}) {}
class SealBackups extends UiHttpApi.CommandService<SealBackups>()("staff/SealBackups", {
  ...commands,
  group,
  endpoint: "sealBackups",
}) {}
class UnsealBackups extends UiHttpApi.CommandService<UnsealBackups>()("staff/UnsealBackups", {
  ...commands,
  group,
  endpoint: "unsealBackups",
}) {}

const KeyForm = Form.about("PrivateKeyForm", Schema.NullOr(Schema.String), {
  input: Schema.Struct({ privateKey: Secret }),
  command: ShowKey,
  args: ({ privateKey }, expected) => ({ privateKey, expected }),
  isOnceOnly: true,
});
const ChallengeForm = Form.make("ChallengeForm", {
  input: Schema.Struct({ recipient: Recipient }),
  command: ChallengeSeal,
  args: (payload) => ({ payload }),
  isFleeting: true,
});
const AnswerForm = Form.about("AnswerForm", Schema.String, {
  input: Schema.Struct(Struct.pick(SealProof.fields, ["answer"])),
  command: SealBackups,
  args: ({ answer }, recipient) => ({ payload: { recipient, answer } }),
  isFleeting: true,
});
const UnsealButton = Action.make("UnsealButton", Schema.Null, { command: UnsealBackups, args: () => ({}) });

const Shown = UiSchema.TaggedEnum({ Shown: {} });
const Challenge = { recipient: Schema.String, sealed: Schema.String };
const AgeMessage = UiSchema.TaggedEnum({ Challenged: Challenge, Answered: {} });

/** The same with `age`, for whoever never has the private key on a computer with a browser. */
const WithAge = Html.component({
  name: "WithAge",
  props: Schema.Struct({ expected: Schema.NullOr(Schema.String) }),
  model: Schema.Struct({ challenge: Schema.NullOr(Schema.Struct(Challenge)) }),
  message: AgeMessage,
  events: Shown,
  reads: { words: Words, texts: Texts },
}).make({
  init: () => ({ challenge: null }),
  update: {
    Challenged: (_, challenge) => ({ challenge }),
    Answered: ($) => $.emit(Shown.Shown()),
  },
  view: (h, { challenge }) => {
    const { texts, words } = h.reads;
    const own = texts.setup.backups;
    if (challenge === null) {
      return ChallengeForm(h, {
        props: { initial: { recipient: h.props.expected ?? "" }, subject: null, success: null },
        onEmit: {
          Sent: ({ result, values }) => AgeMessage.Challenged({ recipient: values.recipient, ...result }),
        },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            h.props.expected === null &&
              fields.text(fields.cell("recipient"), { label: own.publicKey, hint: own.sealHint, autocomplete: "off" }),
            fields.submit(own.showCommand, "side"),
          );
        },
      });
    }
    // All of it is one thing to copy, and what it prints is the answer.
    const command = `age --decrypt --identity ${keyFile} << END\n${challenge.sealed}END`;
    return h.div.class("stack").children(
      h.p.class("faint small").children(own.runCommand),
      h.pre.class("card").attr("translate", "no").children(command),
      Copyable(h, { props: { text: command, label: words.messages.common.copy } }),
      AnswerForm(h, {
        props: { initial: { answer: "" }, subject: challenge.recipient, success: own.confirmed },
        onEmit: { Sent: () => AgeMessage.Answered() },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            fields.text(fields.cell("answer"), { label: own.answer, autocomplete: "off" }),
            fields.submit(own.confirm, "side"),
          );
        },
      }),
    );
  },
});

const Pair = { identity: Schema.Redacted(Schema.String), recipient: Schema.String };
/** Which private key somebody is asked for. */
const Stage = Schema.TaggedUnion({
  /** That of the key in use, or any if there is none. */
  Present: {},
  /** Any, which takes the place of the one in use. */
  Another: {},
  /** None yet, as a pair was made here whose private key nobody has kept. */
  Made: Pair,
  /** That of the pair that was made here. */
  Kept: { recipient: Schema.String },
});
const Message = UiSchema.TaggedEnum({
  Pressed: {},
  Made: Pair,
  Saved: {},
  Stored: {},
  Another: {},
  Shown: {},
});

/** Makes a pair in the browser, so that nobody but whoever makes it has ever had the private key. */
const MakePair = Command.make("MakePair", { args: {} }, () =>
  Effect.gen(function* () {
    const age = yield* loading;
    const identity = yield* Effect.promise(age.generateX25519Identity);
    const recipient = yield* Effect.promise(() => age.identityToRecipient(identity));
    return Message.Made({ identity: Redacted.make(identity), recipient });
  }),
);

/** The file is as `age-keygen` writes it, and `wsctl restore` reads it. */
const SaveKey = Command.make("SaveKey", { args: Pair }, ({ identity, recipient }) =>
  Effect.sync(() =>
    saveFile(new File([`# public key: ${recipient}\n${Redacted.value(identity)}\n`], keyFile, { type: "text/plain" })),
  ),
);

export const Encryption = Html.component({
  name: "Encryption",
  props: Schema.Struct({ seal: Schema.NullOr(Seal) }),
  model: Schema.Struct({ stage: Stage }),
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => ({ stage: Stage.cases.Present.make({}) }),
    update: {
      Pressed: ($) => $.run(MakePair.make({})),
      Made: (_, pair) => ({ stage: Stage.cases.Made.make(pair) }),
      Saved: ($) => ($.model.stage._tag === "Made" ? $.run(SaveKey.make($.model.stage).pipe(Command.asNoop)) : $.model),
      // It is gone from the page before somebody is asked for it, so that they take it from where it is kept.
      Stored: ($) =>
        $.model.stage._tag === "Made"
          ? { stage: Stage.cases.Kept.make({ recipient: $.model.stage.recipient }) }
          : $.model,
      Another: () => ({ stage: Stage.cases.Another.make({}) }),
      Shown: ($) => $.run(Close.make({ name: "do" }).pipe(Command.asNoop)),
    },
    view: (h, { stage }) => {
      const { texts, words } = h.reads;
      const own = texts.setup.backups;
      const { seal } = h.props;

      if (stage._tag === "Made") {
        return h.div
          .class("stack")
          .children(
            h.div
              .class("notice notice-warn stack")
              .children(
                h.h3(own.privateKey),
                h.code(Copyable(h, { props: { text: Redacted.value(stage.identity), about: own.privateKey } })),
                h.p.class("small").children(own.privateOnce),
              ),
            h.div
              .class("row")
              .children(
                Button(h, { label: own.isStored, look: "main", onPress: Message.Stored() }),
                Button(h, { label: own.download, icon: "download", onPress: Message.Saved() }),
              ),
          );
      }

      const inUse = seal?.recipient ?? null;
      const expected = stage._tag === "Kept" ? stage.recipient : stage._tag === "Another" ? null : inUse;
      return h.div.class("stack stack-l").children(
        h.p.class("faint small").children(own.aboutSeal),
        expected !== null &&
          Facts(h, [
            [
              own.publicKey,
              h.code(Copyable(h, { props: { text: beginningOf(expected), copied: expected, about: own.publicKey } })),
            ],
            [own.confirmed, seal !== null && seal.recipient === expected ? Moment(h, words, seal.provenAt) : null],
          ]),
        expected === null &&
          h.div.children(Button(h, { label: own.makeSeal, icon: "add", onPress: Message.Pressed() })),
        KeyForm(h, {
          key: expected ?? "any",
          props: { initial: { privateKey: noKey }, subject: expected, success: own.confirmed },
          onEmit: { Sent: () => Message.Shown() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const cell = fields.cell("privateKey");
            return fields.form(
              fields.secretArea(
                { ...cell, set: (next = noKey) => cell.set(next) },
                { label: own.privateKey, hint: own.privateHint, isStored: false },
              ),
              fields.submit(own.confirm),
            );
          },
        }),
        Unfold(
          h,
          own.withAge,
          WithAge(h, { key: expected ?? "any", props: { expected }, onEmit: { Shown: () => Message.Shown() } }),
        ),
        seal !== null &&
          h.div.class("row").children(
            expected !== null && Button(h, { label: own.anotherKey, look: "text", onPress: Message.Another() }),
            UnsealButton(h, {
              props: {
                subject: null,
                label: own.unseal,
                look: "text",
                doubt: { question: own.unseal, consequence: own.unsealConsequence },
              },
              onEmit: { Done: () => Message.Shown() },
            }),
          ),
      );
    },
  })
  .pipe(Component.provide([ShowKey.layer, ChallengeSeal.layer, SealBackups.layer, UnsealBackups.layer, Close.layer]));
