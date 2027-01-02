/** Whether wsctl is well, and whether it is ready for customers. */
import { Array, Number, pipe, Schema, Struct } from "effect";

import { Address } from "./Address.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { Connection } from "./Connections.ts";
import { LimitedTask } from "./DailyWork.ts";
import { HookId, ServerId } from "./Ids.ts";
import { SenderProof } from "./MailAccounts.ts";
import { ModuleName, RegistrarName } from "./Modules.ts";
import { PagesState } from "./SiteClosings.ts";
import { Email } from "./Text.ts";
import { Trouble } from "./Trouble.ts";
import { ServerCheck } from "./Vocabulary.ts";

/** What was sealed: accounts at other systems, passwords of services, what people sign in with, and all else. */
export const SecretPlace = Schema.Literals(["connections", "services", "people", "others"]);
export type SecretPlace = typeof SecretPlace.Type;

const SecretCount = Schema.Struct({ of: SecretPlace, count: Schema.Int });
export type SecretCount = typeof SecretCount.Type;

/** What `wsctl reseal` has sealed anew, what still hangs on an old key, and what no key opens any more. */
export const Resealing = Schema.Struct({
  sealed: Schema.Array(SecretCount),
  old: Schema.Array(SecretCount),
  lost: Schema.Array(SecretCount),
});
export type Resealing = typeof Resealing.Type;

/** Something that the staff should look at. */
export const Finding = Schema.TaggedUnion({
  /** A backup was restored that was made then. Until somebody lets it, wsctl sends no mails and does nothing by itself. */
  WorkPaused: { madeAt: Schema.DateTimeUtc },
  /** What cannot be read any more, as the key that has sealed it is not in `WSCTL_SECRET_KEY`. */
  SecretsLost: { secrets: Schema.NonEmptyArray(SecretCount) },
  /** What an old key in `WSCTL_SECRET_KEY` has sealed, which has to stay there until the first one seals it anew. */
  KeyReplaced: { secrets: Schema.NonEmptyArray(SecretCount) },
  /**
   * There is no backup of late, on which all invoices and customers hang. Either wsctl was to make one, or nobody
   * has said where they go.
   */
  BackupLate: { isPlanned: Schema.Boolean, madeAt: Schema.NullOr(Schema.DateTimeUtc) },
  /** The last backup that was restored to test it, and why that did not work, or how many of its files were missing. */
  RestoreFailed: { madeAt: Schema.DateTimeUtc, trouble: Schema.NullOr(Trouble), lost: Schema.Int },
  /** A server that does not take connections where wsctl looks at it every minute, and since when. */
  ServerSilent: {
    id: ServerId,
    name: Schema.String,
    checks: Schema.NonEmptyArray(ServerCheck),
    since: Schema.DateTimeUtc,
  },
  /** Nothing can be written into the directory that `WSCTL_BACKUP_DIR` names, whether or not backups go there yet. */
  BackupDirectoryClosed: { detail: Schema.String },
  /** The daily work has not ended when it should have. */
  DailyWorkLate: { endedAt: Schema.NullOr(Schema.DateTimeUtc) },
  /** A task of the daily work has more to do than it may do by itself, and waits until staff have it done. */
  TaskHeldBack: { task: LimitedTask, count: Schema.Int, limit: Schema.Int },
  /** Jobs are not begun with, as if nobody were there to do them. */
  JobsWaiting: { jobs: Schema.Int, since: Schema.DateTimeUtc },
  /** Nothing can be written where new files go: into a store, or onto the machine itself without one. */
  StorageClosed: { store: Schema.NullOr(Schema.String), detail: Schema.String },
  /** The program that looks at files does not answer. Nobody can load what comes until it does. */
  ScannerSilent: { detail: Schema.String },
  /** Variables of the environment that are called like those of wsctl, and that it does not know. One is misspelt, or of another version. */
  VariableUnknown: { names: Schema.NonEmptyArray(Schema.String) },
  /** Less than a tenth of the disk is free that has the directory of data. In bytes. */
  DiskFull: { free: Schema.Finite, size: Schema.Finite },
  /** No mail server is set up. Mails are only written into the log of the program. */
  MailsOnlyLogged: {},
  /** The mail server that the environment names does not answer, or does not let wsctl in. */
  MailServerClosed: { address: Schema.String, detail: Schema.String },
  /** Mails of the last days that did not get away. */
  MailsNotSent: { mails: Schema.Int },
  /** A domain that mails come from, and what other mail servers do not find there. */
  SenderUnproven: { domain: Schema.String, lacks: Schema.Array(SenderProof) },
  /** A domain that mails come from, and what of its proofs did not hold when the last test mail arrived. */
  SenderDoubted: { domain: Schema.String, broken: Schema.NonEmptyArray(SenderProof) },
  /** A test mail to a mailbox that wsctl reads has not arrived there. */
  TrialLost: { domain: Schema.String, recipient: Email, sentAt: Schema.DateTimeUtc },
  /** Mails of the last days that mail servers have given back. That there are none is not known, so it is never fine. */
  MailsReturned: { mails: Schema.Int },
  WorkFailed: { jobs: Schema.Int },
  /** A panel, registrar or payment provider that did not answer the last time, and how often it did not on this day. */
  SystemSilent: { module: Schema.String, calls: Schema.Int },
  /**
   * Services that cost something by how much of them is used, and of which nobody has told for two days how much that
   * is. None of it can be invoiced.
   */
  UseUnknown: { services: Schema.Int },
  /** Files for customers that could not be downloaded when wsctl last looked, which it does once a day. */
  FilesUnavailable: { files: Schema.Int },
  HookFailing: { id: HookId, name: Schema.String, since: Schema.DateTimeUtc },
  /** A key of the API that ends within a week, or that has ended and is still there. */
  KeyEnding: { name: Schema.String, owner: Schema.String, expiresAt: Schema.DateTimeUtc, hasEnded: Schema.Boolean },
  /** A secret by which another system knows wsctl, such as that of a mailbox, that is over within two weeks or already. */
  SecretEnding: { connection: Connection, name: Schema.String, endsOn: CalendarDate, hasEnded: Schema.Boolean },
  /** wsctl does not believe the web server in front of it, so that all visitors seem to be one. */
  ProxyUnknown: {},
  /** Less is left at a registrar than the renewals of the next 30 days cost, so that some of them would fail. */
  FundsShort: { registrar: RegistrarName },
  /** The clocks of wsctl and of its database do not agree, by so many seconds. */
  ClocksApart: { seconds: Schema.Int },
  /** A registrar or payment provider that is in use but does nothing real. */
  TestMode: { module: Schema.String },
  /** Those who may do everything and sign in with a password alone. */
  OneStepOnly: { admins: Schema.Int },
});
export type Finding = typeof Finding.Type;

/** How much there is to look after. Of work that has failed, each waits for somebody. */
export const problemsIn = (findings: ReadonlyArray<Finding>): number =>
  Number.sumAll(Array.map(findings, (finding) => (finding._tag === "WorkFailed" ? finding.jobs : 1)));

/** What is looked at, by what is found if it is not well. */
export const checks = Struct.keys(Finding.cases);
export const CheckName = Schema.Literals(checks);
export type CheckName = typeof CheckName.Type;

/** What runs. */
export const Program = Schema.Struct({
  version: Schema.String,
  /** The commit of the source, if it lies in a repository. */
  commit: Schema.NullOr(Schema.String),
  /** What wsctl runs on. */
  engine: Schema.String,
  /** The version of PostgreSQL. */
  database: Schema.String,
});
export type Program = typeof Program.Type;

/**
 * How wsctl was brought from one version to another, or, without one that it came from, how its plugins were. The backup
 * was made before, and is the way back.
 */
export const Update = Schema.Struct({
  from: Schema.NullOr(Schema.String),
  to: Schema.String,
  at: Schema.DateTimeUtc,
  backup: Schema.String,
});
export type Update = typeof Update.Type;

/** How much there is of everything, and when what is done every day was done the last time. */
export const Vitals = Schema.Struct({
  databaseBytes: Schema.Int,
  /** The disk that has the directory of data. In bytes. */
  disk: Schema.NullOr(Schema.Struct({ free: Schema.Finite, size: Schema.Finite })),
  /** Files of every kind, wherever they lie: at tickets and projects, to download, of accounts, the logo and others. */
  files: Schema.Int,
  fileBytes: Schema.Int,
  /** Jobs that are to be done now or later. */
  jobs: Schema.Int,
  /** When the daily work ended the last time. */
  dailyWork: Schema.NullOr(Schema.DateTimeUtc),
  /** When wsctl made its last backup, or nothing as long as it makes none because they have nowhere to go. */
  backups: Schema.NullOr(
    Schema.Struct({
      madeAt: Schema.NullOr(Schema.DateTimeUtc),
      /** When somebody last showed that they have the private key for sealed backups, if they are sealed. No test of wsctl does. */
      keyProvenAt: Schema.NullOr(Schema.DateTimeUtc),
    }),
  ),
  lastUpdate: Schema.NullOr(Update),
});

export const Health = Schema.Struct({
  program: Program,
  /** What the staff should look at, the worst first. */
  findings: Schema.Array(Finding),
  /**
   * What was looked at and is well, by what would have been found otherwise. What nobody does, or has done yet, is
   * not among them: it cannot have gone wrong, but it is not well either.
   */
  fine: Schema.Array(CheckName),
  vitals: Vitals,
});
export type Health = typeof Health.Type;

/** The changes that made some of the tables what they are. */
const Applied = Schema.Struct({
  applied: Schema.Int,
  /** The names of those that came with this version, and that the database still lacks. */
  pending: Schema.Array(Schema.String),
  /** The names of those that the database has, and that only a newer version knows. */
  unknown: Schema.Array(Schema.String),
});
export type Applied = typeof Applied.Type;

/** The same of all tables, and what they say of plugins. */
export const Migrations = Schema.Struct({
  ...Applied.fields,
  /** What plugins have brought that is not there any more, and of which nobody has decided yet what becomes of it. */
  gone: Schema.Array(Schema.String),
});
export type Migrations = typeof Migrations.Type;

/** Whether the tables are as this version and its plugins know them. */
export const areCurrent = ({ gone, pending, unknown }: Migrations): boolean =>
  Array.isReadonlyArrayEmpty([...gone, ...pending, ...unknown]);

const Installed = Schema.Struct({ program: Program, migrations: Migrations });

/** How an installation is, as the command `status` tells it. Only tables that are up to date can tell more. */
export const Status = Schema.Union([
  Schema.Struct({
    ...Installed.fields,
    ...Health.fields,
    /** Whether somebody has set it up. Until then nobody can sign in. */
    isSetUp: Schema.Boolean,
  }),
  Installed,
]);
export type Status = typeof Status.Type;

/** Something that was looked at, by what is found if it is not well, and what there is to say of it. */
export const Check = Schema.Struct({ name: Schema.String, ok: Schema.Boolean, says: Schema.String });
export type Check = typeof Check.Type;

/** What the command `doctor` tells. */
export const Examination = Schema.Struct({ checks: Schema.Array(Check) });

/** What there is to set up in a new installation, in an order in which each step finds what it needs. */
export const Step = Schema.Literals([
  "company",
  "mail",
  "payment",
  "product",
  "server",
  "registrar",
  "extensions",
  "currencies",
  "colleagues",
  "security",
  "backups",
]);
export type Step = typeof Step.Type;

/** Nobody can become a customer without these. */
export const RequiredStep = Schema.Literals(["company", "mail", "payment", "product"]);
export type RequiredStep = typeof RequiredStep.Type;

/** What of the company has to be known before anybody can become a customer. */
export const CompanyRule = Schema.Literals(["companyAddress", "companyEmail"]);
export type CompanyRule = typeof CompanyRule.Type;

/** What a step can still lack while the rest of it is there. */
export const Lacking = Schema.Literals([
  ...CompanyRule.literals,
  /** What private customers in the other member states of the European Union pay, if the company is in it. */
  "unionTaxes",
  /** That some server has let wsctl in. */
  "serverAnswer",
  /** What some extension on sale costs, as nobody can have one without a price. */
  "extensionPrice",
]);
export type Lacking = typeof Lacking.Type;

/** What there is of what a step is about. */
export const Holding = Schema.TaggedUnion({
  /** What the company is called, and where it is, once that is known. */
  Company: { name: Schema.String, place: Schema.NullOr(Address) },
  Names: { names: Schema.NonEmptyArray(Schema.String) },
  /** What plugins bring is called differently in each language. */
  Modules: { modules: Schema.NonEmptyArray(ModuleName) },
  Count: { count: Schema.Int },
  /** Something that is there or not. */
  Switch: { isOn: Schema.Boolean },
});
export type Holding = typeof Holding.Type;

export const StepState = Schema.Struct({
  step: Step,
  isDone: Schema.Boolean,
  holding: Schema.NullOr(Holding),
  /** Whether some of it does nothing real, such as an account for tests at a payment provider. */
  isTest: Schema.Boolean,
  /** What is missing, if only a part of it is. It can be done without what customers do not have to wait for. */
  lacks: Schema.Array(Lacking),
  /** When something of it was saved the last time, if there is anything and somebody knows. */
  changedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type StepState = typeof StepState.Type;

/** How far a new installation is. */
export const FirstSteps = Schema.Struct({
  /** Whether customers find the pages open. */
  pages: PagesState,
  /** Which version of wsctl it is. */
  version: Schema.String,
  steps: Schema.Array(StepState),
});
export type FirstSteps = typeof FirstSteps.Type;

export const isRequired: (step: Step) => step is RequiredStep = Schema.is(RequiredStep);

/** What is still to be done until customers can come. */
export const stepsLeft = (steps: ReadonlyArray<StepState>): ReadonlyArray<RequiredStep> =>
  pipe(
    steps,
    Array.filter(({ isDone }) => !isDone),
    Array.map(({ step }) => step),
    Array.filter(isRequired),
  );
