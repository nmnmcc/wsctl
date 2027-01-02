/** Whether wsctl is well, and whether customers can come. */
import { and, arrayOverlaps, desc, eq, gt, inArray, isNotNull, max, ne, type SQL, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Record, Schema, Stream, Struct } from "effect";

import type { RecordKind } from "#domain/Activity";
import { LimitedTask } from "#domain/DailyWork";
import {
  type CheckName,
  checks,
  CompanyRule,
  type Finding,
  type FirstSteps,
  type Health,
  type Holding,
  type Lacking,
  problemsIn,
  type Program,
  Step,
  type StepState,
} from "#domain/Health";
import { keyStateAt } from "#domain/Keys";
import { MailWay } from "#domain/MailAccounts";
import { failedProofs, missingProofs } from "#domain/MailDomains";
import type { ModuleName, ModuleView } from "#domain/Modules";
import { grants } from "#domain/Permission";
import { sectionOf } from "#domain/Settings";
import { RuleName } from "#domain/SettingsVersions";
import { ScannerState } from "#domain/Stores";
import { isUnionOpen } from "#domain/TaxRules";

import packageJson from "../../package.json" with { type: "json" };
import * as Backups from "./Backups.ts";
import * as Connections from "./Connections.ts";
import * as DailyHistory from "./DailyHistory.ts";
import { beyond, lately } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as DownloadVersions from "./DownloadVersions.ts";
import * as Extensions from "./Extensions.ts";
import { Footing } from "./Footing.ts";
import * as Funds from "./Funds.ts";
import { Jobs } from "./Jobs.ts";
import { isTwoStep, withSteps } from "./Logins.ts";
import * as MailDomains from "./MailDomains.ts";
import * as MailSending from "./MailSending.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import * as Restorations from "./Restorations.ts";
import * as SealedSecrets from "./SealedSecrets.ts";
import { Vault } from "./security/Vault.ts";
import * as SiteClosings from "./SiteClosings.ts";
import * as Scans from "./stores/Scans.ts";
import { Storage } from "./stores/Storage.ts";
import * as Stores from "./stores/Stores.ts";
import * as Usage from "./Usage.ts";
import { lastUpdate } from "./VersionHistory.ts";

const { activities, admins, failures, moduleLogs, passkeys, products, secondSteps, servers, settingVersions, tlds } =
  tables;

/** Who may do everything, but whoever learns their password may, too. */
const oneStepOnly = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.admins.findMany({
    where: { disabled: false, passwordHash: { isNotNull: true } },
    columns: withSteps.columns,
    with: { ...withSteps.with, role: { columns: { permissions: true } } },
  });
  return Array.countBy(found, ({ role, ...admin }) => grants(role.permissions, "all") && !isTwoStep(admin));
});

/** The keys that soon do nothing any more, or already do nothing, the first to end before the others. */
const endingKeys = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const found = yield* read.query.apiKeys.findMany({
    // One that was replaced is to end.
    where: { expiresAt: { isNotNull: true }, successorId: { isNull: true }, admin: { disabled: false } },
    columns: { description: true, expiresAt: true },
    with: { admin: { columns: { name: true } } },
    orderBy: { expiresAt: "asc" },
  });
  return Array.flatMap(found, ({ admin, description, expiresAt }) => {
    const state = keyStateAt(now, expiresAt);
    return admin === null || expiresAt === null || state === "valid"
      ? []
      : [{ name: description, owner: admin.name, expiresAt, hasEnded: state === "expired" }];
  });
});

/** The systems that did not answer the last time. */
const silent = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const isSilent = sql`(${moduleLogs.failed} and starts_with(${moduleLogs.response}, 'Unreachable:'))`;
  const found = yield* read
    .select({
      module: moduleLogs.module,
      calls: sql`count(*) filter (where ${isSilent})`.mapWith(globalThis.Number),
      isLast: sql<boolean>`(array_agg(${isSilent} order by ${moduleLogs.id} desc))[1]`,
    })
    .from(moduleLogs)
    .where(gt(moduleLogs.createdAt, DateTime.subtract(now, { days: 1 })))
    .groupBy(moduleLogs.module)
    .orderBy(moduleLogs.module);
  return Array.filter(found, ({ isLast }) => isLast);
});

/** The servers that do not take connections where they are looked at, or nothing if no server is. */
const silentServers = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  if (!settings.watchServers) return null;
  const watched = yield* read.query.servers.findMany({
    where: { answers: { isAnswering: { isNotNull: true } } },
    columns: { id: true, name: true },
    with: { answers: { where: { isAnswering: false }, orderBy: { check: "asc" } } },
    orderBy: { name: "asc" },
  });
  if (Array.isReadonlyArrayEmpty(watched)) return null;
  return Array.flatMap(watched, ({ answers, id, name }) => {
    const failing = Array.map(answers, ({ check }) => check);
    const moments = Array.flatMap(answers, ({ since }) => Array.fromNullishOr(since));
    return Array.isReadonlyArrayNonEmpty(failing) && Array.isReadonlyArrayNonEmpty(moments)
      ? [{ _tag: "ServerSilent" as const, id, name, checks: failing, since: Array.min(moments, DateTime.Order) }]
      : [];
  });
});

/** What the domains lack that mails come from, and how their last test mails did. Nothing where nobody knows anything. */
const senders = Effect.gen(function* () {
  const domains = yield* MailDomains.list;
  const known = Array.filter(domains, ({ records }) => records !== null);
  const tested = Array.filter(domains, ({ trial }) => trial !== null && trial.found !== null);
  const awaited = Array.filter(domains, ({ trial }) => trial !== null && trial.isRead);
  return {
    SenderUnproven: Array.isReadonlyArrayEmpty(known)
      ? null
      : Array.flatMap(known, ({ domain, records }) => {
          const lacks = missingProofs({ records });
          return Array.isReadonlyArrayEmpty(lacks) ? [] : [{ _tag: "SenderUnproven" as const, domain, lacks }];
        }),
    SenderDoubted: Array.isReadonlyArrayEmpty(tested)
      ? null
      : Array.flatMap(tested, ({ domain, records, trial }) => {
          // What is not in the DNS cannot hold, and is said already.
          const failed = Array.difference(failedProofs({ trial }), missingProofs({ records }));
          return Array.isReadonlyArrayNonEmpty(failed)
            ? [{ _tag: "SenderDoubted" as const, domain, broken: failed }]
            : [];
        }),
    TrialLost: Array.isReadonlyArrayEmpty(awaited)
      ? null
      : Array.flatMap(awaited, ({ domain, trial }) =>
          trial?.state === "late"
            ? [{ _tag: "TrialLost" as const, domain, ...Struct.pick(trial, ["recipient", "sentAt"]) }]
            : [],
        ),
  };
});

/** Less of a disk than this should not be free, as a part of the whole. */
const leastFree = 0.1;
/** In seconds. The codes of authenticators are already wrong by then. */
const mostApart = 60;

/** What was found of each kind, or nothing where there was nothing to look at. */
type Looked = {
  readonly [Tag in CheckName]: ReadonlyArray<Extract<Finding, { readonly _tag: Tag }>> | null;
};

/** The tasks of the daily work that wait until staff have them done. */
const heldBack = Effect.gen(function* () {
  const { settings } = yield* Office;
  const { of: lastOf } = yield* DailyHistory.lastly;
  return Array.flatMap(LimitedTask.literals, (task) => {
    const waiting = Option.getOrNull(Option.flatMapNullishOr(lastOf(task), Struct.get("heldBack")));
    const limit = settings.taskLimits[task];
    return waiting === null || limit === null ? [] : [{ _tag: "TaskHeldBack" as const, task, count: waiting, limit }];
  });
});

/** Whether something could be written into the directory for backups, if there is to be one. */
const backupDirectory = Effect.gen(function* () {
  const { copies } = yield* Storage;
  if (copies === null) return null;
  return yield* Effect.match(copies.look, {
    onFailure: ({ detail }) => [{ _tag: "BackupDirectoryClosed" as const, detail }],
    onSuccess: () => [],
  });
});

/** Looks at everything, the worst first. */
const looked = Effect.gen(function* () {
  const { read } = yield* Database;
  const { _tag: way } = yield* MailSending.way;
  const server = way === "Server" ? yield* (yield* Footing).mailServer : null;
  const { late } = yield* Jobs.use(({ backlog }) => backlog);
  const daily = yield* DailyHistory.state;
  const mails = yield* MailSending.failed;
  const returned = yield* MailSending.returned;
  const work = yield* read.$count(failures);
  const broken = yield* DownloadVersions.broken;
  const unknown = yield* Usage.untold;
  const hooks = yield* read.query.hooks.findMany({
    where: { enabled: true, failingSince: { isNotNull: true } },
    columns: { id: true, name: true, failingSince: true },
    orderBy: { name: "asc" },
  });
  const keys = yield* endingKeys;
  const tests = yield* Modules.inTestMode;
  const unsafe = yield* oneStepOnly;
  const backups = yield* Backups.state;
  const footing = yield* Footing;
  const disk = yield* footing.disk;
  const lead = Math.round(Math.abs(yield* footing.clockLead));
  const { names } = yield* Vault;
  const { lost, old } = yield* SealedSecrets.hanging;
  const funds = yield* Funds.short;
  const paused = yield* Restorations.standing;
  const tested = yield* Backups.lastTest;
  const found: Looked = {
    WorkPaused: paused === undefined ? null : [{ _tag: "WorkPaused", madeAt: paused.madeAt }],
    SecretsLost: Array.isReadonlyArrayNonEmpty(lost) ? [{ _tag: "SecretsLost", secrets: lost }] : [],
    KeyReplaced: Array.isReadonlyArrayNonEmpty(old)
      ? [{ _tag: "KeyReplaced", secrets: old }]
      : names.length === 1
        ? null
        : [],
    BackupLate:
      backups === null
        ? null
        : backups.isLate
          ? [{ _tag: "BackupLate", ...Struct.pick(backups, ["isPlanned", "madeAt"]) }]
          : backups.madeAt === null
            ? null
            : [],
    BackupDirectoryClosed: yield* backupDirectory,
    RestoreFailed:
      tested === null
        ? null
        : tested.found?.lost === 0
          ? []
          : [{ _tag: "RestoreFailed", ...Struct.pick(tested, ["madeAt", "trouble"]), lost: tested.found?.lost ?? 0 }],
    ServerSilent: yield* silentServers,
    DailyWorkLate: daily.isLate ? [{ _tag: "DailyWorkLate", endedAt: daily.endedAt }] : [],
    TaskHeldBack: yield* heldBack,
    JobsWaiting: late === null ? [] : [{ _tag: "JobsWaiting", ...late }],
    StorageClosed: Array.map(yield* Stores.closed, (one) => ({ _tag: "StorageClosed", ...one })),
    ScannerSilent: ScannerState.match(yield* Scans.state, {
      None: () => null,
      Answering: () => [],
      Silent: ({ detail }) => [{ _tag: "ScannerSilent" as const, detail }],
    }),
    DiskFull: disk === null ? null : disk.free < disk.size * leastFree ? [{ _tag: "DiskFull", ...disk }] : [],
    MailsOnlyLogged: way === "Nowhere" ? [{ _tag: "MailsOnlyLogged" }] : [],
    MailServerClosed:
      server === null
        ? null
        : server.trouble === null
          ? []
          : [{ _tag: "MailServerClosed", address: server.address, detail: server.trouble }],
    MailsNotSent: mails > 0 ? [{ _tag: "MailsNotSent", mails }] : way === "Nowhere" ? null : [],
    MailsReturned: returned > 0 ? [{ _tag: "MailsReturned", mails: returned }] : null,
    ...(yield* senders),
    WorkFailed: work > 0 ? [{ _tag: "WorkFailed", jobs: work }] : [],
    SystemSilent: Array.map(yield* silent, ({ calls, module }) => ({ _tag: "SystemSilent", module, calls })),
    UseUnknown: unknown === null ? null : unknown > 0 ? [{ _tag: "UseUnknown", services: unknown }] : [],
    FilesUnavailable: broken === null ? null : broken > 0 ? [{ _tag: "FilesUnavailable", files: broken }] : [],
    HookFailing: Array.flatMap(hooks, ({ failingSince, id, name }) =>
      failingSince === null ? [] : [{ _tag: "HookFailing", id, name, since: failingSince }],
    ),
    KeyEnding: Array.map(keys, (key) => ({ _tag: "KeyEnding", ...key })),
    SecretEnding: Array.map(yield* Connections.ending, (secret) => ({ _tag: "SecretEnding", ...secret })),
    FundsShort: funds === null ? null : Array.map(funds, (registrar) => ({ _tag: "FundsShort", registrar })),
    ProxyUnknown: footing.isProxyKnown === null ? null : footing.isProxyKnown ? [] : [{ _tag: "ProxyUnknown" }],
    VariableUnknown: Array.isReadonlyArrayNonEmpty(footing.unknownVariables)
      ? [{ _tag: "VariableUnknown", names: footing.unknownVariables }]
      : null,
    ClocksApart: lead < mostApart ? [] : [{ _tag: "ClocksApart", seconds: lead }],
    TestMode: Array.map(tests, (module) => ({ _tag: "TestMode", module })),
    OneStepOnly: unsafe > 0 ? [{ _tag: "OneStepOnly", admins: unsafe }] : [],
  };
  return found;
});

const findingsOf = (found: Looked): ReadonlyArray<Finding> =>
  Array.flatMap(checks, (check): ReadonlyArray<Finding> => found[check] ?? []);

/** How much there is to look after. Every page for staff asks for it, so it is not looked at anew for each of them. */
export const problems = lately(Effect.map(looked, (found) => problemsIn(findingsOf(found)))).pipe(
  Effect.withSpan("Health.problems"),
);

/** What the database says of itself, in one row. */
const told = <A>(schema: Schema.Codec<A, unknown>, question: SQL) =>
  Database.use(({ stream }) =>
    stream(question).pipe(
      Stream.runHead,
      Effect.flatMap(Effect.fromOption),
      Effect.flatMap(Schema.decodeUnknownEffect(schema)),
      Effect.orDie,
    ),
  );

/** What runs. A database without tables can tell this as well. */
export const program: Effect.Effect<Program, never, Database | Footing> = Effect.gen(function* () {
  const { commit } = yield* Footing;
  const { database } = yield* told(
    Schema.Struct({ database: Schema.String }),
    sql`select current_setting('server_version') as database`,
  );
  return { version: packageJson.version, commit, engine: globalThis.navigator.userAgent, database };
}).pipe(Effect.withSpan("Health.program"));

/** What the staff should look at, and what wsctl runs on. */
export const state = Effect.gen(function* () {
  // Neither the queue, nor the size of the database, nor what wsctl stands on is among what `Changes` knows of.
  yield* beyond;
  const footing = yield* Footing;
  const { jobs } = yield* Jobs.use(({ backlog }) => backlog);
  const { databaseBytes } = yield* told(
    Schema.Struct({ databaseBytes: Schema.Int }),
    sql`select pg_database_size(current_database())::float8 as "databaseBytes"`,
  );
  const { bytes: fileBytes, files } = yield* Stores.total;
  const backups = yield* Backups.state;
  const daily = yield* DailyHistory.state;
  const found = yield* looked;
  return {
    program: yield* program,
    findings: findingsOf(found),
    fine: Array.filter(checks, (check) => found[check]?.length === 0),
    vitals: {
      databaseBytes,
      disk: yield* footing.disk,
      files,
      fileBytes,
      jobs,
      dailyWork: daily.endedAt,
      backups: backups?.isPlanned === true ? Struct.pick(backups, ["madeAt", "keyProvenAt"]) : null,
      lastUpdate: yield* lastUpdate,
    },
  } satisfies Health;
}).pipe(Effect.withSpan("Health.state"));

/** The records of which a step consists, by what the log calls them. */
const recordsOf = {
  mail: ["mailAccount", "relay"],
  payment: ["gateway"],
  product: ["product"],
  server: ["server"],
  registrar: ["registrar"],
  extensions: ["tld"],
  currencies: ["currency"],
  colleagues: ["admin"],
} as const satisfies Partial<Readonly<Record<Step, ReadonlyArray<RecordKind>>>>;

const record = sql<RecordKind>`${activities.activity} ->> 'record'`;
const rulesOfCompany = Array.filter(RuleName.literals, (rule) => sectionOf[rule] === "company");

const latest = Array.reduce<DateTime.Utc | null, DateTime.Utc | null>(null, (one, other) =>
  one === null || other === null ? (one ?? other) : DateTime.max(one, other),
);

/** When something of each step was saved the last time, as far as the log and the versions of the rules know. */
const changes = Effect.gen(function* () {
  const { read } = yield* Database;
  const saved = yield* read
    .select({ record, at: max(activities.createdAt) })
    .from(activities)
    .where(
      and(
        sql`${activities.activity} ->> '_tag' = 'RecordSaved'`,
        inArray(record, Array.flatten(Record.values(recordsOf))),
      ),
    )
    .groupBy(record);
  const [version] = yield* read
    .select({ at: settingVersions.publishedAt })
    .from(settingVersions)
    .where(arrayOverlaps(settingVersions.rules, rulesOfCompany))
    .orderBy(desc(settingVersions.number))
    .limit(1);
  const [{ app } = { app: null }] = yield* read.select({ app: max(admins.totpSince) }).from(admins);
  const [{ key } = { key: null }] = yield* read
    .select({ key: max(passkeys.createdAt) })
    .from(passkeys)
    .where(isNotNull(passkeys.adminId));
  const [{ service } = { service: null }] = yield* read
    .select({ service: max(secondSteps.createdAt) })
    .from(secondSteps)
    .where(isNotNull(secondSteps.adminId));
  const planned = yield* Backups.plannedAt;
  const savedOf = (step: keyof typeof recordsOf) =>
    latest(
      Array.map(
        Array.filter(saved, (one) => Array.some(recordsOf[step], (each) => each === one.record)),
        Struct.get("at"),
      ),
    );
  return {
    company: version?.at ?? null,
    security: latest([app, key, service]),
    backups: planned,
    ...Record.map(recordsOf, (_, step) => savedOf(step)),
  } satisfies Record<Step, DateTime.Utc | null>;
});

/** How a step stands of which there is so much. */
const of = (step: Step, holding: Holding | null, isDone = holding !== null): Omit<StepState, "changedAt"> => ({
  step,
  holding,
  isDone,
  isTest: false,
  lacks: [],
});

/** What is there does not help as long as something of it is missing. */
const lackingUnless = (isThere: boolean, what: Lacking): Partial<StepState> =>
  isThere ? {} : { isDone: false, lacks: [what] };

const named = (names: ReadonlyArray<string>): Holding | null =>
  Array.isReadonlyArrayNonEmpty(names) ? { _tag: "Names", names } : null;

/** How far the operator has come. Each step is done once there is what it is about. */
export const firstSteps = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const currencies = yield* read.query.currencies.findMany({ columns: { code: true }, orderBy: { code: "asc" } });
  const inUse = Effect.map(Array.flatMap(({ enabled, name }: ModuleView) => (enabled ? [name] : [])));
  const gateways = yield* inUse(Modules.gatewayList);
  const registrars = yield* inUse(Modules.list("registrar"));
  const tests = yield* Modules.inTestMode;
  const way = yield* MailSending.way;
  const backups = yield* Backups.state;
  const isTwoStepOnly = (yield* oneStepOnly) === 0;
  const isBackedUp = backups?.isPlanned !== false;
  const counts = yield* Effect.all({
    server: read.$count(servers),
    product: read.$count(products, ne(products.status, "draft")),
    extensions: read.$count(tlds),
    colleagues: read.$count(admins),
  });
  const letIn = yield* read.$count(servers, eq(servers.isLetIn, true));
  const lacking = Array.filter(CompanyRule.literals, (rule) => settings[rule] === null);
  const rules = yield* read.query.taxRules.findMany({
    columns: { area: true, country: true, level: true, taxClassId: true },
  });
  const counted = (step: keyof typeof counts) => of(step, { _tag: "Count", count: counts[step] }, counts[step] > 0);
  const used = (step: "payment" | "registrar", modules: ReadonlyArray<ModuleName>) => ({
    ...of(
      step,
      Array.isReadonlyArrayNonEmpty(modules) ? { _tag: "Modules", modules } : { _tag: "Count", count: 0 },
      Array.isReadonlyArrayNonEmpty(modules),
    ),
    isTest: Array.some(modules, (name) => Array.contains(tests, name)),
  });
  const switched = (step: Step, isOn: boolean) => of(step, { _tag: "Switch", isOn }, isOn);
  const states = {
    company: {
      ...of(
        "company",
        { _tag: "Company", name: settings.companyName, place: settings.companyAddress },
        Array.isReadonlyArrayEmpty(lacking),
      ),
      // Whoever is somewhere else can already become a customer.
      lacks: isUnionOpen(rules, settings) ? [...lacking, "unionTaxes"] : lacking,
    },
    mail: of(
      "mail",
      named(
        MailWay.match(way, {
          Relay: ({ address }) => Array.fromNullishOr(address),
          Account: ({ address }) => [address],
          Server: ({ address, from }) => [from, address],
          Nowhere: () => [],
        }),
      ),
      MailSending.isReady(way),
    ),
    payment: used("payment", gateways),
    product: counted("product"),
    server: {
      ...counted("server"),
      ...lackingUnless(counts.server === 0 || letIn > 0, "serverAnswer"),
    },
    registrar: used("registrar", registrars),
    extensions: {
      ...counted("extensions"),
      ...lackingUnless(counts.extensions === 0 || (yield* Extensions.areSold), "extensionPrice"),
    },
    currencies: of("currencies", named(Array.map(currencies, Struct.get("code")))),
    colleagues: counted("colleagues"),
    security: switched("security", isTwoStepOnly),
    backups: switched("backups", isBackedUp),
  } satisfies Record<Step, Omit<StepState, "changedAt">>;
  const changedAt = yield* changes;
  return {
    pages: SiteClosings.stateOf(yield* SiteClosings.standing),
    version: packageJson.version,
    steps: Array.map(Step.literals, (step) => ({
      ...states[step],
      changedAt: states[step].isDone ? changedAt[step] : null,
    })),
  } satisfies FirstSteps;
}).pipe(Effect.withSpan("Health.firstSteps"));
