/** The commands that look at an installation and change nothing: `doctor` before it runs, and `status` while it does. */
import * as NodeDns from "@effect/platform-node/NodeDns";
import { Array, Console, type DateTime, Effect, Layer, Logger, Match, Predicate } from "effect";

import {
  areCurrent,
  type Check,
  type Finding,
  Examination,
  type Health as State,
  Status,
  type Update,
} from "#domain/Health";
import { addressIn } from "#domain/Site";
import { resolve } from "#domain/Translated";
import { catalogs } from "#localization/Catalogs";
import { texts } from "#localization/catalogs/en/staff/index";
import { findingText } from "#localization/Findings";
import * as Postgres from "#server/database/Postgres";
import * as Queue from "#server/database/Queue";
import * as Ground from "#server/Ground";
import * as Health from "#server/Health";
import * as Installations from "#server/Installations";
import { Jobs } from "#server/Jobs";
import * as Correspondence from "#server/mail/Correspondence";
import * as Smtp from "#server/mail/Smtp";
import * as Migrations from "#server/Migrations";
import * as Modules from "#server/Modules";
import * as Antivirus from "#server/modules/Antivirus";
import * as Undici from "#server/modules/Undici";
import * as Wiring from "#server/modules/Wiring";
import { Herald, incurious, Inquirer, inquiry, unheard } from "#server/Operation";
import * as Installed from "#server/plugins/Installed";
import * as Requirements from "#server/Requirements";
import { Reach } from "#server/security/Reach";
import { Vault } from "#server/security/Vault";
import { Site } from "#server/Site";
import { Storage } from "#server/stores/Storage";
import * as Tries from "#server/Tries";
import { placeOf } from "#staff/FindingPlaces";

import { answer, format, table } from "./Answering.ts";
import { codeOf, codes, Ended } from "./Ending.ts";

/** Less than what works needs: whoever only looks makes no directory, and does no job. */
const looking = Layer.mergeAll(
  Ground.layer,
  Jobs.layer,
  Site.layer,
  Storage.layer,
  Antivirus.layer,
  Layer.succeed(Herald, unheard),
  Layer.succeed(Inquirer, incurious),
).pipe(
  Layer.provideMerge(Layer.mergeAll(Smtp.layer, NodeDns.layer, Vault.layer, Queue.layer, Installed.layer)),
  Layer.provideMerge(
    Layer.mergeAll(
      Undici.layer,
      Wiring.layer,
      Layer.provide(Correspondence.layer, NodeDns.layer),
      Postgres.layer,
      Tries.layer,
    ),
  ),
  Layer.provideMerge(Layer.merge(Layer.provide(Reach.layer, NodeDns.layer), Postgres.layerClient)),
  // The answer is all that stands in the output, so that programs can read it.
  Layer.provideMerge(Layer.succeed(Logger.LogToStderr, true)),
);

/** For a look at tables that may be of any version. */
export const glancing = Requirements.after(Requirements.withAnyTables, looking);

const { health: own } = texts.health;

const line = ({ ok, says }: Check): string => `${ok ? "✓" : "✗"} ${says}`;

/** Ends with the code for that if not all is well. */
const attention = (isWell: boolean) => (isWell ? Effect.void : Effect.fail(new Ended({ code: codes.attention })));

/** What findings say in English, as everything of the command line. */
const saying = Effect.gen(function* () {
  const modules = yield* Modules.named;
  return findingText(texts, catalogs.en, yield* format, { modules, translate: (text) => resolve(text, ["en"]) });
});

/** What to do about something that no page can change, as it is on a machine and not in wsctl. */
const onMachine = (finding: Finding): string | null =>
  Match.value(finding).pipe(
    Match.tag("ClocksApart", () => "Let both machines set their clocks by NTP"),
    Match.tag("BackupDirectoryClosed", () => "Mount it, or correct WSCTL_BACKUP_DIR"),
    Match.tag("DiskFull", () => "Make room there, or choose a store for the files"),
    Match.tag(
      "MailServerClosed",
      () => "Look at that server, or correct WSCTL_SMTP_HOST, WSCTL_SMTP_PORT, WSCTL_SMTP_USER and WSCTL_SMTP_PASSWORD",
    ),
    Match.tag("MailsOnlyLogged", () => "Set WSCTL_SMTP_HOST, or add an email account"),
    Match.tag("SenderUnproven", () => "Whoever has that DNS adds them as TXT records, with what the mail server says"),
    Match.tag("TrialLost", () => "Look for it among the spam of that mailbox"),
    Match.tag("VariableUnknown", () => "Correct the name, or take it out"),
    Match.orElse(() => null),
  );

/** There is only one thing to do then. A new link stands in the log every hour. */
const notSetUp: Check = {
  name: "NotSetUp",
  ok: false,
  says: "Nobody can sign in yet. Run `wsctl install`, or open the link that `wsctl serve` writes into its log",
};

/** What was found, and where something can be done about it: on the machine, on a page, or either way. */
const spoken = Effect.gen(function* () {
  const said = yield* saying;
  // No page opens before somebody can sign in.
  const arePagesOpen = yield* Installations.isSetUp;
  const { url } = yield* Site;
  return (finding: Finding): string => {
    const place = arePagesOpen ? placeOf(finding) : null;
    return Array.join(
      Array.filter(
        [said(finding), onMachine(finding), place === null ? null : `See ${addressIn({ url: url.href }, place.href)}`],
        Predicate.isNotNull,
      ),
      ". ",
    );
  };
});

const checksOf = Effect.fnUntraced(function* ({ findings, fine }: State) {
  const said = yield* spoken;
  return [
    ...Array.map(findings, (finding): Check => ({ name: finding._tag, ok: false, says: said(finding) })),
    ...Array.map(fine, (name): Check => ({ name, ok: true, says: own.check[name] })),
  ];
});

/** What there is to say of an installation that could run. */
const looked = Effect.gen(function* () {
  const state = yield* inquiry(Health.state);
  const checks = yield* checksOf(state);
  return (yield* Installations.isSetUp) ? checks : [notSetUp, ...checks];
});

export const doctor = (asked: { readonly json: boolean }) =>
  Effect.gen(function* () {
    const needed = yield* Requirements.checks;
    const lacks = Array.filter(needed, ({ ok }) => !ok);
    // Only an installation that could run can tell how it is.
    const state = Array.isReadonlyArrayEmpty(lacks)
      ? yield* Effect.scoped(Effect.flatMap(Layer.build(looking), (context) => Effect.provideContext(looked, context)))
      : null;
    const checks = [...needed, ...(state ?? [])];
    if (asked.json) yield* answer(Examination, { checks });
    else {
      yield* Console.log(Array.join(Array.map(checks, line), "\n"));
      if (state === null)
        yield* Console.log(
          "\nwsctl does not run like this. Once it is right, run this again: there is more to look at then.",
        );
    }
    if (Array.isReadonlyArrayNonEmpty(lacks)) return yield* new Ended({ code: codeOf(lacks) });
    return yield* attention(Array.every(checks, ({ ok }) => ok));
  });

/** What runs and how it is, as far as the tables can tell it. */
const statusOf = Effect.gen(function* () {
  const migrations = yield* Migrations.progress;
  return areCurrent(migrations)
    ? { ...(yield* inquiry(Health.state)), migrations, isSetUp: yield* Installations.isSetUp }
    : { program: yield* Health.program, migrations };
});

const updateOf = ({ backup, from, to }: Update, at: string) =>
  [
    [own.lastUpdate, `${at}, ${own.fromTo(from, to)}`],
    [own.backupBefore, backup],
  ] as const;

const written = Effect.fnUntraced(function* (status: Status) {
  const { count, fileSize, instantWithZone, number } = yield* format;
  const { migrations, program } = status;
  const general = [
    ["wsctl", program.version],
    ...(program.commit === null ? [] : [[own.commit, program.commit] as const]),
    [own.engine, program.engine],
    ["PostgreSQL", program.database],
    ["Migrations", `${number(migrations.applied)} applied, ${number(migrations.pending.length)} pending`],
  ] as const;
  if (!("vitals" in status)) return `${table(general)}\n\n${line(Requirements.ofProgress(migrations))}`;
  const { findings, isSetUp, vitals } = status;
  const said = yield* spoken;
  const moment = (at: DateTime.Utc | null, never: string) => (at === null ? never : instantWithZone(at));
  return `${table([
    ...general,
    [own.dailyWork, moment(vitals.dailyWork, own.noDailyWork)],
    [own.jobs, number(vitals.jobs)],
    [own.database, fileSize(vitals.databaseBytes)],
    ...(vitals.disk === null
      ? []
      : [[own.disk, own.ofDisk(fileSize(vitals.disk.free), fileSize(vitals.disk.size))] as const]),
    [own.allFiles, own.files(count(vitals.files), fileSize(vitals.fileBytes))],
    ...(vitals.backups === null ? [] : [[own.lastBackup, moment(vitals.backups.madeAt, own.noBackup)] as const]),
    ...(vitals.backups === null || vitals.backups.keyProvenAt === null
      ? []
      : [[own.backupKey, instantWithZone(vitals.backups.keyProvenAt)] as const]),
    ...(vitals.lastUpdate === null ? [] : updateOf(vitals.lastUpdate, instantWithZone(vitals.lastUpdate.at))),
  ])}\n\n${
    isSetUp && Array.isReadonlyArrayEmpty(findings)
      ? `✓ ${own.well}`
      : Array.join(
          [...(isSetUp ? [] : [line(notSetUp)]), ...Array.map(findings, (finding) => `✗ ${said(finding)}`)],
          "\n",
        )
  }`;
});

export const status = (asked: { readonly json: boolean }) =>
  Effect.gen(function* () {
    const found = yield* statusOf;
    yield* asked.json ? answer(Status, found) : Effect.flatMap(written(found), (text) => Console.log(text));
    if (!areCurrent(found.migrations)) return yield* new Ended({ code: codes.configuration });
    return yield* "findings" in found
      ? attention(found.isSetUp && Array.isReadonlyArrayEmpty(found.findings))
      : Effect.void;
  });
