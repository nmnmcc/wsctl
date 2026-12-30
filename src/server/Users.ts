/**
 * The people who sign in on the side of customers. They exist apart from the
 * accounts: each account has one of them as its owner, and those as contacts
 * who have followed an invitation.
 */
import { and, count, desc, eq, isNotNull, isNull, lt, not, type SQL, sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, Predicate, Struct } from "effect";

import { NotFound } from "#domain/Errors";
import type { CustomerId, UserId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import { oneMore, pageOf } from "#domain/Page";
import {
  type ListedUser,
  namedAccounts,
  type OwnWay,
  refusedFor,
  type UserCounts,
  type UserCountsFilter,
  type UserEdit,
  type UserEntry,
  type UserFilter,
  type UserProfile,
  type UserSelection,
  type UserState,
  type UserView,
} from "#domain/Users";

import * as Credentials from "./Credentials.ts";
import { Database, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import * as tables from "./database/schema/index.ts";
import { joined, matching, within } from "./database/Search.ts";
import * as Erasure from "./Erasure.ts";
import { requireOffered } from "./Languages.ts";
import * as Logins from "./Logins.ts";
import { asked, audit, auditPerson, first, known, Office, withAccount } from "./Operation.ts";
import * as Payer from "./Payer.ts";
import * as Sessions from "./Sessions.ts";
import * as SignInLog from "./SignInLog.ts";

const { activities, contacts, customers, identities, identityProviders, passkeys, users } = tables;

export type Values = Pick<
  typeof users.$inferInsert,
  "email" | "id" | "language" | "name" | "passwordHash" | "verifiedAt"
>;

/** Takes note of someone who will sign in. */
export const add = Effect.fn("Users.add")(function* (values: Values) {
  const writer = yield* Writer;
  const { now: createdAt } = yield* Office;
  const passwordSince = Predicate.isNullish(values.passwordHash) ? null : createdAt;
  const { id } = yield* known(
    first(
      writer
        .insert(users)
        .values({ ...values, passwordSince, createdAt })
        .returning({ id: users.id }),
    ),
  );
  return { _tag: "User", id } as const;
});

/** Changes what people say about themselves. */
export const changeProfile = Effect.fn("Users.changeProfile")(function* (id: UserId, profile: UserProfile) {
  const writer = yield* Writer;
  yield* requireOffered(profile.language, (yield* introduced(id)).language);
  yield* asked(first(writer.update(users).set(profile).where(eq(users.id, id)).returning({ id: users.id })));
  yield* auditPerson({ _tag: "User", id }, { _tag: "ProfileChanged" });
});

/**
 * Whoever comes in for the first time reads in the language in which they do, as somebody else has only guessed it with
 * the account. Whoever was here before has chosen their own.
 */
export const settleLanguage = Effect.fnUntraced(function* (id: UserId, language: Language) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const before = yield* known(
    read.query.users.findFirst({ where: { id }, columns: { language: true, lastLoginAt: true } }),
  );
  if (Predicate.isNotNull(before.lastLoginAt)) return;
  yield* requireOffered(language, before.language);
  yield* writer.update(users).set({ language }).where(eq(users.id, id));
});

/** What people say of themselves, for a contact of whom nobody else has said it. */
export const introduced = Effect.fnUntraced(function* (id: UserId) {
  const { read } = yield* Database;
  return yield* known(read.query.users.findFirst({ where: { id }, columns: { name: true, language: true } }));
});

/** Goes out of an account that belongs to somebody else. Its owner can invite them again. */
export const leave = Effect.fn("Users.leave")(function* (id: UserId, customerId: CustomerId) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const own = yield* asked(read.query.contacts.findFirst({ where: { customerId, userId: id }, columns: { id: true } }));
  yield* withAccount(customerId)(
    Effect.gen(function* () {
      yield* Payer.release(own.id);
      yield* asked(
        first(
          writer
            .delete(contacts)
            .where(and(eq(contacts.id, own.id), eq(contacts.userId, id)))
            .returning({ id: contacts.id }),
        ),
      );
    }),
  );
  yield* auditPerson({ _tag: "User", id }, { _tag: "AccountLeft" }, customerId);
});

/** Forgets someone who is in no account, not even in one that is closed. */
export const remove = Effect.fn("Users.remove")(function* (id: UserId) {
  const writer = yield* Writer;
  yield* asked(first(writer.select({ id: users.id }).from(users).where(eq(users.id, id))));
  yield* Erasure.forgetUsers([id]);
  // The log keeps that someone was deleted, and not who it was.
  yield* audit({ _tag: "RecordDeleted", record: "user", name: id });
});

/** How long someone is kept who is in no account any more, or has not come into one yet. */
const kept = Duration.days(90);

/** Forgets those who have been in no account for long. */
export const removeIdle = Effect.gen(function* () {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const before = DateTime.subtractDuration(now, kept);
  const idle = yield* writer
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        sql`coalesce(${users.lastLoginAt}, ${users.createdAt}) < ${sql.param(before, users.createdAt)}`,
        sql`not exists (select from ${customers} where ${customers.ownerId} = ${users.id})`,
        sql`not exists (select from ${contacts} where ${contacts.userId} = ${users.id})`,
      ),
    );
  yield* Erasure.forgetUsers(Array.map(idle, Struct.get("id")));
}).pipe(Effect.withSpan("Users.removeIdle"));

type Known = typeof users.$inferSelect & Parameters<typeof Logins.meansOf>[0] & Parameters<typeof Logins.isTwoStep>[0];

const shown = ({ verifiedAt, ...user }: Known): UserEntry => ({
  ...Struct.pick(user, ["createdAt", "email", "id", "language", "lastLoginAt", "lastLoginIp", "name"]),
  isVerified: Predicate.isNotNull(verifiedAt),
  isTwoStep: Logins.isTwoStep(user),
  ...Logins.meansOf(user),
});

/** With what somebody can sign in without a mail. */
export const has: Readonly<Record<OwnWay, SQL>> = {
  password: isNotNull(users.passwordHash),
  // Of the others the device has not made sure who holds it, so that they are only good beside the password.
  passkey: sql`exists (select from ${passkeys} where ${passkeys.userId} = ${users.id} and ${passkeys.isAlone})`,
  service: sql`exists (select from ${identities} inner join ${identityProviders} on ${identityProviders.id} = ${identities.providerId}
    where ${identities.userId} = ${users.id} and ${identityProviders.enabled})`,
};

/** What staff look after with somebody. */
const states = Effect.map(Office, ({ now, today }): Readonly<Record<UserState, SQL | undefined>> => ({
  unverified: isNull(users.verifiedAt),
  unattached: Sessions.isNowhere(today),
  // The entries are compared with each other, as their clock is that of the database.
  refused: sql`(select ${activities.activity} ->> '_tag' from ${activities}
    where ${activities.userId} = ${users.id} and ${activities.activity} ->> '_tag' in ('SignedIn', 'SignInFailed')
      and ${activities.createdAt} > ${sql.param(DateTime.subtract(now, { days: refusedFor }), activities.createdAt)}
    order by ${activities.id} desc limit 1) = 'SignInFailed'`,
  silent: isNull(users.lastLoginAt),
}));

/** The condition that a selection makes. */
const meant = Effect.fnUntraced(function* ({ from, search, state, twoStep, until, way }: UserSelection) {
  const { settings } = yield* Office;
  const inState = yield* states;
  return and(
    search === undefined || search === "" ? undefined : matching(search, joined(users.name, users.email)),
    narrowed(way, (one) => has[one]),
    from === undefined && until === undefined
      ? undefined
      : within(users.lastLoginAt, {
          ...(from === undefined ? {} : { from }),
          ...(until === undefined ? {} : { until }),
          zone: DateTime.zoneToString(settings.timeZone),
        }),
    narrowed(twoStep, (one) => (one === "on" ? Sessions.isTwoStep.user : not(Sessions.isTwoStep.user))),
    state === undefined ? undefined : inState[state],
  );
});

/** Those that match, to be looked for among others. */
export const thoseThatMatch = Effect.fn("Users.thoseThatMatch")(function* (selection: UserSelection) {
  const { read } = yield* Database;
  return read
    .select({ id: users.id })
    .from(users)
    .where(yield* meant(selection));
});

/** The newest that match, as many as are wanted. */
export const newest = Effect.fn("Users.newest")(function* (selection: UserSelection, most: number, before?: UserId) {
  const { read } = yield* Database;
  return yield* read
    .select(Struct.pick(users, ["id", "name"]))
    .from(users)
    .where(and(yield* meant(selection), before === undefined ? undefined : lt(users.id, before)))
    .orderBy(desc(users.id))
    .limit(most);
});

const those = (condition: SQL | undefined) => sql`count(*) filter (where ${condition})`.mapWith(Number);

/** How many people match in each part of the list. */
export const counts = Effect.fn("Users.counts")(function* (filter: UserCountsFilter) {
  const { read } = yield* Database;
  const inState = yield* states;
  const [found] = yield* read
    .select({
      all: count(),
      oneStep: those(not(Sessions.isTwoStep.user)),
      unverified: those(inState.unverified),
      unattached: those(inState.unattached),
      refused: those(inState.refused),
      silent: those(inState.silent),
    })
    .from(users)
    .where(yield* meant(filter));
  return found ?? ({ all: 0, oneStep: 0, unverified: 0, unattached: 0, refused: 0, silent: 0 } satisfies UserCounts);
});

/** The people that match, the newest first. */
export const list = Effect.fn("Users.list")(function* ({ before, ...selection }: UserFilter) {
  const { read } = yield* Database;
  const { entries, next } = pageOf(yield* newest(selection, oneMore(selection), before), selection);
  const ids = Array.map(entries, Struct.get("id"));
  const found = yield* read.query.users.findMany({
    where: { id: { in: ids } },
    with: { ...Logins.withSteps.with, ...Logins.withMeans },
    orderBy: { id: "desc" },
  });
  const places = Array.groupBy(yield* Sessions.placesOf(ids), Struct.get("userId"));
  return {
    entries: Array.map(found, (user): ListedUser => {
      const theirs = places[user.id] ?? [];
      return {
        ...shown(user),
        accounts: Array.map(Array.take(theirs, namedAccounts), Struct.omit(["userId"])),
        accountCount: theirs.length,
      };
    }),
    next,
  };
});

/** Someone, with the open accounts that they get into. */
export const view = Effect.fn("Users.view")(function* (id: UserId) {
  const { read } = yield* Database;
  const user = yield* asked(
    read.query.users.findFirst({
      where: { id },
      with: {
        passkeys: { columns: { id: true, name: true, createdAt: true, isAlone: true }, orderBy: { id: "asc" } },
        secondSteps: { columns: { id: true, name: true, service: true, createdAt: true }, orderBy: { id: "asc" } },
        identities: Logins.withMeans.identities,
      },
    }),
  );
  const accounts = yield* Sessions.memberships(id);
  const places = yield* read.query.contacts.findMany({
    where: { userId: id },
    columns: { customerId: true, rights: true },
  });
  const lastEntered = yield* SignInLog.lastEntries(id);
  return {
    ...shown(user),
    ...Struct.pick(user, ["passwordSince", "secondSteps", "secondStepsEndAt", "totpSince"]),
    passkeys: Array.map(user.passkeys, Struct.pick(["createdAt", "id", "name"])),
    hasPhonePin: Predicate.isNotNull(user.phonePin),
    accounts: Array.map(accounts, (account) => ({
      ...account,
      rights: account.isOwner
        ? null
        : (Option.getOrUndefined(Array.findFirst(places, ({ customerId }) => customerId === account.id))?.rights ??
          null),
      lastEnteredAt: lastEntered(account.id),
    })),
  } satisfies UserView;
});

/** Changes someone as staff see them. */
export const edit = Effect.fn("Users.edit")(function* (id: UserId, { email, ...profile }: UserEdit) {
  yield* changeProfile(id, profile);
  yield* Credentials.moveUser(id, email);
});

/** Someone whom staff help with signing in. */
export const personOf = Effect.fnUntraced(function* (id: UserId) {
  const { read } = yield* Database;
  const found = yield* read.query.users.findFirst({ where: { id }, columns: { id: true } });
  return yield* Option.match(Option.fromUndefinedOr(found), {
    onNone: () => new NotFound(),
    onSome: () => Effect.succeed({ _tag: "User", id } as const),
  });
});
