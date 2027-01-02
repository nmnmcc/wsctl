/**
 * wsctl as a provider of OpenID Connect for other programs of the operator. A
 * program sends someone here, who allows it once to learn what it asks for and
 * is sent back with a code. The program changes the code for a token that says
 * who they are, signed with a key of wsctl, for one with which it asks for
 * more, and, if they have allowed that, for one with which it gets new ones
 * while they are away. Of the secrets of programs, of codes and of tokens only
 * digests are kept. A code and what tokens are renewed with are good once, and
 * only for the program that asked for them.
 */
import { and, count, desc, eq, exists, gt, gte, inArray, isNotNull, max, type SQL, sql, sum } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Number, Option, Record, Redacted, Result, Schema, String } from "effect";
import { Digest } from "effect/crypto";
import { Base64, Base64Url } from "effect/encoding";
import { Jwks, Jwt } from "effect/jose";

import type { UserSession } from "#domain/Access";
import {
  type ApplicationInput,
  type ApplicationView,
  Claims,
  type ConsentView,
  type Obstacle,
  Scope,
  type SignInEnd,
  SignInFailure,
  type SignInsThere,
  type SignInAsked,
  type SignOutAsked,
} from "#domain/Applications";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import { ApplicationId, AuthorizationId, type SecretId, UserId } from "#domain/Ids";
import { grants } from "#domain/Permission";
import type { Person } from "#domain/Person";
import type { Replacement } from "#domain/Secrets";

import * as ApplicationVisits from "./ApplicationVisits.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import * as Logins from "./Logins.ts";
import { Links } from "./modules/Links.ts";
import { asked, audit, auditPerson, first, inquiry, known, Office, operation } from "./Operation.ts";
import * as OwnAccounts from "./OwnAccounts.ts";
import * as SecondSteps from "./SecondSteps.ts";
import * as Secrets from "./Secrets.ts";
import { Reach } from "./security/Reach.ts";
import { isSame } from "./security/Sameness.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";
import type { Shown } from "./Sessions.ts";
import * as SigningKeys from "./SigningKeys.ts";
import { consentPage, issuer, obstaclePage, signOutPage, Site } from "./Site.ts";
import { self } from "./Staff.ts";
import { Tallies } from "./Tallies.ts";

const { accessTokens, applicationDays, applications, authorizations, consents, users } = tables;
type Application = typeof applications.$inferSelect;

/** A program changes a code at once. The standard allows ten minutes at most. */
const lifeOfCode = Duration.minutes(2);
/**
 * Who stays signed in at a program for longer is sent here again, which they do
 * not notice while they are signed in.
 */
const lifeOfToken = Duration.hours(1);
/** A program that has not renewed its tokens for so long needs somebody to sign in there again. */
const lifeOfRenewal = Duration.days(30);
/** Long enough to sign in first, and to read what a program wants. */
const lifeOfQuestion = Duration.minutes(30);
/** For so long somebody can stay in a program and still sign out from there without a question. */
const lifeOfHint = Duration.days(90);

// Who wsctl is to programs, and where they find it.

/** Where programs find the parts of wsctl that they speak to, below the address of the installation. */
export const paths = {
  discovery: ".well-known/openid-configuration",
  authorize: "oauth/authorize",
  token: "oauth/token",
  userinfo: "oauth/userinfo",
  revoke: "oauth/revoke",
  signOut: "oauth/logout",
  keys: "oauth/keys",
} as const;

const endpoint = (path: string) => Effect.map(Site, ({ url }) => new URL(path, url).href);

/** What a program learns of wsctl from its address alone. */
export const discovery = Effect.gen(function* () {
  const methods = ["client_secret_basic", "client_secret_post", "none"];
  return {
    issuer: yield* issuer,
    authorization_endpoint: yield* endpoint(paths.authorize),
    token_endpoint: yield* endpoint(paths.token),
    userinfo_endpoint: yield* endpoint(paths.userinfo),
    revocation_endpoint: yield* endpoint(paths.revoke),
    end_session_endpoint: yield* endpoint(paths.signOut),
    backchannel_logout_supported: true,
    backchannel_logout_session_supported: true,
    jwks_uri: yield* endpoint(paths.keys),
    scopes_supported: Scope.literals,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: [SigningKeys.algorithm],
    token_endpoint_auth_methods_supported: methods,
    revocation_endpoint_auth_methods_supported: methods,
    code_challenge_methods_supported: ["S256"],
    prompt_values_supported: ["none", "login", "consent"],
    claims_supported: [
      "iss",
      "sub",
      "aud",
      "exp",
      "iat",
      "auth_time",
      "nonce",
      "sid",
      "name",
      "locale",
      "email",
      "email_verified",
      "groups",
    ],
    authorization_response_iss_parameter_supported: true,
    request_parameter_supported: false,
    request_uri_parameter_supported: false,
  };
});

// The programs, as staff set them up.

const views = Effect.fnUntraced(function* (id?: ApplicationId) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ application: applications, people: count(consents.userId) })
    .from(applications)
    .leftJoin(consents, eq(consents.applicationId, applications.id))
    .where(id === undefined ? undefined : eq(applications.id, id))
    .groupBy(applications.id)
    .orderBy(applications.name);
  return Array.map(found, ({ application, people }): ApplicationView => ({
    ...application,
    address: new URL(application.address),
    noticeAddress: application.noticeAddress === null ? null : new URL(application.noticeAddress),
    people,
  }));
});

export const list = views().pipe(Effect.withSpan("Applications.list"));

export const view = Effect.fn("Applications.view")((id: ApplicationId) => asked(first(views(id))));

/** When somebody signed in at each program the last time. */
export const lastSignIns = Effect.gen(function* () {
  const { read } = yield* Database;
  return yield* read
    .select({ of: consents.applicationId, at: max(consents.lastUsedAt) })
    .from(consents)
    .groupBy(consents.applicationId);
});

/** How many of those who signed in last are named. */
const named = 10;

/** How sign-ins at a program went in some days up to today, and whom it knows. */
export const signIns = Effect.fn("Applications.signIns")(function* (id: ApplicationId, days: number) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { permissions } = yield* self;
  const { count: times, day, end, lastAt } = applicationDays;
  const isTheirs = eq(applicationDays.applicationId, id);
  const now = yield* read
    .select({ end, times })
    .from(applicationDays)
    .where(and(isTheirs, eq(day, today)));
  const wrong = yield* read
    .select({ why: end, count: sql`sum(${times})`.mapWith(globalThis.Number), lastAt: max(lastAt) })
    .from(applicationDays)
    .where(and(isTheirs, inArray(end, SignInFailure.literals), gte(day, CalendarDate.addDays(today, 1 - days))))
    .groupBy(end)
    .orderBy(desc(sum(times)));
  const lately = yield* read
    .select({ id: users.id, name: users.name, at: consents.lastUsedAt })
    .from(consents)
    .innerJoin(users, eq(users.id, consents.userId))
    .where(and(eq(consents.applicationId, id), isNotNull(consents.lastUsedAt)))
    .orderBy(desc(consents.lastUsedAt))
    .limit(named);
  const often = (isOne: (one: SignInEnd) => boolean) =>
    Number.sumAll(
      Array.map(
        Array.filter(now, (one) => isOne(one.end)),
        ({ times: some }) => some,
      ),
    );
  return {
    today: { done: often((one) => one === "done"), failed: often(Schema.is(SignInFailure)) },
    failures: Array.flatMap(wrong, ({ lastAt: at, why, ...rest }) =>
      at === null || !Schema.is(SignInFailure)(why) ? [] : [{ ...rest, why, lastAt: at }],
    ),
    lately: grants(permissions, "customers")
      ? Array.flatMap(lately, ({ at, ...person }) => (at === null ? [] : [{ ...person, at }]))
      : null,
    secrets: yield* Secrets.list({ applicationId: id }),
  } satisfies SignInsThere;
});

/**
 * Looks whether the addresses to which people are sent back, and the one for notices, can be reached, and show a certificate that is valid.
 * What they answer without a code says nothing. Answers whether there was any to look at.
 */
export const check = Effect.fn("Applications.check")(function* (id: ApplicationId) {
  const { noticeAddress, returnAddresses } = yield* asked(applicationOf(id));
  const { ask } = yield* Links;
  // To where people return without encryption is on the computer of their browser, where only that can go.
  const returning = Array.map(returnAddresses, (address) => new URL(address));
  const away = [
    ...Array.filter(returning, ({ protocol }) => protocol === "https:"),
    ...Array.map(Array.fromNullishOr(noticeAddress), (address) => new URL(address)),
  ];
  yield* Effect.forEach(away, ask, { discard: true });
  return Array.isReadonlyArrayNonEmpty(away);
});

/** Counts how it ended that a program sent somebody here. */
const ended = (id: ApplicationId, end: SignInEnd) => Tallies.use(({ signIn }) => signIn(id, end));

/** Whoever enters an address to which nothing would ever go learns it now, and not once nobody is signed out there. */
const stored = Effect.fnUntraced(function* (input: ApplicationInput) {
  const { address, noticeAddress } = input;
  const hindrance = noticeAddress === null ? null : yield* Reach.use(({ hindranceOf }) => hindranceOf(noticeAddress));
  if (hindrance !== null) return yield* refuse(hindrance);
  return { ...input, address: address.href, noticeAddress: noticeAddress?.href ?? null };
});

export const add = Effect.fn("Applications.add")(function* (input: ApplicationInput) {
  const writer = yield* Writer;
  yield* SigningKeys.prepare;
  const { id } = yield* known(
    first(
      writer
        .insert(applications)
        .values(yield* stored(input))
        .returning({ id: applications.id }),
    ),
  );
  yield* audit({ _tag: "RecordSaved", record: "application", name: input.name });
  if (!input.keepsSecret) return { clientId: id, secret: null };
  const { digest, token } = yield* Tokens.make;
  yield* Secrets.keep({ applicationId: id, digest });
  return { clientId: id, secret: token };
});

export const edit = Effect.fn("Applications.edit")(function* (id: ApplicationId, input: ApplicationInput) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer
        .update(applications)
        .set(yield* stored(input))
        .where(eq(applications.id, id))
        .returning(),
    ),
  );
  if (!input.keepsSecret) yield* Secrets.endAll({ applicationId: id });
  yield* audit({ _tag: "RecordSaved", record: "application", name: input.name });
});

/** A program whose secrets are to change, held so that nobody else changes them meanwhile. */
const held = Effect.fnUntraced(function* (id: ApplicationId) {
  const writer = yield* Writer;
  return yield* asked(first(writer.select().from(applications).where(eq(applications.id, id)).for("update")));
});

/** Gives a program a new secret, unless it can keep none. */
export const replaceSecret = Effect.fn("Applications.replaceSecret")(function* (
  id: ApplicationId,
  replacement: Replacement,
) {
  const { keepsSecret, name } = yield* held(id);
  if (!keepsSecret) return yield* new NotFound();
  const { digest, token } = yield* Tokens.make;
  yield* Secrets.replace({ applicationId: id, digest }, replacement);
  yield* audit({ _tag: "ApplicationSecretRenewed", name });
  return { clientId: id, secret: token };
});

export const endSecret = Effect.fn("Applications.endSecret")(function* (id: ApplicationId, secret: SecretId) {
  const { name } = yield* held(id);
  yield* Secrets.end({ applicationId: id }, secret);
  yield* audit({ _tag: "RecordSaved", record: "application", name });
});

/** Forgets a program, and what people had allowed it. */
export const remove = Effect.fn("Applications.remove")(function* (id: ApplicationId) {
  const writer = yield* Writer;
  const { name } = yield* asked(first(writer.delete(applications).where(eq(applications.id, id)).returning()));
  yield* audit({ _tag: "RecordDeleted", record: "application", name });
});

// Sending someone here, and back.

/**
 * What a program asks for when it sends someone here. What wsctl does not know it leaves alone, as the standard says.
 */
const Asked = Schema.Struct({
  client_id: Schema.String,
  redirect_uri: Schema.optional(Schema.String),
  response_type: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
  nonce: Schema.optional(Schema.String),
  code_challenge: Schema.optional(Schema.String),
  code_challenge_method: Schema.optional(Schema.String),
  prompt: Schema.optional(Schema.String),
  max_age: Schema.optional(Schema.String),
  request: Schema.optional(Schema.String),
  request_uri: Schema.optional(Schema.String),
});

/** What someone is asked about, sealed while they sign in or decide. */
const Pending = Schema.Struct({
  applicationId: ApplicationId,
  returnAddress: Schema.String,
  scopes: Schema.Array(Scope),
  state: Schema.NullOr(Schema.String),
  nonce: Schema.NullOr(Schema.String),
  challenge: Schema.NullOr(Schema.String),
  /** Whether the program wants them to be asked again. */
  isAskedAgain: Schema.Boolean,
  /** Since when they have to have shown who they are, for the program to be sure that it is them. */
  shownSince: Schema.Int,
  until: Schema.Int,
});
type Pending = typeof Pending.Type;
const PendingJson = Schema.fromJsonString(Pending);

/** Where a program goes on, the page that asks someone first, or the one that says why nobody gets any further. */
export interface Authorization {
  readonly _tag: "Back" | "Ask" | "Stopped";
  readonly url: URL;
}

const wordsOf = (text: string | undefined) => Array.filter(String.split(" ")(text ?? ""), String.isNonEmpty);

/** What a program shows later to prove that it asked for the code: 43 to 128 characters, as the standard says. */
const isProofLike = (text: string) => /^[\w.~-]{43,128}$/.test(text);

/** Nothing that a program sends along may make the question too long for an address. */
const isShort = (text: string | undefined) => text === undefined || text.length <= 1000;

const leadingTo = (address: string, parameters: Readonly<Record<string, string | null>>) => {
  const url = new URL(address);
  Array.forEach(Record.toEntries(parameters), ([name, value]) => {
    if (value !== null) url.searchParams.set(name, value);
  });
  return url;
};

const backTo = (returnAddress: string, parameters: Readonly<Record<string, string | null>>) =>
  Effect.map(issuer, (iss) => leadingTo(returnAddress, { ...parameters, iss }));

const applicationOf = (id: ApplicationId) =>
  Database.use(({ read }) => read.query.applications.findFirst({ where: { id } }));

/** The program that names itself. */
const namedBy = (name: string | undefined) =>
  Option.match(Schema.decodeUnknownOption(ApplicationId)(name), {
    onNone: () => Effect.undefined,
    onSome: applicationOf,
  });

const consentOf = (applicationId: ApplicationId, userId: UserId) =>
  Database.use(({ read }) => read.query.consents.findFirst({ where: { applicationId, userId } }));

/**
 * Whether they have shown who they are, and lately enough for the program. Whoever was only let in here, or has made an
 * account with an order, would be somebody whole there.
 */
const isShownFor = ({ shownSince }: Pending, shown: Shown | null): shown is Shown =>
  shown !== null && shown.at.epochMilliseconds >= shownSince;

/** Whether someone has allowed a program what it asks for now. */
const isAllowed = Effect.fnUntraced(function* (pending: Pending, userId: UserId) {
  const consent = yield* consentOf(pending.applicationId, userId);
  return (
    !pending.isAskedAgain &&
    consent !== undefined &&
    Array.every(pending.scopes, (scope) => Array.contains(consent.scopes, scope))
  );
});

const seal = Effect.fnUntraced(function* (pending: Pending) {
  const text = yield* Effect.orDie(Schema.encodeEffect(PendingJson)(pending));
  const sealed = yield* Vault.use((vault) => vault.seal("application", Redacted.make(text)));
  const page = yield* consentPage(Base64Url.encode(sealed));
  return { _tag: "Ask", url: page } satisfies Authorization;
});

/** Gives a program a code for someone, and sends them back with it. */
const grant = Effect.fnUntraced(function* (pending: Pending, userId: UserId, shown: Shown) {
  const writer = yield* Writer;
  const now = yield* DateTime.now;
  const { digest, token } = yield* Tokens.make;
  const { applicationId, challenge, nonce, returnAddress, scopes } = pending;
  yield* writer
    .update(consents)
    .set({ lastUsedAt: now })
    .where(and(eq(consents.applicationId, applicationId), eq(consents.userId, userId)));
  const { noticeAddress } = yield* known(applicationOf(applicationId));
  yield* writer.insert(authorizations).values({
    code: digest,
    applicationId,
    userId,
    visitId: noticeAddress === null ? null : yield* ApplicationVisits.note(applicationId, userId, shown.sessionId),
    scopes,
    returnAddress,
    nonce,
    challenge,
    signedInAt: shown.at,
    expiresAt: DateTime.addDuration(now, lifeOfCode),
  });
  return yield* backTo(returnAddress, { code: Redacted.value(token), state: pending.state });
});

/** Nobody gets any further, and reads why. */
const stopped = (why: Obstacle) => Effect.map(obstaclePage(why), (url): Authorization => ({ _tag: "Stopped", url }));

/**
 * Answers a program that sends someone here, who may have shown at some moment
 * who they are. Until it is sure which program it is and that the address to go
 * back to is its own, nobody is sent anywhere.
 */
export const authorize = Effect.fn("Applications.authorize")(function* (
  parameters: Readonly<Record<string, string>>,
  person: UserSession | null,
  shown: Shown | null,
) {
  // A program that is not known gets nobody back.
  const asking = Option.getOrUndefined(Schema.decodeUnknownOption(Asked)(parameters));
  const application = yield* namedBy(asking?.client_id);
  if (application === undefined) return yield* stopped("application");
  if (asking?.redirect_uri === undefined || !Array.contains(application.returnAddresses, asking.redirect_uri)) {
    yield* ended(application.id, "address");
    return yield* stopped("address");
  }

  const { redirect_uri: returnAddress } = asking;
  /** What went wrong is told in the words of the standard, and more of it in English to whoever writes the program. */
  const back = (error: string, error_description: string) =>
    Effect.map(
      backTo(returnAddress, { error, error_description, state: asking.state ?? null }),
      (url): Authorization => ({ _tag: "Back", url }),
    );
  const wrong = (error: string, why: string) => Effect.andThen(ended(application.id, "request"), back(error, why));
  const scopes = Array.filter(Scope.literals, (scope) => Array.contains(wordsOf(asking.scope), scope));
  const prompts = wordsOf(asking.prompt);
  const isSilent = Array.contains(prompts, "none");
  const challenge = asking.code_challenge ?? null;
  if (asking.request !== undefined) {
    return yield* wrong("request_not_supported", "Send each parameter on its own, not in request.");
  }
  if (asking.request_uri !== undefined) {
    return yield* wrong("request_uri_not_supported", "Send each parameter on its own, not behind request_uri.");
  }
  if (asking.response_type !== "code") {
    return yield* wrong("unsupported_response_type", "response_type has to be code.");
  }
  if (!Array.contains(scopes, "openid")) return yield* wrong("invalid_scope", "The scope openid is missing.");
  if (!application.keepsSecret && challenge === null) {
    return yield* wrong("invalid_request", "An application without a secret has to send a code_challenge with S256.");
  }
  const isChallenge =
    challenge === null
      ? asking.code_challenge_method === undefined
      : asking.code_challenge_method === "S256" && isProofLike(challenge);
  if (!isChallenge) {
    return yield* wrong("invalid_request", "code_challenge has to be a SHA-256 in base64url, with the method S256.");
  }
  if (isSilent && prompts.length > 1) return yield* wrong("invalid_request", "prompt has none and something else.");
  if (asking.max_age !== undefined && !/^\d{1,9}$/.test(asking.max_age)) {
    return yield* wrong("invalid_request", "max_age has to be a number of seconds.");
  }
  if (!isShort(asking.state) || !isShort(asking.nonce)) {
    return yield* wrong("invalid_request", "state and nonce may have 1000 characters each.");
  }

  const now = yield* DateTime.now;
  const oldest =
    asking.max_age === undefined ? 0 : DateTime.subtract(now, { seconds: +asking.max_age }).epochMilliseconds;
  const pending: Pending = {
    applicationId: application.id,
    returnAddress,
    scopes,
    state: asking.state ?? null,
    nonce: asking.nonce ?? null,
    challenge,
    isAskedAgain: Array.contains(prompts, "consent"),
    shownSince: Array.contains(prompts, "login") ? now.epochMilliseconds : oldest,
    until: DateTime.addDuration(now, lifeOfQuestion).epochMilliseconds,
  };
  // Who still has to set up a second step does that first, on the way.
  if (person === null || person.needsSecondStep || !isShownFor(pending, shown)) {
    return isSilent
      ? yield* back("login_required", "Nobody is signed in here as this asks for.")
      : yield* seal(pending);
  }
  if (yield* isAllowed(pending, person.id)) {
    return { _tag: "Back", url: yield* operation(grant(pending, person.id, shown)) } satisfies Authorization;
  }
  return isSilent
    ? yield* back("consent_required", "Whoever is signed in has not allowed this yet.")
    : yield* seal(pending);
});

/** What a browser has brought back, if wsctl sealed it for that and it is not over. */
const unsealed = Effect.fnUntraced(function* <A extends { readonly until: number }>(
  purpose: "application" | "signOut",
  shape: Schema.Codec<A, string>,
  request: string,
) {
  const sealed = Result.getOrUndefined(Base64Url.decode(request));
  const text = sealed === undefined ? Option.none() : yield* Vault.use((vault) => vault.tryOpen(purpose, sealed));
  const now = yield* DateTime.now;
  return yield* Effect.mapError(
    Effect.fromOption(
      Option.filter(
        Option.flatMap(text, (plain) => Schema.decodeOption(shape)(Redacted.value(plain))),
        ({ until }) => until > now.epochMilliseconds,
      ),
    ),
    () => new NotFound(),
  );
});

/**
 * The question that a browser has brought back, and the program that asked it, if that still names the address to which it
 * leads. Staff may have taken that away since it was sealed.
 */
const opened = Effect.fnUntraced(function* (request: string) {
  const pending = yield* unsealed("application", PendingJson, request);
  const application = yield* asked(applicationOf(pending.applicationId));
  return Array.contains(application.returnAddresses, pending.returnAddress)
    ? { pending, application }
    : yield* new NotFound();
});

/** The groups of a program in which somebody is. */
const groupsOf = Effect.fnUntraced(function* ({ groups }: Application, userId: UserId) {
  const { customerGroups, products } = yield* OwnAccounts.holdings(userId);
  const isIn = (group: Application["groups"][number]) =>
    Array.isReadonlyArrayNonEmpty(Array.intersection(group.products, products)) ||
    Array.some(customerGroups, (id) => id !== null && Array.contains(group.customerGroups, id));
  return Array.dedupe(Array.map(Array.filter(groups, isIn), ({ name }) => name));
});

/** What a program learns of someone, as far as they allowed it. They see the same before they do. */
const claimsOf = Effect.fnUntraced(function* (
  application: Application,
  user: Pick<typeof users.$inferSelect, "email" | "id" | "language" | "name" | "verifiedAt">,
  scopes: ReadonlyArray<Scope>,
) {
  const isFor = (scope: Scope) => Array.contains(scopes, scope);
  return {
    sub: user.id,
    ...(isFor("profile") ? { name: user.name, locale: user.language } : {}),
    ...(isFor("email") ? { email: user.email, email_verified: user.verifiedAt !== null } : {}),
    ...(isFor("groups") ? { groups: yield* groupsOf(application, user.id) } : {}),
  } satisfies Claims;
});

/** Which program asks somebody to sign in, who may still be a stranger. */
export const arrival = Effect.fn("Applications.arrival")(function* (request: string) {
  const { application } = yield* opened(request);
  return { name: application.name, address: new URL(application.address) } satisfies SignInAsked;
});

/** What someone is asked, whether they have allowed it already, and whether they have to sign in again for it. */
export const question = Effect.fn("Applications.question")(function* (
  request: string,
  userId: UserId,
  shown: Shown | null,
) {
  const { application, pending } = yield* opened(request);
  const { address, name } = application;
  const user = yield* asked(Database.use(({ read }) => read.query.users.findFirst({ where: { id: userId } })));
  return {
    name,
    address: new URL(address),
    claims: yield* claimsOf(application, user, pending.scopes),
    isLasting: Array.contains(pending.scopes, "offline_access"),
    isAllowed: yield* isAllowed(pending, userId),
    isShown: isShownFor(pending, shown),
  } satisfies ConsentView;
});

/** Lets the program learn what it asked for, and sends them back to it. */
export const allow = Effect.fn("Applications.allow")(function* (request: string, userId: UserId, shown: Shown | null) {
  const writer = yield* Writer;
  const person: Person = { _tag: "User", id: userId };
  const login = yield* Logins.holdProven(person);
  const { settings } = yield* Office;
  // Who still has to set up a second step does that first, here as on the way.
  if (settings.customerSecondStep && !Logins.isTwoStep(login)) return yield* refuse("second_step_missing");
  const { application, pending } = yield* opened(request);
  if (!isShownFor(pending, shown)) return yield* refuse("sign_in_expired");
  const { applicationId } = pending;
  const { name } = application;
  const before = yield* consentOf(applicationId, userId);
  const scopes = Array.union(before?.scopes ?? [], pending.scopes);
  if (before === undefined || scopes.length > before.scopes.length) {
    yield* writer
      .insert(consents)
      .values({ applicationId, userId, scopes })
      .onConflictDoUpdate({ target: [consents.applicationId, consents.userId], set: { scopes } });
    yield* auditPerson(person, { _tag: "ApplicationAllowed", name });
    yield* SecondSteps.tell(person, "application_allowed");
  }
  return { url: (yield* grant(pending, userId, shown)).href };
});

/** Sends someone back to the program, which learns that they did not want it. */
export const deny = Effect.fn("Applications.deny")(function* (request: string) {
  const { applicationId, returnAddress, state } = (yield* opened(request)).pending;
  yield* ended(applicationId, "denied");
  return {
    url: (yield* backTo(returnAddress, { error: "access_denied", error_description: "They do not want it.", state }))
      .href,
  };
});

// What a program asks for afterwards.

const IdToken = Schema.Struct({
  ...Claims.fields,
  iss: Schema.String,
  aud: Schema.String,
  exp: Schema.Int,
  iat: Schema.Int,
  auth_time: Schema.Int,
  nonce: Schema.optionalKey(Schema.String),
  /** Under which it is told that somebody is not signed in any more. */
  sid: Schema.optionalKey(Schema.String),
});

/**
 * What a program is told that asked wrongly: the word of the standard, and what is wrong in English for whoever writes it, in
 * the characters that the standard allows. It tells nothing that would help somebody with a code that is not theirs, as a code
 * is worth nothing any more once it was shown with something wrong.
 */
export interface Wrong {
  readonly error:
    | "invalid_request"
    | "invalid_client"
    | "invalid_grant"
    | "invalid_scope"
    | "invalid_token"
    | "unsupported_grant_type";
  readonly error_description: string;
}

const wrongly = (error: Wrong["error"], error_description: string): Wrong => ({ error, error_description });

export const TokenAnswer = Schema.Struct({
  access_token: Schema.String,
  token_type: Schema.Literal("Bearer"),
  expires_in: Schema.Int,
  id_token: Schema.String,
  /** With which the program gets new ones, once. */
  refresh_token: Schema.optionalKey(Schema.String),
  scope: Schema.String,
});

/** What a program sends to change a code or to renew its tokens, and to say that it needs one no more. */
const Sent = Schema.Struct({
  grant_type: Schema.optional(Schema.String),
  code: Schema.optional(Schema.String),
  redirect_uri: Schema.optional(Schema.String),
  code_verifier: Schema.optional(Schema.String),
  refresh_token: Schema.optional(Schema.String),
  scope: Schema.optional(Schema.String),
  token: Schema.optional(Schema.String),
  client_id: Schema.optional(Schema.String),
  client_secret: Schema.optional(Schema.String),
});
type Sent = typeof Sent.Type;

const decoder = new TextDecoder();

/** Who says that they are a program, and the secret that they show, if any: in the header, or else in the form. */
const credentialsOf = (form: Sent, authorization: string | undefined) => {
  if (authorization === undefined) {
    return form.client_id === undefined ? undefined : { id: form.client_id, secret: form.client_secret ?? "" };
  }
  const [scheme, encoded = ""] = String.split(" ")(authorization);
  const text = Result.match(Base64.decode(encoded), {
    onFailure: () => "",
    onSuccess: (bytes) => decoder.decode(bytes),
  });
  const colon = Option.getOrUndefined(String.indexOf(":")(text));
  // A program shows itself in one way only.
  return String.toLowerCase(scheme) !== "basic" || colon === undefined || form.client_secret !== undefined
    ? undefined
    : { id: String.slice(0, colon)(text), secret: String.slice(colon + 1)(text) };
};

/** The program that has shown one of its secrets, and which of them that was, or one that has none to show. */
const clientOf = Effect.fnUntraced(function* (credentials: { readonly id: string; readonly secret: string }) {
  const application = yield* namedBy(credentials.id);
  if (application === undefined) return undefined;
  if (!application.keepsSecret && credentials.secret === "") return { application, secretId: null };
  const shown = yield* Tokens.digestOf(Redacted.make(credentials.secret));
  const secret = Option.getOrUndefined(
    Array.findFirst(yield* Secrets.digestsOf(application.id), ({ digest }) => isSame(shown, digest)),
  );
  if (secret !== undefined) return { application, secretId: secret.id };
  yield* ended(application.id, "secret");
  return undefined;
});

/** What a program sends, and which one it is. */
const sentBy = Effect.fnUntraced(function* (
  fields: Readonly<Record<string, string>>,
  authorization: string | undefined,
) {
  const form = Option.getOrUndefined(Schema.decodeOption(Sent)(fields));
  if (form?.client_id === undefined && authorization === undefined) {
    const how = "client_id is missing. It belongs in the form or, as Basic, in the header Authorization.";
    return Result.fail(wrongly("invalid_request", how));
  }
  const credentials = form === undefined ? undefined : credentialsOf(form, authorization);
  if (form === undefined || credentials === undefined) {
    const how =
      "client_id and client_secret belong in the form or, as Basic, in the header Authorization, not in both.";
    return Result.fail(wrongly("invalid_request", how));
  }
  const client = yield* clientOf(credentials);
  return client === undefined
    ? Result.fail(wrongly("invalid_client", "There is no such client_id, or client_secret is none of its secrets."))
    : Result.succeed({ ...client, form });
});

/** Whether what the program shows now belongs to what it showed when it asked for the code. */
const isProven = Effect.fnUntraced(function* (challenge: string | null, verifier: string | undefined) {
  if (challenge === null) return verifier === undefined;
  if (verifier === undefined || !isProofLike(verifier)) return false;
  const hashed = yield* Digest.Digest.use((digest) => digest.digest(Digest.sha256, new TextEncoder().encode(verifier)));
  return isSame(Redacted.make(Base64Url.encode(hashed)), Redacted.make(challenge));
});

type SignIn = typeof authorizations.$inferSelect;

/** What a program renews its tokens with: which sign-in it is about, and what is good once. */
const renewalOf = (token: string) => {
  const [signIn, secret = ""] = String.split(".")(token);
  return Option.map(Schema.decodeOption(AuthorizationId)(signIn), (id) => ({ id, secret: Redacted.make(secret) }));
};

/** What a program has of a sign-in, held so that whoever shows the same at the same moment comes after. */
const holdSignIn = Effect.fnUntraced(function* ({ id }: Application, which: SQL) {
  const writer = yield* Writer;
  const isTheirs = and(eq(authorizations.applicationId, id), which);
  return yield* first(writer.select().from(authorizations).where(isTheirs).for("update"));
});

/** Ends all that a program has from one sign-in. */
const drop = ({ id }: Pick<SignIn, "id">) =>
  Writer.use((writer) => writer.delete(authorizations).where(eq(authorizations.id, id)));

/** Gives a program tokens, and what it renews them with if it may go on while nobody is there. */
const issue = Effect.fnUntraced(function* (application: Application, signIn: SignIn, nonce: string | null) {
  const writer = yield* Writer;
  const now = yield* DateTime.now;
  const { id, redeemedAt, scopes, signedInAt, userId, visitId } = signIn;
  const user = yield* known(first(writer.select().from(users).where(eq(users.id, userId))));
  const access = yield* Tokens.make;
  const renewal = Array.contains(scopes, "offline_access") ? yield* Tokens.make : null;
  yield* writer.insert(accessTokens).values({
    digest: access.digest,
    authorizationId: id,
    expiresAt: DateTime.addDuration(now, lifeOfToken),
  });
  yield* writer
    .update(authorizations)
    .set({
      redeemedAt: redeemedAt ?? now,
      renewal: renewal?.digest ?? null,
      expiresAt: DateTime.addDuration(now, renewal === null ? lifeOfToken : lifeOfRenewal),
    })
    .where(eq(authorizations.id, id));
  const seconds = Math.floor(now.epochMilliseconds / 1000);
  const idToken = yield* Effect.orDie(
    Jwt.sign(
      IdToken,
      {
        ...(yield* claimsOf(application, user, scopes)),
        iss: yield* issuer,
        aud: application.id,
        iat: seconds,
        exp: seconds + Duration.toSeconds(lifeOfToken),
        auth_time: Math.floor(signedInAt.epochMilliseconds / 1000),
        ...(nonce === null ? {} : { nonce }),
        ...(visitId === null ? {} : { sid: visitId }),
      },
      yield* SigningKeys.signing,
    ),
  );
  return {
    access_token: Redacted.value(access.token),
    token_type: "Bearer" as const,
    expires_in: Duration.toSeconds(lifeOfToken),
    id_token: Redacted.value(idToken),
    ...(renewal === null ? {} : { refresh_token: `${id}.${Redacted.value(renewal.token)}` }),
    scope: Array.join(scopes, " "),
  };
});

/** Why a program gets nothing: what it is told, and what is counted, unless it is nobody's mistake. */
const refused = (end: SignInFailure | null, why: string, error: Wrong["error"] = "invalid_grant") =>
  Result.fail({ end, wrong: wrongly(error, why) });

/** Changes a code for tokens. */
const redeem = Effect.fnUntraced(function* (application: Application, form: Sent, code: string) {
  const digest = yield* Tokens.digestOf(Redacted.make(code));
  const signIn = yield* holdSignIn(application, eq(authorizations.code, digest));
  if (signIn === undefined) return refused("code", "There is no such code, or it has ended.");
  const { challenge, expiresAt, nonce, redeemedAt, returnAddress } = signIn;
  const why =
    redeemedAt !== null
      ? "The code was used before. All that came of it has ended."
      : DateTime.isLessThanOrEqualTo(expiresAt, yield* DateTime.now)
        ? `The code is over. It works for ${Duration.toMinutes(lifeOfCode)} minutes.`
        : returnAddress !== form.redirect_uri
          ? "redirect_uri is not the one with which the code was asked for."
          : (application.keepsSecret || challenge !== null) && (yield* isProven(challenge, form.code_verifier))
            ? null
            : "code_verifier does not belong to the code_challenge with which the code was asked for.";
  if (why === null) return Result.succeed(yield* issue(application, signIn, nonce));
  // Nobody gets anything with it any more, and whoever has got something with it loses that.
  yield* drop(signIn);
  return refused(redeemedAt === null ? "code" : "again", why);
});

/** Gives a program new tokens for what is good once. */
const renew = Effect.fnUntraced(function* (application: Application, form: Sent, token: string) {
  const shown = Option.getOrUndefined(renewalOf(token));
  const signIn = shown === undefined ? undefined : yield* holdSignIn(application, eq(authorizations.id, shown.id));
  // It was withdrawn, or is over. That is nobody's mistake.
  const gone = "There is no such refresh_token, or it has ended. They have to sign in again.";
  if (shown === undefined || signIn === undefined || signIn.renewal === null) return refused(null, gone);
  if (DateTime.isLessThanOrEqualTo(signIn.expiresAt, yield* DateTime.now)) return refused(null, gone);
  if (!isSame(yield* Tokens.digestOf(shown.secret), signIn.renewal)) {
    // The program has a newer one, or whoever has that is not the program.
    yield* drop(signIn);
    return refused("again", "This refresh_token was used before. All that came of the sign-in has ended.");
  }
  const { settings } = yield* Office;
  const login = yield* Logins.byPerson({ _tag: "User", id: signIn.userId });
  // Whoever has to set up a second step by now does that first, as for signing in.
  if (settings.customerSecondStep && !Logins.isTwoStep(login)) {
    return refused(null, "They have to sign in again, and set up a second step for it.");
  }
  // It may ask for less, but gets all the same what they have allowed. More needs their word.
  const isWithin = Array.every(wordsOf(form.scope), (scope) => Array.some(signIn.scopes, (one) => one === scope));
  if (!isWithin) return refused(null, "scope has more than they have allowed.", "invalid_scope");
  return Result.succeed(yield* issue(application, signIn, null));
});

/**
 * Gives a program tokens for a code, or for what it renews them with. What is shown a second time ends all that the program
 * has from that sign-in, as somebody else has it.
 */
export const exchange = Effect.fn("Applications.exchange")(function* (
  fields: Readonly<Record<string, string>>,
  authorization: string | undefined,
) {
  const sent = yield* sentBy(fields, authorization);
  if (Result.isFailure(sent)) return Result.fail(sent.failure);
  const { application, form, secretId } = sent.success;
  const { code, grant_type, refresh_token } = form;
  const isRenewal = grant_type === "refresh_token";
  if (!isRenewal && grant_type !== "authorization_code") {
    const why = "grant_type has to be authorization_code or refresh_token.";
    return Result.fail(wrongly(grant_type === undefined ? "invalid_request" : "unsupported_grant_type", why));
  }
  const attempt = isRenewal
    ? refresh_token === undefined
      ? undefined
      : renew(application, form, refresh_token)
    : code === undefined || form.redirect_uri === undefined
      ? undefined
      : redeem(application, form, code);
  if (attempt === undefined) {
    return Result.fail(
      wrongly("invalid_request", isRenewal ? "refresh_token is missing." : "code or redirect_uri is missing."),
    );
  }
  const noted = secretId === null ? Effect.void : Secrets.used(secretId);
  const outcome = yield* operation(Effect.andThen(noted, attempt));
  // To renew something is no sign-in.
  const end = Result.isFailure(outcome) ? outcome.failure.end : isRenewal ? null : "done";
  if (end !== null) yield* ended(application.id, end);
  return Result.mapError(outcome, ({ wrong }) => wrong);
});

/**
 * Ends a token that a program needs no more, as when somebody signs out there: what it renews its tokens with takes all of
 * that sign-in along. It is not told whether there was one, and nothing happens to those of other programs.
 */
export const revoke = Effect.fn("Applications.revoke")(function* (
  fields: Readonly<Record<string, string>>,
  authorization: string | undefined,
) {
  const sent = yield* sentBy(fields, authorization);
  if (Result.isFailure(sent)) return Result.fail(sent.failure);
  const { application, form, secretId } = sent.success;
  const { token } = form;
  if (token === undefined) return Result.fail(wrongly("invalid_request", "token is missing."));
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      if (secretId !== null) yield* Secrets.used(secretId);
      const isTheirs = eq(authorizations.applicationId, application.id);
      const renewal = renewalOf(token);
      if (Option.isSome(renewal)) {
        yield* writer.delete(authorizations).where(and(eq(authorizations.id, renewal.value.id), isTheirs));
        return;
      }
      const digest = yield* Tokens.digestOf(Redacted.make(token));
      const its = and(eq(authorizations.id, accessTokens.authorizationId), isTheirs);
      yield* writer
        .delete(accessTokens)
        .where(and(eq(accessTokens.digest, digest), exists(writer.select().from(authorizations).where(its))));
    }),
  );
  return Result.succeed({});
});

/** What a program learns with a token that has not run out. */
export const userinfo = Effect.fn("Applications.userinfo")((token: Redacted.Redacted) =>
  inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const digest = yield* Tokens.digestOf(token);
      const found = yield* first(
        read
          .select({ scopes: authorizations.scopes, user: users, application: applications })
          .from(accessTokens)
          .innerJoin(authorizations, eq(authorizations.id, accessTokens.authorizationId))
          .innerJoin(applications, eq(applications.id, authorizations.applicationId))
          .innerJoin(users, eq(users.id, authorizations.userId))
          .where(and(eq(accessTokens.digest, digest), gt(accessTokens.expiresAt, yield* DateTime.now))),
      );
      return found === undefined
        ? Option.none<Claims>()
        : Option.some<Claims>(yield* claimsOf(found.application, found.user, found.scopes));
    }),
  ),
);

// Signing out here because a program asks for it.

const AskedToSignOut = Schema.Struct({
  client_id: Schema.optional(Schema.String),
  id_token_hint: Schema.optional(Schema.String),
  post_logout_redirect_uri: Schema.optional(Schema.String),
  state: Schema.optional(Schema.String),
});

/** What a program wants, sealed on the way to the page that asks whoever is there. */
const Parting = Schema.Struct({
  applicationId: Schema.NullOr(ApplicationId),
  /** Where they go on, if it is one of the addresses of the program for that. */
  address: Schema.NullOr(Schema.String),
  state: Schema.NullOr(Schema.String),
  userId: Schema.NullOr(UserId),
  until: Schema.Int,
});
const PartingJson = Schema.fromJsonString(Parting);

/** Whether a program has registered an address for whoever has signed out. */
const isWayOut = (application: Application | undefined, address: string) =>
  application !== undefined && Array.contains(application.signOutAddresses, address);

/** Whom wsctl has told a program about, and which one, by a token that it has signed itself. */
const hinted = Effect.fnUntraced(function* (token: string) {
  const { keys } = yield* SigningKeys.published;
  return yield* Jwt.verifyWithKeySet(Schema.Struct({ sub: UserId, aud: ApplicationId }), token, {
    algorithms: [SigningKeys.algorithm],
    issuer: yield* issuer,
    // Programs keep it for longer than it is good for signing in, and it only says whom they mean.
    clockTolerance: lifeOfHint,
  }).pipe(
    Effect.provideServiceEffect(Jwks.Jwks, Jwks.makeLocal({ keys })),
    Effect.map(({ claims }) => claims),
    Effect.option,
  );
});

/**
 * Leads whom a program sends here to sign out to the page where they do that. A link alone signs nobody out, as anybody can
 * make one, and nobody is sent on to an address that the program has not registered.
 */
export const partingFor = Effect.fn("Applications.partingFor")(function* (
  parameters: Readonly<Record<string, string>>,
) {
  const asking = Option.getOrUndefined(Schema.decodeOption(AskedToSignOut)(parameters));
  const token = asking?.id_token_hint;
  const hint = token === undefined ? undefined : Option.getOrUndefined(yield* hinted(token));
  const application = yield* namedBy(asking?.client_id ?? hint?.aud);
  const address = asking?.post_logout_redirect_uri;
  const until = DateTime.addDuration(yield* DateTime.now, lifeOfQuestion).epochMilliseconds;
  const text = yield* Effect.orDie(
    Schema.encodeEffect(PartingJson)({
      applicationId: application?.id ?? null,
      address: address !== undefined && isWayOut(application, address) ? address : null,
      state: isShort(asking?.state) ? (asking?.state ?? null) : null,
      // What it was told about somebody by another program says nothing here.
      userId: hint !== undefined && hint.aud === application?.id ? hint.sub : null,
      until,
    }),
  );
  const sealed = yield* Vault.use((vault) => vault.seal("signOut", Redacted.make(text)));
  return yield* signOutPage(Base64Url.encode(sealed));
});

/** Which program asks somebody to sign out, if it says that, whom it means, and where they go on. */
export const parting = Effect.fn("Applications.parting")(function* (request: string) {
  const { address, applicationId, state, userId } = yield* unsealed("signOut", PartingJson, request);
  const application = applicationId === null ? undefined : yield* applicationOf(applicationId);
  return {
    application: application === undefined ? null : { name: application.name, address: new URL(application.address) },
    // Staff may have taken it away meanwhile.
    url: address !== null && isWayOut(application, address) ? leadingTo(address, { state }).href : null,
    userId,
  } satisfies SignOutAsked;
});

// What someone has allowed.

export const allowed = Effect.fn("Applications.allowed")(function* (userId: UserId) {
  const { read } = yield* Database;
  const found = yield* read
    .select({
      id: applications.id,
      name: applications.name,
      address: applications.address,
      scopes: consents.scopes,
      allowedAt: consents.createdAt,
      lastUsedAt: consents.lastUsedAt,
    })
    .from(consents)
    .innerJoin(applications, eq(applications.id, consents.applicationId))
    .where(eq(consents.userId, userId))
    .orderBy(applications.name);
  return Array.map(found, (application) => ({ ...application, address: new URL(application.address) }));
});

/** Withdraws what someone had allowed a program. Its tokens do not work any more. */
export const withdraw = Effect.fn("Applications.withdraw")(function* (userId: UserId, id: ApplicationId) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer
        .delete(consents)
        .where(and(eq(consents.applicationId, id), eq(consents.userId, userId)))
        .returning(),
    ),
  );
  yield* ApplicationVisits.endAt(id, userId);
  const { name } = yield* known(applicationOf(id));
  yield* auditPerson({ _tag: "User", id: userId }, { _tag: "ApplicationWithdrawn", name });
});
