/**
 * Sign-ins that are under way. Between the first thing that somebody shows and
 * the session there may be a code from a mail, a second step or a new password.
 * How far a browser has come is kept here. It has only a random token, so that
 * nobody goes on with what somebody else has begun: a code from a mail is worth
 * nothing without the token, and neither is what a copy of the database holds.
 */
import { and, eq, gt, inArray, isNull, not, or, sql } from "drizzle-orm";
import { DateTime, Duration, Effect, Predicate, Redacted } from "effect";

import { codeTries } from "#domain/Credentials";
import type { IdentityProviderId } from "#domain/Ids";
import type { Person } from "#domain/Person";
import type { Email } from "#domain/Text";
import type { CodePurpose, SignInStage, SignInWay } from "#domain/Vocabulary";

import { AtWebsite, isFrom } from "./AtWebsite.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import * as Logins from "./Logins.ts";
import { first, Office } from "./Operation.ts";
import { isSame } from "./security/Sameness.ts";
import * as Tokens from "./security/Tokens.ts";

const { signIns, tokens, users } = tables;

export type SignIn = typeof signIns.$inferSelect;

/** How long a code from a mail is good, and how long somebody may take for what comes after the first step. */
const lifeOfCode = Duration.minutes(10);
const patience = Duration.minutes(15);

const digestOf = (token: Redacted.Redacted, code: string) =>
  Tokens.digestOf(Redacted.make(`${Redacted.value(token)} ${code}`));

/** What has the token, unless it is over or was begun on another website. */
const isBegun = Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const { now } = yield* Office;
  return and(
    eq(signIns.digest, yield* Tokens.digestOf(token)),
    isFrom(signIns.origin, yield* AtWebsite),
    gt(signIns.expiresAt, now),
  );
});

const isUnderWay = (token: Redacted.Redacted, stage: SignInStage) =>
  Effect.map(isBegun(token), (its) => and(its, eq(signIns.stage, stage)));

/**
 * Begins with a code for an address, which may be nobody's. Whoever has it now
 * is written down, as it can be that of somebody else by the time the code is
 * entered. Answers the code. It is good together with the token that the
 * browser has.
 */
export const beginWithCode = Effect.fn("SignIns.beginWithCode")(function* (
  email: Email,
  person: Person | null,
  purpose: CodePurpose,
  token: Redacted.Redacted,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const code = yield* Tokens.text(6, "0123456789");
  const until = DateTime.addDuration(now, lifeOfCode);
  yield* writer.insert(signIns).values({
    digest: yield* Tokens.digestOf(token),
    stage: "code",
    email,
    ...(person === null ? {} : Logins.subjectOf(person)),
    purpose,
    codeDigest: yield* digestOf(token, code),
    triesLeft: codeTries,
    sentAt: now,
    origin: yield* AtWebsite,
    expiresAt: until,
  });
  return { code: Redacted.make(code), until };
});

/** What comes next: another password, or the second step after what was shown first. */
type Next =
  | { readonly stage: "new_password" }
  | {
      readonly stage: "second_step";
      readonly shown: SignInWay;
      /** The service at which they have shown it, if it was one. */
      readonly providerId: IdentityProviderId | null;
    };

/**
 * Notes that somebody has shown the first thing, and what comes next. If that
 * was a code or a link from a mail, it is known where they read it. Answers the
 * token for the browser.
 */
export const goOn = Effect.fn("SignIns.goOn")(function* (person: Person, next: Next, email: Email | null) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { digest, token } = yield* Tokens.make;
  const expiresAt = DateTime.addDuration(now, patience);
  const origin = yield* AtWebsite;
  yield* writer.insert(signIns).values({ digest, ...next, ...Logins.subjectOf(person), email, origin, expiresAt });
  return token;
});

/** Notes that somebody who wants an account has shown that an address is theirs. Answers the token for the browser. */
export const introduce = Effect.fn("SignIns.introduce")(function* (email: Email) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { digest, token } = yield* Tokens.make;
  const expiresAt = DateTime.addDuration(now, patience);
  const origin = yield* AtWebsite;
  yield* writer
    .insert(signIns)
    .values({ digest, stage: "new_account", email, newUserId: sql`uuidv7()`, origin, expiresAt });
  return token;
});

/** What a browser has begun, if that is not over. */
export const find = Effect.fn("SignIns.find")(function* (token: Redacted.Redacted) {
  const { read } = yield* Database;
  return yield* first(
    read
      .select()
      .from(signIns)
      .where(yield* isBegun(token)),
  );
});

/** To which address the code went that a browser has asked for, and to whom, if it is somebody's and can still be tried. */
export const codeFor = Effect.fn("SignIns.codeFor")(function* (token: Redacted.Redacted) {
  const attempt = yield* find(token);
  if (attempt?.stage !== "code" || attempt.email === null || attempt.triesLeft === 0) {
    return yield* refuse("sign_in_expired");
  }
  return { email: attempt.email, person: Logins.subjectIn(attempt) };
});

/** Who has shown that an address is theirs and makes an account, by the ID that they get with it. */
export const newcomer = Effect.fn("SignIns.newcomer")(function* (token: Redacted.Redacted) {
  const attempt = yield* find(token);
  if (attempt?.stage !== "new_account" || attempt.email === null || attempt.newUserId === null) {
    return yield* refuse("sign_in_expired");
  }
  return { id: attempt.newUserId, email: attempt.email };
});

/**
 * Tries a code. The try is taken off before the code is looked at, so that
 * nobody gets more of them by trying several at once. Answers how many are left
 * if it is wrong, and what was begun if it is right. That is over then.
 */
export const tryCode = Effect.fn("SignIns.tryCode")(function* (token: Redacted.Redacted, code: Redacted.Redacted) {
  const writer = yield* Writer;
  const its = yield* isUnderWay(token, "code");
  const tried = yield* first(
    writer
      .update(signIns)
      .set({ triesLeft: sql`${signIns.triesLeft} - 1` })
      .where(and(its, gt(signIns.triesLeft, 0)))
      .returning(),
  );
  if (tried === undefined || Predicate.isNull(tried.codeDigest) || Predicate.isNull(tried.purpose)) {
    return yield* refuse("sign_in_expired");
  }
  const { codeDigest, purpose, triesLeft } = tried;
  if (!isSame(yield* digestOf(token, Redacted.value(code)), codeDigest)) {
    return { _tag: "Wrong", triesLeft: triesLeft ?? 0 } as const;
  }
  yield* writer.delete(signIns).where(its);
  return { _tag: "Right", purpose } as const;
});

/** Gives a sign-in more time, as somebody else has to help with it. Answers by what it is known. */
export const prolong = Effect.fn("SignIns.prolong")(function* (token: Redacted.Redacted, stage: SignInStage) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const found = yield* first(
    writer
      .update(signIns)
      .set({ expiresAt: DateTime.addDuration(now, patience) })
      .where(yield* isUnderWay(token, stage))
      .returning({ digest: signIns.digest }),
  );
  return found === undefined ? yield* refuse("sign_in_expired") : found.digest;
});

/** Ends a sign-in that goes on to something else. Nobody can go on with it a second time. */
export const take = Effect.fn("SignIns.take")(function* (token: Redacted.Redacted, stage: SignInStage) {
  const writer = yield* Writer;
  const taken = yield* first(
    writer
      .delete(signIns)
      .where(yield* isUnderWay(token, stage))
      .returning({ digest: signIns.digest }),
  );
  return taken === undefined ? yield* refuse("sign_in_expired") : undefined;
});

/** Ends what a browser has begun, however far it has come. */
export const end = Effect.fn("SignIns.end")(function* (token: Redacted.Redacted) {
  const writer = yield* Writer;
  yield* writer.delete(signIns).where(eq(signIns.digest, yield* Tokens.digestOf(token)));
});

/** Ends all that somebody has begun, or that others have begun as them. */
export const endAll = (person: Person) =>
  Writer.use((writer) => writer.delete(signIns).where(Logins.isOf(signIns, person)));

/** The links that confirm the address with which somebody signs in after that was shown. They only say so. */
const isSettled = sql`${tokens.purpose} = 'verify' and exists (select from ${users} where ${users.id} = ${tokens.userId}
  and ${users.email} = ${tokens.email} and ${users.verifiedAt} is not null)`;

/**
 * Voids the links that were made for someone, and what they or others have begun to sign in as them. One into an account
 * that was used says with what somebody came in, and lets nobody in any more.
 */
export const voidLinks = Effect.fnUntraced(function* (person: Person) {
  const writer = yield* Writer;
  const letsIn = or(
    inArray(tokens.purpose, ["phone", "reset", "verify"]),
    and(eq(tokens.purpose, "enter"), isNull(tokens.usedAt)),
  );
  yield* writer.delete(tokens).where(and(Logins.isOf(tokens, person), letsIn, not(isSettled)));
  yield* endAll(person);
});
