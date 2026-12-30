/** Whether the mails of a domain hold as genuine, as a mail server notes it at one that wsctl sends to itself. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, pipe, Redacted, Ref, String } from "effect";
import { TestClock } from "effect/testing";

import type { SenderProof } from "#domain/MailAccounts";
import { usualDelivery } from "#domain/Templates";
import { Email, HostName } from "#domain/Text";
import * as Collecting from "#server/Collecting";
import { Footing } from "#server/Footing";
import * as Health from "#server/Health";
import * as Inbound from "#server/Inbound";
import * as Incoming from "#server/Incoming";
import type { Letter } from "#server/mail/Mailer";
import { written } from "#server/mail/Mime";
import * as MailAccounts from "#server/MailAccounts";
import * as MailDomains from "#server/MailDomains";
import * as MailSending from "#server/MailSending";
import { inquiry, operation } from "#server/Operation";
import { examinationIn } from "#server/SenderFindings";
import * as Templates from "#server/Templates";

import { addDepartment, answerOf } from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const domain = "example.com";
const desk = Email.make("desk@host.example");
const friend = Email.make("friend@elsewhere.example");
const encoder = new TextEncoder();

/** A mailbox that wsctl reads. */
const mailbox = (address = desk) =>
  Effect.gen(function* () {
    const departmentId = yield* addDepartment("Desk");
    const id = yield* MailAccounts.add({
      address,
      service: {
        _tag: "Password",
        username: "",
        imap: { hostname: HostName.make("imap.host.example"), port: null, encryption: "implicit" },
        smtp: null,
      },
      departmentId,
      sends: false,
      secretEndsOn: null,
      readEvery: 60,
      dkimSelector: null,
      secret: Redacted.make("password"),
    });
    yield* World.work;
    return id;
  });

const signature = "v=1; a=rsa-sha256; c=relaxed/relaxed; d=Example.com; s=mail2026; h=from:to; b=ab12/+==";
const good = "mx.host.example; dkim=pass header.d=example.com; spf=pass smtp.mailfrom=example.com; dmarc=pass";

/** A letter as it has arrived: what the mailer wrote, below what the mail servers on the way have noted. */
const arrivedAs = (letter: Letter, notes: ReadonlyArray<string>) =>
  Effect.map(written(Email.make("billing@example.com"), letter), (mail) =>
    pipe(
      [
        ...Array.map(notes, (note) => `Authentication-Results: ${note}`),
        `DKIM-Signature: ${signature}`,
        new TextDecoder().decode(mail),
      ],
      Array.join("\r\n"),
    ),
  );

/** Puts the last letter into the mailbox, with what the mail server has noted of it. */
const deliver = (...notes: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const letter = yield* Effect.fromOption(Array.last(yield* Post.letters));
    const bytes = encoder.encode(yield* arrivedAs(letter, notes));
    yield* World.Outside.use((outside) =>
      Ref.update(outside.mailbox, (content) => ({ ...content, mails: [{ uid: content.mails.length + 1, bytes }] })),
    );
    return letter;
  });

const tick = Effect.andThen(Collecting.order, World.work);

/** As if the DNS had all of these, or nobody could tell. */
const having =
  (proofs: ReadonlyArray<SenderProof> | null) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(Footing, (footing) =>
      Effect.provideService(effect, Footing, {
        ...footing,
        records: (name) =>
          Effect.succeed(
            Option.map(Option.fromNullishOr(proofs), (all) =>
              Array.map(all, (proof) => ({ proof, name, text: "v=1" })),
            ),
          ),
      }),
    );

/** Enters the headers of a mail that somebody else got. */
const enter = (source: string) => answerOf(operation(Inbound.examine(source)));

const examined = (headers: Readonly<Record<string, ReadonlyArray<string>>>) =>
  examinationIn(domain, (name) => headers[name] ?? []);
const nothing = { server: null, SPF: null, DKIM: null, DMARC: null, signatures: [] };

/** What is found in notes that stand above each other. */
const noted = (...notes: ReadonlyArray<string>) => examined({ "authentication-results": notes });

const only = Effect.gen(function* () {
  const [one, ...others] = yield* inquiry(MailDomains.list);
  assert.isEmpty(others);
  assert.isDefined(one);
  return one;
});
const trial = Effect.flatMap(only, (one) => Effect.fromNullishOr(one.trial));
const found = Effect.flatMap(trial, (last) => Effect.fromNullishOr(last.found));
const state = Effect.map(trial, (last) => last.state);

const about = ["SenderUnproven", "SenderDoubted", "TrialLost"];
const isAbout = ({ _tag }: { readonly _tag: string }) => Array.contains(about, _tag);
const findings = Effect.map(inquiry(Health.state), (known) => Array.filter(known.findings, isAbout));
const fine = Effect.map(inquiry(Health.state), (known) =>
  Array.filter(known.fine, (one) => Array.contains(about, one)),
);

layer(Post.layer, { buildPerTest: true })("The domains from which mails come", (test) => {
  test.effect("are tested by a mail to a mailbox that wsctl reads, and no ticket comes of it", () =>
    Effect.gen(function* () {
      yield* mailbox();
      World.isWith(yield* only, { domain, address: "billing@example.com", trial: null, mailbox: desk });
      assert.isEmpty(yield* fine, "nobody has looked");

      yield* MailDomains.test(domain, desk);
      const letter = yield* deliver(good);
      assert.strictEqual(letter.from.address, "billing@example.com");
      World.isWith(yield* trial, { recipient: desk, isRead: true, state: "waiting", found: null });
      yield* tick;
      assert.strictEqual(yield* state, "waiting");
      // The mailbox is read once an hour, but whoever tests does not wait for that.
      yield* TestClock.adjust("30 seconds");
      yield* tick;
      assert.strictEqual(yield* state, "arrived");
      World.isWith(yield* found, {
        server: "mx.host.example",
        SPF: true,
        DKIM: true,
        DMARC: true,
        signatures: [{ domain, selector: "mail2026" }],
      });
      assert.sameMembers(yield* fine, ["SenderDoubted", "TrialLost"]);
      const { entries } = yield* inquiry(Incoming.list({}));
      assert.deepStrictEqual(
        Array.map(entries, ({ outcome, reason }) => [outcome, reason]),
        [["ignored", "own"]],
      );
      const { mails } = yield* World.Outside.use((outside) => Ref.get(outside.mailbox));
      assert.isEmpty(mails);
    }),
  );

  test.effect("are not judged by a mail that answers the test mail, such as the notice that nobody took it", () =>
    Effect.gen(function* () {
      yield* mailbox();
      yield* MailDomains.test(domain, desk);
      const letter = yield* Effect.fromOption(Array.last(yield* Post.letters));
      // The mail server that sends the notice has found its own sender to be genuine.
      const notice = Array.join(
        [
          `Authentication-Results: ${good}`,
          "From: mailer-daemon@host.example",
          `To: ${letter.from.address}`,
          "Subject: Undeliverable",
          "Message-ID: <notice@host.example>",
          `In-Reply-To: <${letter.id}@example.com>`,
          `References: <${letter.id}@example.com>`,
          "Auto-Submitted: auto-replied",
        ],
        "\r\n",
      );
      const bytes = encoder.encode(`${notice}\r\n\r\nNobody took it.`);
      yield* World.Outside.use((outside) =>
        Ref.update(outside.mailbox, (content) => ({ ...content, mails: [{ uid: content.mails.length + 1, bytes }] })),
      );
      yield* TestClock.adjust("30 seconds");
      yield* tick;
      World.isWith(yield* trial, { state: "waiting", found: null });
    }),
  );

  test.effect("are doubtful in the health for what did not hold, unless the DNS lacks it anyway", () =>
    Effect.gen(function* () {
      yield* mailbox();
      yield* MailDomains.test(domain, desk);
      yield* deliver("mx.host.example; dkim=none; spf=softfail; dmarc=fail (p=none)");
      yield* TestClock.adjust("30 seconds");
      yield* tick;
      World.isWith(yield* found, { SPF: false, DKIM: false, DMARC: false });
      assert.deepStrictEqual(yield* findings.pipe(having(null)), [
        { _tag: "SenderDoubted", domain, broken: ["SPF", "DKIM", "DMARC"] },
      ]);

      // The key is looked for where the mail says that it is, although nobody has entered its name.
      const asked = yield* Ref.make<ReadonlyArray<string>>([]);
      const records = (_: string, keys: ReadonlyArray<string>) =>
        Effect.as(
          Ref.set(asked, keys),
          Option.some([
            { proof: "SPF", name: domain, text: null } as const,
            { proof: "DKIM", name: "mail2026._domainkey.example.com", text: "p=1" } as const,
          ]),
        );
      const looked = Effect.flatMap(Footing, (footing) =>
        Effect.provideService(findings, Footing, { ...footing, records }),
      );
      assert.deepStrictEqual(yield* looked, [
        { _tag: "SenderUnproven", domain, lacks: ["SPF"] },
        { _tag: "SenderDoubted", domain, broken: ["DKIM", "DMARC"] },
      ]);
      assert.deepStrictEqual(yield* Ref.get(asked), ["mail2026._domainkey.example.com"]);

      // What was found stays until another one has arrived.
      yield* MailDomains.test(domain, desk);
      assert.strictEqual(yield* state, "waiting");
      World.isWith(yield* found, { SPF: false });
      yield* deliver(good);
      yield* TestClock.adjust("30 seconds");
      yield* tick;
      assert.isEmpty(yield* findings.pipe(having(["SPF", "DKIM", "DMARC"])));
    }),
  );

  test.effect("are in the health if a test mail does not arrive where wsctl reads", () =>
    Effect.gen(function* () {
      yield* mailbox();
      yield* MailDomains.test(domain, desk);
      const { sentAt } = yield* trial;
      yield* TestClock.adjust("2 hours");
      assert.isEmpty(yield* findings);
      yield* TestClock.adjust("1 second");
      assert.strictEqual(yield* state, "late");
      assert.deepStrictEqual(yield* findings, [{ _tag: "TrialLost", domain, recipient: desk, sentAt }]);
      // It can still arrive.
      yield* deliver(good);
      yield* tick;
      assert.strictEqual(yield* state, "arrived");
    }),
  );

  test.effect("are known by the headers of a mail that somebody else got, and by no other mail", () =>
    Effect.gen(function* () {
      assert.isNull((yield* only).mailbox);
      yield* MailDomains.test(domain, friend);
      const letter = yield* Post.letterTo(friend);
      World.isWith(yield* trial, { isRead: false, state: "waiting" });
      yield* TestClock.adjust("3 days");
      assert.strictEqual(yield* state, "waiting", "wsctl cannot know whether it has arrived");

      assert.strictEqual(yield* enter("Hello"), "trial_unknown");
      const other = "01944d5e-0000-7000-8000-000000000000";
      const mail = yield* arrivedAs(letter, [good]);
      assert.strictEqual(yield* enter(String.replaceAll(letter.id, other)(mail)), "trial_unknown");
      // Some services give a mail another ID.
      const renamed = String.replace(/^Message-ID: .*$/imu, "Message-ID: <0100018f-ses@example.com>")(mail);
      assert.notStrictEqual(renamed, mail);
      assert.strictEqual(yield* enter(renamed), "done");
      assert.strictEqual(yield* state, "arrived");
      World.isWith(yield* found, { SPF: true, DMARC: true });

      // An older one says nothing of how it is now.
      yield* MailDomains.test(domain, friend);
      assert.strictEqual(yield* enter(mail), "trial_unknown");
    }),
  );

  test.effect("are tested once a week by themselves if wsctl reads a mailbox, and not while mails are held back", () =>
    Effect.gen(function* () {
      const count = inquiry(MailDomains.testable);
      assert.strictEqual(yield* count, 0, "there is no mailbox");
      yield* mailbox(Email.make("office@example.com"));
      const senderAddress = Email.make("news@offers.example");
      yield* operation(Templates.deliver("Welcome", { ...usualDelivery, senderAddress, files: [] }, []));
      yield* operation(MailSending.switchTo(false));
      assert.strictEqual(yield* count, 0);
      yield* operation(MailSending.switchTo(true));
      assert.strictEqual(yield* MailDomains.testAll, 2);
      assert.deepStrictEqual(
        Array.map(yield* Post.letters, ({ from }) => from.address),
        [Email.make("billing@example.com"), Email.make("news@offers.example")],
      );
      assert.strictEqual(yield* count, 0);
      yield* TestClock.adjust("8 days");
      assert.strictEqual(yield* count, 2);

      // From where no mails come any more, nothing is told.
      yield* operation(Templates.deliver("Welcome", { ...usualDelivery, files: [] }, []));
      yield* MailDomains.testAll;
      assert.strictEqual((yield* only).domain, domain);
    }),
  );

  test.effect("hear what the mail server says if it does not take a test mail", () =>
    Effect.gen(function* () {
      yield* Post.answer(friend, "Refused");
      World.isWith(yield* Effect.flip(MailDomains.test(domain, friend)), { _tag: "ModuleError", reason: "Refused" });
      assert.isNull((yield* only).trial);
      World.isWith(yield* Effect.flip(MailDomains.test("elsewhere.example", friend)), { _tag: "NotFound" });

      // The one before still counts.
      yield* MailDomains.test(domain, desk);
      const before = yield* trial;
      yield* TestClock.adjust("1 minute");
      yield* Effect.flip(MailDomains.test(domain, friend));
      assert.deepStrictEqual(yield* trial, before);
    }),
  );

  test("are judged by each note of the server that has looked last", () => {
    assert.deepStrictEqual(examined({}), nothing);
    // Each program of a mail server can write a note of its own.
    assert.deepStrictEqual(
      examined({
        "authentication-results": [
          "mx.host.example; dmarc=pass (p=none dis=none) header.from=example.com",
          'mx.host.example 1; dkim=fail reason="bad" header.d=other.example; dkim=pass header.d=example.com',
        ],
        "dkim-signature": ["d=example.com; s=one; b=1", "d=example.com; s=one; b=2", "b=3; d=evil example; s=two"],
      }),
      { server: "mx.host.example", SPF: null, DKIM: true, DMARC: true, signatures: [{ domain, selector: "one" }] },
    );
    assert.deepStrictEqual(noted("mx.host.example; none"), nothing);
    // Some servers do not say who they are.
    assert.deepStrictEqual(noted("spf=pass smtp.mailfrom=example.com; dkim=none"), {
      ...nothing,
      SPF: true,
      DKIM: false,
    });
  });

  test("are not judged by what two servers have found, one of which had the mail on its way", () => {
    const relay = "relay.example; dkim=fail header.d=example.com; spf=pass smtp.mailfrom=example.com";
    const last = "mx.host.example; dkim=pass header.d=example.com";
    assert.deepStrictEqual(noted(last, relay), { ...nothing, server: "mx.host.example", DKIM: true });
    const spf = "pass (example.com: ours) envelope-from=a@example.com;";
    assert.deepStrictEqual(
      examined({ "authentication-results": [last], "received-spf": [`${spf} receiver=relay.example`] }),
      { ...nothing, server: "mx.host.example", DKIM: true },
    );
    assert.deepStrictEqual(
      examined({ "authentication-results": [last], "received-spf": [`${spf} receiver=mx.host.example`, "fail"] }),
      { ...nothing, server: "mx.host.example", DKIM: true, SPF: true },
    );
    assert.deepStrictEqual(examined({ "received-spf": [spf] }), { ...nothing, SPF: true });
    assert.deepStrictEqual(examined({ "received-spf": ["neutral"] }), { ...nothing, SPF: false });
  });

  test("are not proven by what holds for the domain of somebody else, such as the service that sends", () => {
    const server = "mx.host.example";
    assert.deepStrictEqual(
      noted(`${server}; dkim=pass header.d=sender.example; spf=pass smtp.mailfrom=bounce@sender.example; dmarc=fail`),
      { ...nothing, server, DKIM: false, DMARC: false },
    );
    assert.deepStrictEqual(noted(`${server}; dkim=pass header.i=@notexample.com; spf=pass`), {
      ...nothing,
      server,
      DKIM: false,
    });
    assert.deepStrictEqual(
      noted(`${server}; dkim=pass header.i="@mail.example.com"; spf=fail smtp.mailfrom=bounce.example.com`),
      { ...nothing, server, DKIM: true, SPF: false },
    );
    // Another signature says nothing of the one that nobody could look at.
    assert.deepStrictEqual(noted(`${server}; dkim=temperror header.d=example.com; dkim=pass header.d=sender.example`), {
      ...nothing,
      server,
    });
  });

  test("are not judged by a note that can be read in two ways", () => {
    const doubtful = 'mx.host.example; dkim=none (domain of "a);dkim=pass header.d=example.com("@evil.example)';
    assert.deepStrictEqual(noted(doubtful), nothing);
    const twice = "mx.host.example; dmarc=fail; dmarc=pass header.from=example.com";
    assert.deepStrictEqual(noted(twice), nothing);
  });
});
