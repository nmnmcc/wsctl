/**
 * The accounts at mail servers through which mails come and go. One is saved
 * only if it works, as far as that can be found out, and what lets wsctl in is
 * sealed.
 */
import { and, eq, ne } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Equal, Option, Predicate, Redacted, Result, Schema, Struct } from "effect";
import { Base64Url } from "effect/encoding";

import { keyOf } from "#domain/Connections";
import { AdminId, type DepartmentId, MailAccountId } from "#domain/Ids";
import {
  type ByToken,
  isByConsent,
  isByToken,
  type MailAccountEdit,
  type MailAccountInput,
  type MailServer,
  MailService,
  usualPorts,
  waysOf,
} from "#domain/MailAccounts";
import type { Email } from "#domain/Text";

import * as ConnectionSecrets from "./ConnectionSecrets.ts";
import * as ConnectionTests from "./ConnectionTests.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { readMailbox } from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import { refuse } from "./Ledger.ts";
import * as Consent from "./mail/Consent.ts";
import type { Login } from "./mail/Login.ts";
import { Mailboxes } from "./mail/Mailboxes.ts";
import { Mailer, type Route } from "./mail/Mailer.ts";
import { tryWay, whoAsks } from "./mail/Trial.ts";
import { refused, unsupported } from "./modules/ModuleError.ts";
import { asked, audit, first, inquiry, known, Office, operation } from "./Operation.ts";
import { changedSecret } from "./security/Kept.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";
import { consentReturn } from "./Site.ts";

const { departmentAddresses, departments, mailAccounts, takenMails } = tables;

export type Account = typeof mailAccounts.$inferSelect;
/** An account, be it stored or about to be, without what lets wsctl in. */
type Plain = Pick<Account, "address" | "departmentId" | "sends" | "service">;
type Proof = NonNullable<Login["as"]>["proof"];

/** Whether wsctl can sign in, as far as it knows. It cannot as long as somebody has to consent. */
export const isOpen = ({ grant, service }: Pick<Account, "grant" | "service">): boolean =>
  !isByConsent(service) || Predicate.isNotNull(grant);

/** The names by which `ConnectionSecrets` knows what lets wsctl in. */
const secretNames = { secret: "secret", grant: "grant" } as const;

const connectionOf = (id: MailAccountId) => ({ _tag: "Mail", id }) as const;

const viewed = (accounts: ReadonlyArray<Account>) =>
  Effect.map(ConnectionSecrets.endings, (endings) =>
    Array.map(accounts, (account) => ({
      ...Struct.pick(account, [
        "id",
        "address",
        "service",
        "departmentId",
        "sends",
        "readEvery",
        "dkimSelector",
        "readAt",
        "trouble",
      ]),
      isOpen: isOpen(account),
      secretEndsOn: endings.get(keyOf(connectionOf(account.id))) ?? null,
    })),
  );

const find = (id: MailAccountId) =>
  Database.use(({ read }) => asked(read.query.mailAccounts.findFirst({ where: { id } })));

export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  return yield* viewed(yield* read.query.mailAccounts.findMany({ orderBy: { address: "asc", id: "asc" } }));
}).pipe(Effect.withSpan("MailAccounts.list"));

/** One of them, and when its mailbox is read again, if it is read. */
export const view = Effect.fn("MailAccounts.view")(function* (id: MailAccountId) {
  const found = yield* find(id);
  const [account] = yield* viewed([found]);
  return { account: yield* asked(Effect.succeed(account)), dueAt: found.departmentId === null ? null : found.dueAt };
});

const Sealed = Schema.fromJsonString(Consent.Grant);

const sealGrant = (grant: Consent.Grant) =>
  Effect.flatMap(Effect.orDie(Schema.encodeEffect(Sealed)(grant)), (text) =>
    Vault.use((vault) => vault.seal("mail", Redacted.make(text))),
  );

const openSecret = ({ secret }: Pick<Account, "secret">) => Vault.use((vault) => vault.open("mail", secret));

const openGrant = Effect.fnUntraced(function* ({ grant, service }: Pick<Account, "grant" | "service">) {
  if (Predicate.isNull(grant)) {
    return isByConsent(service) ? yield* refused("Nobody has given the consent yet.") : Consent.nothing;
  }
  const opened = yield* Vault.use((vault) => vault.open("mail", grant));
  return yield* Effect.orDie(Schema.decodeEffect(Sealed)(Redacted.value(opened)));
});

/** The token that lets wsctl in for now. Two that renew it at the same time could each end what the other has got. */
const tokenOf = Effect.fnUntraced(function* ({ id }: Pick<Account, "id">, service: ByToken, use: Consent.Use) {
  const current = Effect.gen(function* () {
    const account = yield* inquiry(find(id));
    const grant = yield* openGrant(account);
    return { grant, token: Consent.tokenFor(service, grant, use, yield* DateTime.now), of: account };
  });
  const { token: held } = yield* current;
  if (Option.isSome(held)) return held.value;
  return yield* Effect.gen(function* () {
    const { grant: last, of, token: since } = yield* current;
    if (Option.isSome(since)) return since.value;
    const { grant, token } = yield* Consent.renew(service, yield* openSecret(of), last, use);
    const sealed = yield* sealGrant(grant);
    yield* operation(
      Writer.use((writer) => writer.update(mailAccounts).set({ grant: sealed }).where(eq(mailAccounts.id, id))),
    );
    return token;
  }).pipe(exclusively(`consent:${id}`));
});

const byToken = (secret: Redacted.Redacted): Proof => ({ _tag: "Token", secret });
const byPassword = (secret: Redacted.Redacted): Proof => ({ _tag: "Password", secret });

/** How wsctl shows for something that it does with an account who it is. */
const proofOf = (account: Account) => (use: Consent.Use) =>
  isByToken(account.service)
    ? Effect.map(tokenOf(account, account.service, use), byToken)
    : Effect.map(openSecret(account), byPassword);

/** The same with a secret of which nobody knows yet whether it is any good. */
const proofWith = (service: MailService, secret: Redacted.Redacted) => (use: Consent.Use) =>
  isByToken(service)
    ? Effect.map(Consent.renew(service, secret, Consent.nothing, use), ({ token }) => byToken(token))
    : Effect.succeed(byPassword(secret));

/** The name with which wsctl signs in. Services that know programs by a key have the same one for all of them. */
const userOf = (service: MailService, address: Email): string =>
  MailService.match(service, {
    Password: ({ username }) => (username === "" ? address : username),
    Google: () => address,
    Microsoft: () => address,
    MicrosoftApp: () => address,
    Consent: ({ username }) => (username === "" ? address : username),
    Mailgun: ({ username }) => username,
    SendGrid: () => "apikey",
    SparkPost: () => "SMTP_Injection",
  });

const loginOf = (
  { address, service }: Plain,
  kind: keyof typeof usualPorts,
  { encryption, hostname, port }: MailServer,
  proof: Proof,
): Login => ({
  hostname,
  encryption,
  port: port ?? usualPorts[kind][encryption],
  as: { user: userOf(service, address), proof },
});

/** The route on which mails leave from an account, if it can send. */
const routeOf = (account: Plain, proof: Proof): Route | null => {
  const { address: from, service } = account;
  const { sending: way } = waysOf(service);
  if (way === null) return null;
  if (way !== "Graph") return { _tag: "Server", from, login: loginOf(account, "smtp", way, proof) };
  return { _tag: "Graph", from, token: proof.secret, letIn: isByConsent(service) ? "person" : "program" };
};

/** Finds out whether wsctl is let in, as far as it uses the account. */
const tried = Effect.fn("MailAccounts.tried")(function* <E, R>(
  account: Plain,
  proofFor: (use: Consent.Use) => Effect.Effect<Proof, E, R>,
) {
  const { imap } = waysOf(account.service);
  if (Predicate.isNotNull(account.departmentId) && Predicate.isNotNull(imap)) {
    const mailboxes = yield* Mailboxes;
    const opening = Effect.flatMap(proofFor("read"), (proof) => mailboxes.open(loginOf(account, "imap", imap, proof)));
    yield* ConnectionTests.step("receive", Effect.scoped(opening));
  }
  if (account.sends) {
    const mailer = yield* Mailer;
    const checking = Effect.gen(function* () {
      const route = routeOf(account, yield* proofFor("send"));
      if (route !== null) yield* mailer.check(route);
    });
    yield* ConnectionTests.step("send", checking);
  }
});

/** The way into the mailbox of an account. */
export const mailboxOf = Effect.fn("MailAccounts.mailboxOf")(function* (account: Account) {
  const { imap } = waysOf(account.service);
  if (Predicate.isNull(imap)) return yield* refused("Nothing can be read from this account.");
  return loginOf(account, "imap", imap, yield* proofOf(account)("read"));
});

/** The route on which mails leave from an account. */
export const routeFrom = Effect.fn("MailAccounts.routeFrom")(function* (account: Account) {
  return routeOf(account, yield* proofOf(account)("send"));
});

/** Only one account sends at a time, so the one that has done so ends with it. */
const replacing = (id: MailAccountId | null) =>
  Writer.use((writer) =>
    writer
      .update(mailAccounts)
      .set({ sends: false })
      .where(and(eq(mailAccounts.sends, true), id === null ? undefined : ne(mailAccounts.id, id))),
  );

/** Customers answer to the address of a department. One without any gets that of its mailbox, unless another has it. */
const reachable = Effect.fnUntraced(function* (address: Email, id: DepartmentId) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const { email } = yield* known(read.query.departments.findFirst({ where: { id }, columns: { email: true } }));
  if (Predicate.isNotNull(email)) return;
  yield* writer.insert(departmentAddresses).values({ address, departmentId: id }).onConflictDoNothing();
  const holder = yield* read.query.departmentAddresses.findFirst({ where: { address } });
  if (holder?.departmentId !== id) return;
  yield* writer.update(departments).set({ email: address }).where(eq(departments.id, id));
});

/** How long something took. */
const timed = <A, E, R>(trial: Effect.Effect<A, E, R>) => Effect.map(Effect.timed(trial), ([took]) => took);

/** What follows when an account has been saved, or opened by a consent. */
const saved = Effect.fnUntraced(function* (
  id: MailAccountId,
  { address, departmentId, sends }: Plain,
  /** How long it took to try it, if that was possible. */
  took: Duration.Duration | null,
) {
  if (Predicate.isNotNull(departmentId)) {
    yield* reachable(address, departmentId);
    if (took !== null) yield* readMailbox(id);
  }
  // One that neither reads nor sends has not been asked for anything.
  if (took !== null && (sends || Predicate.isNotNull(departmentId))) {
    yield* ConnectionTests.keep(connectionOf(id), null, took);
  }
  yield* audit({ _tag: "RecordSaved", record: "mailAccount", name: address, recordId: id });
});

/** Tries an account that nobody has saved. One that sends writes to whoever asks. */
export const attempt = Effect.fn("MailAccounts.attempt")(function* ({ secret, ...input }: MailAccountInput) {
  const proofFor = proofWith(input.service, secret);
  return yield* ConnectionTests.attempt(
    Effect.gen(function* () {
      // Somebody has to consent first, and only an account that is saved can be consented to.
      if (isByConsent(input.service)) return false;
      yield* tried(input, proofFor);
      if (input.sends) {
        const sending = Effect.flatMap(proofFor("send"), (proof) => tryWay(routeOf(input, proof), input.address));
        yield* ConnectionTests.step("mail", sending);
      }
      return input.sends || Predicate.isNotNull(input.departmentId);
    }),
  );
});

export const add = Effect.fn("MailAccounts.add")(function* ({ secret, secretEndsOn, ...input }: MailAccountInput) {
  const { service } = input;
  const took = isByConsent(service) ? null : yield* timed(tried(input, proofWith(service, secret)));
  const sealed = yield* Vault.use((vault) => vault.seal("mail", secret));
  return yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      if (input.sends) yield* replacing(null);
      const { id } = yield* known(
        first(
          writer
            .insert(mailAccounts)
            .values({ ...input, secret: sealed })
            .returning({ id: mailAccounts.id }),
        ),
      );
      yield* ConnectionSecrets.entered(connectionOf(id), [secretNames.secret], secretEndsOn);
      yield* saved(id, input, took);
      return id;
    }),
  );
});

/** A consent is for one mailbox at one service. */
const staysGranted = (before: Account, { address, service }: Plain): boolean =>
  Predicate.isNotNull(before.grant) && before.address === address && Equal.equals(before.service, service);

/** Whether two settings lead to the same mailbox, however wsctl signs in there. */
const isSameMailbox = (one: Plain, other: Plain): boolean =>
  userOf(one.service, one.address) === userOf(other.service, other.address) &&
  waysOf(one.service).imap?.hostname === waysOf(other.service).imap?.hostname;

export const edit = Effect.fn("MailAccounts.edit")(function* (
  id: MailAccountId,
  { secret, secretEndsOn, ...input }: MailAccountEdit,
) {
  const before = yield* inquiry(find(id));
  const changed = yield* changedSecret("mail", secret, Equal.equals(before.service, input.service));
  const asksConsent = isByConsent(input.service);
  const isGranted = asksConsent && staysGranted(before, input);
  const isKnown = secret === undefined || asksConsent;
  const trying = Effect.suspend(() => tried(input, isKnown ? proofOf(before) : proofWith(input.service, secret)));
  const took = asksConsent && !isGranted ? null : yield* timed(trying);
  return yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now: dueAt } = yield* Office;
      if (input.sends) yield* replacing(id);
      yield* asked(
        first(
          writer
            .update(mailAccounts)
            .set({ ...input, ...changed, ...(isGranted ? {} : { grant: null }), trouble: null, failures: 0, dueAt })
            .where(eq(mailAccounts.id, id))
            .returning({ id: mailAccounts.id }),
        ),
      );
      const connection = connectionOf(id);
      yield* secret === undefined
        ? ConnectionSecrets.lasts(connection, secretNames.secret, secretEndsOn)
        : ConnectionSecrets.entered(connection, [secretNames.secret], secretEndsOn);
      if (!isGranted) yield* ConnectionSecrets.forget(connection, secretNames.grant);
      // The numbers of its mails mean others in another mailbox.
      if (!isSameMailbox(before, input)) yield* writer.delete(takenMails).where(eq(takenMails.accountId, id));
      yield* saved(id, input, took);
    }),
  );
});

export const remove = Effect.fn("MailAccounts.remove")(function* (id: MailAccountId) {
  const writer = yield* Writer;
  const { address } = yield* asked(
    first(writer.delete(mailAccounts).where(eq(mailAccounts.id, id)).returning({ address: mailAccounts.address })),
  );
  yield* ConnectionSecrets.forget(connectionOf(id));
  yield* audit({ _tag: "RecordDeleted", record: "mailAccount", name: address });
});

/** Signs in once more, and does nothing else. */
export const check = Effect.fn("MailAccounts.check")(function* (id: MailAccountId) {
  const account = yield* find(id);
  yield* tried(account, proofOf(account));
});

/** Signs in once more. An account that sends also sends a mail to whoever asks, and the mailbox of one that reads is read. */
export const test = Effect.fn("MailAccounts.test")(function* (id: MailAccountId) {
  const account = yield* find(id);
  yield* tried(account, proofOf(account));
  if (account.sends) {
    const route = yield* routeFrom(account);
    yield* ConnectionTests.step("mail", tryWay(route, account.address));
  }
  if (Predicate.isNotNull(account.departmentId)) yield* ConnectionTests.step("mailbox", readMailbox(id));
});

/** What goes along with whoever is sent to a service, so that nobody can come back in their place or much later. */
const State = Schema.fromJsonString(
  Schema.Struct({
    accountId: MailAccountId,
    adminId: AdminId,
    verifier: Schema.RedactedFromValue(Schema.String),
    until: Schema.DateTimeUtcFromString,
  }),
);

/** Where an administrator gives the consent for an account. They have an hour for it. */
export const ask = Effect.fn("MailAccounts.ask")(function* (id: MailAccountId) {
  const { now } = yield* Office;
  const { id: adminId } = yield* whoAsks;
  const { address, service } = yield* find(id);
  if (!isByConsent(service)) return yield* unsupported("This service asks for no consent.");
  const { digest, token: verifier } = yield* Tokens.make;
  const until = DateTime.addDuration(now, Duration.hours(1));
  const state = yield* Effect.orDie(Schema.encodeEffect(State)({ accountId: id, adminId, verifier, until }));
  const sealed = yield* Vault.use((vault) => vault.seal("consent", Redacted.make(state)));
  return Consent.request(service, address, {
    state: Base64Url.encode(sealed),
    challenge: Base64Url.encode(digest),
    returnTo: yield* consentReturn,
  });
});

/** The account for which an administrator comes back, if it is they whom wsctl has sent. */
const returning = Effect.fnUntraced(function* (state: string, adminId: AdminId) {
  const sealed = Result.getSuccess(Base64Url.decode(state));
  if (Option.isNone(sealed)) return Option.none();
  const opened = yield* Vault.use((vault) => vault.tryOpen("consent", sealed.value));
  const found = Option.flatMap(opened, (text) => Schema.decodeOption(State)(Redacted.value(text)));
  const now = yield* DateTime.now;
  return Option.filter(found, ({ adminId: asker, until }) => asker === adminId && DateTime.isGreaterThan(until, now));
});

const note = (id: MailAccountId, trouble: string) =>
  operation(Writer.use((writer) => writer.update(mailAccounts).set({ trouble }).where(eq(mailAccounts.id, id))));

/**
 * Keeps the consent with which an administrator comes back, if it lets wsctl
 * in. What has gone wrong otherwise stands at the account. Answers which one it is.
 */
export const consented = Effect.fn("MailAccounts.consented")(function* (
  parameters: Readonly<Record<string, string>>,
  adminId: AdminId,
) {
  const state = yield* returning(parameters["state"] ?? "", adminId);
  if (Option.isNone(state)) return yield* refuse("link_expired");
  const { accountId: id, verifier } = state.value;
  const account = yield* inquiry(find(id));
  const { service } = account;
  if (!isByConsent(service)) return yield* refuse("link_expired");
  yield* Effect.gen(function* () {
    const { code, error, error_description } = parameters;
    if (code === undefined) return yield* refused(error_description ?? error ?? "The service gave no consent.");
    const returnTo = yield* consentReturn;
    const { grant, tokens } = yield* Consent.obtain(service, yield* openSecret(account), { code, verifier, returnTo });
    const sealed = yield* sealGrant(grant);
    const took = yield* timed(tried(account, (use) => Effect.succeed(byToken(tokens[use]))));
    return yield* operation(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now: dueAt } = yield* Office;
        yield* writer
          .update(mailAccounts)
          .set({ grant: sealed, trouble: null, failures: 0, dueAt })
          .where(eq(mailAccounts.id, id));
        yield* ConnectionSecrets.entered(connectionOf(id), [secretNames.grant], null);
        yield* saved(id, account, took);
      }),
    );
  }).pipe(Effect.catchTag("ModuleError", ({ detail }) => note(id, detail)));
  return id;
});
