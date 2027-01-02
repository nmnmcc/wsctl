/**
 * The backups of services at their panels. A panel takes its time to make one and to bring one back, so what is ordered
 * is written down, and what comes of it is looked after until it is over. What was ordered to be made first is there
 * before anything is brought back.
 */
import { and, eq, isNotNull, lte } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, Order, Predicate, Result, String, Struct } from "effect";

import type { Activity } from "#domain/Activity";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound } from "#domain/Errors";
import type { ServiceId } from "#domain/Ids";
import {
  type BackupStep,
  type BackupTime,
  type BackupTurn,
  givesWay,
  nextDay,
  PackContent,
  type Restoration,
  type Restoring,
  type SiteBackup,
  type SiteBackups,
} from "#domain/SiteBackups";
import { isLiveService, isRunningService } from "#domain/Vocabulary";

import { Actor, system } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import { siteBackupRuns } from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import * as Machines from "./Machines.ts";
import { logged } from "./Modules.ts";
import type { Archive } from "./modules/Panel.ts";
import {
  auditAccount,
  first,
  inquiry,
  known,
  ofAccount,
  Office,
  onItsOwn,
  operation,
  withAccount,
} from "./Operation.ts";
import {
  about,
  accountOf,
  type Anew,
  atPanel,
  type Errand,
  heldOf,
  mayDo,
  panelNow,
  type Subject,
} from "./Provisioning.ts";
import { requireAtRest } from "./RelocationRecords.ts";
import * as Services from "./Services.ts";

type Run = typeof siteBackupRuns.$inferSelect;

/** The backups of a running service at its panel, and how the log keeps what the panel is asked. */
const backupsOf = Effect.fnUntraced(function* (subject: Subject, errand: Errand) {
  const { module, panel, serverId, service } = yield* atPanel(subject, errand);
  if (panel.backups === undefined) return yield* refuse("module_unavailable");
  const held = heldOf(service);
  const concern = about(subject.customerId, subject.id, serverId);
  return {
    backups: panel.backups,
    held,
    isRunning: isRunningService(service.status),
    service,
    keeping: (action: string) => logged(module, action, held.username, concern),
  };
});

/**
 * How many snapshots of a machine its customer may have, who then makes and deletes them. Where that is none, wsctl makes
 * one before the machine is made anew, and deletes it after some days.
 */
const allowanceOf = Effect.fnUntraced(function* (
  subject: Subject,
  { backups, service }: Pick<Effect.Success<ReturnType<typeof backupsOf>>, "backups" | "service">,
) {
  const { snapshots } = backups;
  if (snapshots?.most === undefined) return 0;
  return yield* snapshots.most(yield* inquiry(ofAccount(subject.customerId)(accountOf(service))));
});

const instantOf = (madeAt: BackupTime): DateTime.Utc =>
  Predicate.isString(madeAt) ? CalendarDate.midnight(madeAt) : madeAt;

const latestFirst = Order.mapInput(Order.flip(DateTime.Order), ({ madeAt }: SiteBackup) => instantOf(madeAt));

/** Those that there are at the panel, the latest first. */
const listed = Effect.fnUntraced(function* ({ backups, held, keeping }: Effect.Success<ReturnType<typeof backupsOf>>) {
  const { backups: all, most } = yield* backups.all(held).pipe(keeping("backups"));
  return { backups: Array.sort(all, latestFirst), most };
});

/** The backups of a service, and what was last ordered there. While it is suspended, they can only be had as files. */
export const view = Effect.fn("SiteBackups.view")(function* (subject: Subject) {
  const place = yield* backupsOf(subject, "look");
  const { schedule } = place.backups;
  const [{ backups, most }, turns] = yield* Effect.all(
    [
      listed(place),
      // Only some may know it, such as root of a server with cPanel. That is no reason to show nothing.
      schedule === undefined
        ? Effect.succeed([])
        : schedule(place.held).pipe(
            place.keeping("backupSchedule"),
            Effect.orElseSucceed((): ReadonlyArray<BackupTurn> => []),
          ),
    ],
    { concurrency: "unbounded" },
  );
  const run = yield* inquiry(
    Database.use(({ read }) =>
      read.query.siteBackupRuns.findFirst({
        columns: { step: true, restores: true, reinstalls: true, startedAt: true, endedAt: true },
        where: { serviceId: subject.id },
      }),
    ),
  );
  const { download, make, pack, restoring, snapshots } = place.backups;
  const allowed = yield* allowanceOf(subject, place);
  const { settings, today } = yield* inquiry(Office);
  const last = Array.head(backups);
  const isMadeToday = Option.exists(
    last,
    ({ madeAt }) => CalendarDate.ofInstant(DateTime.setZone(instantOf(madeAt), settings.timeZone)) >= today,
  );
  return {
    backups,
    most,
    turns,
    next: nextDay(turns, today, isMadeToday),
    makes: (make !== undefined || allowed > 0) && place.isRunning,
    allowed: allowed > 0 ? allowed : null,
    restores: restoring !== undefined && place.isRunning,
    downloads: download !== undefined,
    packs: pack === undefined ? [] : PackContent.literals,
    always: restoring?.always ?? [],
    passwords: restoring?.passwords ?? [],
    keptFor: snapshots?.outlast !== true || allowed > 0 ? null : settings.keepSnapshotsFor,
    run: run === undefined ? null : { ...run, reinstalls: run.reinstalls !== null },
  } satisfies SiteBackups;
});

/** Writes into the log of the account what is done at the backups of a service, and what became of it. */
const note = Effect.fnUntraced(function* (
  service: Services.Service,
  restores: Restoration | null,
  tags: { readonly made: "SiteBackupFailed" | "SiteBackupOrdered"; readonly restored: Restored },
) {
  const reference = yield* Services.reference(service);
  const activity: Activity =
    restores === null
      ? { _tag: tags.made, ...reference }
      : { _tag: tags.restored, ...reference, madeAt: restores.madeAt };
  yield* auditAccount(activity);
});
type Restored = "SiteRestoreFailed" | "SiteRestoreOrdered" | "SiteRestored";

/** Writes down what is ordered, unless something goes on there. */
const begin = (
  { customerId, id }: Subject,
  { reinstalls = null, ...ordered }: Pick<Run, "known" | "restores" | "step"> & { readonly reinstalls?: Anew | null },
) =>
  operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now } = yield* Office;
        const service = yield* Services.serviceOf(id);
        yield* requireAtRest([id]);
        const run = { ...ordered, reinstalls, startedAt: now, askedAt: null, nextAt: now, endedAt: null };
        const begun = yield* first(
          writer
            .insert(siteBackupRuns)
            .values({ serviceId: id, ...run })
            .onConflictDoUpdate({
              target: siteBackupRuns.serviceId,
              set: run,
              setWhere: isNotNull(siteBackupRuns.endedAt),
            })
            .returning({ serviceId: siteBackupRuns.serviceId }),
        );
        if (begun === undefined) return yield* refuse("action_in_progress");
        return yield* note(service, ordered.restores, { made: "SiteBackupOrdered", restored: "SiteRestoreOrdered" });
      }),
    ),
  );

/** Each fills the disk of a server for a while. */
const often: Limits.Limit = { limit: 10, window: "1 day" };

/** Refuses to have another one made where the panel makes none, or where its customer has as many as they may. */
const requireRoom = Effect.fnUntraced(function* (
  subject: Subject,
  place: Effect.Success<ReturnType<typeof backupsOf>>,
  backups: ReadonlyArray<SiteBackup>,
) {
  if (place.backups.make !== undefined) return undefined;
  const allowed = yield* allowanceOf(subject, place);
  if (allowed === 0) return yield* refuse("module_unavailable");
  return backups.length < allowed ? undefined : yield* refuse("snapshots_full");
});

/** Has a backup made. */
export const make = Effect.fn("SiteBackups.make")(function* (subject: Subject) {
  const place = yield* backupsOf(subject, "change");
  yield* Limits.allow(["site backup", subject.id], often);
  const { backups } = yield* listed(place);
  yield* requireRoom(subject, place, backups);
  return yield* begin(subject, { step: "making", restores: null, known: Array.map(backups, Struct.get("id")) });
});

/** Deletes one that somebody has had made, unless something goes on there. */
export const remove = Effect.fn("SiteBackups.remove")(function* (subject: Subject, backup: string) {
  const place = yield* backupsOf(subject, "change");
  const { snapshots } = place.backups;
  if (snapshots === undefined || (yield* allowanceOf(subject, place)) === 0) return yield* refuse("module_unavailable");
  const { backups } = yield* listed(place);
  const { madeAt } = yield* Effect.fromOption(
    Array.findFirst(backups, ({ id }) => id === backup),
    () => new NotFound(),
  );
  yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const run = yield* read.query.siteBackupRuns.findFirst({
        columns: { endedAt: true },
        where: { serviceId: subject.id, endedAt: { isNull: true } },
      });
      return run === undefined ? undefined : yield* refuse("action_in_progress");
    }),
  );
  yield* snapshots.remove(place.held, backup).pipe(place.keeping("removeSnapshot"));
  return yield* operation(
    withAccount(subject.customerId)(
      Effect.flatMap(Services.reference(place.service), (reference) =>
        auditAccount({ _tag: "SiteBackupRemoved", ...reference, madeAt }),
      ),
    ),
  );
});

/** Each is read from the disk of a server, or packed by it, and goes through wsctl. */
const files: Limits.Limit = { limit: 10, window: "1 day" };

/** Writes into the log that somebody has got all that is in a service, as far as it is in an archive. */
const handOut = Effect.fnUntraced(function* (
  { customerId }: Subject,
  { held, service }: Effect.Success<ReturnType<typeof backupsOf>>,
  { content, name }: Archive,
) {
  yield* operation(
    withAccount(customerId)(
      Effect.flatMap(Services.reference(service), (reference) =>
        auditAccount({ _tag: "SiteBackupDownloaded", ...reference, file: name }),
      ),
    ),
  );
  // Names from outside never become paths.
  return {
    content,
    name: String.replace(/[^\w.-]+/g, "-")(name) || `${held.username}.tar.gz`,
    type: "application/gzip",
  };
});

/** One of the backups of a service as a file. What the panel does not list for this very service is none of them. */
export const download = Effect.fn("SiteBackups.download")(function* (subject: Subject, backup: string) {
  const place = yield* backupsOf(subject, "look");
  if (place.backups.download === undefined) return yield* refuse("module_unavailable");
  const { backups } = yield* listed(place);
  if (!Array.some(backups, ({ id }) => id === backup)) return yield* new NotFound();
  yield* Limits.allow(["site backup file", subject.id], files);
  return yield* handOut(
    subject,
    place,
    yield* place.backups.download(place.held, backup).pipe(place.keeping("downloadBackup")),
  );
});

/** What a service has now as a file, which its panel packs for that. */
export const pack = Effect.fn("SiteBackups.pack")(function* (subject: Subject, content: PackContent) {
  const place = yield* backupsOf(subject, "look");
  if (place.backups.pack === undefined) return yield* refuse("module_unavailable");
  yield* Limits.allow(["site backup file", subject.id], files);
  return yield* handOut(
    subject,
    place,
    yield* place.backups.pack(place.held, content).pipe(place.keeping("packBackup")),
  );
});

/** So many snapshots of a machine are kept at most, as the operator pays for each. */
const mostSnapshots = 3;

/**
 * What becomes of the snapshots of a machine that is made anew: for how many days one is kept that is made before, or
 * nothing if none can be made, and whether those go that its customer has.
 */
export const onReinstall = Effect.fn("SiteBackups.onReinstall")(function* (service: Services.Service) {
  const { keepSnapshotsFor } = (yield* Office).settings;
  const backups = (yield* panelNow(service))?.panel.backups;
  if (backups?.snapshots === undefined) return { snapshotFor: null, losesSnapshots: false };
  const { outlast } = backups.snapshots;
  // Whoever can have some makes one before if they want to, and keeps it for as long as they like.
  const allowed = yield* allowanceOf(service, { backups, service }).pipe(Effect.orElseSucceed(() => 0));
  return { snapshotFor: outlast && allowed === 0 ? keepSnapshotsFor : null, losesSnapshots: !outlast && allowed > 0 };
});

/** Has a machine kept as it is now, and makes it anew once that is done. */
export const reinstall = Effect.fn("SiteBackups.reinstall")(function* (subject: Subject, anew: Anew) {
  const place = yield* backupsOf(subject, "change");
  if (place.backups.snapshots?.outlast !== true) return yield* refuse("module_unavailable");
  if (!(yield* mayDo("reinstall"))) return yield* refuse("action_not_offered");
  yield* Limits.allow(["site backup", subject.id], often);
  const { backups } = yield* listed(place);
  if (backups.length >= mostSnapshots) return yield* refuse("snapshots_full");
  return yield* begin(subject, {
    step: "making",
    restores: null,
    reinstalls: anew,
    known: Array.map(backups, Struct.get("id")),
  });
});

/** Has parts of a service brought back as a backup has them. */
export const restore = Effect.fn("SiteBackups.restore")(function* (
  subject: Subject,
  backup: string,
  { parts, savesFirst }: Restoring,
) {
  const place = yield* backupsOf(subject, "change");
  const { restoring } = place.backups;
  if (restoring === undefined) return yield* refuse("module_unavailable");
  const { always } = restoring;
  const shelf = yield* listed(place);
  const { backups } = shelf;
  const {
    id,
    madeAt,
    parts: held,
  } = yield* Effect.fromOption(
    Array.findFirst(backups, (one) => one.id === backup),
    () => new NotFound(),
  );
  if (!Array.every(parts, (part) => Array.contains(held, part))) return yield* new NotFound();
  if (savesFirst) {
    yield* requireRoom(subject, place, backups);
    if (givesWay(shelf, id)) return yield* refuse("backup_gives_way");
  }
  yield* Limits.allow(["site backup", subject.id], often);
  return yield* begin(subject, {
    step: savesFirst ? "making" : "restoring",
    restores: { id, madeAt, parts: Array.intersection(held, Array.union(parts, always)) },
    known: Array.map(backups, Struct.get("id")),
  });
});

/** How often a panel is asked what has become of it, and after how long nothing comes of it any more. */
const pause = Duration.seconds(30);
const patience = Duration.hours(24);
/** Whoever takes up a run has it for as long. If the program ends in between, another one goes on after that. */
const term = Duration.minutes(5);
/** It takes longer until a machine is made anew, which is waited for. */
const longTerm = Duration.minutes(20);

type Next = Pick<Run, "askedAt" | "step">;

/** What comes next, once the panel was asked. */
const advance = Effect.fnUntraced(function* (
  subject: Subject,
  { askedAt, known: before, reinstalls, restores, step }: Run,
) {
  // The machine takes some minutes for it. If the program has ended in between, nobody knows what became of it.
  if (step === "reinstalling") {
    if (askedAt !== null || reinstalls === null) return { askedAt, step: "failed" } satisfies Next;
    yield* Machines.act(subject, "reinstall", () => reinstalls);
    return { askedAt, step: "done" } satisfies Next;
  }
  const place = yield* backupsOf(subject, "change");
  const { backups, held, keeping } = place;
  const now = yield* DateTime.now;
  const same: Next = { askedAt, step };
  const asked: Next = { askedAt: now, step };
  if (step === "making") {
    if (askedAt === null) {
      const makes = reinstalls === null ? (backups.make ?? backups.snapshots?.make) : backups.snapshots?.make;
      if (makes === undefined) return yield* refuse("module_unavailable");
      return yield* makes(held).pipe(keeping("makeBackup"), Effect.as(asked));
    }
    const { backups: all } = yield* listed(place);
    if (Array.every(all, ({ id }) => Array.contains(before, id))) return same;
    const next = restores !== null ? "restoring" : reinstalls !== null ? "reinstalling" : "done";
    return { askedAt: null, step: next } satisfies Next;
  }
  // Only what is made has nothing to bring back.
  if (restores === null) return { askedAt, step: "done" } satisfies Next;
  const { restoring } = backups;
  if (restoring === undefined) return yield* refuse("module_unavailable");
  if (askedAt === null) {
    return yield* restoring.restore(held, restores.id, restores.parts).pipe(keeping("restoreBackup"), Effect.as(asked));
  }
  const outcome = yield* restoring.restored(held, restores.id, askedAt).pipe(keeping("restoredBackup"));
  return outcome === "running" ? same : ({ askedAt, step: outcome } satisfies Next);
});

const isOver = (step: BackupStep) => step === "done" || step === "failed";

/**
 * Takes up a run whose time has come, unless another program has it. That the panel is asked is written down before it
 * is, so that nothing is brought back a second time if the program ends in between.
 */
const take = (serviceId: ServiceId) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now } = yield* Office;
      const run = yield* first(
        writer
          .select()
          .from(siteBackupRuns)
          .where(and(eq(siteBackupRuns.serviceId, serviceId), lte(siteBackupRuns.nextAt, now)))
          .for("update"),
      );
      if (run === undefined) return undefined;
      yield* writer
        .update(siteBackupRuns)
        .set({
          askedAt: run.askedAt ?? now,
          nextAt: DateTime.addDuration(now, run.step === "reinstalling" ? longTerm : term),
        })
        .where(eq(siteBackupRuns.serviceId, serviceId));
      const { customerId } = yield* known(
        writer.query.services.findFirst({ columns: { customerId: true }, where: { id: serviceId } }),
      );
      return { run, subject: { customerId, id: serviceId } };
    }),
  );

const settle = (
  { customerId, id }: Subject,
  { expiresAt, reinstalls, restores, step: before }: Run,
  { askedAt, step }: Next,
) =>
  operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now, settings } = yield* Office;
        const isEnded = isOver(step);
        const isKept = reinstalls !== null && before === "making" && step === "reinstalling";
        yield* writer
          .update(siteBackupRuns)
          .set({
            askedAt,
            step,
            // The next step begins at once.
            nextAt: isEnded ? null : step === before ? DateTime.addDuration(now, pause) : now,
            endedAt: isEnded ? now : null,
            expiresAt: isKept ? (expiresAt ?? DateTime.add(now, { days: settings.keepSnapshotsFor ?? 0 })) : expiresAt,
          })
          .where(eq(siteBackupRuns.serviceId, id));
        // One that was made is among the others, and what is done to a machine is in the log already.
        if (!isEnded || (step === "done" && restores === null)) return;
        if (before === "reinstalling") return;
        const service = yield* Services.serviceOf(id);
        const restored = step === "done" ? "SiteRestored" : "SiteRestoreFailed";
        yield* note(service, restores, { made: "SiteBackupFailed", restored });
      }),
    ),
  );

const goOn = Effect.fn("SiteBackups.goOn")(function* (serviceId: ServiceId) {
  const taken = yield* take(serviceId);
  if (taken === undefined) return;
  const { run, subject } = taken;
  const { askedAt, startedAt, step } = run;
  const failed: Next = { askedAt, step: "failed" };
  const isLate = DateTime.isLessThan(DateTime.addDuration(startedAt, patience), yield* DateTime.now);
  const next = isLate
    ? failed
    : yield* advance(subject, run).pipe(
        // A panel that does not answer may do so later. What it or wsctl refuses stays so.
        Effect.catch((problem) =>
          Effect.succeed(
            problem._tag === "ModuleError" && problem.reason === "Unreachable" ? { askedAt, step } : failed,
          ),
        ),
      );
  yield* settle(subject, run, next);
});

/** Says when the first snapshot of a service is to be deleted that is still there. */
const expireAt = (serviceId: ServiceId, expiresAt: DateTime.Utc | null) =>
  operation(
    Writer.use((writer) =>
      writer.update(siteBackupRuns).set({ expiresAt }).where(eq(siteBackupRuns.serviceId, serviceId)),
    ),
  );

/** Deletes the snapshots of a service whose days are over. Those of a machine that is gone went with it. */
const expire = Effect.fn("SiteBackups.expire")(function* (id: ServiceId) {
  const now = yield* DateTime.now;
  const later = DateTime.add(now, { days: 1 });
  // Another program that looks meanwhile finds nothing to do.
  yield* expireAt(id, later);
  const { service, settings } = yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const found = read.query.services.findFirst({ columns: { customerId: true, status: true }, where: { id } });
      return { service: yield* known(found), settings: (yield* Office).settings };
    }),
  );
  if (!isLiveService(service.status)) return yield* expireAt(id, null);
  const subject = { customerId: service.customerId, id };
  const place = yield* backupsOf(subject, "change");
  const { snapshots } = place.backups;
  if (snapshots === undefined || (yield* allowanceOf(subject, place)) > 0) return yield* expireAt(id, null);
  const { backups } = yield* listed(place);
  const endOf = ({ madeAt }: SiteBackup) => DateTime.add(instantOf(madeAt), { days: settings.keepSnapshotsFor ?? 0 });
  const [over, kept] = Array.partition(backups, (one) =>
    DateTime.isGreaterThan(endOf(one), now) ? Result.fail(one) : Result.succeed(one),
  );
  yield* Effect.forEach(over, (one) => snapshots.remove(place.held, one.id).pipe(place.keeping("removeSnapshot")), {
    discard: true,
  });
  const next = Array.last(kept);
  return yield* expireAt(id, Option.getOrNull(Option.map(next, endOf)));
});

/** Goes on with all that was ordered, as far as its time has come. */
export const run = Effect.gen(function* () {
  const due = yield* inquiry(
    Effect.gen(function* () {
      const { now } = yield* Office;
      const { read } = yield* Database;
      return yield* read.query.siteBackupRuns.findMany({
        columns: { serviceId: true },
        where: { nextAt: { lte: now } },
        orderBy: { nextAt: "asc" },
      });
    }),
  );
  yield* Effect.forEach(due, ({ serviceId }) => onItsOwn(goOn(serviceId), "The backups of a service were left alone"), {
    concurrency: 5,
    discard: true,
  });
  const over = yield* inquiry(
    Effect.gen(function* () {
      const { now } = yield* Office;
      const { read } = yield* Database;
      return yield* read.query.siteBackupRuns.findMany({
        columns: { serviceId: true },
        where: { expiresAt: { lte: now }, nextAt: { isNull: true } },
      });
    }),
  );
  yield* Effect.forEach(
    over,
    ({ serviceId }) => onItsOwn(expire(serviceId), "Snapshots of a machine were not deleted"),
    {
      discard: true,
    },
  );
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("SiteBackups.run"));
