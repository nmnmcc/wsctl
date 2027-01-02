/**
 * Copies of everything that wsctl keeps, made once a day or more often, and kept for some
 * days on a server that takes files by SFTP, in a bucket of an object store, or in a directory such as a mounted disk.
 */
import { Array, DateTime, Number, Option, Redacted, Result, Schema, SchemaTransformation, String } from "effect";

import * as CalendarDate from "./CalendarDate.ts";
import { BackupRunId, StoreId } from "./Ids.ts";
import { expects } from "./Problem.ts";
import { HostName, Line, OptionalLine } from "./Text.ts";
import { Trouble } from "./Trouble.ts";

/** As `ssh-keygen -l` shows the fingerprint of a key. */
export const HostKey = Schema.String.check(Schema.isPattern(/^SHA256:[A-Za-z0-9+/]{43}$/u, expects("host_key")));

/** Where the copies go. */
export const Target = Schema.TaggedUnion({
  /** A server that takes files by SFTP. wsctl signs in there with a key of its own. */
  Sftp: {
    host: HostName,
    port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
    user: Line,
    /** Relative to the home of the user, unless it begins with a slash. Empty for the home itself. */
    directory: OptionalLine,
    /** The fingerprint of the key of the server, so that no other server gets the copies. */
    hostKey: HostKey,
  },
  /** A store of the file storage. The copies lie in the folder `backups` there. */
  Store: { storeId: StoreId },
  /** The directory that `WSCTL_BACKUP_DIR` names on the machine of wsctl, such as a disk that is mounted for them. */
  Directory: {},
});
export type Target = typeof Target.Type;

export const SftpTarget = Target.cases.Sftp;
export type SftpTarget = typeof SftpTarget.Type;

const hoursOfDay = Array.makeBy(24, (hour) => hour);

/** When copies are made by themselves. */
export const Timing = Schema.TaggedUnion({
  /** Once a day, as soon as the daily work is done. */
  AfterDailyWork: {},
  /** At a full hour of the operator's day, and again and again so many hours later. */
  AtHours: {
    hour: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 23 })),
    every: Schema.Literals([24, 12, 8, 6, 4, 3, 2, 1]),
  },
});
export type Timing = typeof Timing.Type;
export const AtHours = Timing.cases.AtHours;
export type AtHours = typeof AtHours.Type;

/** The hours of a day at which a copy is made, the earliest first. */
export const hoursOf = ({ every, hour }: Omit<AtHours, "_tag">): ReadonlyArray<number> =>
  Array.filter(hoursOfDay, (one) => one % every === hour % every);

/**
 * The public half of a key of `age`, with which a copy is sealed. Only whoever has the other half can read it then. One that is
 * safe from quantum computers, which begins with `age1pq1`, is much longer.
 */
export const Recipient = Schema.String.pipe(Schema.decode(SchemaTransformation.trim())).check(
  Schema.isPattern(/^age1(?:[02-9ac-hj-np-z]{58}|pq1[02-9ac-hj-np-z]{1952})$/u, expects("recipient")),
);

/** As much of a public key as people need to tell it from another. */
export const beginningOf = (recipient: string): string => `${String.takeLeft(16)(recipient)}…`;

/** The private keys in a file as `age-keygen` writes it. What begins with `#` there is for people. */
export const privateKeysIn = (file: string): ReadonlyArray<Redacted.Redacted> =>
  Array.filterMap(String.split(file, /\r?\n/u), (line) => {
    const key = String.trim(line);
    return key === "" || String.startsWith("#")(key) ? Result.failVoid : Result.succeed(Redacted.make(key));
  });

/** What only the private key for a public one opens. */
export const SealChallenge = Schema.Struct({
  /** A short text in a file of `age`, written in letters. What is in it is the answer. */
  sealed: Schema.String,
});

/** What shows that somebody has the private key for a public one. */
export const SealProof = Schema.Struct({
  recipient: Recipient,
  /** What wsctl has sealed for the public key as a challenge, opened with the private one. */
  answer: Line,
});
export type SealProof = typeof SealProof.Type;

/** For whom copies are sealed. */
export const Seal = Schema.Struct({
  recipient: Recipient,
  /**
   * The moment of the last challenge that was opened with the private key. Somebody had it then. No test of a backup says
   * that, as wsctl restores it with a key of its own.
   */
  provenAt: Schema.DateTimeUtc,
});
export type Seal = typeof Seal.Type;

export const BackupPlan = Schema.Struct({
  /** Where the copies go, or nowhere, and then none is made. */
  target: Schema.NullOr(Target),
  /** Whether the operator makes copies in another way. Then nobody is told that wsctl makes none. */
  isElsewhere: Schema.Boolean,
  timing: Timing,
  /**
   * For how many days a copy is kept. The newest is kept anyway, and of each day that ended more than a day ago only the last
   * one.
   */
  keepDays: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 3650 })),
  /** Whether the files in file stores are in the copies, and not only those on the machine of wsctl. */
  withStores: Schema.Boolean,
  /**
   * Whether a copy is restored into a database of its own once a week, and removed from there again, to see that it can be. One
   * that is sealed is opened with a key of wsctl for that, so that this says nothing of the private key of the operator.
   */
  isTested: Schema.Boolean,
});
export type BackupPlan = typeof BackupPlan.Type;

/** What was in a copy that was restored to test it. */
export const Restored = Schema.Struct({
  customers: Schema.Int,
  invoices: Schema.Int,
  files: Schema.Int,
  /** Files that the database names and that are not in the copy. Those of stores are only counted if the copy is to have them. */
  lost: Schema.Int,
});
export type Restored = typeof Restored.Type;

/** How it went when a copy was read from its place and restored into a database of its own. */
export const RestoreTest = Schema.Struct({
  /** In milliseconds. */
  took: Schema.Int,
  found: Schema.NullOr(Restored),
  /** Why it could not be restored. */
  trouble: Schema.NullOr(Trouble),
});
export type RestoreTest = typeof RestoreTest.Type;

export const BackupView = Schema.Struct({
  ...BackupPlan.fields,
  /** For whom copies are sealed, or nothing if whoever gets to the place can read them. */
  seal: Schema.NullOr(Seal),
  /** The key with which wsctl signs in to an SFTP server, as `authorized_keys` takes it, once there is one. */
  publicKey: Schema.NullOr(Schema.String),
  /** Where the copies go, in a word: the name of the server or of the bucket, or the path of the directory. */
  place: Schema.NullOr(Schema.String),
  /** The directory that whoever runs wsctl has named for them, if there is one. */
  directory: Schema.NullOr(Schema.String),
  /** When the last copy was made that was found to be whole. */
  madeAt: Schema.NullOr(Schema.DateTimeUtc),
  /** When the next one is made, unless there is nowhere for it to go. */
  nextAt: Schema.NullOr(Schema.DateTimeUtc),
  /** How often it was tried in vain since the last copy. */
  failures: Schema.Int,
  /** What came of the last copy that was restored to test it, and when that copy was made. */
  lastTest: Schema.NullOr(Schema.Struct({ madeAt: Schema.DateTimeUtc, ...RestoreTest.fields })),
});
export type BackupView = typeof BackupView.Type;

/** The name of a copy, such as `wsctl-20261221T030000Z.tar`, which says when it was made. That of a sealed one ends with `.age`. */
export const CopyName = Schema.String.check(
  Schema.isPattern(/^wsctl-\d{8}T\d{6}Z\.tar(?:\.age)?$/u, { expected: "the name of a copy" }),
);
export type CopyName = typeof CopyName.Type;

/** To the second, as copies are seldom made more than once a minute. */
export const nameOf = (madeAt: DateTime.Utc, { isSealed }: { readonly isSealed: boolean }): CopyName =>
  `wsctl-${String.replaceAll(/[-:]|\.\d{3}/gu, "")(DateTime.formatIso(madeAt))}.tar${isSealed ? ".age" : ""}`;

/** When a copy was made, if the name is one of a copy. */
export const madeAtOf = (name: string): Option.Option<DateTime.Utc> =>
  Option.flatMap(
    String.match(/^wsctl-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar(?:\.age)?$/u)(name),
    ([, year, month, day, hours, minutes, seconds]) =>
      DateTime.make(`${year}-${month}-${day}T${hours}:${minutes}:${seconds}Z`),
  );

export const CopyView = Schema.Struct({
  name: CopyName,
  size: Schema.Int,
  madeAt: Schema.DateTimeUtc,
  /** From when on it is removed, unless it is still the newest. It can come earlier if a later one is made on the same day. */
  keptUntil: Schema.DateTimeUtc,
});
export type CopyView = typeof CopyView.Type;

/** For so many days every copy is kept. After that, the last one of a day tells of it. */
const daysWithAll = 2;

/** Says until when each of some copies is kept, which are given from the newest to the oldest. */
export const keeping = <Copy extends { readonly madeAt: DateTime.Utc }>(
  copies: ReadonlyArray<Copy>,
  { keepDays, zone }: { readonly keepDays: number; readonly zone: DateTime.TimeZone },
): ReadonlyArray<Copy & { readonly keptUntil: DateTime.Utc }> => {
  const dayOf = ({ madeAt }: Copy) => CalendarDate.ofInstant(DateTime.setZone(madeAt, zone));
  return Array.map(copies, (copy, index) => {
    const later = copies[index - 1];
    const isLast = later === undefined || dayOf(later) !== dayOf(copy);
    return {
      ...copy,
      keptUntil: DateTime.add(copy.madeAt, { days: isLast ? keepDays : Number.min(keepDays, daysWithAll) }),
    };
  });
};

/**
 * What is done for a copy, one after the other: the database is written into a file, the place answers, the copy is
 * written there, and it is read again to see that it is what was written.
 */
export const BackupStep = Schema.Literals(["dump", "connect", "write", "verify"]);
export type BackupStep = typeof BackupStep.Type;

/** A step that has ended. */
export const StepTaken = Schema.Struct({
  step: BackupStep,
  /** In milliseconds. */
  took: Schema.Int,
  /** Why it did not end well. Nothing comes after such a step. */
  trouble: Schema.NullOr(Trouble),
});
export type StepTaken = typeof StepTaken.Type;

/** How a copy was made, or was not. All sizes are in bytes. */
export const BackupRun = Schema.Struct({
  id: BackupRunId,
  /** What the copy is called where it lies. */
  name: CopyName,
  /** The version of wsctl that has made it, and that can read it. */
  version: Schema.String,
  startedAt: Schema.DateTimeUtc,
  /** What the copy is made of, as soon as the database is written down. */
  databaseBytes: Schema.NullOr(Schema.Int),
  attachmentBytes: Schema.NullOr(Schema.Int),
  /** How much of it has got to the place, once that has ended. */
  writtenBytes: Schema.NullOr(Schema.Int),
  steps: Schema.Array(StepTaken),
  /** What came of it when the copy was restored to test it, as one of each week is. */
  test: Schema.NullOr(RestoreTest),
  /** Whether it is being made now. */
  isGoingOn: Schema.Boolean,
});
export type BackupRun = typeof BackupRun.Type;

/** What has become of a copy. One that nobody works on any more, and that never came to an end, broke off. */
export const BackupState = Schema.Literals(["verified", "failed", "going_on", "broken_off"]);
export type BackupState = typeof BackupState.Type;

export const troubleIn = (steps: ReadonlyArray<StepTaken>): StepTaken["trouble"] =>
  Option.getOrNull(Option.flatMapNullishOr(Array.last(steps), ({ trouble }) => trouble));

export const stateOf = ({ isGoingOn, steps }: Pick<BackupRun, "isGoingOn" | "steps">): BackupState =>
  troubleIn(steps) !== null
    ? "failed"
    : steps.length === BackupStep.literals.length
      ? "verified"
      : isGoingOn
        ? "going_on"
        : "broken_off";

/** How long all steps took together, in milliseconds. */
export const tookOf = (steps: ReadonlyArray<StepTaken>): number =>
  Array.reduce(steps, 0, (sum, { took }) => sum + took);
