import { assert, describe, it } from "@effect/vitest";
import { Array, Cause, Effect, Option, Redacted, Ref } from "effect";
import { Base64 } from "effect/encoding";
import PostalMime from "postal-mime";

import type { Encryption } from "#domain/MailAccounts";
import { Email } from "#domain/Text";
import { wrongEncryption } from "#server/mail/Login";
import type { GraphRoute, Letter, ServerRoute } from "#server/mail/Mailer";
import { refusalOf } from "#server/modules/ModuleError";
import type * as Relay from "#server/modules/Relay";
import { troubleOf } from "#server/Trouble";

import { json, type Reply, simulate } from "../support/http.ts";
import * as Smtp from "../support/smtp.ts";
import * as World from "../support/world.ts";

const letter: Letter = {
  id: "one",
  references: [],
  from: { name: "Müller & Söhne", address: null },
  to: { address: Email.make("ada@example.net"), name: "Ada, Countess <x@example.org>" },
  copies: [],
  recipient: Email.make("ada@example.net"),
  replyTo: null,
  language: "zh-Hant",
  subject: "您好",
  preview: "第一行",
  text: "第一行\n第二行\n.\n",
  html: "<p>第一行</p>",
  unsubscribe: null,
  enclosures: [],
};

/** What a program makes of the only letter that has arrived. */
const read = Effect.fnUntraced(function* (taken: Effect.Effect<ReadonlyArray<string>>) {
  const letters = yield* taken;
  assert.lengthOf(letters, 1);
  const mail = yield* Effect.promise(() => PostalMime.parse(Option.getOrThrow(Array.head(letters))));
  const header = (name: string) =>
    Option.getOrUndefined(
      Option.map(
        Array.findFirst(mail.headers, ({ key }) => key === name),
        ({ value }) => value,
      ),
    );
  return { mail, header };
});

/** How sending ends if the server answers like this. */
const outcome = (answers: Smtp.Answers) =>
  Effect.scoped(
    Effect.gen(function* () {
      const { mailer } = yield* Smtp.start(answers);
      const error = yield* Effect.flip(mailer.send(null, letter));
      return `${error.reason} ${error.detail}`;
    }),
  );

describe("Mailer", () => {
  it.live("sends letters that say that a machine wrote them, and to whom", () =>
    Effect.gen(function* () {
      const { mailer, taken } = yield* Smtp.start();
      yield* mailer.send(null, letter);
      const { header, mail } = yield* read(taken);
      World.isWith(mail, {
        messageId: "<one@example.com>",
        subject: "您好",
        from: { name: "Müller & Söhne", address: "wsctl@example.com" },
        to: [{ name: "Ada, Countess <x@example.org>", address: "ada@example.net" }],
      });
      assert.include(mail.text, "第一行\n第二行\n.");
      assert.include(mail.html, "<p>第一行</p>");
      assert.strictEqual(header("auto-submitted"), "auto-generated");
      assert.strictEqual(header("content-language"), "zh-Hant");
      for (const name of ["reply-to", "in-reply-to", "references", "list-unsubscribe", "list-unsubscribe-post"])
        assert.isUndefined(header(name), name);
    }),
  );

  it.live("sends what belongs to a conversation, how to end news, and files", () =>
    Effect.gen(function* () {
      const { mailer, taken } = yield* Smtp.start();
      yield* mailer.send(null, {
        ...letter,
        references: ["ticket.7", "answer.8"],
        replyTo: Email.make("help@example.com"),
        unsubscribe: new URL("https://my.example/api/unsubscribe/token"),
        enclosures: [{ name: "Rechnung 1.pdf", type: "application/pdf", content: new TextEncoder().encode("%PDF") }],
      });
      const { header, mail } = yield* read(taken);
      assert.strictEqual(header("in-reply-to"), "<ticket.7@example.com>");
      assert.strictEqual(header("references"), "<ticket.7@example.com> <answer.8@example.com>");
      assert.strictEqual(header("reply-to"), "help@example.com");
      assert.strictEqual(header("list-unsubscribe"), "<https://my.example/api/unsubscribe/token>");
      assert.strictEqual(header("list-unsubscribe-post"), "List-Unsubscribe=One-Click");
      World.isWith(mail.attachments[0], { filename: "Rechnung 1.pdf", mimeType: "application/pdf" });
    }),
  );

  it.live("names another sender and the copies, and sends a copy only to whom it is for", () =>
    Effect.gen(function* () {
      const { commands, mailer, taken } = yield* Smtp.start();
      yield* mailer.send(null, {
        ...letter,
        from: { name: "Sales", address: Email.make("sales@example.org") },
        copies: [Email.make("books@example.org")],
        recipient: Email.make("archive@example.org"),
      });
      const { header, mail } = yield* read(taken);
      assert.strictEqual(mail.from?.address, "sales@example.org");
      assert.strictEqual(mail.messageId, "<one@example.com>");
      assert.strictEqual(header("cc"), "books@example.org");
      assert.notInclude(header("to"), "archive");
      assert.isUndefined(header("bcc"));
      const said = Array.filter(yield* commands, (line) => /^(MAIL|RCPT)/.test(line));
      assert.deepStrictEqual(said, ["MAIL FROM:<wsctl@example.com>", "RCPT TO:<archive@example.org>"]);
    }),
  );

  it.live("does not let a line break into the header", () =>
    Effect.gen(function* () {
      const { mailer, taken } = yield* Smtp.start();
      yield* mailer.send(null, {
        ...letter,
        from: { name: "Ada\r\nBcc: one@example.org", address: null },
        to: { ...letter.to, name: "Ada\nBcc: two@example.org" },
        subject: "Hello\r\nBcc: three@example.org\r\n\r\nHello",
      });
      const { header, mail } = yield* read(taken);
      assert.isUndefined(header("bcc"));
      assert.lengthOf(mail.to ?? [], 1);
      assert.include(mail.text, "第一行");
    }),
  );

  it.live("sends from an account, and signs in there with its password or token", () =>
    Effect.gen(function* () {
      const { mailer, port, proofs, taken } = yield* Smtp.start();
      const route = (_tag: "Password" | "Token"): ServerRoute => ({
        _tag: "Server",
        from: Email.make("desk@example.org"),
        login: {
          hostname: "127.0.0.1",
          port,
          encryption: "none",
          as: { user: "desk", proof: { _tag, secret: Redacted.make("secret") } },
        },
      });
      yield* mailer.check(route("Password"));
      assert.isEmpty(yield* taken);
      yield* mailer.send(route("Token"), letter);
      const { mail } = yield* read(taken);
      assert.strictEqual(mail.messageId, "<one@example.org>");
      assert.strictEqual(mail.from?.address, "desk@example.org");
      assert.deepStrictEqual(yield* proofs, [
        `AUTH PLAIN ${Base64.encode("\0desk\0secret")}`,
        `AUTH XOAUTH2 ${Base64.encode("user=desk\u0001auth=Bearer secret\u0001\u0001")}`,
      ]);

      const { mailer: strict, port: other } = yield* Smtp.start({ AUTH: "535 5.7.8 Wrong password" });
      const { login, ...rest } = route("Password");
      World.isWith(yield* Effect.flip(strict.check({ ...rest, login: { ...login, port: other } })), {
        reason: "Refused",
        detail: "535 5.7.8 Wrong password",
      });
    }),
  );

  it.live("says which encryption to try if the server speaks another one", () =>
    Effect.gen(function* () {
      const { mailer, port } = yield* Smtp.start();
      const told = (encryption: Encryption) =>
        Effect.gen(function* () {
          const login = { hostname: "127.0.0.1", port, encryption, as: null };
          const error = yield* Effect.flip(
            mailer.check({ _tag: "Server", from: Email.make("desk@example.org"), login }),
          );
          return [refusalOf(error).rule, troubleOf(Cause.fail(error))];
        });
      assert.deepStrictEqual(yield* told("implicit"), [
        "mail_server_without_tls",
        { _tag: "Rule", rule: "mail_server_without_tls", detail: null },
      ]);
      assert.deepStrictEqual(yield* told("starttls"), [
        "mail_server_without_starttls",
        { _tag: "Rule", rule: "mail_server_without_starttls", detail: null },
      ]);
    }),
  );

  it("takes a server that says nothing for one that waits for TLS", () => {
    const silent = { message: "Greeting never received", refusesStartTls: false, isSilent: true };
    const remedyOf = (encryption: Encryption) =>
      Option.getOrNull(Option.map(wrongEncryption({ encryption }, silent), ({ remedy }) => remedy));
    assert.deepStrictEqual(Array.map(["none", "starttls", "implicit"] as const, remedyOf), [
      "mail_server_silent",
      "mail_server_silent",
      null,
    ]);
  });

  it.live("knows what may pass and what is for good", () =>
    Effect.gen(function* () {
      const outcomes = yield* Effect.all({
        nobody: outcome({ RCPT: "550 5.1.1 Nobody here" }),
        greylisted: outcome({ RCPT: "451 4.7.1 Come again later" }),
        spam: outcome({ letter: "554 5.7.1 This is spam" }),
        full: outcome({ letter: "452 4.3.1 No room" }),
        // These are about wsctl and not about the letter.
        sender: outcome({ MAIL: "550 5.7.1 Who are you?" }),
        place: outcome({ start: "554 Not from there" }),
      });
      assert.deepStrictEqual(outcomes, {
        nobody: "Refused 550 5.1.1 Nobody here",
        greylisted: "Unreachable 451 4.7.1 Come again later",
        spam: "Refused 554 5.7.1 This is spam",
        full: "Unreachable 452 4.3.1 No room",
        sender: "Unreachable 550 5.7.1 Who are you?",
        place: "Unreachable 554 Not from there",
      });
    }),
  );
});

const desk: GraphRoute = {
  _tag: "Graph",
  from: Email.make("desk@example.org"),
  token: Redacted.make("secret"),
  letIn: "program",
};

/** The mailer beside a Microsoft Graph that answers like this, and what that was asked. */
const besideGraph = Effect.fnUntraced(function* (reply: Reply) {
  const { http, received } = yield* simulate(() => reply);
  return { ...(yield* Smtp.start({}, http)), received };
});

const complaint = (status: number, code: string, message: string) => json({ error: { code, message } }, status);

describe("Mailer at Microsoft Graph", () => {
  it.live("hands over whole letters, and each copy to its own reader alone", () =>
    Effect.gen(function* () {
      const { mailer, received, taken } = yield* besideGraph({ status: 202, body: null });
      const bob = Email.make("bob@example.net");
      const all = { ...letter, copies: [bob], unsubscribe: new URL("https://my.example/news/end") };
      yield* mailer.send(desk, all);
      yield* mailer.send({ ...desk, letIn: "person" }, { ...all, recipient: bob });
      const asked = yield* received;
      assert.deepStrictEqual(
        Array.map(asked, ({ method, url }) => `${method} ${url.href}`),
        [
          "POST https://graph.microsoft.com/v1.0/users/desk%40example.org/sendMail",
          "POST https://graph.microsoft.com/v1.0/me/sendMail",
        ],
      );
      World.isWith(asked[0]?.headers, { authorization: "Bearer secret", "content-type": "text/plain" });

      const letters = yield* Effect.forEach(asked, ({ body }) =>
        Effect.andThen(Effect.fromResult(Base64.decodeString(body)), (text) =>
          Effect.promise(() => PostalMime.parse(text)),
        ),
      );
      assert.deepStrictEqual(
        Array.map(letters, ({ cc = [], to = [] }) => Array.map([...to, ...cc], ({ address }) => address)),
        [["ada@example.net"], ["bob@example.net"]],
      );
      const [first] = letters;
      World.isWith(first, {
        messageId: "<one@example.org>",
        subject: "您好",
        from: { name: "Müller & Söhne", address: "desk@example.org" },
      });
      assert.include(first?.text, "第一行\n第二行\n.");
      assert.include(
        Array.map(first?.headers ?? [], ({ key, value }) => `${key}: ${value}`),
        "list-unsubscribe: <https://my.example/news/end>",
      );
      assert.isEmpty(yield* taken, "nothing goes to the mail server");
    }),
  );

  it.live("knows what is about a letter, and what is about wsctl", () =>
    Effect.gen(function* () {
      const told = Effect.fnUntraced(function* (reply: Reply) {
        const { mailer } = yield* besideGraph(reply);
        const said = (attempt: ReturnType<typeof mailer.check>) =>
          Effect.match(attempt, {
            onFailure: ({ detail, reason }) => `${reason} ${detail}`,
            onSuccess: () => "well",
          });
        return { sent: yield* said(mailer.send(desk, letter)), checked: yield* said(mailer.check(desk)) };
      }, Effect.scoped);
      // What a check hands over is no letter, and only who may send is told so.
      const invalid = complaint(400, "ErrorMimeContentInvalidBase64String", "Invalid base64 string for MIME content.");
      const outcomes = yield* Effect.all({
        invalid: told(invalid),
        large: told({ status: 413, body: "" }),
        denied: told(complaint(403, "ErrorAccessDenied", "Access is denied.")),
        busy: told(complaint(429, "ApplicationThrottled", "Come again later.")),
        broken: told({ status: 503, body: "<html>" }),
      });
      const wrong = "ErrorMimeContentInvalidBase64String: Invalid base64 string for MIME content.";
      assert.deepStrictEqual(outcomes, {
        invalid: { sent: `Refused ${wrong}`, checked: "well" },
        large: { sent: "Refused Microsoft Graph answered with status 413.", checked: "well" },
        denied: {
          sent: "Unreachable ErrorAccessDenied: Access is denied.",
          checked: "Refused ErrorAccessDenied: Access is denied.",
        },
        busy: {
          sent: "Unreachable ApplicationThrottled: Come again later.",
          checked: "Unreachable ApplicationThrottled: Come again later.",
        },
        broken: {
          sent: "Unreachable Microsoft Graph answered with status 503.",
          checked: "Unreachable Microsoft Graph answered with status 503.",
        },
      });
    }),
  );
});

describe("Mailer at a service of a plugin", () => {
  it.live("hands over a letter for each reader alone, in its parts and as a whole", () =>
    Effect.gen(function* () {
      const { mailer, taken } = yield* Smtp.start();
      const got = yield* Ref.make<ReadonlyArray<Relay.Letter>>([]);
      const from = Email.make("letters@example.org");
      const route = {
        _tag: "Relay",
        relay: { from, send: (handed: Relay.Letter) => Ref.update(got, Array.append(handed)) },
      } as const;
      yield* mailer.check(route);
      const bob = Email.make("bob@example.net");
      const news = {
        ...letter,
        references: ["thread", "last"],
        copies: [bob],
        unsubscribe: new URL("https://my.example/news/end"),
      };
      yield* mailer.send(route, letter);
      yield* mailer.send(route, { ...news, recipient: bob });
      const [plain, copy] = yield* Ref.get(got);
      assert(plain !== undefined && copy !== undefined);

      World.isWith(plain, {
        from: { name: "Müller & Söhne", address: from },
        to: { name: "Ada, Countess <x@example.org>", address: "ada@example.net" },
        replyTo: null,
        subject: "您好",
        isBulk: false,
        headers: {
          "Message-ID": "<one@example.org>",
          "Auto-Submitted": "auto-generated",
          "Content-Language": "zh-Hant",
        },
      });
      World.isWith(copy, {
        to: { name: "", address: bob },
        isBulk: true,
        headers: {
          "Message-ID": "<one@example.org>",
          "In-Reply-To": "<thread@example.org>",
          References: "<thread@example.org> <last@example.org>",
          "Auto-Submitted": "auto-generated",
          "Content-Language": "zh-Hant",
          "List-Unsubscribe": "<https://my.example/news/end>",
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      });
      const whole = yield* copy.whole;
      const mail = yield* Effect.promise(() => PostalMime.parse(whole));
      assert.deepStrictEqual(
        Array.map([...(mail.to ?? []), ...(mail.cc ?? [])], ({ address }) => address),
        [bob],
      );
      World.isWith(mail, { messageId: "<one@example.org>", references: copy.headers["References"] });
      assert.isEmpty(yield* taken, "nothing goes to the mail server");
    }),
  );
});
