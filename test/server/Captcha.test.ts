import { assert, layer } from "@effect/vitest";
import { Array, Context, Duration, Effect, Layer, Redacted, Schema } from "effect";
import { Digest } from "effect/crypto";
import { TestClock } from "effect/testing";

import { work } from "#components/Proving";
import type { ActorKind } from "#domain/Actor";
import { type CaptchaInput, proofOf, type Puzzle } from "#domain/Captcha";
import { Refused, type Unproven } from "#domain/Errors";
import { UserId } from "#domain/Ids";
import * as Captcha from "#server/Captcha";
import { Http } from "#server/modules/Http";
import { inquiry, operation } from "#server/Operation";
import { Tallies } from "#server/Tallies";

import { simulate } from "../support/http.ts";
import * as World from "../support/world.ts";

const stranger: ActorKind = { _tag: "Guest", ip: "198.51.100.7" };
const customer: ActorKind = {
  _tag: "User",
  id: UserId.make("01948a3e-0000-7000-8000-000000000000"),
  contactId: null,
  ip: "",
};

/** What came of showing something: whether it was let through, or else what is to be solved. */
const outcome = <R>(effect: Effect.Effect<void, Unproven, R>) =>
  Effect.match(effect, {
    onFailure: ({ puzzle }): Puzzle | "through" => puzzle,
    onSuccess: (): Puzzle | "through" => "through",
  });

const kindOf = (puzzle: Puzzle | "through") => (puzzle === "through" ? puzzle : puzzle._tag);

const refusal = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.match(effect, {
    onFailure: (error): string => (Schema.is(Refused)(error) ? error.rule : "failed"),
    onSuccess: (): string => "done",
  });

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
  operation(Captcha.save({ kind: "work", places: ["signIn"], who: "visitors", siteKey: "", ...input }));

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
      const made = yield* Effect.forEach(["", "nothing", "a.b.c", `${late}0`, "x.1"], (shown) =>
        outcome(Captcha.check(["signIn"], stranger, shown)),
      );
      assert.isFalse(made.includes("through"));
    }),
  );

  test.effect("asks only where the operator wants it, and whom", () =>
    Effect.gen(function* () {
      // From the start: strangers, where programs do the most harm.
      World.isWith(yield* Captcha.view, { kind: "work", who: "visitors", hasSecret: false });
      assert.strictEqual(yield* outcome(Captcha.check(["domainSearch"], stranger, undefined)), "through");
      assert.strictEqual(yield* outcome(Captcha.check(["signIn"], customer, undefined)), "through");
      assert.notStrictEqual(yield* outcome(Captcha.check(["registration"], stranger, undefined)), "through");

      yield* choose({ places: ["domainSearch"], who: "everybody" });
      assert.notStrictEqual(yield* outcome(Captcha.check(["domainSearch"], customer, undefined)), "through");
      assert.strictEqual(yield* outcome(Captcha.check(["signIn"], stranger, undefined)), "through");

      yield* choose({ kind: "none", places: ["domainSearch"], who: "everybody" });
      assert.strictEqual(yield* outcome(Captcha.check(["domainSearch"], stranger, undefined)), "through");
    }),
  );

  test.effect("has hCaptcha and Turnstile say whether a token is good", () =>
    Effect.gen(function* () {
      const { http, received } = yield* simulate(({ body }) => ({
        body: new URLSearchParams(body).get("response") === "good" ? '{"success":true}' : '{"success":false}',
      }));
      const services = yield* Layer.build(http);
      const asking = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        Effect.provideService(effect, Http, Context.get(services, Http));

      assert.strictEqual(yield* refusal(choose({ kind: "hcaptcha", siteKey: "site" })), "captcha_incomplete");
      const secret = Redacted.make("0x0000000000000000000000000000000000000000");
      yield* choose({ kind: "hcaptcha", siteKey: "site", secret });
      World.isWith(yield* Captcha.view, { kind: "hcaptcha", siteKey: "site", hasSecret: true });
      // The secret stays when it is not given again.
      yield* choose({ kind: "hcaptcha", siteKey: "site" });
      const first = yield* outcome(Captcha.check(["signIn"], stranger, undefined));
      World.isWith(first === "through" ? {} : first, { _tag: "Widget", service: "hcaptcha", siteKey: "site" });
      const good = yield* answering("good");
      assert.strictEqual(yield* asking(outcome(Captcha.check(["signIn"], stranger, good))), "through");
      assert.notStrictEqual(yield* asking(outcome(Captcha.check(["signIn"], stranger, good))), "through");
      const bad = yield* answering("bad");
      assert.notStrictEqual(yield* asking(outcome(Captcha.check(["signIn"], stranger, bad))), "through");
      const early = yield* answering("good");
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.href, "https://api.hcaptcha.com/siteverify");
      const form = new URLSearchParams(asked?.body);
      assert.deepStrictEqual(
        Array.map(["secret", "response", "remoteip", "sitekey"], (name) => form.get(name)),
        [Redacted.value(secret), "good", "198.51.100.7", "site"],
      );

      // The secret of one service is none of another.
      assert.strictEqual(yield* refusal(choose({ kind: "turnstile", siteKey: "site" })), "captcha_incomplete");
      yield* choose({ kind: "turnstile", siteKey: "site", secret });
      assert.notStrictEqual(yield* asking(outcome(Captcha.check(["signIn"], stranger, early))), "through");
      const late = yield* answering("good");
      assert.strictEqual(yield* asking(outcome(Captcha.check(["signIn"], stranger, late))), "through");
      const all = yield* received;
      assert.strictEqual(all[all.length - 1]?.url.href, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
    }).pipe(Effect.scoped),
  );

  test.effect("takes the puzzle of wsctl while a service cannot be asked, and only then", () =>
    Effect.gen(function* () {
      const early = yield* solved();
      const { http } = yield* simulate(({ body }) =>
        new URLSearchParams(body).get("response") === "good"
          ? { status: 503, body: "" }
          : { body: '{"success":false}' },
      );
      const services = yield* Layer.build(http);
      const shown = (token: string) =>
        Effect.provideService(outcome(Captcha.check(["signIn"], stranger, token)), Http, Context.get(services, Http));
      yield* choose({ kind: "turnstile", siteKey: "site", secret: Redacted.make("secret") });
      // What was solved before the service was chosen does not count, nor does a token that the service does not know.
      assert.strictEqual(kindOf(yield* shown(early)), "Widget");
      assert.strictEqual(kindOf(yield* shown("good")), "Widget", "nobody was asked for it");
      assert.strictEqual(kindOf(yield* shown(yield* answering("made up"))), "Widget");
      const instead = yield* shown(yield* answering("good"));
      if (instead === "through" || instead._tag !== "Work") return yield* Effect.die("Nothing to solve");
      const solution = yield* work(yield* Digest.Digest)(instead);
      assert.strictEqual(yield* shown(solution), "through");
      return assert.strictEqual(kindOf(yield* shown(solution)), "Widget");
    }).pipe(Effect.scoped),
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
