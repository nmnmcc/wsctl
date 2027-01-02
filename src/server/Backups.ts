/**
 * Copies of everything that wsctl keeps, made once a day or more often where the operator
 * says, and kept there for as many days as they choose.
 *
 * Each copy is read again as soon as it is written, and is only one if that is
 * what was written. How it went is kept for as long as the copy is, and so is
 * how it went where none came of it. Once a week, the copy is also restored,
 * as `RestoreTests` does. What is in a copy is for `Archive` to know.
 */
import { and, eq, isNotNull, lt, ne, sql } from "drizzle-orm";
import {
  Array,
  DateTime,
  Duration,
  Effect,
  Exit,
  FileSystem,
  Number,
  Option,
  Order,
  Path,
  Predicate,
  Result,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { Base64Url } from "effect/encoding";

import {
  AtHours,
  beginningOf,
  type RestoreTest,
  type BackupPlan,
  type BackupRun,
  BackupStep,
  type BackupView,
  type CopyName,
  type CopyView,
  hoursOf,
  keeping,
  madeAtOf,
  nameOf,
  type Seal,
  type SealProof,
  StepTaken,
  type Target,
  Timing,
} from "#domain/Backups";
import { NotFound, Refused } from "#domain/Errors";
import type { BackupRunId, StoreId } from "#domain/Ids";
import { type InParts, oneMore, pageOf } from "#domain/Page";

import packageJson from "../../package.json" with { type: "json" };
import * as Archive from "./Archive.ts";
import * as DailyHistory from "./DailyHistory.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { Dumper } from "./database/Dumper.ts";
import { backupPlan, backupRuns, stores } from "./database/schema/index.ts";
import { after } from "./database/Search.ts";
import * as Failures from "./Failures.ts";
import { Jobs } from "./Jobs.ts";
import { isTaken, throughout } from "./Lease.ts";
import type { Place } from "./modules/FileStore.ts";
import { isModuleError, ofSystem } from "./modules/ModuleError.ts";
import { asked, audit, first, inquiry, known, Office, office, operation } from "./Operation.ts";
import * as RestoreTests from "./RestoreTests.ts";
import * as Envelope from "./security/Envelope.ts";
import { Vault } from "./security/Vault.ts";
import { Sftp } from "./stores/Sftp.ts";
import { Storage } from "./stores/Storage.ts";
import * as Stores from "./stores/Stores.ts";
import * as Tally from "./stores/Tally.ts";
import { troubleOf } from "./Trouble.ts";

/** How long a copy is kept unless the operator says otherwise. */
const usualDays = 14;

/** The plan as it is stored, if there is one. */
const stored = Database.use(({ read }) => read.select().from(backupPlan)).pipe(Effect.orDie, Effect.map(Array.head));

const timingOf = ({ every, hour }: Pick<typeof backupPlan.$inferSelect, "every" | "hour">): Timing =>
  hour === null || every === null ? { _tag: "AfterDailyWork" } : AtHours.make({ hour, every });

const targetOf = ({ inDirectory, sftp, storeId }: typeof backupPlan.$inferSelect): Target | null =>
  storeId !== null ? { _tag: "Store", storeId } : inDirectory ? { _tag: "Directory" } : sftp;

const sealOf = ({ sealedFor, sealProvenAt }: typeof backupPlan.$inferSelect): Seal | null =>
  sealedFor === null || sealProvenAt === null ? null : { recipient: sealedFor, provenAt: sealProvenAt };

/** Where the copies go, if they go anywhere. */
const chosen = Effect.map(stored, (plan) => Option.flatMapNullishOr(plan, targetOf));

/** The name of a store for files. */
const storeNamed = Effect.fnUntraced(function* (storeId: StoreId) {
  const { read } = yield* Database;
  const { name } = yield* asked(
    first(read.select({ name: stores.name }).from(stores).where(eq(stores.id, storeId)).pipe(Effect.orDie)),
  );
  return name;
});

/** The directory for them on this machine, if whoever runs wsctl names one. */
const copiesHere = Storage.use(({ copies }) =>
  copies === null ? new Refused({ rule: "backup_directory_missing" }) : Effect.succeed(copies),
);

/** Where the copies go, in a word. */
const wordOf = Effect.fnUntraced(function* (target: Target) {
  if (target._tag === "Sftp") return target.host;
  if (target._tag === "Store") return yield* storeNamed(target.storeId);
  return Option.getOrNull(yield* Effect.option(Effect.map(copiesHere, Struct.get("title"))));
});

const isVerified = sql`(jsonb_array_length(${backupRuns.steps}) = ${BackupStep.literals.length}
  and ${backupRuns.steps} -> -1 -> 'trouble' = 'null'::jsonb)`;
const hasFailed = sql`(${backupRuns.steps} -> -1 -> 'trouble' <> 'null'::jsonb)`;

/** The last copy that was found to be whole. */
const latest = Database.use(({ read }) =>
  read
    .select({ id: backupRuns.id, madeAt: backupRuns.startedAt })
    .from(backupRuns)
    .where(isVerified)
    .orderBy(sql`${backupRuns.id} desc`)
    .limit(1),
).pipe(Effect.orDie, Effect.map(Array.head));

/** When a copy is made by itself the next time. It is in the past if that is about to happen. */
const nextAt = Effect.fnUntraced(function* ({
  savedAt,
  ...times
}: Pick<typeof backupPlan.$inferSelect, "every" | "hour" | "savedAt">) {
  const timing = timingOf(times);
  if (timing._tag === "AfterDailyWork") {
    const [next] = yield* DailyHistory.times(1);
    return next?.now ?? null;
  }
  const { now, settings } = yield* Office;
  const midnight = DateTime.startOf(DateTime.setZone(now, settings.timeZone), "day");
  const [ahead, past] = Array.partition(
    Array.flatMap([-1, 0, 1], (days) =>
      Array.map(hoursOf(timing), (hour) =>
        DateTime.toUtc(DateTime.setParts(DateTime.add(midnight, { days }), { hour })),
      ),
    ),
    (time) => (DateTime.isGreaterThan(time, now) ? Result.succeed(time) : Result.fail(time)),
  );
  const last = Option.getOrNull(Array.last(past));
  const next = Option.getOrNull(Array.head(ahead));
  // Whoever chooses an hour that has passed today means the next one.
  if (last === null || DateTime.isLessThan(last, savedAt)) return next;
  const { read } = yield* Database;
  const made = yield* read.query.backupRuns.findFirst({
    where: { startedAt: { gte: last } },
    columns: { id: true },
  });
  return made === undefined ? last : next;
});

/** What came of the last copy that was restored to test it, if one was and that is still wanted. */
export const lastTest = Effect.gen(function* () {
  const plan = yield* stored;
  if (!Option.exists(plan, (one) => one.isTested && targetOf(one) !== null)) return null;
  const { read } = yield* Database;
  const found = yield* read.query.backupRuns.findFirst({
    where: { test: { isNotNull: true } },
    columns: { test: true, startedAt: true },
    orderBy: { id: "desc" },
  });
  return found?.test == null ? null : { ...found.test, madeAt: found.startedAt };
}).pipe(Effect.withSpan("Backups.lastTest"));

/** Whether the files in stores are in a copy. */
const hasStores = (plan: Effect.Success<typeof stored>) =>
  Option.match(plan, { onNone: () => true, onSome: Struct.get("withStores") });

export const view = Effect.gen(function* () {
  // The next time comes by itself.
  yield* beyond;
  const { read } = yield* Database;
  const plan = yield* stored;
  const target = yield* chosen;
  const last = yield* latest;
  const planned = Option.filter(plan, (one) => targetOf(one) !== null);
  return {
    target: Option.getOrNull(target),
    isElsewhere: Option.exists(plan, Struct.get("isElsewhere")),
    timing: Option.match(plan, { onNone: () => Timing.cases.AfterDailyWork.make({}), onSome: timingOf }),
    keepDays: Option.match(plan, { onNone: () => usualDays, onSome: Struct.get("keepDays") }),
    seal: Option.getOrNull(Option.flatMapNullishOr(plan, sealOf)),
    withStores: hasStores(plan),
    isTested: Option.match(plan, { onNone: () => true, onSome: Struct.get("isTested") }),
    lastTest: yield* lastTest,
    publicKey: Option.getOrNull(Option.flatMapNullishOr(plan, Struct.get("publicKey"))),
    place: Option.isNone(target) ? null : yield* wordOf(target.value),
    directory: (yield* Storage).copies?.title ?? null,
    madeAt: Option.getOrNull(Option.map(last, Struct.get("madeAt"))),
    nextAt: Option.isNone(planned) ? null : yield* nextAt(planned.value),
    failures: yield* read.$count(
      backupRuns,
      and(hasFailed, Option.isNone(last) ? undefined : sql`${backupRuns.id} > ${last.value.id}`),
    ),
  } satisfies BackupView;
}).pipe(Effect.withSpan("Backups.view"));

/** How the copies were made and how it went where none came of it, the latest first. */
export const runs = Effect.fn("Backups.runs")(function* ({ before, limit }: InParts<BackupRunId> = {}) {
  // Whether somebody still works on one also changes by itself.
  yield* beyond;
  const { read } = yield* Database;
  const found = yield* read.query.backupRuns.findMany({
    where: { id: after(before) },
    extras: {
      isGoingOn: ({ id }) =>
        sql<boolean>`(${isTaken("backup")} and not exists (select from ${backupRuns} as later where later.id > ${id}))`,
    },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  return pageOf<BackupRun>(found, { limit });
});

/** How long it takes from one copy to the next, which takes longer at some times than at others. */
const patienceWith = (timing: Timing) => Duration.hours((timing._tag === "AtHours" ? timing.every : 24) + 2);

/**
 * When the last copy was made, and whether there should have been one since, as there should as long as nobody has said
 * where they go. Nothing if the operator makes them in another way.
 */
export const state = Effect.gen(function* () {
  const { now } = yield* Office;
  const plan = yield* stored;
  if (Option.exists(plan, Struct.get("isElsewhere"))) return null;
  const planned = Option.filter(plan, (one) => targetOf(one) !== null);
  if (Option.isNone(planned)) return { isPlanned: false, madeAt: null, keyProvenAt: null, isLate: true };
  const { savedAt, sealProvenAt } = planned.value;
  const patience = patienceWith(timingOf(planned.value));
  const madeAt = Option.getOrNull(Option.map(yield* latest, Struct.get("madeAt")));
  return {
    isPlanned: true,
    madeAt,
    keyProvenAt: sealProvenAt,
    isLate: DateTime.isLessThan(DateTime.max(savedAt, madeAt ?? savedAt), DateTime.subtractDuration(now, patience)),
  };
}).pipe(Effect.withSpan("Backups.state"));

/** When somebody said the last time where the copies go. */
export const plannedAt = Effect.map(stored, (plan) => Option.getOrNull(Option.map(plan, Struct.get("savedAt"))));

/** Where the copies lie. */
const placeOf = Effect.fnUntraced(function* (target: Target) {
  if (target._tag === "Store") return yield* Stores.within(target.storeId, "backups");
  if (target._tag === "Directory") return yield* copiesHere;
  const plan = yield* stored;
  const sealed = Option.flatMapNullishOr(plan, Struct.get("privateKey"));
  if (Option.isNone(sealed)) return yield* new Refused({ rule: "sftp_key_missing" });
  const privateKey = yield* Vault.use((vault) => vault.open("backup", sealed.value));
  return (yield* Sftp).place(target, privateKey);
});

/** A short name of where the copies go, for the log. */
const whereOf = Effect.fnUntraced(function* (target: Target | null) {
  if (target === null) return null;
  return target._tag === "Sftp"
    ? `sftp://${target.user}@${target.host}:${target.port}/${target.directory}`
    : yield* wordOf(target);
});

/** Has a failure say at which place it was. */
const at =
  (target: Target) =>
  <A, E, R>(asking: Effect.Effect<A, E, R>) =>
    Effect.catchIf(asking, isModuleError, (error) =>
      Effect.flatMap(wordOf(target), (word) => Effect.fail(word === null ? error : ofSystem(error, word))),
    );

/** Whether copies could go to a place: writes, reads, lists and removes a file there. */
export const attempt = Effect.fn("Backups.attempt")(function* (target: Target) {
  yield* at(target)(Stores.trial(yield* placeOf(target)));
});

/** Says where the copies go and for how long they stay, once wsctl has tried that place. */
export const save = Effect.fn("Backups.save")(function* ({
  isElsewhere,
  isTested,
  keepDays,
  target,
  timing,
  withStores,
}: BackupPlan) {
  if (target !== null) yield* attempt(target);
  const where = yield* whereOf(target);
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now } = yield* Office;
      const values = {
        storeId: target?._tag === "Store" ? target.storeId : null,
        sftp: target?._tag === "Sftp" ? target : null,
        inDirectory: target?._tag === "Directory",
        isElsewhere: target === null && isElsewhere,
        ...(timing._tag === "AtHours" ? Struct.pick(timing, ["every", "hour"]) : { every: null, hour: null }),
        keepDays,
        withStores,
        isTested,
        savedAt: now,
      };
      const isSealed = Option.exists(yield* stored, (plan) => sealOf(plan) !== null);
      yield* writer.insert(backupPlan).values(values).onConflictDoUpdate({ target: backupPlan.id, set: values });
      yield* audit(where === null ? { _tag: "BackupsStopped" } : { _tag: "BackupsPlanned", where, keepDays, isSealed });
    }),
  );
  return undefined;
});

/** So long after wsctl has asked, an answer counts. Some keep their private key far away from any browser. */
const answersFor = Duration.days(1);

/** What is marked, so that an answer is worth nothing for another key or at another time. */
const markedFor = (recipient: string, askedAt: string) => `${recipient} ${askedAt}`;

/**
 * Asks whether somebody has the private key for a public one: only with that they can read the answer in what this gives.
 * Nothing is kept of it, as wsctl knows its own marks again.
 */
export const challenge = Effect.fn("Backups.challenge")(function* ({ recipient }: Pick<SealProof, "recipient">) {
  const askedAt = `${DateTime.toEpochMillis(yield* DateTime.now)}`;
  const mark = yield* Vault.use((vault) => vault.mark("sealing", markedFor(recipient, askedAt)));
  // In a terminal it stands in a line of its own.
  const sealed = yield* Effect.mapError(
    Envelope.closeText(recipient, `${askedAt}.${Base64Url.encode(mark)}\n`),
    () => new Refused({ rule: "recipient_unfit" }),
  );
  return { sealed };
});

/** When wsctl asked for what somebody answers, if it did so lately. They had the key at some time after that. */
const provenAt = Effect.fnUntraced(function* ({ answer, recipient }: SealProof) {
  const [askedAt, mark = ""] = String.split(".")(answer);
  const shown = Result.getSuccess(Base64Url.decode(mark));
  const isOurs =
    Option.isSome(shown) &&
    (yield* Vault.use((vault) => vault.isMark("sealing", markedFor(recipient, askedAt), shown.value)));
  const now = yield* DateTime.now;
  return yield* Option.match(
    Option.filter(
      DateTime.make(globalThis.Number(askedAt)),
      (then) => isOurs && DateTime.isGreaterThan(DateTime.addDuration(then, answersFor), now),
    ),
    { onNone: () => new Refused({ rule: "seal_unproven" }), onSome: Effect.succeed },
  );
});

/** Has copies sealed for a key from now on, or notes that somebody still has it. Only who can open them gets that far. */
export const seal = Effect.fn("Backups.seal")(function* (proof: SealProof) {
  const { recipient } = proof;
  const sealed = { sealedFor: recipient, sealProvenAt: yield* provenAt(proof) };
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const isKnown = Option.exists(yield* stored, ({ sealedFor }) => sealedFor === recipient);
      yield* writer
        .insert(backupPlan)
        .values({ keepDays: usualDays, ...sealed })
        .onConflictDoUpdate({ target: backupPlan.id, set: sealed });
      yield* audit({ _tag: isKnown ? "BackupSealProven" : "BackupsSealed", recipient: beginningOf(recipient) });
    }),
  );
});

/** Leaves copies open from now on. */
export const unseal = operation(
  Effect.gen(function* () {
    const writer = yield* Writer;
    yield* asked(
      first(
        writer
          .update(backupPlan)
          .set({ sealedFor: null, sealProvenAt: null })
          .where(isNotNull(backupPlan.sealedFor))
          .returning({ id: backupPlan.id }),
      ),
    );
    yield* audit({ _tag: "BackupsUnsealed" });
  }),
).pipe(Effect.withSpan("Backups.unseal"));

/** Makes a new key for SFTP, and answers the line that the server needs to know. The old key stops working there. */
export const makeKey = Effect.fn("Backups.makeKey")(function* () {
  const { privateKey, publicKey } = yield* (yield* Sftp).makeKey("wsctl");
  const sealed = yield* Vault.use((vault) => vault.seal("backup", privateKey));
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer
        .insert(backupPlan)
        .values({ keepDays: usualDays, privateKey: sealed, publicKey })
        .onConflictDoUpdate({ target: backupPlan.id, set: { privateKey: sealed, publicKey } });
      yield* audit({ _tag: "BackupKeyMade" });
    }),
  );
  return publicKey;
});

/** Asks for a copy, unless one is under way or no place is set up for them. */
export const order = Effect.gen(function* () {
  if (Option.isSome(yield* chosen)) yield* Jobs.use((jobs) => jobs.offer({ _tag: "Backup" }, { id: "backup" }));
}).pipe(Effect.withSpan("Backups.order"));

/** Asks for one when its hour has come, where the plan has hours of its own. */
export const orderOnTime = Effect.gen(function* () {
  const isDue = yield* inquiry(
    Effect.gen(function* () {
      const plan = yield* stored;
      if (Option.isNone(plan) || plan.value.hour === null) return false;
      const next = yield* nextAt(plan.value);
      return next !== null && DateTime.isLessThanOrEqualTo(next, (yield* Office).now);
    }),
  );
  if (isDue) yield* order;
}).pipe(Effect.withSpan("Backups.orderOnTime"));

/** The database in a file of its own, for as long as somebody has to do with it. */
const dumped = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dump = path.join(yield* Effect.orDie(files.makeTempDirectoryScoped()), "database.dump");
  yield* Dumper.use((dumper) => dumper.dump(dump));
  return dump;
});

/** What a copy is called until it is whole. Only one is made at a time, and takes the place of one that broke off. */
const draft = "wsctl-unfinished.tar";

type Noted = Partial<
  Pick<typeof backupRuns.$inferInsert, "attachmentBytes" | "databaseBytes" | "test" | "writtenBytes">
>;

/** Writes down of a copy that is being made what is known of it by now. */
const note = (id: BackupRunId, noted: Noted) =>
  Database.use(({ transaction }) =>
    transaction(Writer.use((writer) => writer.update(backupRuns).set(noted).where(eq(backupRuns.id, id)))),
  ).pipe(Effect.orDie);

const encodeSteps = Schema.encodeEffect(Schema.fromJsonString(Schema.toCodecJson(Schema.Array(StepTaken))));

/** Does one step of a copy, and writes down how long it took and what stood against it. */
const takes =
  (id: BackupRunId) =>
  <A, E, R>(step: BackupStep, work: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const [took, exit] = yield* Effect.timed(Effect.exit(work));
      const trouble = Exit.isSuccess(exit) ? null : troubleOf(exit.cause);
      const taken = yield* Effect.orDie(encodeSteps([{ step, took: Math.round(Duration.toMillis(took)), trouble }]));
      yield* Effect.orDie(
        Database.use(({ transaction }) =>
          transaction(
            Writer.use((writer) =>
              writer
                .update(backupRuns)
                .set({ steps: sql`${backupRuns.steps} || ${taken}::jsonb` })
                .where(eq(backupRuns.id, id)),
            ),
          ),
        ),
      );
      return yield* exit;
    });

/** Whether a copy is where it was written, and is what was written. One that is not does not stay there. */
const verify = Effect.fnUntraced(
  function* (place: Place, name: CopyName, written: Tally.Total) {
    const read = yield* Tally.make;
    yield* Stream.runDrain(read.through(place.read(name)));
    yield* read.isWritten(written);
  },
  (checking, place, name) => Effect.onError(checking, () => Effect.ignore(place.remove(name))),
);

/** So often a copy is restored to test it. It is not put off for a day if one of them was made a little late. */
const testsApart = Duration.hours(6 * 24 + 12);

const isTestDue = Effect.fnUntraced(function* (now: DateTime.Utc) {
  const { read } = yield* Database;
  const tested = yield* read.query.backupRuns.findFirst({
    where: { test: { isNotNull: true }, startedAt: { gt: DateTime.subtractDuration(now, testsApart) } },
    columns: { id: true },
  });
  return tested === undefined;
}, Effect.orDie);

/** Restores a copy from where it lies, and writes down what came of it. Whatever that is, the copy is there. */
const test = Effect.fnUntraced(function* (id: BackupRunId, ...copy: Parameters<typeof RestoreTests.restored>) {
  const [took, exit] = yield* Effect.timed(Effect.exit(RestoreTests.restored(...copy)));
  const came: RestoreTest = {
    took: Math.round(Duration.toMillis(took)),
    found: Exit.isSuccess(exit) ? exit.value : null,
    trouble: Exit.isSuccess(exit) ? null : troubleOf(exit.cause),
  };
  if (Exit.isFailure(exit)) yield* Effect.logError("A backup could not be restored", exit.cause);
  yield* note(id, { test: came });
});

/**
 * Makes a copy of everything. It is noted as soon as it is there: whatever becomes of the old ones, which are removed
 * after it, is no reason to make another.
 */
export const make = Effect.gen(function* () {
  const plan = yield* stored;
  const target = Option.flatMapNullishOr(plan, targetOf);
  if (Option.isNone(plan) || Option.isNone(target)) return;
  const { isTested, sealedFor, withStores } = plan.value;
  const files = yield* FileSystem.FileSystem;
  const startedAt = yield* DateTime.now;
  const name = nameOf(startedAt, { isSealed: sealedFor !== null });
  const isDue = isTested && (yield* isTestDue(startedAt));
  // Nobody here can open what is sealed for somebody else. This key does as well, and is gone with this work.
  const testKey = isDue && sealedFor !== null ? yield* Envelope.keyLike(sealedFor) : null;
  const { id } = yield* known(
    first(
      Database.use(({ transaction }) =>
        transaction(
          Writer.use((writer) =>
            writer
              .insert(backupRuns)
              .values({ name, startedAt, version: packageJson.version })
              .returning({ id: backupRuns.id }),
          ),
        ),
      ),
    ),
  );
  const step = takes(id);
  const { place, ...written } = yield* Effect.scoped(
    Effect.gen(function* () {
      const dump = yield* step("dump", dumped);
      const databaseBytes = globalThis.Number((yield* Effect.orDie(files.stat(dump))).size);
      yield* note(id, { databaseBytes });
      const [where, held] = yield* step(
        "connect",
        Effect.all([Effect.tap(placeOf(target.value), ({ look }) => look), Archive.held({ withStores })]),
      );
      const attachmentBytes = Number.sumAll(Array.flatMap(held, (one) => Array.map(one.files, (file) => file.size)));
      yield* note(id, { attachmentBytes });
      const packed = yield* Tally.make;
      const recipients = Array.filter([sealedFor, testKey?.recipient], Predicate.isNotNullish);
      const content = packed.through(yield* Archive.pack(dump, held, recipients));
      yield* step(
        "write",
        Effect.ensuring(
          where.write(name, content, draft),
          Effect.flatMap(packed.size, (writtenBytes) => note(id, { writtenBytes })),
        ),
      );
      const total = yield* packed.total;
      yield* step("verify", verify(where, name, total));
      return { ...total, place: where };
    }),
  );
  yield* operation(
    Effect.gen(function* () {
      yield* Failures.settle("backup");
      yield* audit({ _tag: "BackupMade", name, size: written.size });
      yield* Jobs.use((jobs) => jobs.offer({ _tag: "Prune" }, { id: "prune" }));
    }),
  );
  yield* Effect.annotateLogs(Effect.logInfo("A backup was made"), { name, size: written.size });
  const identities = testKey === null ? [] : [testKey.identity];
  if (isDue) yield* test(id, place.read(name), { written, identities, withStores });
}).pipe(throughout("backup"), Effect.withSpan("Backups.make"));

/** The copies in a place, the newest first. */
const copiesIn = Effect.fnUntraced(function* (place: Place, { keepDays }: Pick<BackupPlan, "keepDays">) {
  const { settings } = yield* office;
  const listed = Array.getSomes(
    Array.map(yield* Stream.runCollect(place.list), ({ name, size }) =>
      Option.map(madeAtOf(name), (madeAt) => ({ name, size, madeAt })),
    ),
  );
  const sorted = Array.sortWith(listed, Struct.get("madeAt"), Order.flip(DateTime.Order));
  return keeping(sorted, { keepDays, zone: settings.timeZone }) satisfies ReadonlyArray<CopyView>;
});

/** For how many days a copy is kept, or nothing if none are made. */
export const keptDays = Effect.map(stored, (plan) =>
  Option.getOrNull(
    Option.map(
      Option.filter(plan, (one) => targetOf(one) !== null),
      Struct.get("keepDays"),
    ),
  ),
);

/** Removes the copies that are kept no longer, and what is known of those of that time. The newest stays in any case. */
export const prune = Effect.gen(function* () {
  const plan = Option.filter(yield* stored, (one) => targetOf(one) !== null);
  const target = yield* chosen;
  if (Option.isNone(plan) || Option.isNone(target)) return;
  const place = yield* placeOf(target.value);
  const now = yield* DateTime.now;
  const until = DateTime.subtractDuration(now, Duration.days(plan.value.keepDays));
  yield* Effect.forEach(
    Array.filter(Array.drop(yield* copiesIn(place, plan.value), 1), ({ keptUntil }) =>
      DateTime.isLessThan(keptUntil, now),
    ),
    ({ name }) => place.remove(name),
    { discard: true },
  );
  const last = yield* latest;
  yield* Effect.orDie(
    Database.use(({ transaction }) =>
      transaction(
        Writer.use((writer) =>
          writer
            .delete(backupRuns)
            .where(
              and(lt(backupRuns.startedAt, until), Option.isNone(last) ? undefined : ne(backupRuns.id, last.value.id)),
            ),
        ),
      ),
    ),
  );
}).pipe(Effect.withSpan("Backups.prune"));

/** The copies where they go now. They are asked for each time, as they lie elsewhere. */
export const copies = Effect.gen(function* () {
  yield* beyond;
  const plan = yield* stored;
  const target = Option.flatMapNullishOr(plan, targetOf);
  return Option.isNone(plan) || Option.isNone(target)
    ? []
    : yield* at(target.value)(copiesIn(yield* placeOf(target.value), plan.value));
}).pipe(Effect.withSpan("Backups.copies"));

/** A copy to download. Whoever takes one is written down, as it holds everything. */
export const copy = Effect.fn("Backups.copy")(function* (name: CopyName) {
  yield* beyond;
  const target = yield* chosen;
  if (Option.isNone(target)) return yield* new NotFound();
  const place = yield* placeOf(target.value);
  const there = yield* Stream.runHead(Stream.filter(place.list, (one) => one.name === name));
  if (Option.isNone(there)) return yield* new NotFound();
  yield* operation(audit({ _tag: "BackupTaken", name }));
  return place.read(name);
});

/**
 * A copy for whoever asks and for no other place, such as before an update. Its export of the database is gone once all of
 * it was read.
 */
export const taken = Effect.gen(function* () {
  yield* beyond;
  const plan = yield* stored;
  const sealedFor = Option.getOrNull(Option.flatMapNullishOr(plan, Struct.get("sealedFor")));
  const name = nameOf(yield* DateTime.now, { isSealed: sealedFor !== null });
  const dump = yield* dumped;
  const held = yield* Archive.held({ withStores: hasStores(plan) });
  const content = yield* Archive.pack(dump, held, Array.fromNullishOr(sealedFor));
  yield* operation(audit({ _tag: "BackupTaken", name }));
  return { name, content };
}).pipe(Effect.withSpan("Backups.taken"));
