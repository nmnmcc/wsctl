// oxlint-disable-next-line effecttsgo/node-builtin-import -- What Node.js trusts is asked and changed here.
import { getCACertificates, setDefaultCACertificates } from "node:tls";

import { NodeDns } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Array, Context, Effect, Layer, Number, Option, Redacted, Stream, String } from "effect";
import { Base64 } from "effect/encoding";
import { IpNetwork } from "effect/net";
import PostalMime from "postal-mime";

import { CalendarDate } from "#domain/CalendarDate";
import { Email } from "#domain/Text";
import * as Correspondence from "#server/mail/Correspondence";
import { type Account, type Mail, Mailbox, messageIdOf } from "#server/modules/Mailbox";
import { Reach } from "#server/security/Reach";

import * as Imap from "../support/imap.ts";
import * as Smtp from "../support/smtp.ts";
import { inFrontOf, selfSigned } from "../support/tls.ts";

/** The mailboxes, as they are reached where only the networks are open. */
const within = (...networks: ReadonlyArray<string>) =>
  Layer.build(
    Correspondence.layer.pipe(
      Layer.provide(NodeDns.layer),
      Layer.provide(Layer.succeed(Reach, Reach.within(Array.map(networks, IpNetwork.fromStringUnsafe)))),
    ),
  ).pipe(Effect.map(Context.get(Mailbox)));

const localhost = "localhost";
const address = Email.make("billing@example.com");

/** It is one, as two of the same name could not be told apart by who trusts both. */
const certificate = selfSigned("localhost");

/** An account of which both servers listen on this machine with a certificate for its name, which Node.js trusts for as long. */
const account = Effect.fnUntraced(function* (mails: Readonly<Record<string, string>>, answers: Smtp.Answers = {}) {
  yield* Effect.acquireRelease(
    Effect.sync(() => {
      const before = getCACertificates("default");
      setDefaultCACertificates([...before, certificate.cert]);
      return before;
    }),
    (before) => Effect.sync(() => setDefaultCACertificates(before)),
  );
  const smtp = yield* Smtp.serve(answers);
  const imap = yield* Imap.serve({ user: "billing", secret: "pass word", mails });
  return {
    account: {
      address,
      smtp: { hostname: localhost, port: yield* inFrontOf(smtp.port, certificate) },
      imap: { hostname: localhost, port: yield* inFrontOf(imap.port, certificate) },
      user: "billing",
      password: Redacted.make("pass word"),
    } satisfies Account,
    smtp,
    imap,
  };
});

const lines = (...some: ReadonlyArray<string>) => Array.join(some, "\r\n");

const part = (type: string, ...content: ReadonlyArray<string>) =>
  lines("--outer", `Content-Type: ${type}`, "", ...content);

/** A mail as certified mail delivers it: the original lies in it, with a file of its own. */
const certified = lines(
  "From: post@example.net",
  "X-Kind: certified",
  "Subject: =?utf-8?Q?Gr=C3=BC=C3=9Fe?=",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="outer"',
  "",
  part("text/plain", "Here is a mail."),
  part('application/xml; name="data.xml"', "<data/>"),
  part(
    'message/rfc822; name="original.eml"',
    "From: system@example.org",
    "Subject: Receipt",
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="inner"',
    "",
    "--inner",
    'Content-Type: application/xml; name="../receipt.xml"',
    "Content-Transfer-Encoding: base64",
    "",
    Base64.encode("<receipt/>"),
    "--inner--",
  ),
  "--outer--",
  "",
);

const since = CalendarDate.make("2025-03-01");
const wanted = { since, among: [{ header: "x-kind", contains: "certified" }] } as const;

const namesOf = ({ enclosed, files }: Mail): ReadonlyArray<unknown> => [
  ...Array.map(files, ({ content, name }) => [name, new TextDecoder().decode(content)]),
  ...Array.map(enclosed, namesOf),
];

const letter = {
  id: "one",
  to: Email.make("system@example.org"),
  subject: "Invoice",
  text: "One file.",
  file: { name: "invoice.xml", type: "application/xml", content: new TextEncoder().encode("<invoice/>") },
};

describe("Correspondence", () => {
  it.live("sends a letter with its file, and shows who it is only through TLS", () =>
    Effect.gen(function* () {
      const { account: own, smtp } = yield* account({});
      const mailbox = yield* within("127.0.0.0/8");
      yield* mailbox.check(own);
      yield* mailbox.send(own, letter);
      const taken = yield* smtp.taken;
      assert.lengthOf(taken, 1);
      const mail = yield* Effect.promise(() => PostalMime.parse(Option.getOrThrow(Array.head(taken))));
      assert.deepStrictEqual(
        [mail.from?.address, mail.to?.[0]?.address, mail.subject, mail.messageId, String.trim(mail.text ?? "")],
        ["billing@example.com", "system@example.org", "Invoice", messageIdOf(own, "one"), "One file."],
      );
      assert.deepStrictEqual(
        Array.map(mail.attachments, ({ content, filename, mimeType }) => [
          filename,
          mimeType,
          new TextDecoder().decode(content instanceof ArrayBuffer ? new Uint8Array(content) : new Uint8Array()),
        ]),
        [["invoice.xml", "application/xml", "<invoice/>"]],
      );
    }).pipe(Effect.scoped),
  );

  it.live("reads the last mail first, and tells the files of a mail from those of one that lies in it", () =>
    Effect.gen(function* () {
      const { account: own, imap } = yield* account({ 4: certified, 9: "X-Kind: certified\r\n\r\nHello" });
      const mailbox = yield* within("127.0.0.0/8");
      const mails = yield* Stream.runCollect(mailbox.read(own, wanted));
      assert.deepStrictEqual(Array.map(mails, namesOf), [
        [],
        [["data.xml", "<data/>"], [["../receipt.xml", "<receipt/>"]]],
      ]);
      assert.deepStrictEqual(
        Array.filter(mails[1]?.headers ?? [], ({ name }) => name === "subject" || name === "x-kind"),
        [
          { name: "x-kind", value: "certified" },
          { name: "subject", value: "Grüße" },
        ],
      );
      // The server chooses, so that not every mail has to be fetched.
      const [asked = ""] = yield* imap.searches;
      assert.include(asked, "1-Mar-2025");
      assert.include(asked, "HEADER X-KIND certified");
      assert.include(asked, "UNDELETED");
    }).pipe(Effect.scoped),
  );

  it.live("passes over a mail that is too large, and does not open mails in mails without end", () =>
    Effect.gen(function* () {
      const nested = Array.reduce(Array.range(1, 6), "Subject: inmost\r\n\r\nHello", (inner, depth) =>
        lines(
          `Subject: ${depth}`,
          "MIME-Version: 1.0",
          `Content-Type: multipart/mixed; boundary="b${depth}"`,
          "",
          `--b${depth}`,
          "Content-Type: message/rfc822",
          "",
          inner,
          `--b${depth}--`,
          "",
        ),
      );
      const { account: own } = yield* account({ 1: nested, 2: String.repeat(9 * 1024 * 1024)("x") });
      const mails = yield* Stream.runCollect((yield* within("127.0.0.0/8")).read(own, wanted));
      assert.lengthOf(mails, 1);
      const depthOf = ({ enclosed }: Mail): number => 1 + Array.reduce(Array.map(enclosed, depthOf), 0, Number.max);
      assert.strictEqual(Array.reduce(Array.map(mails, depthOf), 0, Number.max), 4);
    }).pipe(Effect.scoped),
  );

  it.live("says what a mail server refuses for good, and what may work later", () =>
    Effect.gen(function* () {
      const mailbox = yield* within("127.0.0.0/8");
      const failing = Effect.fnUntraced(function* (answers: Smtp.Answers) {
        const { account: own } = yield* account({}, answers);
        return (yield* Effect.flip(mailbox.send(own, letter))).reason;
      });
      assert.strictEqual(yield* failing({ RCPT: "550 No such mailbox" }), "Refused");
      assert.strictEqual(yield* failing({ RCPT: "451 Later" }), "Unreachable");
      const { account: own } = yield* account({});
      const stranger = { ...own, password: Redacted.make("another") };
      const { detail, reason } = yield* Effect.flip(Stream.runCollect(mailbox.read(stranger, wanted)));
      assert.strictEqual(`${reason} ${detail}`, "Refused Invalid credentials");
      assert.notInclude(detail, "another");
    }).pipe(Effect.scoped),
  );

  it.live("goes to no address of an own network that nobody has opened, by whatever name", () =>
    Effect.gen(function* () {
      const { account: own, imap, smtp } = yield* account({ 4: certified });
      const mailbox = yield* within();
      for (const hostname of [localhost, "127.0.0.1"]) {
        const there = {
          ...own,
          smtp: { hostname, port: own.smtp.port },
          imap: { hostname, port: own.imap.port },
        };
        const errors = [
          yield* Effect.flip(mailbox.check(there)),
          yield* Effect.flip(mailbox.send(there, letter)),
          yield* Effect.flip(Stream.runCollect(mailbox.read(there, wanted))),
        ];
        for (const { detail } of errors) assert.include(detail, `${hostname} could not be asked`);
      }
      assert.deepStrictEqual([yield* smtp.commands, yield* imap.searches], [[], []]);
    }).pipe(Effect.scoped),
  );

  it.live("takes no certificate that is for another name or that nobody trusts", () =>
    Effect.gen(function* () {
      const { account: own, smtp } = yield* account({});
      const other = yield* inFrontOf(smtp.port, selfSigned("localhost"));
      const mailbox = yield* within("127.0.0.0/8");
      const error = yield* Effect.flip(mailbox.send({ ...own, smtp: { hostname: localhost, port: other } }, letter));
      assert.strictEqual(error.reason, "Unreachable");
      assert.deepStrictEqual(yield* smtp.taken, []);
    }).pipe(Effect.scoped),
  );
});
