/**
 * Signing in with an account at another service. Whoever sets out gets a
 * sealed note in a cookie, which binds the visit to the browser, and comes
 * back with it. Someone signs in only with an account there that they have
 * connected to themselves here: an address that is the same is not enough,
 * as not every service makes sure that it is the person's.
 *
 * The service of the company knows who works there. The operator can have it
 * say who gets an account among the staff, and which role somebody has each
 * time that they come from it.
 */
import { and, eq } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, Predicate, Redacted, Result, Schema, Struct } from "effect";
import { Base64Url } from "effect/encoding";

import { CustomerRoute } from "#customer/routes";
import { Realm } from "#domain/Access";
import type { Introduction, RegistrationElsewhere } from "#domain/Accounts";
import { keyOf } from "#domain/Connections";
import { NotFound, type Refused } from "#domain/Errors";
import {
  type GroupRule,
  type JoiningElsewhere,
  type ProviderEdit,
  type ProviderInput,
  type ProviderView,
  realmOf,
  type Return,
} from "#domain/Identities";
import { IdentityProviderId, RoleId } from "#domain/Ids";
import { Language } from "#domain/Language";
import { Person } from "#domain/Person";
import type { SignUp } from "#domain/Sessions";
import type { Settings } from "#domain/Settings";
import { Email, HostName, Slug } from "#domain/Text";
import { StaffRoute } from "#staff/routes";

import * as Accounts from "./Accounts.ts";
import { Actor, asThemselves, columns } from "./Actor.ts";
import { Arrival } from "./Arrivals.ts";
import * as ConnectionSecrets from "./ConnectionSecrets.ts";
import * as ConnectionTests from "./ConnectionTests.ts";
import * as Credentials from "./Credentials.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Entrance from "./Entrance.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import * as Logins from "./Logins.ts";
import { type ModuleError, refused } from "./modules/ModuleError.ts";
import { asked, audit, auditPerson, first, inquiry, Office, operation } from "./Operation.ts";
import * as SecondSteps from "./SecondSteps.ts";
import { changedSecret } from "./security/Kept.ts";
import { type Account, OpenId } from "./security/OpenId.ts";
import { Vault } from "./security/Vault.ts";
import * as Sessions from "./Sessions.ts";
import * as SignIns from "./SignIns.ts";
import * as Site from "./Site.ts";
import * as Staff from "./Staff.ts";
import { Tallies } from "./Tallies.ts";
import * as TermsOfService from "./TermsOfService.ts";

const { identities, identityProviderRules, identityProviders } = tables;

/** Long enough to sign in at the service, and short enough that a forgotten note is of no use. */
const journey = Duration.minutes(15);

/** What somebody goes to the service for. */
const Aim = Schema.TaggedUnion({
  /** To sign in, or to get an account. */
  Enter: {},
  /** To connect the account there to themselves. */
  Connect: { person: Person },
  /** To show again that it is them, who are signed in. */
  Confirm: { person: Person },
  /** To accept the account that was made for them among the staff, with the link from a mail. */
  Join: { token: Schema.RedactedFromValue(Schema.String), name: Schema.String, language: Language },
});
type Aim = typeof Aim.Type;

/** Where someone is on the way: at the service, or back from it with what it told, and new here. */
const Stage = Schema.TaggedUnion({
  Away: {
    realm: Realm,
    slug: Slug,
    state: Schema.String,
    nonce: Schema.String,
    verifier: Schema.RedactedFromValue(Schema.String),
    /** Where they go on, or where they came from if they change their mind there. */
    next: Schema.String,
    /** The website that had led them here before. */
    from: Schema.NullOr(HostName),
    aim: Aim,
    until: Schema.Int,
  },
  Back: {
    realm: Realm,
    providerId: IdentityProviderId,
    slug: Slug,
    provider: Schema.String,
    issuer: Schema.String,
    subject: Schema.String,
    name: Schema.String,
    email: Schema.NullOr(Email),
    isVerified: Schema.Boolean,
    /** The role that the service says they have among the staff, if it is asked for that. */
    roleId: Schema.NullOr(RoleId),
    next: Schema.String,
    from: Schema.NullOr(HostName),
    until: Schema.Int,
  },
});
type Stage = typeof Stage.Type;
const StageJson = Schema.fromJsonString(Stage);

const seal = Effect.fnUntraced(function* (stage: Stage) {
  const text = yield* Effect.orDie(Schema.encodeEffect(StageJson)(stage));
  return Base64Url.encode(yield* Vault.use((vault) => vault.seal("elsewhere", Redacted.make(text))));
});

/** The stage that a browser has brought, if it is one that wsctl made and not yet over. */
const open = Effect.fnUntraced(function* (note: string | null) {
  const now = yield* DateTime.now;
  const sealed = Option.getOrNull(
    Option.flatMap(Option.fromNullOr(note), (text) => Result.getSuccess(Base64Url.decode(text))),
  );
  const opened = Predicate.isNull(sealed)
    ? Option.none()
    : yield* Vault.use((vault) => vault.tryOpen("elsewhere", sealed));
  const stage = Option.flatMap(opened, (text) => Schema.decodeOption(StageJson)(Redacted.value(text)));
  return yield* Option.match(
    Option.filter(stage, ({ until }) => until > now.epochMilliseconds),
    {
      onNone: () => refuse("sign_in_expired"),
      onSome: Effect.succeed,
    },
  );
});

const until = Effect.map(DateTime.now, (now) => DateTime.addDuration(now, journey).epochMilliseconds);

/** Where a service sends people back to. It has to know it beforehand. */
export const returnUrlOf = (realm: Realm, slug: Slug) =>
  Effect.map(Site.signInReturnPage(realm, slug), ({ href }) => href);

// The services, as staff set them up.

/** The name by which `ConnectionSecrets` knows the secret of a service. */
const secretName = "secret";

const connectionOf = (id: IdentityProviderId) => ({ _tag: "SignIn", id }) as const;

/** In the order in which they are looked at. */
const inOrder = { columns: { group: true, roleId: true }, orderBy: { position: "asc" } } as const;

export const providers = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.identityProviders.findMany({
    orderBy: { name: "asc" },
    columns: { secret: false },
    with: { rules: inOrder },
    extras: { people: ({ id }) => read.$count(identities, eq(identities.providerId, id)) },
  });
  const endings = yield* ConnectionSecrets.endings;
  return yield* Effect.forEach(found, ({ claim, demanded, issuer, realm, rules, ...provider }) =>
    Effect.map(returnUrlOf(realm, provider.slug), (returnUrl): ProviderView => ({
      ...provider,
      issuer: issuer === null ? null : new URL(issuer),
      staff: claim === null ? null : { claim, rules, demanded },
      returnUrl,
      secretEndsOn: endings.get(keyOf(connectionOf(provider.id))) ?? null,
    })),
  );
}).pipe(Effect.withSpan("Identities.providers"));

export const providerOf = Effect.fn("Identities.providerOf")(function* (id: IdentityProviderId) {
  const found = Array.findFirst(yield* providers, (one) => one.id === id);
  return yield* Effect.fromOption(found, () => new NotFound());
});

/** Whether somebody who is new makes an account with a service. The operator decides that for all ways and for each. */
const registersWith = (
  { registration }: Pick<Settings, "registration">,
  { registers }: { readonly registers: boolean },
): boolean => registers && registration !== "closed";

/** Those with which customers sign in, as the pages offer them. */
export const offered = Effect.fn("Identities.offered")(function* (settings: Pick<Settings, "registration">) {
  const { read } = yield* Database;
  const found = yield* read.query.identityProviders.findMany({
    where: { enabled: true, realm: "customer" },
    columns: { slug: true, name: true, registers: true },
    orderBy: { name: "asc" },
  });
  return Array.map(found, (service) => ({ ...service, registers: registersWith(settings, service) }));
});

/** Those with which the staff sign in. One that is demanded comes first. */
export const offeredToStaff = Effect.gen(function* () {
  const { read } = yield* Database;
  return yield* read.query.identityProviders.findMany({
    where: { enabled: true, realm: "staff" },
    columns: { slug: true, name: true, demanded: true },
    orderBy: { demanded: "desc", name: "asc" },
  });
}).pipe(Effect.withSpan("Identities.offeredToStaff"));

/** Makes sure that a service is where the operator says. That takes the network, so it comes before the operation. */
const located = Effect.fnUntraced(function* <A extends ProviderEdit>({ issuer: address, staff, ...input }: A) {
  const issuer = address?.href ?? null;
  const realm = realmOf({ staff });
  const [took] = yield* Effect.timed(OpenId.use((openId) => openId.check({ kind: input.kind, issuer, realm })));
  const { claim, demanded } = staff ?? { claim: null, demanded: false };
  return { took, provider: { ...input, issuer, realm, claim, demanded }, rules: staff?.rules ?? [] };
});

/** Whoever says how the staff get in can let in anybody, so that they have to be allowed to do that by themselves. */
export const requireStaffing = (realm: Realm) =>
  realm === "staff" ? Staff.requireOwn(["admins.change"]) : Effect.void;

/** Keeps by which groups the staff have their roles. Nobody gives out one that may do more than they may themselves. */
const keepRules = Effect.fnUntraced(function* (id: IdentityProviderId, rules: ReadonlyArray<GroupRule>) {
  const writer = yield* Writer;
  yield* Staff.requireRoles(Array.map(rules, ({ roleId }) => roleId));
  yield* writer.delete(identityProviderRules).where(eq(identityProviderRules.providerId, id));
  const values = Array.map(rules, (rule, position) => ({ ...rule, providerId: id, position }));
  if (Array.isReadonlyArrayNonEmpty(values)) yield* writer.insert(identityProviderRules).values(values);
});

/** Looks once more whether a service is where the operator says. */
export const check = Effect.fn("Identities.check")(function* (id: IdentityProviderId) {
  const { read } = yield* Database;
  const service = yield* asked(
    read.query.identityProviders.findFirst({ where: { id }, columns: { kind: true, issuer: true, realm: true } }),
  );
  yield* OpenId.use((openId) => openId.check(service));
});

export const addProvider = Effect.fn("Identities.addProvider")(function* (input: ProviderInput) {
  const { provider, rules, took } = yield* located(input);
  const { secret, secretEndsOn, ...values } = provider;
  return yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* requireStaffing(values.realm);
      const sealed = yield* Vault.use((vault) => vault.seal("provider", secret));
      const { id } = yield* asked(
        first(
          writer
            .insert(identityProviders)
            // It has to know first where it sends people back to.
            .values({ ...values, enabled: false, secret: sealed })
            .returning(),
        ),
      );
      yield* keepRules(id, rules);
      yield* audit({ _tag: "RecordSaved", record: "identity_provider", name: values.name });
      yield* ConnectionSecrets.entered(connectionOf(id), [secretName], secretEndsOn);
      yield* ConnectionTests.keep(connectionOf(id), null, took);
      return id;
    }),
  );
});

export const editProvider = Effect.fn("Identities.editProvider")(function* (
  id: IdentityProviderId,
  input: ProviderEdit,
) {
  const { provider, rules, took } = yield* located(input);
  const { secret, secretEndsOn, ...values } = provider;
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const before = yield* asked(
        first(writer.select().from(identityProviders).where(eq(identityProviders.id, id)).for("update")),
      );
      yield* requireStaffing(before.realm);
      yield* requireStaffing(values.realm);
      const isSamePlace = before.kind === values.kind && before.issuer === values.issuer;
      const changed = yield* changedSecret("provider", secret, isSamePlace);
      // The accounts that people connected are accounts at the place that it was, of customers or of the staff. Elsewhere
      // they are nobody's, and whoever has nothing else must not seem to have a way in.
      if (!isSamePlace || before.realm !== values.realm)
        yield* writer.delete(identities).where(eq(identities.providerId, id));
      yield* writer
        .update(identityProviders)
        .set({ ...values, ...changed })
        .where(eq(identityProviders.id, id));
      yield* keepRules(id, rules);
      yield* audit({ _tag: "RecordSaved", record: "identity_provider", name: values.name });
      yield* secret === undefined
        ? ConnectionSecrets.lasts(connectionOf(id), secretName, secretEndsOn)
        : ConnectionSecrets.entered(connectionOf(id), [secretName], secretEndsOn);
      yield* ConnectionTests.keep(connectionOf(id), null, took);
    }),
  );
});

/** Forgets a service, and every account there that people had connected. */
export const removeProvider = Effect.fn("Identities.removeProvider")(function* (id: IdentityProviderId) {
  const writer = yield* Writer;
  const { name, realm } = yield* asked(
    first(writer.delete(identityProviders).where(eq(identityProviders.id, id)).returning()),
  );
  yield* requireStaffing(realm);
  yield* ConnectionSecrets.forget(connectionOf(id));
  yield* audit({ _tag: "RecordDeleted", record: "identity_provider", name });
});

/** Has the staff get in without a service again. Only whoever runs wsctl does so, when it lets nobody in any more. */
export const demandNone = Effect.fn("Identities.demandNone")(function* () {
  const writer = yield* Writer;
  const changed = yield* writer
    .update(identityProviders)
    .set({ demanded: false })
    .where(eq(identityProviders.demanded, true))
    .returning({ name: identityProviders.name });
  yield* Effect.forEach(changed, ({ name }) => audit({ _tag: "RecordSaved", record: "identity_provider", name }), {
    discard: true,
  });
});

// The way there and back.

const providerBy = Effect.fnUntraced(function* (realm: Realm, slug: Slug) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const found = yield* asked(
    read.query.identityProviders.findFirst({ where: { realm, slug, enabled: true }, with: { rules: inOrder } }),
  );
  const { claim, rules, secret, ...service } = found;
  return {
    ...service,
    secret: yield* Vault.use((vault) => vault.open("provider", secret)),
    rules,
    // The groups are nobody's business if no role depends on them.
    claim: Array.isReadonlyArrayEmpty(rules) ? null : claim,
    // The rules for the accounts of customers are not for the staff.
    registers: realm === "staff" ? service.registers : registersWith(settings, service),
  };
});
type Provider = Effect.Success<ReturnType<typeof providerBy>>;

const visits: Limits.Limit = { limit: 30, window: "15 minutes" };

/**
 * Counts a way to the service or back from it. The service is asked on both, and a note can come back with any code as
 * often as somebody likes while it holds.
 */
const visiting = Effect.fnUntraced(function* (realm: Realm) {
  const ip = yield* Entrance.placeOf(realm);
  yield* Limits.allow(["elsewhere", Limits.visitorOf(ip)], visits);
});

/** Asks a service for somebody. What it says if it does not do its part is for the staff. */
const asking = <A, R>(id: IdentityProviderId, ask: Effect.Effect<A, ModuleError | Refused, R>) =>
  Effect.catchTag(ask, "ModuleError", ({ detail }) =>
    Effect.gen(function* () {
      yield* Tallies.use((tallies) => tallies.answer(id, detail));
      yield* Effect.logWarning(`Signing in with another service failed: ${detail}`);
      return yield* refuse("elsewhere_failed");
    }),
  );

/** Sends the browser to the service. Answers its address there, and the note that the browser keeps meanwhile. */
const depart = Effect.fnUntraced(function* (realm: Realm, slug: Slug, next: string, aim: Aim) {
  yield* visiting(realm);
  const service = yield* inquiry(providerBy(realm, slug));
  const returnUrl = yield* returnUrlOf(realm, slug);
  const { url, visit } = yield* asking(
    service.id,
    OpenId.use((openId) => openId.depart(service, returnUrl, aim._tag === "Confirm")),
  );
  const { from } = yield* Arrival;
  const note = yield* seal({ _tag: "Away", realm, slug, ...visit, next, from, aim, until: yield* until });
  return { url: url.href, note };
});

/** For whoever wants to sign in with the service, or make an account with it. */
export const setOut = Effect.fn("Identities.setOut")((realm: Realm, slug: Slug, next: string) =>
  inquiry(depart(realm, slug, next, { _tag: "Enter" })),
);

/** For someone who connects an account there to themselves, and goes on somewhere then. */
export const setOutToConnect = Effect.fn("Identities.setOutToConnect")((person: Person, slug: Slug, next: string) =>
  inquiry(
    Logins.byPerson(person).pipe(
      Effect.flatMap(Logins.requireProven),
      Effect.andThen(depart(Logins.realmOf(person), slug, next, { _tag: "Connect", person })),
    ),
  ),
);

/** Where somebody begins who is signed in. */
const beginningOf = (realm: Realm) => (realm === "staff" ? StaffRoute.Queue.href() : CustomerRoute.Home.href());

/** For someone who is signed in and shows there again that it is them. */
export const setOutToConfirm = Effect.fn("Identities.setOutToConfirm")((person: Person, slug: Slug) => {
  const realm = Logins.realmOf(person);
  return inquiry(depart(realm, slug, beginningOf(realm), { _tag: "Confirm", person }));
});

/** For somebody new among the staff, who accepts their account with the one that they have there. */
export const setOutToJoin = Effect.fn("Identities.setOutToJoin")(function* (
  slug: Slug,
  { language, name, token }: JoiningElsewhere,
) {
  const link = yield* inquiry(Entrance.staffLink(token));
  if (link?._tag !== "Invitation") return yield* refuse("link_expired");
  const page = StaffRoute.ChoosePassword.href({ params: { token: Redacted.value(token) } });
  return yield* inquiry(depart("staff", slug, page, { _tag: "Join", token, name, language }));
});

type Back = Omit<Extract<Stage, { readonly _tag: "Back" }>, "_tag" | "until">;

/** Who is signed in in the browser that comes back, and with which session. */
export interface Here {
  readonly person: Person;
  readonly token: Redacted.Redacted;
}

/** Those that one and the same account at a service has here: one, or none. */
const isAccount = ({ issuer, providerId, subject }: Pick<Back, "issuer" | "providerId" | "subject">) =>
  and(eq(identities.providerId, providerId), eq(identities.issuer, issuer), eq(identities.subject, subject));

/** Has somebody have the role that the service says they have, if the operator goes by that. */
const takeRole = ({ id }: Extract<Person, { readonly _tag: "Admin" }>, { provider, roleId }: Back) =>
  roleId === null ? Effect.void : Staff.follow(id, roleId, provider);

/** Notes that someone has come with their account at the service. It may have been disconnected since it was looked up. */
const use = Effect.fnUntraced(function* (person: Person, back: Back) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const used = yield* first(
    writer
      .update(identities)
      .set({ lastUsedAt: now })
      .where(and(isAccount(back), Logins.isOf(identities, person)))
      .returning(),
  );
  if (used === undefined) return yield* refuse("sign_in_expired");
  return yield* person._tag === "Admin" ? takeRole(person, back) : Effect.void;
});

/** Signs in someone who has shown who they are at the service, unless they still have to show their second step. */
const proceed = Effect.fnUntraced(function* (person: Person, back: Back) {
  const { ip } = columns(yield* Actor);
  return yield* operation(
    Effect.gen(function* () {
      const login = yield* Logins.hold(person);
      yield* use(person, back);
      return yield* Entrance.pass(login, "service", null, back.providerId);
    }),
  ).pipe(asThemselves(person, ip));
});

/** Notes that an account at the service is that of someone here. */
const connect = Effect.fnUntraced(function* (person: Person, back: Back) {
  const writer = yield* Writer;
  yield* writer
    .insert(identities)
    .values({ ...Struct.pick(back, ["providerId", "issuer", "subject", "email"]), ...Logins.subjectOf(person) });
  yield* auditPerson(person, { _tag: "IdentityConnected", name: back.provider });
  if (person._tag === "Admin") yield* takeRole(person, back);
});

/** Connects it for somebody who is here already and can be told of it. They have shown there who they are. */
const attach = Effect.fnUntraced(function* ({ person, token }: Here, back: Back) {
  yield* Logins.holdProven(person);
  yield* connect(person, back);
  yield* Sessions.confirmThere(token, back.providerId);
  yield* SecondSteps.tell(person, "identity_added");
});

/**
 * Notes that the address is that of whoever is new here, if the service has made sure of it, so that they need no code
 * for an account of their own. If somebody has it here already, they are asked for a code like everybody else, and only
 * the mail says why. Whatever stands against the address is said to whoever asks for that code.
 */
const introduce = Effect.fnUntraced(function* ({ email, isVerified }: Pick<Back, "email" | "isVerified">) {
  if (email === null || !isVerified) return null;
  if (Option.isNone(yield* Effect.option(Accounts.admit(email)))) return null;
  return yield* operation(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const holder = yield* read.query.users.findFirst({ where: { email }, columns: { id: true } });
      return holder === undefined ? yield* SignIns.introduce(email) : null;
    }),
  );
});

/** What the service says of the role of somebody. */
type Standing =
  /** It is not asked for that. */
  { readonly _tag: "Unasked" } | { readonly _tag: "None" } | { readonly _tag: "Role"; readonly roleId: RoleId };

const standingOf = ({ claim, rules }: Provider, { groups }: Account): Effect.Effect<Standing, ModuleError> => {
  if (claim === null) return Effect.succeed({ _tag: "Unasked" });
  if (groups === null) return refused(`It did not say the groups of somebody, by the name “${claim}”.`);
  const rule = Array.findFirst(rules, ({ group }) => Array.contains(groups, group));
  return Effect.succeed(
    Option.match(rule, {
      onNone: (): Standing => ({ _tag: "None" }),
      onSome: ({ roleId }): Standing => ({ _tag: "Role", roleId }),
    }),
  );
};

/** Some leeway for clocks that differ, in seconds. */
const leeway = 60;

/** Makes sure that a service has asked somebody again who they are, if it says when it has done that. */
const requireAnew = ({ shownAt }: Account, setOutAt: number) =>
  shownAt === null || shownAt >= setOutAt / 1000 - leeway
    ? Effect.void
    : refused("It did not ask somebody again who they are.");

/** Whose an account at the service is here, if somebody has connected it. */
const holderOf = Effect.fnUntraced(function* ({ issuer, providerId, subject }: Back) {
  const { read } = yield* Database;
  const found = yield* read.query.identities.findFirst({ where: { providerId, issuer, subject } });
  return found === undefined ? null : Logins.subjectIn(found);
});

const isSamePerson = Schema.toEquivalence(Person);

/**
 * Makes an account for somebody whom the service of the company knows, with the role that it says, and signs them in. If
 * a colleague has the address already, that may be them, so they connect the two.
 */
const recruit = Effect.fnUntraced(function* (back: Back, roleId: RoleId) {
  const { ip } = columns(yield* Actor);
  const { email, name, provider, providerId } = back;
  if (email === null) return yield* asking(providerId, refused("It did not say the address of somebody who is new."));
  return yield* operation(
    Effect.gen(function* () {
      const { settings } = yield* Office;
      if (Option.isSome(yield* Logins.byEmail("staff", email))) return null;
      const id = yield* Staff.welcome({ email, name, language: settings.language, roleId }, provider);
      const person: Person = { _tag: "Admin", id };
      return yield* Effect.gen(function* () {
        yield* connect(person, back);
        return { answer: { _tag: "Entered" }, token: yield* Sessions.begin(person, ["service"], providerId) } as const;
      }).pipe(asThemselves(person, ip));
    }),
  );
});

/** Accepts the account that was made for somebody among the staff, who signs in to it with the service from then on. */
const accept = Effect.fnUntraced(function* (
  { language, name, token }: Extract<Aim, { readonly _tag: "Join" }>,
  back: Back,
) {
  const { ip } = columns(yield* Actor);
  const { login } = yield* inquiry(Credentials.linkOf(token, "reset"));
  const { person } = login;
  if (person._tag !== "Admin") return yield* refuse("link_expired");
  return yield* operation(
    Effect.gen(function* () {
      const { login: held } = yield* Credentials.take(token, "reset");
      if (!held.isOpen) return yield* refuse("account_closed");
      // They may have followed another link meanwhile.
      if (!Logins.isInvited(held)) return yield* refuse("link_expired");
      yield* Staff.introduce(person.id, { name, language });
      yield* connect(person, back);
      yield* auditPerson(person, { _tag: "AccountJoined" });
      return yield* Entrance.pass(held, "service", null, back.providerId);
    }),
  ).pipe(asThemselves(person, ip));
});

/** Nothing for the browser to keep, and nothing that it goes on with. */
const nothing = { note: null, passed: null, begun: null };

/** What has come of whoever shows there something for the session that they have here. */
const goOnHere = Effect.fnUntraced(function* (
  aim: Extract<Aim, { readonly _tag: "Confirm" | "Connect" }>,
  here: Here | null,
  back: Back,
  holder: Person | null,
) {
  const { ip } = columns(yield* Actor);
  const { person } = aim;
  // What one person set out for, nobody else does.
  if (here === null || !isSamePerson(here.person, person)) return yield* refuse("sign_in_expired");
  const isTheirs = holder !== null && isSamePerson(holder, person);
  if (aim._tag === "Confirm" && !isTheirs) return yield* refuse("elsewhere_other");
  yield* operation(
    Effect.gen(function* () {
      if (!isTheirs) return yield* attach(here, back);
      yield* Logins.holdOwn(person);
      yield* use(person, back);
      yield* Sessions.confirmThere(here.token, back.providerId);
      return yield* auditPerson(person, { _tag: "PersonConfirmed" });
    }),
  ).pipe(asThemselves(person, ip), Effect.provideService(Logins.OwnSession, here.token));
  return aim._tag === "Confirm"
    ? ({ ...nothing, answer: { _tag: "Confirmed" } } as const)
    : ({ ...nothing, answer: { _tag: "Entered", next: back.next } } as const);
});

/**
 * Takes what the service tells of whoever comes back from it. Answers what came of it, the note that the browser keeps
 * if nobody has connected that account, how far they are with signing in if they have, and what they have begun if not.
 */
export const arrive = Effect.fn("Identities.arrive")(function* (
  note: string | null,
  realm: Realm,
  slug: Slug,
  { code, state }: Return,
  here: Here | null,
) {
  const { ip } = columns(yield* Actor);
  const away = yield* inquiry(open(note));
  if (away._tag !== "Away" || away.realm !== realm || away.slug !== slug || away.state !== state) {
    return yield* refuse("sign_in_expired");
  }
  const { aim, from, next } = away;
  if (code === null) {
    const { SignIn } = realm === "staff" ? StaffRoute : CustomerRoute;
    const back = aim._tag === "Enter" ? SignIn.href({ search: { next } }) : next;
    return { ...nothing, answer: { _tag: "Declined", next: back } as const };
  }
  yield* visiting(realm);
  const service = yield* inquiry(providerBy(realm, slug));
  const returnUrl = yield* returnUrlOf(realm, slug);
  const { account, standing } = yield* asking(
    service.id,
    Effect.gen(function* () {
      const told = yield* OpenId.use((openId) => openId.redeem(service, returnUrl, away, code));
      if (aim._tag === "Confirm") yield* requireAnew(told, away.until - Duration.toMillis(journey));
      return { account: told, standing: yield* standingOf(service, told) };
    }),
  );
  yield* Tallies.use((tallies) => tallies.answer(service.id, null));
  const back: Back = {
    ...Struct.pick(account, ["email", "issuer", "isVerified", "name", "subject"]),
    realm,
    providerId: service.id,
    slug,
    provider: service.name,
    roleId: standing._tag === "Role" ? standing.roleId : null,
    next,
    from,
  };
  const holder = yield* inquiry(holderOf(back));
  if (standing._tag === "None") {
    // Whoever works there no more, or on something else, is not among the staff here either.
    if (holder?._tag === "Admin") yield* operation(Staff.leaveOut(holder.id)).pipe(asThemselves(holder, ip));
    return yield* refuse("no_role_there");
  }
  if (aim._tag === "Confirm" || aim._tag === "Connect") return yield* goOnHere(aim, here, back, holder);
  if (aim._tag === "Join") {
    const passed = yield* accept(aim, back);
    return { ...nothing, answer: { _tag: passed.answer._tag, next: beginningOf(realm) }, passed };
  }
  if (holder !== null) {
    const passed = yield* proceed(holder, back);
    return { ...nothing, answer: { _tag: passed.answer._tag, next }, passed };
  }
  if (service.registers && standing._tag === "Role") {
    const passed = yield* recruit(back, standing.roleId);
    if (passed !== null) return { ...nothing, answer: { _tag: passed.answer._tag, next }, passed };
  }
  const registers = realm === "customer" && service.registers;
  return {
    answer: { _tag: "Unknown", next, registers } as const,
    note: yield* seal({ _tag: "Back", ...back, until: yield* until }),
    passed: null,
    begun: registers ? yield* introduce(back) : null,
  };
});

/** Whoever has come back from the service with an account that nobody has connected, as the note of their browser says it. */
export const newHere = Effect.fn("Identities.newHere")(function* (realm: Realm, note: string | null) {
  const { read } = yield* Database;
  const back = yield* open(note);
  if (back._tag !== "Back" || back.realm !== realm) return yield* refuse("sign_in_expired");
  // Staff may have switched it off since.
  const service = yield* read.query.identityProviders.findFirst({ where: { id: back.providerId, enabled: true } });
  if (service === undefined) return yield* refuse("sign_in_expired");
  const { settings } = yield* Office;
  return { ...back, registers: realm === "customer" && registersWith(settings, service) };
});

/** The same for whoever makes an account with it. */
export const registering = Effect.fn("Identities.registering")(function* (note: string | null) {
  const back = yield* newHere("customer", note);
  return back.registers ? back : yield* refuse("registration_closed");
});

/** What the service has told of them. */
export const newcomer = (realm: Realm, note: string | null) =>
  Effect.map(newHere(realm, note), Struct.pick(["slug", "provider", "name", "email", "registers", "next"]));

/** Connects it with somebody who has shown who they are here. */
export const join = Effect.fn("Identities.join")(function* (here: Here, note: string | null) {
  const back = yield* newHere(Logins.realmOf(here.person), note);
  yield* attach(here, back);
  return { next: back.next };
});

/** That they sign in with the service from then on. */
const signUpWith = ({ from, provider }: Back): SignUp => ({ way: { _tag: "Service", name: provider }, from });

/** Makes an account for them together with their first order, with which they sign in at the service. */
export const welcome = Effect.fn("Identities.welcome")(function* (
  back: Effect.Success<ReturnType<typeof registering>>,
  values: Introduction,
) {
  const { ip } = columns(yield* Actor);
  const { now } = yield* Office;
  // The service has shown that the address is theirs, if it is still the same.
  const isReached = back.isVerified && back.email === values.email;
  const made = yield* Accounts.welcome(
    values,
    { passwordHash: null, verifiedAt: isReached ? now : null },
    signUpWith(back),
  );
  yield* connect(made.person, back).pipe(asThemselves(made.person, ip));
  return made;
});

/**
 * Makes an account for someone who is back from the service and whose address is known to be theirs, and signs them in.
 * Answers the token of the session.
 */
export const register = Effect.fn("Identities.register")(function* (
  token: Redacted.Redacted,
  note: string | null,
  { acceptedTerms, ...values }: RegistrationElsewhere,
) {
  const { ip } = columns(yield* Actor);
  return yield* operation(
    Effect.gen(function* () {
      const { now: verifiedAt } = yield* Office;
      const back = yield* registering(note);
      const { email, id } = yield* SignIns.newcomer(token);
      yield* SignIns.take(token, "new_account");
      const { customerId, person } = yield* Accounts.welcome(
        { ...values, email },
        { id, passwordHash: null, verifiedAt },
        signUpWith(back),
      );
      yield* TermsOfService.accept(customerId, acceptedTerms);
      yield* connect(person, back).pipe(asThemselves(person, ip));
      return { token: yield* Sessions.begin(person, ["service"], back.providerId), next: back.next };
    }),
  );
});

/** The accounts elsewhere that someone has connected to themselves. */
export const own = Effect.fn("Identities.own")(function* (person: Person) {
  const { read } = yield* Database;
  return yield* read
    .select({
      slug: identityProviders.slug,
      name: identityProviders.name,
      email: identities.email,
      createdAt: identities.createdAt,
      lastUsedAt: identities.lastUsedAt,
    })
    .from(identities)
    .innerJoin(identityProviders, eq(identityProviders.id, identities.providerId))
    .where(Logins.isOf(identities, person))
    .orderBy(identityProviders.name);
});

/** Disconnects an account at a service from someone, who signs in otherwise from then on. */
export const disconnect = Effect.fn("Identities.disconnect")(function* (person: Person, slug: Slug) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const login = yield* Logins.holdProven(person);
  const provider = yield* asked(read.query.identityProviders.findFirst({ where: { slug } }));
  // One that is switched off lets nobody in, so that it can go in any case.
  if (provider.enabled) yield* Logins.requireOther(login, "service");
  yield* asked(
    first(
      writer
        .delete(identities)
        .where(and(eq(identities.providerId, provider.id), Logins.isOf(identities, person)))
        .returning(),
    ),
  );
  yield* SignIns.endAll(person);
  yield* auditPerson(person, { _tag: "IdentityDisconnected", name: provider.name });
  yield* SecondSteps.tell(person, "identity_removed");
});
