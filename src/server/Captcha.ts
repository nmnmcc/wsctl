/**
 * Whether a person has to show that they are one, and whether they have. The
 * puzzle of wsctl needs nobody else: its challenge is sealed, so that wsctl keeps
 * nothing until it comes back, and each is taken once. A service that a plugin
 * brings is asked whether the token of its widget is good.
 */
import { eq, gte } from "drizzle-orm";
import {
  Array,
  Context,
  DateTime,
  Duration,
  Effect,
  Number,
  Option,
  Redacted,
  Result,
  Schema,
  String,
  Struct,
} from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import type { ActorKind } from "#domain/Actor";
import { addDays } from "#domain/CalendarDate";
import {
  beforeAccount,
  type CaptchaFigures,
  CaptchaInput,
  CaptchaPlace,
  figuredDays,
  isSolved,
  type Widget,
} from "#domain/Captcha";
import { Unproven } from "#domain/Errors";
import { ModuleName } from "#domain/Modules";

import { columns } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import type { Admitted } from "./http/Policy.ts";
import * as Limits from "./Limits.ts";
import * as Modules from "./Modules.ts";
import type { CaptchaService } from "./modules/Captcha.ts";
import { type ModuleError, unreachable } from "./modules/ModuleError.ts";
import { audit, Office, officeWording } from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";
import { Vault } from "./security/Vault.ts";
import { Tallies } from "./Tallies.ts";

const { captchaDays, settings } = tables;
const key = "captcha";

const Stored = Schema.toCodecJson(CaptchaInput);

/** What there is from the start: people are asked where programs do the most harm. */
const usual: CaptchaInput = { places: ["checkout", "registration", "contact", "signIn"], who: "visitors" };

const stored = Effect.gen(function* () {
  const { read } = yield* Database;
  const rows = yield* Effect.orDie(read.select({ value: settings.value }).from(settings).where(eq(settings.key, key)));
  return yield* Option.match(Array.head(rows), {
    onNone: () => Effect.succeed(usual),
    onSome: ({ value }) => Effect.orDie(Schema.decodeEffect(Stored)(value)),
  });
});

/** The service whose widget takes the place of wsctl's own puzzle, if one is in use. */
const service = Effect.map(Modules.firstInUse("captcha"), Option.getOrNull);

/** The service whose widget runs on the pages, if anybody is asked at all. */
const running = Effect.gen(function* () {
  const { places } = yield* stored;
  const name = Array.isReadonlyArrayEmpty(places) ? null : yield* service;
  const { captcha } = yield* Registry;
  return name === null ? undefined : captcha.get(name)?.nature;
});

/** What the pages let in for it. */
export const admitted = Effect.map(
  running,
  (nature) => ({ hosts: nature?.hosts ?? [], isStyled: false }) satisfies Admitted,
);

/** What it wants to be said on them. */
export const notice = Effect.map(running, (nature) => nature?.notice ?? null);

export const view = Effect.all({ chosen: stored, service }).pipe(
  Effect.map(({ chosen, service: name }) => ({ ...chosen, service: name })),
  Effect.withSpan("Captcha.view"),
);

export const save = Effect.fn("Captcha.save")(function* (input: CaptchaInput) {
  const writer = yield* Writer;
  const value = yield* Effect.orDie(Schema.encodeEffect(Stored)(input));
  yield* writer.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  const { format, messages } = yield* officeWording;
  const places = Array.map(input.places, (place) => messages.vocabulary.captchaPlace[place]);
  const name = Array.isReadonlyArrayEmpty(places) ? "–" : format.list(places);
  yield* audit({ _tag: "RecordSaved", record: "botProtection", name });
});

/**
 * With how many zero bits the digest of a solution has to begin. So many take a browser about a second, and cost whoever
 * sends thousands of requests as many seconds.
 */
export const Effort = Context.Reference<number>("wsctl/server/Captcha/Effort", { defaultValue: () => 16 });

/** How often people were asked in the last days, and how often they showed that they are there. */
export const figures = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const first = addDays(today, 1 - figuredDays);
  const found = yield* read.select().from(captchaDays).where(gte(captchaDays.day, first));
  const sums = (some: ReadonlyArray<typeof captchaDays.$inferSelect>) => ({
    asked: Number.sumAll(Array.map(some, Struct.get("asked"))),
    passed: Number.sumAll(Array.map(some, Struct.get("passed"))),
  });
  return {
    days: Array.makeBy(figuredDays, (index) => {
      const day = addDays(first, index);
      return { day, ...sums(Array.filter(found, (one) => one.day === day)) };
    }),
    places: Array.filterMap(CaptchaPlace.literals, (place) => {
      const there = Array.filter(found, (one) => one.place === place);
      return Array.isReadonlyArrayEmpty(there) ? Result.failVoid : Result.succeed({ place, ...sums(there) });
    }),
  } satisfies CaptchaFigures;
}).pipe(Effect.withSpan("Captcha.figures"));

/** Long enough for a form to be filled in after the puzzle was solved. */
const lifeOfPuzzle = Duration.minutes(10);

/** What wsctl has to know of a puzzle once its answer comes. */
const Challenge = Schema.fromJsonString(
  Schema.Struct({
    /** The service that was in use. Once another one is, or none, the answer is of no use. */
    service: Schema.NullOr(ModuleName),
    /** Whether it is the puzzle of wsctl, which also stands in for a service that could not be asked. */
    isWork: Schema.Boolean,
    askedAt: Schema.DateTimeUtcFromMillis,
    /** Who was asked. They count as turned away until the answer comes, from wherever that is. */
    ip: Schema.String,
  }),
);
type Challenge = typeof Challenge.Type;

const challengeFor = Effect.fnUntraced(function* (asked: Challenge) {
  const text = yield* Effect.orDie(Schema.encodeEffect(Challenge)(asked));
  return Base64Url.encode(yield* Vault.use((vault) => vault.seal("puzzle", Redacted.make(text))));
});

/** Longer than any token of a service with its challenge. */
const mostShown = 5000;

/** The puzzle to which something is the answer, if wsctl has asked for it while the same service was in use, and in time. */
const answeredBy = Effect.fnUntraced(function* (shown: string, current: ModuleName | null) {
  if (shown.length > mostShown) return Option.none();
  // A token may have dots of its own.
  const [challenge, ...rest] = String.split(".")(shown);
  const sealed = Result.getOrUndefined(Base64Url.decode(challenge));
  const opened = sealed === undefined ? Option.none() : yield* Vault.use((vault) => vault.tryOpen("puzzle", sealed));
  const now = yield* DateTime.now;
  return Option.flatMap(opened, (text) => Schema.decodeOption(Challenge)(Redacted.value(text))).pipe(
    Option.filter(
      (asked) =>
        asked.service === current && DateTime.isGreaterThan(DateTime.addDuration(asked.askedAt, lifeOfPuzzle), now),
    ),
    Option.map((asked) => ({ asked, challenge, answer: Array.join(rest, ".") })),
  );
});

/** Whether the puzzle of wsctl is solved. */
const isWorked = Effect.fnUntraced(function* (shown: string, answer: string) {
  if (!/^\d{1,16}$/.test(answer)) return false;
  const digest = yield* Digest.Digest;
  const hashed = yield* Effect.orDie(digest.digest(Digest.sha256, new TextEncoder().encode(shown)));
  return isSolved(hashed, yield* Effort);
});

/** So long somebody waits for a service at most. */
const longest = Duration.seconds(10);

/**
 * Does something with a service, or has the log of calls say why that cannot be. Nobody is kept out by a service that
 * does not work: the puzzle of wsctl stands in.
 */
const withService = <A>(
  name: ModuleName,
  place: CaptchaPlace,
  use: (opened: CaptchaService) => Effect.Effect<A, ModuleError>,
) =>
  Modules.chosen("captcha", name).pipe(
    Effect.flatMap(use),
    Effect.timeoutOrElse({ duration: longest, orElse: () => unreachable("There was no answer in ten seconds.") }),
    Effect.asSome,
    Effect.catchCause((cause) =>
      Effect.as(Modules.lapsed(name, "Check", { customerId: null, request: place })(cause), Option.none<A>()),
    ),
  );

/**
 * Lets through who has shown that they are a person, where that is asked
 * for, and else answers with the puzzle that they have to solve first. While
 * a service cannot be asked, the puzzle of wsctl stands in for its own.
 */
export const check = Effect.fn("Captcha.check")(function* (
  places: ReadonlyArray<CaptchaPlace>,
  actor: ActorKind,
  shown = "",
) {
  const chosen = yield* stored;
  const at = Option.getOrUndefined(Array.findFirst(places, (one) => Array.contains(chosen.places, one)));
  // Staff have shown who they are already, and so has every program with a key. None of them could solve it either.
  const isPerson = actor._tag === "User" && actor.program === null;
  // The key of an account says nothing where nobody needs an account: with it one account would free a bot of the puzzle.
  const isNobody =
    actor._tag === "Guest" ||
    (actor._tag === "User" && !isPerson && Array.some(places, (place) => Array.contains(beforeAccount, place)));
  const isAsked = isNobody || (chosen.who === "everybody" && isPerson);
  if (!isAsked || at === undefined) return undefined;
  const { check: count, puzzle } = yield* Tallies;
  const { ip } = columns(actor);
  const current = yield* service;
  const found = Option.getOrUndefined(yield* answeredBy(shown, current));
  /** Whether what was shown is right. There is no saying while the service cannot be asked. */
  const isRight = yield* found === undefined
    ? Effect.succeedSome(false)
    : current === null || found.asked.isWork
      ? Effect.asSome(isWorked(shown, found.answer))
      : withService(current, at, ({ verify }) => verify({ token: found.answer, ip: ip === "" ? null : ip }));
  if (found !== undefined && Option.contains(isRight, true)) {
    const { asked, challenge } = found;
    // Each is good once.
    if (yield* Limits.isFirst(["captcha", challenge], lifeOfPuzzle)) {
      yield* count(at, "passed");
      return yield* puzzle(asked, "solved");
    }
  }
  const { captcha } = yield* Registry;
  const nature = current === null || Option.isNone(isRight) ? undefined : captcha.get(current)?.nature;
  const widget =
    current === null || nature === undefined
      ? Option.none()
      : yield* withService(current, at, ({ siteKey }) =>
          Effect.succeed({ ...Struct.omit(nature, ["hosts", "notice"]), siteKey } satisfies Widget),
        );
  const asked = { service: current, isWork: Option.isNone(widget), askedAt: yield* DateTime.now, ip };
  yield* count(at, "asked");
  yield* puzzle(asked, "asked");
  const challenge = yield* challengeFor(asked);
  const bits = yield* Effort;
  return yield* new Unproven({
    puzzle: Option.match(widget, {
      onNone: () => ({ _tag: "Work", challenge, bits }),
      onSome: (drawn) => ({ _tag: "Widget", challenge, widget: drawn }),
    }),
  });
});
