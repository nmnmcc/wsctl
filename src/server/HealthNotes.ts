/**
 * What the database cannot tell of the health of wsctl: whether files can be stored, the disk has room, the mail server lets
 * wsctl in, and what the DNS has. It can tell whether the jobs are done and by which keys all secrets are sealed, but the
 * one changes at every moment and the other takes long. All of this is looked at every minute and noted. So whatever tells
 * of it says the same, and nobody who opens a page waits for it.
 */
import { and, eq } from "drizzle-orm";
import { Array, Effect, Equal } from "effect";

import type { CheckName, Finding } from "#domain/Health";
import { missingProofs } from "#domain/MailDomains";
import { ScannerState } from "#domain/Stores";

import { Actor, system } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import { healthNotes } from "./database/schema/index.ts";
import { Footing } from "./Footing.ts";
import { Jobs } from "./Jobs.ts";
import * as MailDomains from "./MailDomains.ts";
import * as MailSending from "./MailSending.ts";
import { unreachable } from "./modules/ModuleError.ts";
import { inquiry, onItsOwn, operation } from "./Operation.ts";
import * as SealedSecrets from "./SealedSecrets.ts";
import { Vault } from "./security/Vault.ts";
import * as Scans from "./stores/Scans.ts";
import { Storage } from "./stores/Storage.ts";
import * as Stores from "./stores/Stores.ts";

/** What came of one look: what is wrong, or nothing if all is well. What cannot be told, or is not there, has no note. */
const note = <Name extends CheckName>(
  check: Name,
  finding: Extract<Finding, { readonly _tag: Name }> | null,
  /** The one that was looked at, if there are several: a store or a domain. */
  subject = "",
) => ({ check, subject, finding });

export type HealthNote = typeof healthNotes.$inferSelect;

/** Less of a disk than this should not be free, as a part of the whole. */
const leastFree = 0.1;
/** In seconds. The codes of authenticators are already wrong by then. */
const mostApart = 60;

const ofJobs = Effect.map(
  Jobs.use(({ backlog }) => backlog),
  ({ late }) => [note("JobsWaiting", late === null ? null : { _tag: "JobsWaiting", ...late })],
);

const ofSecrets = Effect.gen(function* () {
  const { names } = yield* Vault;
  const { lost, old } = yield* SealedSecrets.hanging;
  const isHanging = Array.isReadonlyArrayNonEmpty(old);
  return [
    note("SecretsLost", Array.isReadonlyArrayNonEmpty(lost) ? { _tag: "SecretsLost", secrets: lost } : null),
    ...(isHanging || names.length > 1
      ? [note("KeyReplaced", isHanging ? { _tag: "KeyReplaced", secrets: old } : null)]
      : []),
  ];
});

/** Whether something could be written into the directory for backups, if there is to be one. */
const ofBackupDirectory = Effect.gen(function* () {
  const { copies } = yield* Storage;
  if (copies === null) return [];
  return yield* copies.look.pipe(
    // A directory on another machine that is gone would be waited for without an end.
    Effect.timeoutOrElse({ duration: "3 seconds", orElse: () => unreachable("no answer") }),
    Effect.match({
      onFailure: ({ detail }) => [note("BackupDirectoryClosed", { _tag: "BackupDirectoryClosed", detail })],
      onSuccess: () => [note("BackupDirectoryClosed", null)],
    }),
  );
});

/** By what a store is called here. The machine itself has no name. */
const placeName = (store: string | null): string => store ?? "";

const ofStores = Effect.map(
  Stores.looks,
  Array.map(({ detail, store }) =>
    note("StorageClosed", detail === null ? null : { _tag: "StorageClosed", store, detail }, placeName(store)),
  ),
);

const ofScanner = Effect.map(
  Scans.state,
  ScannerState.match({
    None: () => [],
    Answering: () => [note("ScannerSilent", null)],
    Silent: ({ detail }) => [note("ScannerSilent", { _tag: "ScannerSilent", detail })],
  }),
);

const ofMachine = Effect.gen(function* () {
  const footing = yield* Footing;
  const disk = yield* footing.disk;
  const seconds = Math.round(Math.abs(yield* footing.clockLead));
  return [
    ...(disk === null
      ? []
      : [note("DiskFull", disk.free < disk.size * leastFree ? { _tag: "DiskFull", ...disk } : null)]),
    note("ClocksApart", seconds < mostApart ? null : { _tag: "ClocksApart", seconds }),
  ];
});

const ofMailServer = Effect.gen(function* () {
  const { _tag: way } = yield* MailSending.way;
  const server = way === "Server" ? yield* (yield* Footing).mailServer : null;
  if (server === null) return [];
  const { address, trouble } = server;
  return [note("MailServerClosed", trouble === null ? null : { _tag: "MailServerClosed", address, detail: trouble })];
});

const ofSenders = Effect.map(
  MailDomains.list,
  Array.flatMap(({ domain, records }) => {
    if (records === null) return [];
    const lacks = missingProofs({ records });
    const isProven = Array.isReadonlyArrayEmpty(lacks);
    return [note("SenderUnproven", isProven ? null : { _tag: "SenderUnproven", domain, lacks }, domain)];
  }),
);

/** How all of that is at this moment. */
export const seen = Effect.map(
  Effect.all([ofJobs, ofSecrets, ofBackupDirectory, ofStores, ofScanner, ofMachine, ofMailServer, ofSenders], {
    concurrency: "unbounded",
  }),
  Array.flatten,
).pipe(Effect.withSpan("HealthNotes.seen"));

/** What is looked at here. */
export type Elsewhere = Effect.Success<typeof seen>[number]["check"];

const noted = Database.use(({ read }) => read.query.healthNotes.findMany());

/** What was found the last time, without the stores, domains and mail servers that nobody uses any more since then. */
export const last = Effect.gen(function* () {
  const all = yield* noted;
  const places = Array.map(yield* Stores.receiving, ({ name }) => placeName(name));
  const domains = yield* MailDomains.names;
  const { _tag: way } = yield* MailSending.way;
  return Array.filter(all, ({ check, subject }) => {
    if (check === "StorageClosed") return Array.contains(places, subject);
    if (check === "SenderUnproven") return Array.contains(domains, subject);
    return check !== "MailServerClosed" || way === "Server";
  });
}).pipe(Effect.withSpan("HealthNotes.last"));

const isOf =
  (one: HealthNote) =>
  ({ check, subject }: HealthNote) =>
    check === one.check && subject === one.subject;

/** Looks at all of it, and notes what is another way than before. Otherwise every answer made from it would be made anew. */
export const look = Effect.gen(function* () {
  const [before, now] = yield* inquiry(Effect.all([noted, seen]));
  const changed = Array.filter(now, (one) => !Array.some(before, (other) => Equal.equals(one, other)));
  const gone = Array.filter(before, (one) => !Array.some(now, isOf(one)));
  const { check, subject } = healthNotes;
  yield* operation(
    Writer.use((writer) =>
      Effect.all(
        [
          ...Array.map(gone, (one) =>
            writer.delete(healthNotes).where(and(eq(check, one.check), eq(subject, one.subject))),
          ),
          ...Array.map(changed, ({ finding, ...one }) =>
            writer
              .insert(healthNotes)
              .values({ ...one, finding })
              .onConflictDoUpdate({ target: [check, subject], set: { finding } }),
          ),
        ],
        { discard: true },
      ),
    ),
  );
}).pipe(
  (looking) => onItsOwn(looking, "It was not noted how wsctl is"),
  Effect.provideService(Actor, system),
  Effect.withSpan("HealthNotes.look"),
);
