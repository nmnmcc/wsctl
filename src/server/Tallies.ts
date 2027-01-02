/**
 * How often somebody was turned away by a block, how often people were asked to show that they are there, how it ended
 * that other programs sent them here to sign in, how other services did with which they sign in, and how often own
 * websites asked the store, why codes of promotions did not count, which files were downloaded, what plugins could not do, and from which
 * networks somebody was turned away by whatever keeps programs out. Programs bring this about by the thousand, so it is counted
 * here and written down together every few seconds: being refused makes the database work for nobody.
 */
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import {
  Array,
  Context,
  Data,
  DateTime,
  Duration,
  Effect,
  Layer,
  MutableHashMap,
  Option,
  Ref,
  Schedule,
  Semaphore,
} from "effect";
import { IpNetwork } from "effect/net";

import type { SignInEnd } from "#domain/Applications";
import { type Defence, toldDays } from "#domain/Blocks";
import { addDays, type CalendarDate, ofInstant } from "#domain/CalendarDate";
import type { CaptchaPlace } from "#domain/Captcha";
import type {
  ApplicationId,
  BlockId,
  CustomerId,
  DownloadVersionId,
  IdentityProviderId,
  OccasionId,
  PromotionId,
} from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import { networkOfStranger } from "#domain/Network";
import type { PromotionRefusal } from "#domain/Promotions";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { countryOf } from "./NetworkCountries.ts";
import { Occasion } from "./Occasion.ts";
import { office, onItsOwn } from "./Operation.ts";

const { applicationDays, applications, blockDays, blocks, captchaDays, identityProviderDays, identityProviders } =
  tables;
const { downloads, downloadVersions, promotionRefusals, promotions, turnedAway, websiteDays } = tables;

interface Hits {
  readonly hits: number;
  readonly lastAt: DateTime.Utc;
}

/** The hits of the past with one more, now. */
const oneMore = <Key>(all: MutableHashMap.MutableHashMap<Key, Hits>, key: Key) =>
  Effect.map(DateTime.now, (lastAt) => {
    const hits = Option.match(MutableHashMap.get(all, key), { onNone: () => 0, onSome: (before) => before.hits });
    MutableHashMap.set(all, key, { hits: hits + 1, lastAt });
  });

/** That a program sent somebody here, and how it ended. */
class SignIns extends Data.Class<{ readonly applicationId: ApplicationId; readonly end: SignInEnd }> {}

/** That the code of a promotion did not count, and why. */
class Refused extends Data.Class<{ readonly promotionId: PromotionId; readonly rule: PromotionRefusal }> {}

interface Checks {
  readonly asked: number;
  readonly passed: number;
}

/** That something has turned away somebody from a network, and in which quarter of an hour. */
class Turned extends Data.Class<{ readonly by: Defence; readonly network: string | null; readonly quarter: number }> {}

/** Everywhere on earth a day begins with one of these, so that all in one of them are on the same day. */
const quarter = Duration.toMillis("15 minutes");

/** So many networks are kept in memory at most. A program can have any number, so they are written down once there are as many. */
const mostAtOnce = 1000;

/** And so many are told apart on one day. Of all others there is only the country. */
const mostOnDay = 5000;

/** For so many days it is known which network it was. */
const knownFor = 90;

/** What a service was asked: whether it did its part, and what it said the last time that it did not. */
interface Answers {
  readonly worked: number;
  readonly workedAt: DateTime.Utc | null;
  readonly failed: number;
  readonly failedAt: DateTime.Utc | null;
  readonly trouble: string | null;
}

const unanswered: Answers = { worked: 0, workedAt: null, failed: 0, failedAt: null, trouble: null };

/** What a module was asked to do where nothing is written into the log of calls, and could not do. */
class Failed extends Data.Class<{ readonly module: ModuleName; readonly action: string }> {}

/** What it was asked the last time that it could not, for whom, and what it said instead. */
interface Lapse {
  readonly customerId: CustomerId | null;
  readonly request: string;
  readonly response: string;
  /** So whoever reads of a page that could not be shown finds the plugin that was asked for it. */
  readonly occasion: OccasionId | null;
  readonly createdAt: DateTime.Utc;
}

/** What was counted of a key, with one more. */
const another = <Key, Count>(
  all: MutableHashMap.MutableHashMap<Key, Count>,
  key: Key,
  none: Count,
  more: (before: Count) => Count,
) =>
  Effect.sync(() => {
    MutableHashMap.set(all, key, more(Option.getOrElse(MutableHashMap.get(all, key), () => none)));
  });

/** Takes out all that was counted so far. */
const taken = <Key, Count>(all: MutableHashMap.MutableHashMap<Key, Count>) =>
  Effect.sync(() => {
    const counted = Array.fromIterable(all);
    MutableHashMap.clear(all);
    return counted;
  });

const writeHits = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [BlockId, Hits]>) {
  const writer = yield* Writer;
  const { settings } = yield* office;
  const ids = Array.map(counted, ([id]) => id);
  // A block may be removed meanwhile, and what it did goes with it.
  const there = yield* writer.select({ id: blocks.id }).from(blocks).where(inArray(blocks.id, ids)).for("key share");
  const rows = Array.flatMap(counted, ([blockId, { hits, lastAt }]) =>
    Array.some(there, ({ id }) => id === blockId)
      ? [{ blockId, day: ofInstant(DateTime.setZone(lastAt, settings.timeZone)), hits, lastAt }]
      : [],
  );
  if (!Array.isReadonlyArrayNonEmpty(rows)) return;
  yield* writer
    .insert(blockDays)
    .values(rows)
    .onConflictDoUpdate({
      target: [blockDays.blockId, blockDays.day],
      set: { hits: sql`${blockDays.hits} + excluded.hits`, lastAt: sql`excluded.last_at` },
    });
});

const writeChecks = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [CaptchaPlace, Checks]>) {
  if (!Array.isReadonlyArrayNonEmpty(counted)) return;
  const writer = yield* Writer;
  const { settings } = yield* office;
  const day = ofInstant(DateTime.setZone(yield* DateTime.now, settings.timeZone));
  yield* writer
    .insert(captchaDays)
    .values(Array.map(counted, ([place, checks]) => ({ place, day, ...checks })))
    .onConflictDoUpdate({
      target: [captchaDays.day, captchaDays.place],
      set: {
        asked: sql`${captchaDays.asked} + excluded.asked`,
        passed: sql`${captchaDays.passed} + excluded.passed`,
      },
    });
});

const writeSignIns = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [SignIns, Hits]>) {
  const writer = yield* Writer;
  const { settings } = yield* office;
  const ids = Array.map(counted, ([{ applicationId }]) => applicationId);
  // Staff may delete a program meanwhile.
  const there = yield* writer
    .select({ id: applications.id })
    .from(applications)
    .where(inArray(applications.id, ids))
    .for("key share");
  const rows = Array.flatMap(counted, ([{ applicationId, end }, { hits, lastAt }]) =>
    Array.some(there, ({ id }) => id === applicationId)
      ? [{ applicationId, end, day: ofInstant(DateTime.setZone(lastAt, settings.timeZone)), count: hits, lastAt }]
      : [],
  );
  if (!Array.isReadonlyArrayNonEmpty(rows)) return;
  yield* writer
    .insert(applicationDays)
    .values(rows)
    .onConflictDoUpdate({
      target: [applicationDays.applicationId, applicationDays.day, applicationDays.end],
      set: { count: sql`${applicationDays.count} + excluded.count`, lastAt: sql`excluded.last_at` },
    });
});

const writeAnswers = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [IdentityProviderId, Answers]>) {
  const writer = yield* Writer;
  const { settings } = yield* office;
  const day = ofInstant(DateTime.setZone(yield* DateTime.now, settings.timeZone));
  const ids = Array.map(counted, ([id]) => id);
  // Staff may delete a service meanwhile.
  const there = yield* writer
    .select({ id: identityProviders.id })
    .from(identityProviders)
    .where(inArray(identityProviders.id, ids))
    .for("key share");
  const rows = Array.flatMap(counted, ([providerId, answers]) =>
    Array.some(there, ({ id }) => id === providerId) ? [{ providerId, day, ...answers }] : [],
  );
  if (!Array.isReadonlyArrayNonEmpty(rows)) return;
  yield* writer
    .insert(identityProviderDays)
    .values(rows)
    .onConflictDoUpdate({
      target: [identityProviderDays.providerId, identityProviderDays.day],
      set: {
        worked: sql`${identityProviderDays.worked} + excluded.worked`,
        workedAt: sql`coalesce(excluded.worked_at, ${identityProviderDays.workedAt})`,
        failed: sql`${identityProviderDays.failed} + excluded.failed`,
        failedAt: sql`coalesce(excluded.failed_at, ${identityProviderDays.failedAt})`,
        trouble: sql`coalesce(excluded.trouble, ${identityProviderDays.trouble})`,
      },
    });
});

const writeAskings = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [string, Hits]>) {
  if (!Array.isReadonlyArrayNonEmpty(counted)) return;
  const writer = yield* Writer;
  const { settings } = yield* office;
  yield* writer
    .insert(websiteDays)
    .values(
      Array.map(counted, ([website, { hits, lastAt }]) => ({
        website,
        day: ofInstant(DateTime.setZone(lastAt, settings.timeZone)),
        hits,
        lastAt,
      })),
    )
    .onConflictDoUpdate({
      target: [websiteDays.website, websiteDays.day],
      set: { hits: sql`${websiteDays.hits} + excluded.hits`, lastAt: sql`excluded.last_at` },
    });
});

const writeRefusals = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [Refused, Hits]>) {
  const writer = yield* Writer;
  const ids = Array.map(counted, ([{ promotionId }]) => promotionId);
  // Staff may delete a promotion meanwhile.
  const there = yield* writer
    .select({ id: promotions.id })
    .from(promotions)
    .where(inArray(promotions.id, ids))
    .for("key share");
  const rows = Array.flatMap(counted, ([{ promotionId, rule }, { hits }]) =>
    Array.some(there, ({ id }) => id === promotionId) ? [{ promotionId, rule, times: hits }] : [],
  );
  if (!Array.isReadonlyArrayNonEmpty(rows)) return;
  yield* writer
    .insert(promotionRefusals)
    .values(rows)
    .onConflictDoUpdate({
      target: [promotionRefusals.promotionId, promotionRefusals.rule],
      set: { times: sql`${promotionRefusals.times} + excluded.times` },
    });
});

/** What was deleted meanwhile takes its number along. A file has been downloaded as often as all of its versions together. */
const writeLoads = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [DownloadVersionId, Hits]>) {
  if (!Array.isReadonlyArrayNonEmpty(counted)) return;
  const writer = yield* Writer;
  const loads = sql`unnest(
    ${sql.param(Array.map(counted, ([id]) => id))}::uuid[],
    ${sql.param(Array.map(counted, ([, { hits }]) => hits))}::int[]
  ) as loads (id, times)`;
  yield* writer
    .update(downloads)
    .set({ downloads: sql`${downloads.downloads} + given.times` })
    .from(
      sql`(
        select ${downloadVersions.downloadId} as id, sum(times) as times
        from ${downloadVersions} join ${loads} on ${downloadVersions.id} = loads.id group by 1
      ) as given`,
    )
    .where(eq(downloads.id, sql`given.id`));
  yield* writer
    .update(downloadVersions)
    .set({ downloads: sql`${downloadVersions.downloads} + loads.times` })
    .from(loads)
    .where(eq(downloadVersions.id, sql`loads.id`));
});

/** What was counted before and what comes to it are one number. */
const more = {
  target: [turnedAway.day, turnedAway.by, turnedAway.network, turnedAway.country],
  set: { times: sql`${turnedAway.times} + excluded.times` },
};

const writeTurned = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [Turned, number]>) {
  // Whoever was asked for a solved puzzle and then showed one was not turned away.
  const some = Array.filter(counted, ([, times]) => times !== 0);
  if (!Array.isReadonlyArrayNonEmpty(some)) return;
  const writer = yield* Writer;
  const { settings } = yield* office;
  const days = Array.map(some, ([turned]) =>
    ofInstant(DateTime.setZone(DateTime.makeUnsafe(turned.quarter * quarter), settings.timeZone)),
  );
  yield* writer
    .insert(turnedAway)
    .select(
      () => sql`
    select day, by, case when is_told then network end, case when not is_told then ${countryOf(sql`network`)} end, sum(times)
    from (
      select given.*, exists (
        select from ${turnedAway} where ${turnedAway.day} = given.day and ${turnedAway.network} = given.network
      ) or row_number() over (partition by given.day) + (
        select count(distinct ${turnedAway.network}) from ${turnedAway} where ${turnedAway.day} = given.day
      ) <= ${mostOnDay} as is_told
      from unnest(
        ${sql.param(days)}::date[],
        ${sql.param(Array.map(some, ([{ by }]) => by))}::text[],
        ${sql.param(Array.map(some, ([{ network }]) => network))}::cidr[],
        ${sql.param(Array.map(some, ([, times]) => times))}::int[]
      ) as given (day, by, network, times)
    ) as given
    group by 1, 2, 3, 4`,
    )
    .onConflictDoUpdate(more);
  // Where everybody has solved their puzzle in the end, there is nothing to tell of.
  yield* writer.delete(turnedAway).where(and(inArray(turnedAway.day, Array.dedupe(days)), eq(turnedAway.times, 0)));
});

/** They stand with all other calls of modules. An order that comes to nothing for it is undone, and this is not. */
const writeLapses = Effect.fnUntraced(function* (counted: ReadonlyArray<readonly [Failed, Lapse]>) {
  const writer = yield* Writer;
  const { customers, moduleLogs } = tables;
  const ids = Array.flatMap(counted, ([, { customerId }]) => Array.fromNullishOr(customerId));
  // Whoever is gone by now is named nowhere any more.
  const there = yield* writer
    .select({ id: customers.id })
    .from(customers)
    .where(inArray(customers.id, ids))
    .for("key share");
  const rows = Array.flatMap(counted, ([{ action, module }, lapse]) =>
    lapse.customerId === null || Array.some(there, ({ id }) => id === lapse.customerId)
      ? [{ ...lapse, module, action, matters: [], failed: true }]
      : [],
  );
  if (Array.isReadonlyArrayNonEmpty(rows)) yield* writer.insert(moduleLogs).values(rows);
});

/** Of what was long ago it is enough to know from which countries it came. */
const forgetNetworks = Effect.fnUntraced(function* (today: CalendarDate) {
  const writer = yield* Writer;
  const isOld = and(isNotNull(turnedAway.network), lt(turnedAway.day, addDays(today, 1 - knownFor)));
  yield* writer
    .insert(turnedAway)
    .select(
      () =>
        sql`select day, by, null::cidr, ${countryOf(sql`network`)}, sum(times) from ${turnedAway} where ${isOld} group by 1, 2, 4`,
    )
    .onConflictDoUpdate(more);
  yield* writer.delete(turnedAway).where(isOld);
});

/** The day at the place of the operator. */
const dayNow = Effect.gen(function* () {
  const { settings } = yield* office;
  return ofInstant(DateTime.setZone(yield* DateTime.now, settings.timeZone));
});

/** Older days are not shown. */
const forgetOld = Effect.fnUntraced(function* (today: CalendarDate) {
  const writer = yield* Writer;
  const first = addDays(today, 1 - toldDays);
  yield* forgetNetworks(today);
  yield* writer.delete(blockDays).where(lt(blockDays.day, first));
  yield* writer.delete(captchaDays).where(lt(captchaDays.day, first));
  yield* writer.delete(applicationDays).where(lt(applicationDays.day, first));
  yield* writer.delete(identityProviderDays).where(lt(identityProviderDays.day, first));
  yield* writer.delete(websiteDays).where(lt(websiteDays.day, first));
});

/** Who was asked for a solved puzzle, and when. */
interface Asked {
  readonly ip: string;
  readonly askedAt: DateTime.Utc;
}

export class Tallies extends Context.Service<
  Tallies,
  {
    /** Counts that a block has turned somebody away. */
    readonly hit: (id: BlockId) => Effect.Effect<void>;
    /** Counts that somebody was asked to show that they are there, or has shown it. */
    readonly check: (place: CaptchaPlace, how: keyof Checks) => Effect.Effect<void>;
    /** Counts how it ended that a program sent somebody here. */
    readonly signIn: (applicationId: ApplicationId, end: SignInEnd) => Effect.Effect<void>;
    /** Counts that a service with which people sign in has said who somebody is, with `null`, or what it said instead. */
    readonly answer: (providerId: IdentityProviderId, trouble: string | null) => Effect.Effect<void>;
    /** Counts that a page of an own website has asked the store for something. */
    readonly ask: (website: string) => Effect.Effect<void>;
    /** Counts that somebody has downloaded a version of a file. */
    readonly load: (version: DownloadVersionId) => Effect.Effect<void>;
    /** Counts that the code of a promotion did not count. */
    readonly refuse: (promotionId: PromotionId, rule: PromotionRefusal) => Effect.Effect<void>;
    /** Counts that something has turned away somebody from an address. */
    readonly turnAway: (by: Defence, ip: string) => Effect.Effect<void>;
    /** Counts that somebody was asked for a solved puzzle, which has turned them away unless it is solved after all. */
    readonly puzzle: (asked: Asked, state: "asked" | "solved") => Effect.Effect<void>;
    /** Keeps what a module could not do. Of many times within a few seconds, the last one is enough. */
    readonly lapse: (
      module: ModuleName,
      action: string,
      last: Omit<Lapse, "createdAt" | "occasion">,
    ) => Effect.Effect<void>;
    /** Writes down what was counted. */
    readonly write: Effect.Effect<void>;
    /** Forgets what is old on a day on which nothing is counted, which whatever is written down does otherwise. */
    readonly forget: Effect.Effect<void>;
  }
>()("wsctl/server/Tallies") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const services = yield* Effect.context<Database>();
      const blocked = MutableHashMap.empty<BlockId, Hits>();
      const checked = MutableHashMap.empty<CaptchaPlace, Checks>();
      const sent = MutableHashMap.empty<SignIns, Hits>();
      const answered = MutableHashMap.empty<IdentityProviderId, Answers>();
      const asking = MutableHashMap.empty<string, Hits>();
      const loaded = MutableHashMap.empty<DownloadVersionId, Hits>();
      const refused = MutableHashMap.empty<Refused, Hits>();
      const lapsed = MutableHashMap.empty<Failed, Lapse>();
      const turned = MutableHashMap.empty<Turned, number>();
      const scope = yield* Effect.scope;
      const oneByOne = yield* Semaphore.make(1);
      /** The last day, as the world counts them, on which what is old was forgotten without anything being counted. */
      const forgottenOn = yield* Ref.make("");

      const write = Effect.gen(function* () {
        const hits = yield* taken(blocked);
        const checks = yield* taken(checked);
        const signIns = yield* taken(sent);
        const answers = yield* taken(answered);
        const askings = yield* taken(asking);
        const loads = yield* taken(loaded);
        const refusals = yield* taken(refused);
        const lapses = yield* taken(lapsed);
        const turnings = yield* taken(turned);
        const all: ReadonlyArray<ReadonlyArray<unknown>> = [
          hits,
          checks,
          signIns,
          answers,
          askings,
          loads,
          refusals,
          lapses,
          turnings,
        ];
        const { transaction } = yield* Database;
        const writing = transaction(
          Effect.all(
            [
              writeHits(hits),
              writeChecks(checks),
              writeSignIns(signIns),
              writeAnswers(answers),
              writeAskings(askings),
              writeLoads(loads),
              writeRefusals(refusals),
              writeLapses(lapses),
              writeTurned(turnings),
              Effect.flatMap(dayNow, forgetOld),
            ],
            {
              discard: true,
            },
          ),
        );
        // Once this is done all is written down that was counted before, also what somebody else had begun to write.
        yield* Semaphore.withPermit(oneByOne, Array.every(all, Array.isReadonlyArrayEmpty) ? Effect.void : writing);
      }).pipe(
        (effect) => onItsOwn(effect, "How often somebody was turned away was not written down"),
        Effect.provideContext(services),
        // What was taken out is nowhere else.
        Effect.uninterruptible,
      );
      yield* Effect.addFinalizer(() => write);

      // The database is asked once a day, whether it answers or not: whatever is counted next forgets as well.
      const forget = Effect.gen(function* () {
        const day = DateTime.formatIsoDateUtc(yield* DateTime.now);
        if ((yield* Ref.getAndSet(forgottenOn, day)) === day) return;
        const { transaction } = yield* Database;
        yield* transaction(Effect.flatMap(dayNow, forgetOld));
      }).pipe(
        (effect) => onItsOwn(effect, "What is old of those who were turned away was not forgotten"),
        Effect.provideContext(services),
      );

      const turn = Effect.fnUntraced(function* (by: Defence, { askedAt, ip }: Asked, times: number) {
        const network = Option.getOrNull(Option.map(networkOfStranger(ip), IpNetwork.format));
        const told = new Turned({ by, network, quarter: Math.floor(askedAt.epochMilliseconds / quarter) });
        yield* another(turned, told, 0, (before) => before + times);
        // Nobody waits for it, and it has taken all out before anybody else counts.
        if (MutableHashMap.size(turned) >= mostAtOnce) yield* Effect.forkIn(write, scope, { startImmediately: true });
      });

      return Tallies.of({
        hit: (id) => oneMore(blocked, id),
        ask: (website) => oneMore(asking, website),
        load: (version) => oneMore(loaded, version),
        signIn: (applicationId, end) => oneMore(sent, new SignIns({ applicationId, end })),
        refuse: (promotionId, rule) => oneMore(refused, new Refused({ promotionId, rule })),
        lapse: (module, action, last) =>
          Effect.gen(function* () {
            const kept = { ...last, occasion: yield* Occasion, createdAt: yield* DateTime.now };
            MutableHashMap.set(lapsed, new Failed({ module, action }), kept);
          }),
        check: (place, how) =>
          another(checked, place, { asked: 0, passed: 0 }, (before) => ({ ...before, [how]: before[how] + 1 })),
        answer: (providerId, trouble) =>
          Effect.flatMap(DateTime.now, (at) =>
            another(answered, providerId, unanswered, (before) =>
              trouble === null
                ? { ...before, worked: before.worked + 1, workedAt: at }
                : { ...before, failed: before.failed + 1, failedAt: at, trouble },
            ),
          ),
        turnAway: (by, ip) => Effect.flatMap(DateTime.now, (at) => turn(by, { ip, askedAt: at }, 1)),
        puzzle: (asked, state) => turn("captcha", asked, state === "asked" ? 1 : -1),
        write,
        forget,
      });
    }),
  );

  /** Writes down what was counted for as long as wsctl serves. */
  static readonly writing = Layer.effectDiscard(
    this.use(({ forget, write }) =>
      Effect.andThen(write, forget).pipe(Effect.repeat(Schedule.spaced("5 seconds")), Effect.forkScoped),
    ),
  );
}
