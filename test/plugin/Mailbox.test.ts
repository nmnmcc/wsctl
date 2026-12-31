/** A system that is told of something by mail, as the test of a module plays it. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema, Stream } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import { Email } from "#domain/Text";
import * as Captcha from "#plugin/Captcha";
import { unreachable } from "#plugin/Failure";
import { type Mail, Mailbox } from "#plugin/Mailbox";
import * as Setting from "#plugin/Setting";
import { correspond, database, open } from "#plugin/Testing";

const system = Email.make("system@example.com");

/** A module that writes its token to a system, and is content if a mail says so. */
const gate = Captcha.make({
  settings: Schema.Struct({ server: Setting.Host, password: Setting.Secret }),
  widget: {
    script: "https://gate.example.com/widget.js",
    name: "gate",
    hosts: ["https://gate.example.com"],
    options: {},
    opens: "itself",
  },
  open: ({ password, server }) =>
    Effect.gen(function* () {
      const mailbox = yield* Mailbox;
      const account = {
        address: Email.make("gate@example.net"),
        smtp: { hostname: server, port: 465 },
        imap: { hostname: server, port: 993 },
        user: "gate",
        password,
      };
      const wanted = {
        since: CalendarDate.make("2025-01-01"),
        among: [{ header: "Subject", contains: "good" }],
      } as const;
      return {
        siteKey: "one",
        verify: ({ token }: { readonly token: string }) =>
          Effect.gen(function* () {
            const file = { name: "token.txt", type: "text/plain", content: new TextEncoder().encode(token) };
            yield* mailbox.send(account, { id: token, to: system, subject: "Is it good?", text: "", file });
            return Array.isReadonlyArrayNonEmpty(yield* Stream.runCollect(mailbox.read(account, wanted)));
          }),
      };
    }),
});

const settings = { server: "mail.example.net", password: "pass word" };
const mail = (subject: string): Mail => ({ headers: [{ name: "subject", value: subject }], files: [], enclosed: [] });

layer(database())("A mailbox that a test plays", (it) => {
  it.effect("holds what the system answers, and shows what it was told", () =>
    Effect.gen(function* () {
      const { mailbox, sent } = yield* correspond(({ id }) =>
        Effect.succeed([mail(id === "right" ? "It is GOOD" : "No")]),
      );
      const { opened } = yield* open(gate, settings, undefined, mailbox);
      assert.isFalse(yield* opened.verify({ token: "wrong", ip: null }));
      assert.isTrue(yield* opened.verify({ token: "right", ip: null }));
      assert.deepStrictEqual(
        Array.map(yield* sent, ({ id }) => id),
        ["wrong", "right"],
      );
    }),
  );

  it.effect("fails as the mail server does, and what comes from somebody else is there too", () =>
    Effect.gen(function* () {
      const { arrive, mailbox, sent } = yield* correspond(() => unreachable("Later."));
      yield* arrive(mail("good"));
      const { opened } = yield* open(gate, settings, undefined, mailbox);
      const error = yield* Effect.flip(opened.verify({ token: "one", ip: null }));
      assert.strictEqual(error.detail, "Later.");
      assert.lengthOf(yield* sent, 1);
    }),
  );

  it.effect("does not answer without one", () =>
    Effect.gen(function* () {
      const { opened } = yield* open(gate, settings);
      const error = yield* Effect.flip(opened.verify({ token: "one", ip: null }));
      assert.include(error, { reason: "Unreachable", detail: "The connection to mail.example.net failed." });
    }),
  );
});
