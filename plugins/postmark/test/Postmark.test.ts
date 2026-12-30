import { assert, layer } from "@effect/vitest";
import { Domain, type Relay } from "@nmnmcc/wsctl/plugin";
import { database, json, open, problemsOf, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Schema } from "effect";

import plugin from "../src/index.ts";
import { postmark } from "../src/Postmark.ts";

const from = Domain.Email.make("billing@example.com");

const letter: Relay.Letter = {
  from: { name: 'Example "Hosting", Ltd.', address: from },
  to: { name: "Ada Lovelace", address: Domain.Email.make("ada@example.net") },
  replyTo: Domain.Email.make("help@example.com"),
  subject: "Invoice 7",
  text: "Hello",
  html: "<p>Hello</p>",
  headers: { "Message-ID": "<7@example.com>" },
  isBulk: false,
  enclosures: [{ name: "7.pdf", type: "application/pdf", content: new TextEncoder().encode("%PDF") }],
  whole: Effect.succeed(new Uint8Array()),
};

/** The answers of the reference. */
const taken = json({
  To: "ada@example.net",
  SubmittedAt: "2014-02-17T07:25:01.4178645-05:00",
  MessageID: "0a129aee-e1cd-480d-b08d-4f48548ff48d",
  ErrorCode: 0,
  Message: "OK",
});
const problem = (code: number, status = 422) => json({ ErrorCode: code, Message: "It is so." }, status);

const asking = (reply: Reply, streams: { readonly stream?: string; readonly bulkStream?: string } = {}) =>
  open(postmark, { from, token: "a1b2", stream: "", bulkStream: "", ...streams }, () => reply);

const bodyOf = ({ body }: Received) => Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject))(body);

layer(database())("Postmark", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("is handed a letter with its files, for its reader alone", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(taken);
      yield* opened.send(letter);
      const [asked] = yield* received;
      assert(asked !== undefined);
      assert.strictEqual(asked.url.href, "https://api.postmarkapp.com/email");
      assert.strictEqual(asked.headers["x-postmark-server-token"], "a1b2");
      assert.deepStrictEqual(yield* bodyOf(asked), {
        From: String.raw`"Example \"Hosting\", Ltd." <billing@example.com>`,
        To: '"Ada Lovelace" <ada@example.net>',
        ReplyTo: "help@example.com",
        Subject: "Invoice 7",
        TextBody: "Hello",
        HtmlBody: "<p>Hello</p>",
        Headers: [{ Name: "Message-ID", Value: "<7@example.com>" }],
        Attachments: [{ Name: "7.pdf", Content: "JVBERg==", ContentType: "application/pdf" }],
        MessageStream: "outbound",
      });
    }),
  );

  it.effect("keeps letters apart from which readers can unsubscribe, if there is a stream for them", () =>
    Effect.gen(function* () {
      const streamFor = Effect.fnUntraced(function* (isBulk: boolean, bulkStream: string) {
        const { opened, received } = yield* asking(taken, { stream: "wsctl", bulkStream });
        yield* opened.send({ ...letter, isBulk });
        const [asked] = yield* received;
        assert(asked !== undefined);
        const { MessageStream: stream } = yield* bodyOf(asked);
        return stream;
      });
      assert.strictEqual(yield* streamFor(false, "news"), "wsctl");
      assert.strictEqual(yield* streamFor(true, "news"), "news");
      assert.strictEqual(yield* streamFor(true, ""), "wsctl");
    }),
  );

  it.effect("gives up only a letter that Postmark will never take", () =>
    Effect.gen(function* () {
      const reasonOf = Effect.fnUntraced(function* (reply: Reply) {
        const { opened } = yield* asking(reply);
        return (yield* Effect.flip(opened.send(letter))).reason;
      });
      for (const code of [300, 406, 411]) assert.strictEqual(yield* reasonOf(problem(code)), "Refused");
      assert.strictEqual(yield* reasonOf({ status: 413, body: "" }), "Refused");
      // A token that has ended, an account that is not approved, and a stream that is not there can all be put right.
      for (const [code, status] of [
        [10, 401],
        [413, 422],
        [1235, 422],
        [100, 503],
      ] as const) {
        assert.strictEqual(yield* reasonOf(problem(code, status)), "Unreachable");
      }
    }),
  );

  it.effect("finds out whether it is let in without sending anything", () =>
    Effect.gen(function* () {
      const { opened, received } = yield* asking(json({ ID: 1, Name: "Staging Testing", DeliveryType: "Live" }));
      assert(opened.trial !== undefined);
      yield* opened.trial;
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.href, "https://api.postmarkapp.com/server");
      const { opened: closed } = yield* asking(problem(10, 401));
      assert(closed.trial !== undefined);
      const { detail, reason } = yield* Effect.flip(closed.trial);
      assert.deepStrictEqual([reason, detail], ["Refused", "It is so. (10)"]);
    }),
  );
});
