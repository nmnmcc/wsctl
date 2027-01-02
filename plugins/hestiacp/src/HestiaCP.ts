/**
 * Users of HestiaCP, through its API with an access key. Each call runs one of
 * its commands with numbered arguments. The header `Hestia-Exit-Code` tells
 * how the command ended, and the body is what it wrote: data in JSON, or why
 * it failed.
 *
 * Each service is a user of its own, with its domain for web, DNS and mail.
 * HestiaCP keeps all limits in packages, so options choose the package and
 * nothing more.
 */
import { type Domain, Failure, Http, Panel, Random, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Duration, Effect, Option, Predicate, Record, Redacted, Schema, String, Struct } from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpClientRequest } from "effect/http";

import { mailOf, passwordIn } from "./Mail.ts";
import { toolsOf } from "./Tools.ts";
import { zoneOf } from "./Zone.ts";

const Settings = Schema.Struct({ package: Setting.Line, ip: Setting.OptionalLine });

const notFound = 3;
/** Something of that name is there, or waits in the queue already. */
const exists = 4;

/**
 * Codes that say that it may work later: the server is too busy, a host, the
 * FTP or the database server does not answer, or a service did not restart.
 */
const later = [14, 15, 16, 17, 20];

const ExitCode = Schema.FiniteFromString.check(Schema.isInt());

/** HestiaCP writes every value as a text. */
const Megabytes = Schema.FiniteFromString;

const User = Schema.Struct({
  NAME: Schema.String,
  PACKAGE: Schema.String,
  CONTACT: Schema.String,
  ROLE: Schema.String,
  SUSPENDED: Schema.String,
  DATE: Schema.String,
  U_DISK: Schema.optionalKey(Megabytes),
});

const none = "unlimited";
const Limit = Schema.Union([Schema.Literal(none), Megabytes]);
/** A database in the list of a user. */
const Kept = Schema.Struct({ U_DISK: Megabytes });

/** A user, as HestiaCP shows one alone, with what it uses. */
const Shown = Schema.Struct({
  ...User.fields,
  U_DISK: Megabytes,
  U_DISK_WEB: Schema.optionalKey(Megabytes),
  U_DISK_DB: Schema.optionalKey(Megabytes),
  U_DISK_MAIL: Schema.optionalKey(Megabytes),
  U_DISK_DIRS: Schema.optionalKey(Megabytes),
  DISK_QUOTA: Limit,
  U_BANDWIDTH: Megabytes,
  BANDWIDTH: Limit,
  U_WEB_DOMAINS: Schema.optionalKey(Schema.FiniteFromString),
  WEB_DOMAINS: Schema.optionalKey(Limit),
  U_MAIL_ACCOUNTS: Schema.optionalKey(Schema.FiniteFromString),
  MAIL_DOMAINS: Schema.optionalKey(Limit),
  MAIL_ACCOUNTS: Schema.optionalKey(Limit),
  U_DATABASES: Schema.optionalKey(Schema.FiniteFromString),
  DATABASES: Schema.optionalKey(Limit),
  /** How many backups are kept. */
  BACKUPS: Limit,
});

/** What a package allows. */
const Package = Schema.Struct({
  WEB_DOMAINS: Limit,
  MAIL_DOMAINS: Limit,
  MAIL_ACCOUNTS: Limit,
  DATABASES: Limit,
  DISK_QUOTA: Limit,
  BANDWIDTH: Limit,
});

/** The web domains of a user, in the order in which they were added. A user without any has an empty list. */
const Domains = Schema.Union([Schema.Record(Schema.String, Schema.Struct({ IP: Schema.String })), Schema.Tuple([])]);

/** A backup, with the names of what it holds of each kind. */
const Backup = Schema.Struct({
  SIZE: Megabytes,
  WEB: Schema.String,
  MAIL: Schema.String,
  DB: Schema.String,
  UDIR: Schema.String,
  TIME: Schema.String,
  DATE: Schema.String,
});
type Backup = typeof Backup.Type;

/** What HestiaCP keeps apart of what a customer knows as one part. */
const kinds = {
  files: ["WEB", "UDIR"],
  databases: ["DB"],
  mail: ["MAIL"],
} as const satisfies Readonly<Record<Panel.BackupPart, ReadonlyArray<keyof Backup>>>;

const partsIn = (backup: Backup) =>
  Array.filter(Struct.keys(kinds), (part) => Array.some(kinds[part], (kind) => backup[kind] !== ""));

/** What `ssh-keygen` calls a key without a name. */
const nameless = "no comment";

/** What the queue has done for a user. */
const Log = Schema.Record(
  Schema.String,
  Schema.Struct({ DATE: Schema.String, TIME: Schema.String, LEVEL: Schema.String, MESSAGE: Schema.String }),
);

/** HestiaCP writes the time of the server, whose clock may be a little behind. */
const instantIn = (zone: string) => {
  const named = DateTime.zoneMakeNamed(zone);
  return ({ DATE, TIME }: { readonly DATE: string; readonly TIME: string }) =>
    Option.flatMap(named, (timeZone) =>
      Option.map(DateTime.makeZoned(`${DATE}T${TIME}Z`, { timeZone, adjustForTimeZone: true }), DateTime.toUtc),
    );
};
const behind = Duration.minutes(2);

const languages: Readonly<Partial<Record<Domain.Language, string>>> = {
  en: "en",
  de: "de",
  fr: "fr",
  ja: "ja",
  "pt-BR": "pt-br",
  "zh-Hans": "zh-cn",
  "zh-Hant": "zh-tw",
};
const spoken = Struct.keys(languages);

/** HestiaCP refuses quotes and angle brackets in a name, and writes it into its JSON as it is. */
const nameIn = String.replace(/['"<>\\\p{Cc}]/gu, "");

/** Of what a password for nobody is made. */
const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const limitOf = (limit: typeof Limit.Type): number | null => (limit === "unlimited" ? null : limit);

/** HestiaCP limits the mailboxes of each domain. */
const mailboxesIn = ({
  MAIL_ACCOUNTS,
  MAIL_DOMAINS,
}: Pick<typeof Package.Type, "MAIL_ACCOUNTS" | "MAIL_DOMAINS">): number | null => {
  const [each, domains] = [limitOf(MAIL_ACCOUNTS), limitOf(MAIL_DOMAINS)];
  if (each === 0 || domains === 0) return 0;
  return each === null || domains === null ? null : each * domains;
};

/** How much there is of something, if this version tells it. */
const readingOf = (count: number | undefined, most: number | null) =>
  count === undefined ? undefined : { used: count, limit: most };

interface Outcome {
  readonly code: number;
  readonly text: string;
}

const ended = ({ code, text }: Outcome): Effect.Effect<string, Failure.ModuleError> => {
  if (code === 0) return Effect.succeed(text);
  const reason = `${text || "HestiaCP refused."} (code ${code})`;
  return Array.contains(later, code) ? Failure.unreachable(reason) : Failure.refused(reason);
};

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Runs a command, and tells how it ended and what it wrote. */
  const send = Effect.fn("HestiaCP.send")(function* (command: string, ...values: ReadonlyArray<string>) {
    const answer = yield* Http.exchange(
      client,
      HttpClientRequest.post(`${base}/api/`).pipe(
        HttpClientRequest.bodyUrlParams({
          access_key: server.username,
          secret_key: Redacted.value(server.secret),
          cmd: command,
          ...Record.fromEntries(Array.map(values, (value, index) => [`arg${index + 1}`, value] as const)),
        }),
      ),
    );
    // An empty text would be read as 0.
    const code = Option.fromNullishOr(answer.headers["hestia-exit-code"]).pipe(
      Option.filter(String.isNonEmpty),
      Option.flatMap(Schema.decodeOption(ExitCode)),
    );
    return Option.isSome(code)
      ? { code: code.value, text: String.trim(answer.text) }
      : yield* Failure.unreachable(`HestiaCP answered with status ${answer.status}.`);
  });

  const run = (command: string, ...values: ReadonlyArray<string>) => Effect.flatMap(send(command, ...values), ended);

  const read = <S extends Schema.Constraint>(schema: S, command: string, ...values: ReadonlyArray<string>) =>
    Effect.flatMap(run(command, ...values), (text) =>
      Effect.catch(Schema.decodeEffect(Schema.fromJsonString(schema))(text), () => Failure.undocumented),
    );

  /** HestiaCP shows a user under the user's name. */
  const user = (username: string) =>
    Effect.flatMap(read(Schema.Record(Schema.String, Shown), "v-list-user", username, "json"), (users) =>
      Option.match(Record.get(users, username), { onNone: () => Failure.undocumented, onSome: Effect.succeed }),
    );

  /** Has something put into the queue of HestiaCP. What waits there already is not put there twice. */
  const queue = (command: string, ...values: ReadonlyArray<string>) =>
    Effect.flatMap(send(command, ...values), (outcome) =>
      outcome.code === exists ? Effect.void : Effect.asVoid(ended(outcome)),
    );

  const backups = (username: string) =>
    read(Schema.Record(Schema.String, Backup), "v-list-user-backups", username, "json");

  /** The name and the fingerprint of each key. The other forms of the list leave out keys whose names are the same. */
  const keys = (username: string) =>
    Effect.map(run("v-list-user-ssh-key", username, "plain"), (text) =>
      Array.flatMap(String.split("\n")(text), (line) => {
        const [name, fingerprint] = String.split("\t")(line);
        return fingerprint === undefined ? [] : [{ name, fingerprint }];
      }),
    );

  return { backups, keys, queue, read, run, send, user };
};

const accountsOf = Effect.fn("HestiaCP.accounts")(function* (http: Http.Http["Service"], server: Panel.Reached) {
  const { read } = connect(http, server);
  const users = yield* read(Schema.Record(Schema.String, User), "v-list-users", "json");
  // Administrators and the servers of a DNS cluster are users as well.
  const customers = Array.filter(Record.toEntries(users), ([, { ROLE }]) => ROLE === "user");
  return yield* Effect.forEach(
    customers,
    ([username, { CONTACT, DATE, NAME, PACKAGE, SUSPENDED, U_DISK }]) =>
      Effect.map(read(Domains, "v-list-web-domains", username, "json"), (domains): Panel.Listed => {
        const first = Array.head(Predicate.isIterable(domains) ? [] : Record.toEntries(domains));
        return {
          id: username,
          username,
          domain: Option.match(first, { onNone: () => null, onSome: ([domain]) => Panel.hostIn(domain) }),
          name: NAME,
          company: "",
          email: Panel.emailIn(CONTACT),
          plan: PACKAGE,
          ip: Option.match(first, { onNone: () => "", onSome: ([, { IP }]) => IP }),
          suspended: SUSPENDED === "yes",
          since: Panel.dayIn(DATE),
          ...(U_DISK === undefined ? {} : { usedMegabytes: U_DISK }),
          reseller: null,
          data: {},
        };
      }),
    { concurrency: 5 },
  );
});

export const hestiacp = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 8083,
  // Its databases and their users are named after it, with more behind.
  usernameLength: 16,
  plan: "package",
  languages: spoken,
  options: ["package"],
  driver: Effect.map(Effect.all([Http.Http, SecureRandom.SecureRandom]), ([http, random]) => ({
    test: (server) => Effect.asVoid(connect(http, server).run("v-list-sys-config", "json")),
    accounts: (server) => accountsOf(http, server),
    packages: (server) =>
      Effect.map(
        connect(http, server).read(Schema.Record(Schema.String, Package), "v-list-user-packages", "json"),
        (packages) =>
          Array.map(Record.toEntries(packages), ([name, limits]): Panel.Package => ({
            name,
            limits: {
              disk: limitOf(limits.DISK_QUOTA),
              traffic: limitOf(limits.BANDWIDTH),
              websites: limitOf(limits.WEB_DOMAINS),
              mailboxes: mailboxesIn(limits),
              databases: limitOf(limits.DATABASES),
            },
          })),
      ),
    open: (server, settings) => {
      const { backups, keys, queue, read, run, send, user } = connect(http, server);
      const packageOf = ({ options }: Panel.Account): string => options["package"] || settings.package;
      /** Whether a user is that of the service. One of the same name may be someone else's. */
      const isOf = ({ owner, username }: Panel.Account) =>
        Effect.map(user(username), ({ CONTACT }) => CONTACT === owner.email);
      const isSuspended = (username: string) => Effect.map(user(username), ({ SUSPENDED }) => SUSPENDED === "yes");
      return {
        create: Effect.fn("HestiaCP.create")(function* (account) {
          const { domain, owner, username } = account;
          const password = yield* passwordIn(account.password);
          const name = nameIn(owner.name);
          yield* Panel.once(
            run("v-add-user", username, password, owner.email, packageOf(account), ...(name === "" ? [] : [name])),
            isOf(account),
          );
          const language = languages[owner.language];
          if (language !== undefined) yield* run("v-change-user-language", username, language);
          if (domain !== null) {
            // HestiaCP answers a domain that is there with the limit of the package, if that is reached first.
            yield* Panel.once(
              run("v-add-domain", username, domain, ...(settings.ip === "" ? [] : [settings.ip])),
              Effect.as(run("v-list-web-domain", username, domain, "json"), true),
            );
          }
          return { username, data: {} };
        }),
        earlier: Effect.fn("HestiaCP.earlier")(function* (account) {
          const { username } = account;
          const { code } = yield* send("v-list-user", username, "json");
          const isThere = code !== notFound && (yield* isOf(account));
          return isThere ? Option.some({ username, data: {} }) : Option.none();
        }),
        // HestiaCP keeps no reason.
        suspend: ({ username }) => Panel.once(run("v-suspend-user", username), isSuspended(username)),
        // Lifting a suspension that is none would lift those of the user's domains as well.
        unsuspend: Effect.fn("HestiaCP.unsuspend")(function* ({ username }) {
          if (yield* isSuspended(username)) yield* run("v-unsuspend-user", username);
        }),
        terminate: ({ username }) =>
          Effect.flatMap(send("v-delete-user", username), (outcome) =>
            outcome.code === notFound ? Effect.void : Effect.asVoid(ended(outcome)),
          ),
        change: (account) => Effect.asVoid(run("v-change-user-package", account.username, packageOf(account))),
        setPassword: Effect.fn("HestiaCP.setPassword")(function* (account) {
          yield* run("v-change-user-password", account.username, yield* passwordIn(account.password));
        }),
        usage: ({ username }) =>
          Effect.map(user(username), (its) => {
            const { DATABASES = none, MAIL_ACCOUNTS = none, MAIL_DOMAINS = none, WEB_DOMAINS = none } = its;
            return {
              disk: { used: its.U_DISK, limit: limitOf(its.DISK_QUOTA) },
              traffic: { used: its.U_BANDWIDTH, limit: limitOf(its.BANDWIDTH) },
              websites: readingOf(its.U_WEB_DOMAINS, limitOf(WEB_DOMAINS)),
              mailboxes: readingOf(its.U_MAIL_ACCOUNTS, mailboxesIn({ MAIL_ACCOUNTS, MAIL_DOMAINS })),
              databases: readingOf(its.U_DATABASES, limitOf(DATABASES)),
            };
          }),
        space: ({ username }) =>
          Effect.map(
            Effect.all([
              user(username),
              read(Schema.Record(Schema.String, Kept), "v-list-databases", username, "json"),
            ]),
            ([{ U_DISK_DB = 0, U_DISK_DIRS = 0, U_DISK_MAIL = 0, U_DISK_WEB = 0 }, databases]) => ({
              files: U_DISK_WEB + U_DISK_DIRS,
              databases: U_DISK_DB,
              mail: U_DISK_MAIL,
              eachDatabase: Array.map(Record.toEntries(databases), ([name, { U_DISK }]) => ({
                name,
                megabytes: U_DISK,
              })),
              folders: null,
            }),
          ),
        mail: mailOf(
          { read, run },
          Effect.provideService(Random.text(24, alphabet), SecureRandom.SecureRandom, random),
        ),
        zone: zoneOf(run),
        tools: toolsOf({ read, run }),
        // Whoever has no shell gets to the files with a key all the same.
        keys: {
          all: Effect.fn("HestiaCP.keys")(function* ({ username }) {
            const all = yield* keys(username);
            return Array.map(all, ({ fingerprint, name }) => ({
              // HestiaCP deletes all keys of a name, and none that has no name.
              id: name === nameless || Array.countBy(all, (key) => key.name === name) > 1 ? null : name,
              name: name === nameless ? "" : name,
              addedAt: null,
              said: { type: null, fingerprint },
            }));
          }),
          add: ({ username }, { key, name }) => Effect.asVoid(run("v-add-user-ssh-key", username, `${key} ${name}`)),
          remove: ({ username }, id) =>
            run("v-delete-user-ssh-key", username, id).pipe(
              Effect.andThen(keys(username)),
              // It says that it is done also if it has found none.
              Effect.flatMap((all) =>
                Array.some(all, ({ name }) => name === id)
                  ? Failure.refused("HestiaCP did not find the key in the file of the user.")
                  : Effect.void,
              ),
            ),
        },
        backups: {
          all: Effect.fn("HestiaCP.backups")(function* ({ username }) {
            const [held, { BACKUPS }, zone] = yield* Effect.all(
              [backups(username), user(username), run("v-get-sys-timezone")],
              { concurrency: "unbounded" },
            );
            const instant = instantIn(zone);
            const all = yield* Effect.forEach(Record.toEntries(held), ([id, backup]) =>
              Option.match(instant(backup), {
                onNone: () => Failure.undocumented,
                onSome: (madeAt) =>
                  Effect.succeed({
                    id,
                    madeAt,
                    parts: partsIn(backup),
                    megabytes: backup.SIZE,
                  } satisfies Panel.SiteBackup),
              }),
            );
            return { backups: all, most: limitOf(BACKUPS) };
          }),
          make: ({ username }) => queue("v-schedule-user-backup", username),
          restoring: {
            always: [],
            // Users and databases that are there keep theirs, and only the list of the mailboxes is replaced.
            passwords: ["mail"],
            restore: ({ username }, id, parts) => {
              const chosen: ReadonlyArray<string> = Array.flatMap(parts, (part) => [...kinds[part]]);
              const all = (kind: keyof Backup) => (Array.contains(chosen, kind) ? "*" : "no");
              // The records of its domains and its planned tasks stay as they are.
              return queue(
                "v-schedule-user-restore",
                username,
                id,
                all("WEB"),
                "no",
                all("MAIL"),
                all("DB"),
                "no",
                all("UDIR"),
              );
            },
            restored: Effect.fn("HestiaCP.restored")(function* ({ username }, id, since) {
              const [log, zone] = yield* Effect.all(
                [read(Log, "v-list-user-log", username, "json"), run("v-get-sys-timezone")],
                { concurrency: "unbounded" },
              );
              const instant = instantIn(zone);
              const from = DateTime.subtractDuration(since, behind);
              const ending = Array.findFirst(
                Record.values(log),
                (entry) =>
                  String.startsWith("Restored backup")(entry.MESSAGE) &&
                  String.includes(`(Archive: ${id}`)(entry.MESSAGE) &&
                  Option.exists(instant(entry), DateTime.isGreaterThanOrEqualTo(from)),
              );
              return Option.match(ending, {
                onNone: () => "running",
                onSome: ({ LEVEL }) => (LEVEL === "Error" ? "failed" : "done"),
              });
            }),
          },
        },
      };
    },
  })),
});
