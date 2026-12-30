import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Option, Redacted, Ref, Struct } from "effect";
import { TestClock } from "effect/testing";

import { MailId } from "#domain/Ids";
import { type MailAccountInput, MailWay } from "#domain/MailAccounts";
import { ModuleName } from "#domain/Modules";
import { Email, HostName } from "#domain/Text";
import { Actor, inPerson } from "#server/Actor";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { Footing } from "#server/Footing";
import * as Health from "#server/Health";
import { Mailer } from "#server/mail/Mailer";
import * as MailAccounts from "#server/MailAccounts";
import * as MailDomains from "#server/MailDomains";
import * as MailSending from "#server/MailSending";
import * as Modules from "#server/Modules";
import { inquiry, operation } from "#server/Operation";
import * as SenderProofs from "#server/SenderProofs";
import * as Settings from "#server/Settings";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const billing = Email.make("billing@example.com");
const own: MailAccountInput = {
  address: Email.make("hello@example.com"),
  service: {
    _tag: "Password",
    username: "",
    imap: null,
    smtp: { hostname: HostName.make("smtp.example.com"), port: null, encryption: "starttls" },
  },
  departmentId: null,
  sends: true,
  secretEndsOn: null,
  readEvery: 2,
  dkimSelector: null,
  secret: Redacted.make("secret"),
};

const state = inquiry(MailSending.state);

/** As where nobody has named a mail server. */
const alone = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.flatMap(Mailer, (mailer) => Effect.provideService(effect, Mailer, { ...mailer, usual: null }));

const isMailDone = Effect.map(inquiry(Health.firstSteps), ({ steps }) =>
  Array.some(steps, ({ isDone, step }) => step === "mail" && isDone),
);

/** Has a service of a plugin deliver the mails, or not any more. */
const relay = (enabled: boolean) =>
  Modules.save("relay", {
    name: "postmark",
    enabled,
    settings: { from: "letters@example.com", token: Redacted.make("a1b2"), stream: "", bulkStream: "" },
  });

/** What the log says of the switch. */
const switched = Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } })).pipe(
  Effect.map(Array.map(Struct.get("activity"))),
  Effect.map(Array.filter(({ _tag }) => _tag === "MailsSwitched")),
);

const removeAll = Effect.gen(function* () {
  const accounts = yield* inquiry(MailAccounts.list);
  yield* Effect.forEach(accounts, ({ id }) => operation(MailAccounts.remove(id)));
});

/** Runs something as an administrator who has an address. */
const asGrace = Effect.map(Post.addAdmin({ email: Email.make("grace@example.com") }), ({ id }) =>
  Effect.provideService(Actor, inPerson(id)),
);

layer(Post.layer, { buildPerTest: true })("The sending of mails", (test) => {
  test.effect("takes the way of a mail account before that of the environment, and says where there is none", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* alone(state), {
        way: { _tag: "Nowhere" },
        on: true,
        sentAt: null,
        today: 0,
        failed: 0,
        returned: 0,
      });
      assert.isFalse(yield* alone(isMailDone));
      const server = MailWay.make({ _tag: "Server", address: "mail.example.com:587", from: billing });
      assert.deepStrictEqual((yield* state).way, server);
      assert.isTrue(yield* isMailDone);

      const id = yield* MailAccounts.add(own);
      const way = { _tag: "Account", id, address: own.address, service: "Password", isOpen: true } as const;
      assert.deepStrictEqual((yield* state).way, way);
      assert.isTrue(yield* alone(isMailDone));

      // As long as nobody has consented, no mail gets away, even though the environment names a server.
      const { secret, ...edit } = own;
      yield* MailAccounts.edit(id, { ...edit, secret, service: { _tag: "Google", clientId: "wsctl" } });
      assert.deepStrictEqual((yield* state).way, { ...way, service: "Google", isOpen: false });
      assert.isFalse(yield* isMailDone);
    }),
  );

  test.effect("goes through the service of a plugin before all others, and back to the account without it", () =>
    Effect.gen(function* () {
      const id = yield* MailAccounts.add(own);
      yield* relay(true);
      assert.include(yield* World.Outside.use(({ calls }) => Ref.get(calls)), "trial postmark");
      const way = MailWay.make({
        _tag: "Relay",
        name: ModuleName.make("postmark"),
        address: Email.make("letters@example.com"),
      });
      assert.deepStrictEqual((yield* state).way, way);
      assert.isTrue(yield* alone(isMailDone));
      assert.strictEqual(yield* inquiry(MailSending.sender), "letters@example.com");

      const { id: customerId } = yield* World.addCustomer();
      yield* Post.deliver({ _tag: "Customer", id: customerId }, { _tag: "Welcome" });
      const as = yield* asGrace;
      yield* as(inquiry(MailSending.test));
      const [welcome, trial] = yield* Post.letters;
      assert.isDefined(welcome);
      assert.include(trial?.text, "Postmark");
      const routes = yield* World.Outside.use((outside) => Ref.get(outside.routes));
      assert.deepStrictEqual(
        Array.map(routes, (route) => route?._tag),
        ["Relay", "Relay"],
      );
      // Whether its mails hold as genuine is tested like that of all others.
      const [domain] = yield* inquiry(MailDomains.list);
      World.isWith(domain, { domain: "example.com", address: "letters@example.com", service: null });
      yield* MailDomains.test("example.com", Email.make("friend@elsewhere.example"));
      World.isWith(Option.getOrUndefined(Array.last(yield* Post.letters))?.from, { address: "letters@example.com" });
      // It is of no mail account, so nobody looks there for what came back.
      const { read } = yield* Database;
      World.isWith(yield* read.query.emailLogs.findFirst(), { accountId: null, error: null });

      yield* relay(false);
      assert.deepStrictEqual((yield* state).way, {
        _tag: "Account",
        id,
        address: own.address,
        service: "Password",
        isOpen: true,
      });
    }),
  );

  test.effect("tells when the last mail left, and how many of the last week did not", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const welcome = (mail: MailId) => Post.deliver({ _tag: "Customer", id }, { _tag: "Welcome" }, mail);
      const sentAt = yield* DateTime.now;
      yield* welcome(Post.someMail);
      const { recipient } = yield* Post.onlyLetter;
      yield* TestClock.adjust("1 hour");
      yield* Post.answer(recipient, "Refused");
      yield* Effect.exit(welcome(MailId.make("6f0c1d2e-3b4a-7c5d-8e6f-7a8b9c0d1e30")));
      // The database has a clock of its own.
      const createdAt = yield* DateTime.now;
      yield* operation(Writer.use((writer) => writer.update(tables.emailLogs).set({ createdAt })));
      World.isWith(yield* state, { sentAt, today: 1, failed: 1 });
      yield* TestClock.adjust("8 days");
      World.isWith(yield* state, { sentAt, today: 0, failed: 0 });
    }),
  );

  test.effect("knows what a domain has in the DNS, with the key of the account that sends", () =>
    Effect.gen(function* () {
      const asked = yield* Ref.make<ReadonlyArray<readonly [string, ReadonlyArray<string>]>>([]);
      const spf = { proof: "SPF", name: "offers.example", text: "v=spf1 -all" } as const;
      const look = Effect.flatMap(Footing, (footing) =>
        Effect.provideService(inquiry(SenderProofs.of(Email.make("news@offers.example"))), Footing, {
          ...footing,
          records: (domain, keys) =>
            Effect.as(Ref.update(asked, Array.append([domain, keys] as const)), Option.some([spf])),
        }),
      );
      assert.deepStrictEqual(yield* look, [spf]);
      yield* MailAccounts.add({ ...own, dkimSelector: "mail" });
      yield* look;
      // Nobody has said with which key the service of a plugin signs.
      yield* relay(true);
      yield* look;
      assert.deepStrictEqual(yield* Ref.get(asked), [
        ["offers.example", []],
        ["offers.example", ["mail._domainkey.offers.example"]],
        ["offers.example", []],
      ]);
      // Nobody could tell.
      assert.isNull(yield* inquiry(SenderProofs.of(billing)));
    }),
  );

  test.effect("is stopped and goes on by a switch of its own, which the log names once", () =>
    Effect.gen(function* () {
      yield* operation(MailSending.switchTo(true));
      yield* operation(MailSending.switchTo(false));
      yield* operation(MailSending.switchTo(false));
      assert.isFalse((yield* state).on);
      // A form that was open before saves only what it has.
      yield* operation(Settings.save({ staffSender: "Support" }));
      assert.isFalse((yield* state).on);
      yield* operation(MailSending.switchTo(true));
      assert.isTrue((yield* state).on);
      assert.deepStrictEqual(yield* switched, [
        { _tag: "MailsSwitched", on: false },
        { _tag: "MailsSwitched", on: true },
      ]);
    }),
  );

  test.effect("is tried by a mail to whoever asks, even while it is stopped, which hears what the server says", () =>
    Effect.gen(function* () {
      const as = yield* asGrace;
      const trial = as(inquiry(MailSending.test));
      yield* operation(MailSending.switchTo(false));
      yield* trial;
      const letter = yield* Post.onlyLetter;
      assert.strictEqual(letter.to.address, "grace@example.com");
      assert.include(letter.text, "mail.example.com:587");

      yield* MailAccounts.add(own);
      yield* Post.clear;
      yield* trial;
      assert.include((yield* Post.onlyLetter).text, "hello@example.com");
      const routes = yield* World.Outside.use((outside) => Ref.get(outside.routes));
      const last = Option.getOrNull(Array.last(routes));
      assert.strictEqual(last?._tag === "Server" ? last.login.hostname : null, "smtp.example.com");

      yield* Post.answer("grace@example.com", "Refused");
      World.isWith(yield* Effect.flip(trial), { _tag: "ModuleError", reason: "Refused" });
      World.isWith(yield* Effect.flip(alone(Effect.andThen(removeAll, trial))), { reason: "Unsupported" });
    }),
  );
});
