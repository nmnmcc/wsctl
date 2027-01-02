/** The backups of a service at its panel: which there are, having one made, and going back to one. */
import { Array, Option, Schema } from "effect";

import { addDays, CalendarDate, dateOf, weekday } from "./CalendarDate.ts";

/** What a backup can hold. Each is brought back by itself, as far as the panel can do that. */
export const BackupPart = Schema.Literals(["files", "databases", "mail"]);
export type BackupPart = typeof BackupPart.Type;

/** When a backup was made. Some panels tell only the day. */
export const BackupTime = Schema.Union([CalendarDate, Schema.DateTimeUtc]);
export type BackupTime = typeof BackupTime.Type;

/** A backup of a service, as its panel tells. */
export const SiteBackup = Schema.Struct({
  /** What the panel calls it. */
  id: Schema.String,
  madeAt: BackupTime,
  /** What can be brought back from it. */
  parts: Schema.Array(BackupPart),
  /** Nothing if the panel does not tell. */
  megabytes: Schema.NullOr(Schema.Finite),
  /** How much of that each part takes, as far as the panel tells it. */
  partMegabytes: Schema.optionalKey(
    Schema.Struct({
      files: Schema.optionalKey(Schema.Finite),
      databases: Schema.optionalKey(Schema.Finite),
      mail: Schema.optionalKey(Schema.Finite),
    }),
  ),
});
export type SiteBackup = typeof SiteBackup.Type;

/** What a panel packs that has now what is handed out: the website with its databases, or its mail. */
export const PackContent = Schema.Literals(["website", "mail"]);
export type PackContent = typeof PackContent.Type;

/** A day of the week, from 0 for Sunday to 6. */
const WeekdayNumber = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }));

const kept = {
  /** How many of these are kept. The oldest goes for a new one then. Nothing if the panel does not tell. */
  kept: Schema.NullOr(Schema.Int),
};

/** When a panel makes backups by itself. A panel can do several of these, each with backups of its own. */
export const BackupTurn = Schema.TaggedUnion({
  Hourly: kept,
  /** On these days of the week. */
  Daily: { ...kept, weekdays: Schema.Array(WeekdayNumber) },
  Weekly: { ...kept, weekdays: Schema.Array(WeekdayNumber) },
  /** On these days of the month. */
  Monthly: { ...kept, dates: Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 31 }))) },
});
export type BackupTurn = typeof BackupTurn.Type;

/** Whether some backups are made on a day. */
const isOn =
  (day: CalendarDate) =>
  (turn: BackupTurn): boolean =>
    BackupTurn.match(turn, {
      Hourly: () => true,
      Daily: ({ weekdays }) => Array.contains(weekdays, weekday(day)),
      Weekly: ({ weekdays }) => Array.contains(weekdays, weekday(day)),
      Monthly: ({ dates }) => Array.contains(dates, dateOf(day)),
    });

/**
 * The day on which the next backup is made: today, unless there is one of today already. The hour is up to the server, and
 * most panels do not tell it.
 */
export const nextDay = (
  turns: ReadonlyArray<BackupTurn>,
  today: CalendarDate,
  isMadeToday: boolean,
): CalendarDate | null =>
  Option.getOrNull(
    Array.findFirst(
      // Every day of a week, and every date of a month, comes within two months.
      Array.makeBy(62, (index) => addDays(today, index + (isMadeToday ? 1 : 0))),
      (day) => Array.some(turns, isOn(day)),
    ),
  );

/**
 * Whether a backup is still made, or the machine is made anew after that, or what comes from one is still brought back,
 * or what has become of that.
 */
export const BackupStep = Schema.Literals(["making", "reinstalling", "restoring", "done", "failed"]);
export type BackupStep = typeof BackupStep.Type;

/** What is brought back, and from which backup. */
export const Restoration = Schema.Struct({ id: Schema.String, madeAt: BackupTime, parts: Schema.Array(BackupPart) });
export type Restoration = typeof Restoration.Type;

/** What was last ordered at the backups of a service: one that is made, one that is gone back to, or both. */
export const SiteBackupRun = Schema.Struct({
  step: BackupStep,
  /** Nothing if a backup is only made. */
  restores: Schema.NullOr(Restoration),
  /** Whether the machine is made anew once the backup is there. */
  reinstalls: Schema.Boolean,
  startedAt: Schema.DateTimeUtc,
  /** Nothing as long as it goes on. */
  endedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type SiteBackupRun = typeof SiteBackupRun.Type;

/** The backups of a service, and what can be done with them. */
export const SiteBackups = Schema.Struct({
  /** The latest first. */
  backups: Schema.Array(SiteBackup),
  /** How many are kept. The oldest goes for a new one then. Nothing if the panel does not tell. */
  most: Schema.NullOr(Schema.Int),
  /** When the panel makes some by itself. Nothing if it does not tell, or makes none. */
  turns: Schema.Array(BackupTurn),
  /** The day of the next one of these. */
  next: Schema.NullOr(CalendarDate),
  /** Whether the panel makes one at any time. */
  makes: Schema.Boolean,
  /**
   * How many its customer may have at once, who deletes one before another is made when there are so many. Nothing if the
   * panel looks after that by itself.
   */
  allowed: Schema.NullOr(Schema.Int),
  /** Whether something of them can be brought back here now. */
  restores: Schema.Boolean,
  /** Whether each of them can be had as a file. */
  downloads: Schema.Boolean,
  /** What the panel packs and hands out as it is now. */
  packs: Schema.Array(PackContent),
  /** What comes back from every backup that is gone back to, whatever else is chosen. */
  always: Schema.Array(BackupPart),
  /**
   * With what the passwords of that day come back: with the files those of the control panel and of FTP, with the
   * databases those of who gets into them, and with the mail those of the mailboxes. Whoever knew one can use it again.
   */
  passwords: Schema.Array(BackupPart),
  /**
   * For how many days each is kept that was made before the machine was made anew. Nothing if none are made, or if its
   * customer decides how long.
   */
  keptFor: Schema.NullOr(Schema.Int),
  run: Schema.NullOr(SiteBackupRun),
});
export type SiteBackups = typeof SiteBackups.Type;

/** What is brought back from a backup. What has changed there since is lost. */
export const Restoring = Schema.Struct({
  parts: Schema.Array(BackupPart).check(Schema.isMinLength(1), Schema.isUnique()),
  /** Whether a backup is made before, so that this can be taken back as well. */
  savesFirst: Schema.Boolean,
});
export type Restoring = typeof Restoring.Type;

/**
 * Whether a new backup would be kept in place of one, as no more than some are kept. They are given with the latest
 * first.
 */
export const givesWay = ({ backups, most }: Pick<SiteBackups, "backups" | "most">, id: string): boolean =>
  most !== null &&
  Option.exists(
    Array.findFirstIndex(backups, (one) => one.id === id),
    (index) => index >= most - 1,
  );
