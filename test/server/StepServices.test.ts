/** Second steps at the two services that the world plays: one looks at the codes of keys, the other has pages of its own. */
import { assert, layer } from "@effect/vitest";
import { Array, Duration, Effect, Redacted, Ref, Schema } from "effect";
import { TestClock } from "effect/testing";

import type { Confirmation, SecondStep } from "#domain/Credentials";
import { Refused } from "#domain/Errors";
import { ModuleName } from "#domain/Modules";
import type { Person } from "#domain/Person";
import { Email } from "#domain/Text";
import type { SignInChange } from "#domain/Vocabulary";
import { Actor } from "#server/Actor";
import * as Entrance from "#server/Entrance";
import * as Logs from "#server/Logs";
import * as Modules from "#server/Modules";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, known, operation } from "#server/Operation";
import * as SecondSteps from "#server/SecondSteps";
import * as Sessions from "#server/Sessions";
import * as StepVisits from "#server/StepVisits";
import { Tallies } from "#server/Tallies";

import * as World from "../support/world.ts";

const ada = Email.make("ada@example.com");
const root = Email.make("root@example.com");
const password = Redacted.make("correct horse battery");
const yubikey = ModuleName.make("yubikey");
const duo = ModuleName.make("duo");
const home = "/admin";

const fromHere = Effect.provideService(Actor, { _tag: "Guest", ip: "198.51.100.7" } as const);

const register = (email = ada) => Effect.map(World.signUp({ email, password }).pipe(fromHere), ({ person }) => person);
const install = World.installed({ name: "Root", email: root, password });

/** Puts a service into use, or takes it out of it. */
const use = (name: ModuleName, enabled = true) => {
  const account =
    name === yubikey
      ? { clientId: "1", secret: "c2VjcmV0" }
      : { clientId: "D", secret: "s3cret", host: "api-1b9bb8a4.duosecurity.com" };
  return operation(Modules.save("secondStep", { name, enabled, settings: { audience: "everyone", ...account } }));
};

/** Why something was refused, or else what came of it. */
const outcome = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.match(effect, {
    onFailure: (error): string => (Schema.is(Refused)(error) ? error.rule : error._tag),
    onSuccess: () => "done",
  });

const add = (person: Person, code: string, name = "Key") =>
  SecondSteps.addByCode(person, { service: yubikey, name, code: Redacted.make(code) });

const signIn = (email = ada) => Entrance.signIn("customer", { email, password }).pipe(fromHere);
const show = (token: Redacted.Redacted, shown: SecondStep) =>
  Entrance.showSecondStep("customer", token, shown).pipe(fromHere);
const at = (service: ModuleName, code: string): SecondStep => ({ atService: { service, code: Redacted.make(code) } });

/** Signs in with the password and a code of a key. */
const entering = (code: string, email = ada) =>
  outcome(Effect.flatMap(signIn(email), ({ token }) => show(token, at(yubikey, code))));

const view = (person: Person) => inquiry(SecondSteps.view(person));
const stepsOf = (person: Person) =>
  Effect.map(view(person), ({ secondSteps }) => Array.map(secondSteps, ({ name }) => name));

/** What someone was told of, in order. */
const told = Effect.gen(function* () {
  yield* World.work;
  const { mails } = yield* World.Outside;
  return Array.flatMap(yield* Ref.get(mails), (message): ReadonlyArray<SignInChange> =>
    message._tag === "SignInChanged" ? [message.change] : [],
  );
});

const failing = (error: ModuleError | undefined) =>
  Effect.flatMap(World.Outside, ({ trouble }) => Ref.set(trouble, error));
const broken = new ModuleError({ reason: "Unreachable", detail: "It sleeps." });

/** What a browser has that begins to sign in on the side of the staff. */
const staffAt = Entrance.signIn("staff", { email: root, password }).pipe(fromHere);

interface Left {
  readonly note: string;
  readonly url: string;
}

const stateOf = ({ url }: Left) => new URL(url).searchParams.get("state") ?? "";
const none = Redacted.make("");

/** Comes back from the pages, with what the service has written into the address, and who is signed in in the browser. */
const back = (
  left: Left,
  {
    answer = {},
    begun = none,
    here = null,
  }: {
    readonly answer?: Readonly<Record<string, string>>;
    readonly begun?: Redacted.Redacted;
    readonly here?: { readonly person: Person; readonly token: Redacted.Redacted } | null;
  } = {},
) =>
  StepVisits.arrive("staff", { state: stateOf(left), code: "good", ...answer }, { note: left.note, begun, here }).pipe(
    fromHere,
  );

/** Sets up what is on pages of its own for the administrator. Answers them with the session in which they did it. */
const withApproval = Effect.gen(function* () {
  const person = yield* install;
  yield* use(duo);
  const { token } = yield* staffAt;
  const here = { person, token };
  const left = yield* StepVisits.setOutToAdd(person, duo, "/admin/profile/security").pipe(fromHere);
  const { answer } = yield* back(left, { here });
  return { answer, here, left, person };
});

layer(World.layer, { buildPerTest: true })("Second steps at services that look at codes", (test) => {
  test.effect("are offered once the operator uses the service, and to those for whom it is", () =>
    Effect.gen(function* () {
      const admin = yield* install;
      const person = yield* register();
      assert.deepStrictEqual((yield* view(person)).stepServices, []);
      assert.strictEqual(yield* outcome(add(person, "first good")), "NotFound");
      yield* use(yubikey);
      yield* use(duo);
      assert.deepStrictEqual((yield* view(person)).stepServices, [{ service: yubikey, shape: "code" }]);
      assert.deepStrictEqual((yield* view(admin)).stepServices, [
        { service: yubikey, shape: "code" },
        { service: duo, shape: "visit" },
      ]);
      const elsewhere = StepVisits.setOutToAdd(person, duo, "/account/security").pipe(fromHere);
      assert.strictEqual(yield* outcome(elsewhere), "NotFound");
      // Each is asked in its own way alone.
      assert.strictEqual(yield* outcome(StepVisits.setOutToAdd(admin, yubikey, home).pipe(fromHere)), "NotFound");
    }),
  );

  test.effect("ask for a code of one of the keys that somebody has set up", () =>
    Effect.gen(function* () {
      yield* use(yubikey);
      const person = yield* register();
      assert.strictEqual(yield* outcome(add(person, "nothing")), "totp_wrong");
      const codes = yield* add(person, "first good", "At home");
      assert.strictEqual(codes.length, 10);
      assert.deepStrictEqual(yield* add(person, "second good", "In the bag"), []);
      const { answer } = yield* signIn();
      World.isWith(answer, {
        _tag: "SecondStep",
        hasAuthenticator: false,
        hasPasskeys: false,
        services: [{ service: yubikey, shape: "code" }],
      });
      assert.strictEqual(yield* entering("second good"), "done");
      assert.strictEqual(yield* entering("third good"), "totp_wrong");
      assert.strictEqual(yield* entering("first bad"), "totp_wrong");
      const [first, second] = (yield* view(person)).secondSteps;
      assert.isNull(first?.lastUsedAt);
      assert.isNotNull(second?.lastUsedAt);
      assert.deepStrictEqual(yield* told, ["second_step_added", "second_step_added"]);
    }),
  );

  test.effect("know the same key only once, by what it was called last", () =>
    Effect.gen(function* () {
      yield* use(yubikey);
      const person = yield* register();
      yield* add(person, "first good", "At home");
      yield* add(person, "first good", "In the bag");
      assert.deepStrictEqual(yield* stepsOf(person), ["In the bag"]);
    }),
  );

  test.effect("do not let in with the key of somebody else, or with a service that nobody has set up", () =>
    Effect.gen(function* () {
      yield* use(yubikey);
      yield* add(yield* register(), "first good");
      const grace = Email.make("grace@example.com");
      yield* add(yield* register(grace), "second good");
      assert.strictEqual(yield* entering("first good", grace), "totp_wrong");
      const { calls } = yield* World.Outside;
      const before = yield* Ref.get(calls);
      const { token } = yield* signIn();
      assert.strictEqual(yield* outcome(show(token, at(duo, "good"))), "totp_wrong");
      // The service is not even asked.
      assert.deepStrictEqual(yield* Ref.get(calls), before);
    }),
  );

  test.effect("close after too many wrong codes, but not because the service does not answer", () =>
    Effect.gen(function* () {
      yield* use(yubikey);
      const [recovery = none] = yield* add(yield* register(), "first good");
      const { token } = yield* signIn();
      yield* failing(broken);
      const silent = yield* Effect.replicateEffect(outcome(show(token, at(yubikey, "first good"))), 12);
      assert.deepStrictEqual(Array.dedupe(silent), ["elsewhere_failed"]);
      yield* Tallies.use(({ write }) => write);
      const { entries } = yield* inquiry(Logs.calls({ only: "failed" }));
      World.isWith(entries[0], { module: "yubikey", action: "Code" });
      // Whoever has written down their recovery codes needs no service.
      assert.strictEqual(yield* outcome(show(token, { code: recovery })), "done");
      yield* failing(undefined);
      const { token: next } = yield* signIn();
      const wrong = yield* Effect.replicateEffect(outcome(show(next, at(yubikey, "first bad"))), 10);
      assert.deepStrictEqual(Array.dedupe(wrong), ["totp_wrong"]);
      assert.strictEqual(yield* outcome(show(next, at(yubikey, "first good"))), "TooMany");
    }),
  );

  test.effect("go on when the service is switched off, while nobody sets up anything new there", () =>
    Effect.gen(function* () {
      yield* use(yubikey);
      const person = yield* register();
      yield* add(person, "first good");
      yield* use(yubikey, false);
      assert.strictEqual(yield* entering("first good"), "done");
      assert.strictEqual(yield* outcome(add(person, "second good")), "NotFound");
      assert.deepStrictEqual((yield* view(person)).stepServices, []);
    }),
  );

  test.effect("count as a second step where the operator demands one, and are taken away like all others", () =>
    Effect.gen(function* () {
      yield* use(yubikey);
      const person = yield* register();
      yield* add(person, "first good");
      World.isWith((yield* inquiry(SecondSteps.shares)).customers, { some: 1, all: 1 });
      const [step] = (yield* view(person)).secondSteps;
      const { id } = yield* known(Effect.succeed(step));
      yield* World.setRules({ customerSecondStep: true });
      assert.strictEqual(yield* outcome(operation(SecondSteps.removeAtService(person, id))), "second_step_demanded");
      yield* World.setRules({ customerSecondStep: false });
      const other = yield* register(Email.make("grace@example.com"));
      assert.strictEqual(yield* outcome(operation(SecondSteps.removeAtService(other, id))), "NotFound");
      yield* operation(SecondSteps.removeAtService(person, id));
      assert.strictEqual((yield* signIn()).answer._tag, "Entered");
      // Without a second step there is nothing to recover.
      assert.strictEqual((yield* view(person)).codesLeft, 0);
      yield* add(person, "first good");
      assert.isTrue(yield* operation(SecondSteps.removeAll(person)));
      assert.deepStrictEqual(yield* stepsOf(person), []);
    }),
  );

  test.effect("show again that somebody is there", () =>
    Effect.gen(function* () {
      yield* use(yubikey);
      yield* add(yield* register(), "first good");
      const token = yield* Effect.flatMap(signIn(), ({ token: begun }) => show(begun, at(yubikey, "first good")));
      const confirm = (shows: Confirmation) => Entrance.confirm(token, shows).pipe(fromHere);
      yield* TestClock.adjust(Duration.minutes(20));
      assert.deepStrictEqual(yield* confirm({}), {
        _tag: "SecondStep",
        hasAuthenticator: false,
        passkey: null,
        services: [{ service: yubikey, shape: "code" }],
      });
      const showing = (code: string) => confirm({ atService: { service: yubikey, code: Redacted.make(code) } });
      assert.strictEqual(yield* outcome(showing("second good")), "totp_wrong");
      assert.deepStrictEqual(yield* showing("first good"), { _tag: "Confirmed" });
    }),
  );
});

layer(World.layer, { buildPerTest: true })("Second steps on the pages of a service", (test) => {
  test.effect("are set up by going there, and shown by going there again", () =>
    Effect.gen(function* () {
      const { answer, person } = yield* withApproval;
      assert.strictEqual(answer._tag, "Added");
      assert.strictEqual(answer._tag === "Added" ? answer.codes.length : 0, 10);
      const { secondSteps, stepServices } = yield* view(person);
      World.isWith(secondSteps[0], { service: duo, shape: "visit", name: "Duo" });
      // Somebody is there only once.
      assert.deepStrictEqual(stepServices, []);

      const { answer: asked, token: begun } = yield* staffAt;
      World.isWith(asked, { _tag: "SecondStep", services: [{ service: duo, shape: "visit" }] });
      const left = yield* StepVisits.setOut("staff", begun, duo, home).pipe(fromHere);
      const entered = yield* back(left, { begun });
      assert.deepStrictEqual(entered.answer, { _tag: "Entered", next: home });
      assert.isNotNull(entered.session);
      assert.deepStrictEqual(yield* told, ["second_step_added"]);
    }),
  );

  test.effect("let nobody in whom the service has not made sure of", () =>
    Effect.gen(function* () {
      yield* withApproval;
      const { token: begun } = yield* staffAt;
      const left = yield* StepVisits.setOut("staff", begun, duo, home).pipe(fromHere);
      assert.strictEqual(yield* outcome(back(left, { begun, answer: { code: "bad" } })), "elsewhere_failed");
      assert.strictEqual(
        yield* outcome(back(left, { begun, answer: { state: "of somebody else" } })),
        "sign_in_expired",
      );
      yield* failing(broken);
      assert.strictEqual(yield* outcome(back(left, { begun })), "elsewhere_failed");
      yield* failing(undefined);
      // Whoever has no password of theirs comes nowhere with it, and nobody uses it later or again.
      assert.strictEqual(yield* outcome(back(left)), "sign_in_expired");
      assert.strictEqual(yield* outcome(back({ ...left, note: "made up" }, { begun })), "sign_in_expired");
      assert.strictEqual(yield* outcome(back(left, { begun })), "done");
      const { token: next } = yield* staffAt;
      assert.strictEqual(yield* outcome(back(left, { begun: next })), "sign_in_expired");
      const late = yield* StepVisits.setOut("staff", next, duo, home).pipe(fromHere);
      yield* TestClock.adjust(Duration.minutes(16));
      assert.strictEqual(yield* outcome(back(late, { begun: (yield* staffAt).token })), "sign_in_expired");
    }),
  );

  test.effect("are only good for what somebody has gone there for", () =>
    Effect.gen(function* () {
      const { here, left: added } = yield* withApproval;
      // What has set it up lets nobody in, and sets up nothing for somebody else or a second time.
      const { token: begun } = yield* staffAt;
      assert.strictEqual(yield* outcome(back(added, { begun })), "sign_in_expired");
      assert.strictEqual(yield* outcome(back(added, { here })), "sign_in_expired");
      const other = yield* register();
      assert.strictEqual(yield* outcome(back(added, { here: { ...here, person: other } })), "sign_in_expired");
    }),
  );

  test.effect("show again that somebody is there", () =>
    Effect.gen(function* () {
      const { here } = yield* withApproval;
      yield* TestClock.adjust(Duration.minutes(20));
      assert.isFalse(yield* inquiry(Sessions.isConfirmed(here.token)));
      const left = yield* StepVisits.setOutToConfirm(here.person, duo, home).pipe(fromHere);
      const { answer, session } = yield* back(left, { here });
      assert.deepStrictEqual(answer, { _tag: "Confirmed" });
      assert.isNull(session);
      assert.isTrue(yield* inquiry(Sessions.isConfirmed(here.token)));
      assert.strictEqual(yield* outcome(back(left, { here })), "sign_in_expired");
    }),
  );
});
