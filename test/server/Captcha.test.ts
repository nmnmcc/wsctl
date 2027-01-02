import { assert, layer } from "@effect/vitest";
import { Duration, Effect, Ref } from "effect";
import { Digest } from "effect/crypto";
import { TestClock } from "effect/testing";

import { work } from "#components/Proving";
import type { ActorKind } from "#domain/Actor";
import { type CaptchaInput, proofOf, type Puzzle } from "#domain/Captcha";
import type { Unproven } from "#domain/Errors";
import { AdminId, ApiKeyId, UserId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import * as Captcha from "#server/Captcha";
import * as Connections from "#server/Connections";
import * as Logs from "#server/Logs";
import * as Modules from "#server/Modules";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, operation } from "#server/Operation";
import { Tallies } from "#server/Tallies";

import * as World from "../support/world.ts";

const stranger: ActorKind = { _tag: "Guest", ip: "198.51.100.7" };
const customer: ActorKind = {
  _tag: "User",
  id: UserId.make("01948a3e-0000-7000-8000-000000000000"),
  contactId: null,
  program: null,
  ip: "",
};

/** A program with a key that the customer has made. */
const program: ActorKind = {
  ...customer,
  program: { keyId: ApiKeyId.make("01948a3e-0000-7000-8000-000000000001"), name: "Shop" },
};

/** A program with a key of somebody among the staff. */
const staffProgram: ActorKind = {
  _tag: "Admin",
  id: AdminId.make("01948a3e-0000-7000-8000-000000000002"),
  ip: "",
  program: { keyId: ApiKeyId.make("01948a3e-0000-7000-8000-000000000003"), name: "Desk", permissions: ["all"] },
  looksAsId: null,
  errand: null,
};

/** What came of showing something: whether it was let through, or else what is to be solved. */
const outcome = <R>(effect: Effect.Effect<void, Unproven, R>) =>
  Effect.match(effect, {
    onFailure: ({ puzzle }): Puzzle | "through" => puzzle,
    onSuccess: (): Puzzle | "through" => "through",
  });

const kindOf = (puzzle: Puzzle | "through") => (puzzle === "through" ? puzzle : puzzle._tag);

/** What comes of showing something where strangers sign in. */
const shown = (token: string) => outcome(Captcha.check(["signIn"], stranger, token));

/** Asks for the widget of a service, and gives what is sent back with a token. */
const answering = Effect.fnUntraced(function* (token: string) {
  const asked = yield* outcome(Captcha.check(["signIn"], stranger, undefined));
  if (asked === "through" || asked._tag !== "Widget") return yield* Effect.die("No widget");
  return proofOf(asked.challenge, token);
});

/** Asks, and solves the puzzle that comes back. */
const solved = Effect.fnUntraced(function* () {
  const asked = yield* outcome(Captcha.check(["signIn"], stranger, undefined));
  if (asked === "through" || asked._tag !== "Work") return yield* Effect.die("Nothing to solve");
  return yield* work(yield* Digest.Digest)(asked);
});

const choose = (input: Partial<CaptchaInput>) =>
  operation(Captcha.save({ places: ["signIn"], who: "visitors", ...input }));

/** Puts a service into use, or takes it out of it. */
const use = (name: string, enabled = true) =>
  Modules.save("captcha", { name, enabled, settings: { siteKey: "site", secret: "s3cret" } });

layer(World.layer, { buildPerTest: true })("Showing that a person is there", (test) => {
  test.effect("takes the puzzle of wsctl once, and only in time", () =>
    Effect.gen(function* () {
      const asked = yield* outcome(Captcha.check(["signIn"], stranger, undefined));
      assert.isTrue(asked !== "through" && asked._tag === "Work" && asked.bits === 16);
      const solution = yield* solved();
      assert.strictEqual(yield* outcome(Captcha.check(["signIn"], stranger, solution)), "through");
      assert.notStrictEqual(yield* outcome(Captcha.check(["signIn"], stranger, solution)), "through");

      const late = yield* solved();
      yield* TestClock.adjust(Duration.minutes(11));
      assert.notStrictEqual(yield* outcome(Captcha.check(["signIn"], stranger, late)), "through");
      const made = yield* Effect.forEach(["", "nothing", "a.b.c", `${late}0`, "x.1"], shown);
      assert.isFalse(made.includes("through"));
    }),
  );

  test.effect("asks only where the operator wants it, and whom", () =>
    Effect.gen(function* () {
      // From the start: strangers, where programs do the most harm.
      World.isWith(yield* inquiry(Captcha.view), { service: null, who: "visitors" });
      assert.strictEqual(yield* outcome(Captcha.check(["domainSearch"], stranger, undefined)), "through");
      assert.strictEqual(yield* outcome(Captcha.check(["signIn"], customer, undefined)), "through");
      assert.notStrictEqual(yield* outcome(Captcha.check(["registration"], stranger, undefined)), "through");

      yield* choose({ places: ["domainSearch"], who: "everybody" });
      assert.notStrictEqual(yield* outcome(Captcha.check(["domainSearch"], customer, undefined)), "through");
      assert.strictEqual(yield* outcome(Captcha.check(["signIn"], stranger, undefined)), "through");

      yield* choose({ places: [], who: "everybody" });
      assert.strictEqual(yield* outcome(Captcha.check(["domainSearch"], stranger, undefined)), "through");
    }),
  );

  test.effect("asks a program with the key of an account where whoever comes is nobody yet", () =>
    Effect.gen(function* () {
      yield* choose({ places: ["signIn", "registration", "contact", "checkout", "ticket", "domainSearch"] });
      // An account has no need to sign in, to make another one or to write as a stranger. With its key one account
      // would free a bot of the puzzle there.
      for (const places of [["signIn"], ["registration"], ["contact"], ["registration", "checkout"]] as const) {
        assert.notStrictEqual(yield* outcome(Captcha.check(places, program, undefined)), "through");
        assert.strictEqual(yield* outcome(Captcha.check(places, staffProgram, undefined)), "through");
      }
      // What it does for its account, it does as before, for everybody as well.
      yield* operation(Captcha.save({ places: ["signIn", "checkout", "ticket", "domainSearch"], who: "everybody" }));
      for (const place of ["checkout", "ticket", "domainSearch"] as const) {
        assert.strictEqual(yield* outcome(Captcha.check([place], program, undefined)), "through");
      }
      assert.notStrictEqual(yield* outcome(Captcha.check(["signIn"], program, undefined)), "through");
      assert.strictEqual(yield* outcome(Captcha.check(["signIn"], staffProgram, undefined)), "through");
    }),
  );

  test.effect("has the service in use say whether a token is good, and keeps what it gives a browser to draw", () =>
    Effect.gen(function* () {
      yield* choose({});
      yield* use("hcaptcha");
      World.isWith(yield* inquiry(Captcha.view), { service: "hcaptcha" });
      const first = yield* shown("");
      assert.deepStrictEqual(first !== "through" && first._tag === "Widget" ? first.widget : null, {
        script: "https://js.hcaptcha.com/1/api.js?render=explicit",
        name: "hcaptcha",
        options: { size: "invisible" },
        opens: "itself",
        siteKey: "site",
      });
      const good = yield* answering("good");
      assert.strictEqual(yield* shown(good), "through");
      assert.strictEqual(kindOf(yield* shown(good)), "Widget", "each is good once");
      assert.strictEqual(kindOf(yield* shown(yield* answering("bad"))), "Widget");
      const early = yield* answering("good");
      const { calls } = yield* World.Outside;
      assert.include(yield* Ref.get(calls), "verify hcaptcha good 198.51.100.7");

      // What one service has asked, another does not answer.
      yield* use("hcaptcha", false);
      yield* use("turnstile");
      yield* Ref.set(calls, []);
      assert.strictEqual(kindOf(yield* shown(early)), "Widget");
      assert.deepStrictEqual(yield* Ref.get(calls), []);
      assert.strictEqual(yield* shown(yield* answering("good")), "through");
      assert.deepStrictEqual(yield* Ref.get(calls), ["verify turnstile good 198.51.100.7"]);

      yield* use("turnstile", false);
      assert.strictEqual(kindOf(yield* shown("")), "Work");
    }),
  );

  test.effect("takes the puzzle of wsctl while a service cannot be asked, and only then", () =>
    Effect.gen(function* () {
      const early = yield* solved();
      const { trouble } = yield* World.Outside;
      yield* choose({});
      yield* use("turnstile");
      // What was solved before the service was in use does not count, nor does a token that the service does not know.
      assert.strictEqual(kindOf(yield* shown(early)), "Widget");
      assert.strictEqual(kindOf(yield* shown("good")), "Widget", "nobody was asked for it");
      assert.strictEqual(kindOf(yield* shown(yield* answering("made up"))), "Widget");
      yield* TestClock.adjust("1 minute");
      const good = yield* answering("good");
      yield* Ref.set(trouble, new ModuleError({ reason: "Unreachable", detail: "503" }));
      const instead = yield* shown(good);
      if (instead === "through" || instead._tag !== "Work") return yield* Effect.die("Nothing to solve");
      const solution = yield* work(yield* Digest.Digest)(instead);
      assert.strictEqual(yield* shown(solution), "through");
      assert.strictEqual(kindOf(yield* shown(solution)), "Widget");
      // Nobody is kept out, so staff have to read of it elsewhere.
      yield* Tallies.use(({ write }) => write);
      const { entries } = yield* inquiry(Logs.calls({ only: "failed" }));
      World.isWith(entries[0], { module: "turnstile", action: "Check", customer: null });
      const { standing } = yield* inquiry(Connections.account("captcha", ModuleName.make("turnstile")));
      return assert.strictEqual(standing?.state, "failing");
    }),
  );

  test.effect("is counted for each form, with how many did not", () =>
    Effect.gen(function* () {
      const { write } = yield* Tallies;
      yield* outcome(Captcha.check(["signIn"], stranger, yield* solved()));
      yield* outcome(Captcha.check(["registration"], stranger, undefined));
      yield* write;
      yield* outcome(Captcha.check(["registration"], stranger, undefined));
      yield* write;
      const { days, places } = yield* inquiry(Captcha.figures);
      assert.sameDeepMembers(
        [...places],
        [
          { place: "signIn", asked: 1, passed: 1 },
          { place: "registration", asked: 2, passed: 0 },
        ],
      );
      assert.lengthOf(days, 7);
      World.isWith(days[6], { asked: 3, passed: 1 });
      yield* TestClock.adjust("7 days");
      assert.deepStrictEqual((yield* inquiry(Captcha.figures)).places, []);
    }),
  );
});
