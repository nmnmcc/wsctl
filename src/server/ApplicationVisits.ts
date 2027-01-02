/**
 * Signs people out of other programs of the operator once their sign-in here has ended, whether they signed out, were signed
 * out, or are gone: a program is told at the address that it has for that, as OpenID Connect Back-Channel Logout 1.0
 * describes. Nobody who ends a sign-in has to think of it, as the database itself notes which visits have lost theirs.
 */
import { and, eq, inArray, isNotNull, isNull, lt, type SQL } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Predicate, Schema } from "effect";
import { Jwt } from "effect/jose";

import type { ApplicationId, ApplicationVisitId, SessionId, UserId } from "#domain/Ids";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { tellApplication } from "./Jobs.ts";
import { isRefusal } from "./modules/ModuleError.ts";
import * as SignOutNotices from "./modules/SignOutNotices.ts";
import { asked, first, inquiry, known, Office, operation } from "./Operation.ts";
import * as SigningKeys from "./SigningKeys.ts";
import { issuer } from "./Site.ts";

const { applicationVisits: visits, sessions } = tables;

/** Notes that somebody goes on to a program. However often they do, it is the same visit until their sign-in ends. */
export const note = Effect.fnUntraced(function* (applicationId: ApplicationId, userId: UserId, sessionId: SessionId) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(visits)
        .values({ applicationId, userId, sessionId })
        .onConflictDoUpdate({ target: [visits.applicationId, visits.sessionId], set: { userId } })
        .returning({ id: visits.id }),
    ),
  );
  return id;
});

const end = (which: SQL | undefined) =>
  Writer.use((writer) => writer.update(visits).set({ sessionId: null, ranOutAt: null }).where(which));

/** Ends what somebody has at one program, as they want it to know of them no more. */
export const endAt = (applicationId: ApplicationId, userId: UserId) =>
  end(and(eq(visits.applicationId, applicationId), eq(visits.userId, userId)));

/** Has the programs told of those sign-ins too that have run out here, and may go on there. */
export const endFormer = (people: ReadonlyArray<UserId>) =>
  end(and(inArray(visits.userId, [...people]), isNotNull(visits.ranOutAt)));

/**
 * Notes which sign-ins have run out, before they are forgotten. Nobody has ended them, so a program goes by its own rules for
 * how long somebody stays.
 */
export const noteRunOut = Effect.gen(function* () {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const over = writer.select({ id: sessions.id }).from(sessions).where(lt(sessions.expiresAt, now));
  yield* writer.update(visits).set({ sessionId: null, ranOutAt: now }).where(inArray(visits.sessionId, over));
});

/** Of what has ended the program was not told yet. */
const isOver = and(isNull(visits.sessionId), isNull(visits.ranOutAt));

/** Orders that each program is told that has somebody who is not signed in here any more. */
export const orderDue = operation(
  Effect.gen(function* () {
    const { read } = yield* Database;
    const due = yield* read.selectDistinct({ id: visits.applicationId }).from(visits).where(isOver);
    yield* Effect.forEach(due, ({ id }) => tellApplication(id), { discard: true });
  }),
).pipe(Effect.withSpan("ApplicationVisits.orderDue"));

const forget = (which: SQL | undefined) => Writer.use((writer) => writer.delete(visits).where(which));
const ofProgram = (id: ApplicationId) => and(eq(visits.applicationId, id), isOver);

/** What the standard calls a logout token. */
const event = "http://schemas.openid.net/event/backchannel-logout";
const LogoutToken = Schema.Struct({
  iss: Schema.String,
  sub: Schema.String,
  aud: Schema.String,
  iat: Schema.Int,
  exp: Schema.Int,
  jti: Schema.String,
  sid: Schema.String,
  events: Schema.Struct({ [event]: Schema.Struct({}) }),
});

/** A program checks it at once. */
const lifeOfToken = Duration.minutes(2);

const signed = Effect.fnUntraced(function* (
  aud: ApplicationId,
  { id, userId }: { readonly id: ApplicationVisitId; readonly userId: UserId },
) {
  const iat = Math.floor((yield* DateTime.now).epochMilliseconds / 1000);
  const claims = {
    iss: yield* issuer,
    sub: userId,
    aud,
    iat,
    exp: iat + Duration.toSeconds(lifeOfToken),
    // It is told once more after some seconds at the earliest, and with another one then.
    jti: `${id}.${iat}`,
    sid: id,
    events: { [event]: {} },
  };
  return yield* Effect.orDie(Jwt.sign(LogoutToken, claims, yield* SigningKeys.signing, { typ: "logout+jwt" }));
});

/** So many at once, of which the last ones wait as long as all others take. */
const most = 200;

/**
 * Tells a program who is not signed in any more. What it refuses it would refuse again, and the others are told nevertheless.
 */
export const tell = Effect.fn("ApplicationVisits.tell")(function* (id: ApplicationId) {
  const { noticeAddress, over } = yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const application = yield* asked(read.query.applications.findFirst({ where: { id } }));
      return {
        noticeAddress: application.noticeAddress,
        over: yield* read.select().from(visits).where(ofProgram(id)).orderBy(visits.id).limit(most),
      };
    }),
  );
  // It does not want to know any more.
  if (noticeAddress === null) return yield* operation(Effect.asVoid(forget(ofProgram(id))));
  const refusals = yield* Effect.forEach(
    over,
    Effect.fnUntraced(function* (visit) {
      const token = yield* operation(signed(id, visit));
      const refusal = yield* SignOutNotices.send(noticeAddress, token).pipe(
        Effect.as(null),
        Effect.catchIf(isRefusal, (error) => Effect.succeed(error)),
      );
      yield* operation(forget(eq(visits.id, visit.id)));
      return refusal;
    }),
    { concurrency: 4 },
  );
  const refusal = Array.findFirst(refusals, Predicate.isNotNull);
  return yield* refusal._tag === "None" ? Effect.void : Effect.fail(refusal.value);
});

/** Tells a program no more of those of whom it could not be told for hours. Staff know of it. */
export const giveUp = (id: ApplicationId) => forget(ofProgram(id));
