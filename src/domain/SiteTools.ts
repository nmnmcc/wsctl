/** What a website is made of beside its mail and its backups, as its panel keeps it: its programs, and what these need. */
import { Schema } from "effect";

import { NewPassword } from "./Password.ts";
import { expects } from "./Problem.ts";
import { Email, Line } from "./Text.ts";

/** The parts of a website that customers look after here without its panel. */
export const SiteTool = Schema.Literals(["wordpress", "databases", "ftp", "php", "schedule"]);
export type SiteTool = typeof SiteTool.Type;

/** By what a panel finds one of these again. */
export const SiteThing = Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(500));

/** A folder of a website, such as `blog` or `shop/old`, and nothing for the website itself. */
export const SiteFolder = Schema.String.check(
  Schema.isMaxLength(100),
  Schema.isPattern(/^(?:[\w-]+(?:\/[\w-]+)*)?$/, expects("site_folder")),
);

/** What is called by letters that every panel, every database and every shell takes. */
const plainName = (most: number) =>
  Schema.String.check(Schema.isMaxLength(most), Schema.isPattern(/^[a-z][a-z0-9_]*$/, expects("plain_name")));

/** A WordPress in the account of a service. */
export const WordPressSite = Schema.Struct({
  id: Schema.String,
  /** Where its first page is. */
  url: Schema.URLFromString,
  /** Nothing if the panel does not tell. */
  title: Schema.NullOr(Schema.String),
  version: Schema.String,
  /** The newest version that there is, if the panel tells. */
  newest: Schema.NullOr(Schema.String),
});
export type WordPressSite = typeof WordPressSite.Type;

/** Those of a service. */
export const WordPressSites = Schema.Struct({
  sites: Schema.Array(WordPressSite),
  /** Whether the panel signs somebody in to one of them without their password there. */
  signsIn: Schema.Boolean,
  /** Whether the panel can be asked to bring the newest version. */
  updates: Schema.Boolean,
});
export type WordPressSites = typeof WordPressSites.Type;

/** What a WordPress is made with. Its title is the domain at first, and is changed in it. */
export const NewWordPress = Schema.Struct({
  folder: SiteFolder,
  /** The one who looks after it. */
  username: Schema.String.check(
    Schema.isMinLength(3),
    Schema.isMaxLength(60),
    Schema.isPattern(/^[A-Za-z0-9][\w.-]*$/, expects("user_name")),
  ),
  email: Email,
  password: NewPassword,
});
export type NewWordPress = typeof NewWordPress.Type;

/** What a panel puts before and after the names that are chosen for what is in an account, so that no two are the same. */
export const Naming = Schema.Struct({ before: Schema.String, after: Schema.String });
export type Naming = typeof Naming.Type;

export const SiteDatabase = Schema.Struct({
  name: Schema.String,
  /** Who gets into it. */
  users: Schema.Array(Schema.String),
  /** Nothing if the panel does not tell. */
  usedMegabytes: Schema.NullOr(Schema.Finite),
});
export type SiteDatabase = typeof SiteDatabase.Type;

/** The databases of a service. */
export const SiteDatabases = Schema.Struct({
  databases: Schema.Array(SiteDatabase),
  naming: Naming,
  /** Under what the programs of the website find them. */
  host: Schema.String,
});
export type SiteDatabases = typeof SiteDatabases.Type;

/** A database with a user of the same name, who may do everything in it. */
export const NewDatabase = Schema.Struct({ name: plainName(16), password: NewPassword });
export type NewDatabase = typeof NewDatabase.Type;

export const FtpAccount = Schema.Struct({
  username: Schema.String,
  /** What it gets to, as the panel writes it. */
  folder: Schema.String,
});
export type FtpAccount = typeof FtpAccount.Type;

/** The accounts that get to files of a service by FTP, beside that of the service itself. */
export const FtpAccounts = Schema.Struct({ accounts: Schema.Array(FtpAccount), naming: Naming });
export type FtpAccounts = typeof FtpAccounts.Type;

/** An account that gets to one folder of a website, or to all of it. */
export const NewFtpAccount = Schema.Struct({ name: plainName(16), folder: SiteFolder, password: NewPassword });
export type NewFtpAccount = typeof NewFtpAccount.Type;

/** Another password for what has one. */
export const PasswordChange = Schema.Struct({ password: NewPassword });

/** With which PHP a website runs. */
export const SitePhp = Schema.Struct({
  /** One of the versions, or nothing if it runs with one that cannot be chosen. */
  current: Schema.NullOr(Schema.String),
  versions: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
});
export type SitePhp = typeof SitePhp.Type;

export const PhpChoice = Schema.Struct({ version: SiteThing });

/** When something is done, as cron has it: minute, hour, day of the month, month and day of the week. */
export const Schedule = Schema.String.check(
  Schema.isMaxLength(100),
  Schema.isPattern(/^[\d*,/-]+(?: [\d*,/-]+){4}$/, expects("schedule")),
);

/** What the server does for a website again and again. */
export const SiteTask = Schema.Struct({ id: Schema.String, schedule: Schema.String, command: Schema.String });
export type SiteTask = typeof SiteTask.Type;

export const SiteTasks = Schema.Struct({ tasks: Schema.Array(SiteTask) });
export type SiteTasks = typeof SiteTasks.Type;

export const NewSiteTask = Schema.Struct({ schedule: Schedule, command: Line });
export type NewSiteTask = typeof NewSiteTask.Type;
