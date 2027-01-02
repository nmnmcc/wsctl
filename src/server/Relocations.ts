/**
 * Takes the account of a service to another server of its panel. The other server gets the account by itself, which can
 * take hours, so what is ordered is written down, and what comes of it is looked after until it is over.
 *
 * The service is at its old server until the panel has said that all of the account is at the other one, and both servers
 * say the same: it runs there and is suspended here. If anything else comes of it, the service stays where it was, and
 * its account there goes on. The old account is deleted some days later, and only if nothing is in doubt.
 */
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, Predicate, Schema, Struct } from "effect";

import type { ServerId, ServiceId } from "#domain/Ids";
import {
  type Arrival,
  type ArrivalCheck,
  isOver,
  type LeavingDoubt,
  type Relocation,
  type RelocationInput,
  type RelocationView,
} from "#domain/Relocations";
import { isLiveService, isRunningService } from "#domain/Vocabulary";

import { Actor, system } from "./Actor.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { relocations, services } from "./database/schema/index.ts";
import * as Hosted from "./Hosted.ts";
import { Jobs, mailCustomer, provision } from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import { refuse } from "./Ledger.ts";
import { logged } from "./Modules.ts";
import { ModuleError } from "./modules/ModuleError.ts";
import type * as Panel from "./modules/Panel.ts";
import * as Notices from "./Notices.ts";
import {
  auditAccount,
  first,
  inquiry,
  known,
  Office,
  ofAccount,
  onItsOwn,
  operation,
  withAccount,
} from "./Operation.ts";
import * as OwnNameservers from "./OwnNameservers.ts";
import * as Registry from "./plugins/Registry.ts";
import { about, accountOf, panelNow, panelOf, type Subject } from "./Provisioning.ts";
import { isOfOwnNetwork } from "./security/Reach.ts";
import * as Services from "./Services.ts";
import { hasOneUser, isHeld, recordsOf } from "./SharedAccounts.ts";

type Run = typeof relocations.$inferSelect;
type Failure = NonNullable<Relocation["failure"]>;

/** The service as if it were at a server, with what the panel can do there to take accounts elsewhere. */
const placeAt = Effect.fnUntraced(function* (service: Services.Service, serverId: ServerId) {
  const { place } = yield* panelOf({ ...service, serverId });
  if (place?.panel.relocation === undefined) return yield* refuse("module_unavailable");
  const account = yield* accountOf(service);
  const concern = about(service.customerId, service.id, place.serverId);
  return {
    account,
    serverId,
    panel: place.panel,
    relocation: place.panel.relocation,
    keeping: (action: string) => logged(place.module, action, `${service.username} (${service.domain})`, concern),
  };
});

/** The service with its old server and with the other one. */
const placesOf = ({ customerId, id }: Subject, { fromId, toId }: Pick<Run, "fromId" | "toId">) =>
  inquiry(
    ofAccount(customerId)(
      Effect.gen(function* () {
        const service = yield* Services.serviceOf(id);
        return { service, from: yield* placeAt(service, fromId), to: yield* placeAt(service, toId) };
      }),
    ),
  );

/** The other servers of the panel of a service that take accounts. */
const targetsOf = Effect.fnUntraced(function* (service: Services.Service) {
  const place = yield* panelNow(service);
  if (place?.panel.relocation === undefined || !isRunningService(service.status)) return [];
  const { read } = yield* Database;
  return yield* read.query.servers.findMany({
    columns: { id: true, name: true },
    where: { module: place.module, disabled: false, id: { ne: place.serverId } },
    orderBy: { name: "asc", id: "asc" },
  });
});

/** For so long somebody is told of a move that is over. The log keeps it. */
const toldFor = Duration.days(7);

/** Where the account of a service could go, and what became of its last move. */
export const view = Effect.fn("Relocations.view")(function* ({ customerId, id }: Subject) {
  return yield* inquiry(
    ofAccount(customerId)(
      Effect.gen(function* () {
        const { read } = yield* Database;
        const { now } = yield* Office;
        const since = DateTime.subtractDuration(now, toldFor);
        const service = yield* Services.serviceOf(id);
        const place = { columns: { id: true, name: true } } as const;
        const run = yield* read.query.relocations.findFirst({
          where: { serviceId: id },
          with: { from: place, to: place },
        });
        const targets = yield* targetsOf(service);
        return {
          relocation:
            run === undefined || (run.endedAt !== null && DateTime.isLessThan(run.endedAt, since))
              ? null
              : {
                  ...Struct.pick(run, ["step", "from", "to", "startsAt", "movedAt", "doubt", "failure"]),
                  leavesAt: run.step === "left" ? run.nextAt : null,
                },
          targets,
        } satisfies RelocationView;
      }),
    ),
  );
});

/** Refuses while a backup of a service is made or restored, as half of that would go to the other server. */
const requireWhole = Effect.fnUntraced(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  const open = yield* read.query.siteBackupRuns.findFirst({
    columns: { serviceId: true },
    where: { serviceId, endedAt: { isNull: true } },
  });
  yield* open === undefined ? Effect.void : refuse("action_in_progress");
});

/** Refuses while the account of a service is on its way to another server, or its old one is still to be deleted. */
export const requireStill = Effect.fnUntraced(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  yield* requireWhole(serviceId);
  const run = yield* read.query.relocations.findFirst({
    columns: { serviceId: true },
    where: { serviceId, endedAt: { isNull: true } },
  });
  yield* run === undefined ? Effect.void : refuse("action_in_progress");
});

/**
 * Refuses a service whose account cannot go: one that does not run, one for whose account another service stands too, and
 * one with an address below the name of its server.
 */
const requireMovable = Effect.fnUntraced(function* (service: Services.Service) {
  const { read } = yield* Database;
  yield* requireWhole(service.id);
  if (!isRunningService(service.status)) return yield* refuse("service_not_active");
  if (service.isTemporaryDomain) return yield* refuse("relocation_temporary");
  const { id, serverId, username } = service;
  if (Predicate.isNull(serverId) || username === "") return yield* refuse("module_unavailable");
  const other = yield* read.query.services.findFirst({
    columns: { id: true },
    where: {
      server: yield* recordsOf(serverId),
      username,
      id: { ne: id },
      // Its add-ons go with it.
      parentId: { OR: [{ isNull: true }, { ne: id }] },
      OR: [{ status: { notIn: ["cancelled", "terminated", "fraud"] } }, { keptUntil: { isNotNull: true } }],
    },
  });
  return other === undefined ? serverId : yield* refuse("relocation_shared");
});

/**
 * What the other server needs, with what the account uses of the present one. A service that is still to be set up there may
 * have its name already, which only wsctl knows.
 */
const checked = Effect.fnUntraced(function* (from: Place, to: Place) {
  const used =
    from.panel.usage === undefined
      ? null
      : yield* from.panel.usage(from.account).pipe(
          from.keeping("usage"),
          Effect.map(({ disk }) => disk?.used ?? null),
        );
  const checks = yield* to.relocation.arrival(to.account, used).pipe(to.keeping("arrival"));
  const isTaken = yield* inquiry(isHeld(to.serverId, to.account.username));
  return Array.map(checks, (check) =>
    check._tag === "Username" ? { ...check, isMet: check.isMet && !isTaken } : check,
  );
});
type Place = Effect.Success<ReturnType<typeof placeAt>>;

const lackingOf = Array.filter<ArrivalCheck>(({ isMet }) => !isMet);

/** What a server needs to get the account of a service, and whether it has that. Changes nothing. */
const arrival = Effect.fn("Relocations.arrival")(function* (subject: Subject, toId: ServerId) {
  const { from, service, to } = yield* inquiry(
    ofAccount(subject.customerId)(
      Effect.gen(function* () {
        const found = yield* Services.serviceOf(subject.id);
        const fromId = yield* requireMovable(found);
        return { service: found, from: yield* placeAt(found, fromId), to: yield* placeAt(found, toId) };
      }),
    ),
  );
  const targets = yield* inquiry(targetsOf(service));
  if (!Array.some(targets, ({ id }) => id === toId)) return yield* refuse("module_unavailable");
  return yield* checked(from, to);
});

/**
 * Who answers for the domain of a service. Its present server changes the records in the zone that it has itself, so they
 * lead to the new one without anybody's help if the domain is led to the name servers of that server.
 */
const zoneOf = Effect.fnUntraced(function* ({ customerId, id }: Subject) {
  const { domain, own } = yield* inquiry(
    ofAccount(customerId)(
      Effect.gen(function* () {
        const { read } = yield* Database;
        const service = yield* Services.serviceOf(id);
        const found = yield* read.query.services.findFirst({
          columns: {},
          where: { id },
          with: { product: { columns: { nameservers: true } }, server: { columns: { nameservers: true } } },
        });
        return { domain: service.domain, own: OwnNameservers.ofAccount(found?.product, found?.server) };
      }),
    ),
  );
  if (domain === null) return null;
  yield* beyond;
  const nameservers = Option.getOrElse(yield* Hosted.nameserversOf(domain), () => []);
  return Array.isReadonlyArrayNonEmpty(nameservers)
    ? { nameservers, isAutomatic: Array.some(nameservers, (host) => Array.contains(own, host)) }
    : null;
});

/** What is known of a server before somebody orders a move to it. */
export const arrivalAt = Effect.fn("Relocations.arrivalAt")(function* (subject: Subject, toId: ServerId) {
  const checks = yield* arrival(subject, toId);
  return { checks, zone: yield* zoneOf(subject) } satisfies Arrival;
});

const nameOf = Effect.fnUntraced(function* (id: ServerId) {
  const { read } = yield* Database;
  return (yield* known(read.query.servers.findFirst({ where: { id }, columns: { name: true } }))).name;
});

const namesOf = Effect.fnUntraced(function* ({ fromId, toId }: Pick<Run, "fromId" | "toId">) {
  return { from: yield* nameOf(fromId), to: yield* nameOf(toId) };
});

/** Orders the move of a service. Whoever does that hears at the bell what comes of it. */
export const order = Effect.fn("Relocations.order")(function* (subject: Subject, input: RelocationInput) {
  const { serverId: toId, startsAt, ...terms } = input;
  const lacking = lackingOf(yield* arrival(subject, toId));
  if (Array.isReadonlyArrayNonEmpty(lacking)) return yield* refuse("relocation_unready");
  return yield* operation(
    withAccount(subject.customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now } = yield* Office;
        const service = yield* Services.serviceOf(subject.id);
        const fromId = yield* requireMovable(service);
        const begins = startsAt === null || DateTime.isLessThan(startsAt, now) ? now : startsAt;
        const run = {
          ...Struct.pick(service, ["username", "domain"]),
          ...terms,
          fromId,
          toId,
          step: "planned" as const,
          startsAt: begins,
          nextAt: begins,
          work: null,
          begunAt: null,
          movedAt: null,
          failure: null,
          doubt: null,
          endedAt: null,
        };
        const begun = yield* first(
          writer
            .insert(relocations)
            .values({ serviceId: subject.id, ...run })
            .onConflictDoUpdate({ target: relocations.serviceId, set: run, setWhere: isNotNull(relocations.endedAt) })
            .returning({ serviceId: relocations.serviceId }),
        );
        if (begun === undefined) return yield* refuse("action_in_progress");
        yield* auditAccount({
          _tag: "RelocationOrdered",
          ...(yield* Services.reference(service)),
          ...(yield* namesOf(run)),
          startsAt: begins,
        });
        return yield* Notices.watch({ _tag: "Service", id: subject.id }, true);
      }),
    ),
  );
});

/** What a panel does not want now it does not want later either. One that does not answer may do so. */
const isRefusedByPanel = (error: { readonly _tag: string }): error is ModuleError =>
  isOfModule(error) && error.reason !== "Unreachable";
const isOfModule = Schema.is(ModuleError);

/** How often the panel is asked what has become of it. */
const pause = Duration.seconds(10);
/** After so long the other server is told to stop, and after so long nobody waits for its answer any more. */
const patience = Duration.hours(48);
const lost = Duration.hours(96);
/** The old account is looked at again after so long if something was in doubt, or if a server did not answer. */
const doubted = Duration.days(1);
const silent = Duration.hours(1);

/** What is written down of a move, and the address that the account has at the other server. */
type Next = Partial<Omit<Run, "serviceId">> & { readonly ip?: string };

const failed = (failure: Failure): Next => ({ step: "failed", failure });

/** Tells the other server to stop. Why the move fails by that is known already, unless staff wanted it. */
const stopping = Effect.fnUntraced(function* (to: Place, work: string, failure: Failure | null) {
  yield* to.relocation.stop(work).pipe(to.keeping("stop"));
  return { step: "stopping", failure, nextAt: yield* DateTime.now } satisfies Next;
});

/**
 * Has the account at the old server go on, if the panel has suspended it there already. That is only for a service that
 * runs, and once the other server was told to get the account: before, nobody but wsctl suspends it.
 */
const giveBack = Effect.fnUntraced(function* (from: Place) {
  const { state } = yield* from.relocation.presence(from.account).pipe(from.keeping("presence"));
  if (state === "suspended") yield* from.panel.unsuspend(from.account).pipe(from.keeping("unsuspend"));
});

/** Has the other server get ready, if it has all that it needs, and the service is still what it was. */
const prepare = Effect.fnUntraced(function* (from: Place, to: Place, server: Panel.Origin) {
  const lacking = lackingOf(yield* checked(from, to));
  if (Array.isReadonlyArrayNonEmpty(lacking)) return failed({ _tag: "Unready", lacking });
  const work = yield* to.relocation.prepare(to.account, server).pipe(to.keeping("prepare"));
  const now = yield* DateTime.now;
  return { step: "fetching", work, begunAt: now, nextAt: now } satisfies Next;
});

const isPast = ({ begunAt }: Run, limit: Duration.Duration, now: DateTime.Utc) =>
  begunAt !== null && DateTime.isLessThan(DateTime.addDuration(begunAt, limit), now);

/** Has the other server begin or waits until it has ended, and says what has become of it. */
const goOnFetching = Effect.fnUntraced(function* (
  { from, service, to }: Effect.Success<ReturnType<typeof placesOf>>,
  run: Run & { readonly work: string },
  isSame: boolean,
) {
  const { failure, step, work } = run;
  const now = yield* DateTime.now;
  // Whatever goes wrong now, the account may be suspended at its old server already.
  const isGivenBack = isRunningService(service.status) ? giveBack(from) : Effect.void;
  const asking = Effect.gen(function* () {
    const outcome = yield* to.relocation.fetched(to.account, work).pipe(to.keeping("fetched"));
    if (outcome._tag === "Running") {
      if (step === "stopping") {
        if (!isPast(run, lost, now)) return {} satisfies Next;
        return yield* Effect.as(isGivenBack, failed(failure ?? { _tag: "Unclear" }));
      }
      if (!isSame) return yield* stopping(to, work, { _tag: "Changed" });
      if (isPast(run, patience, now)) return yield* stopping(to, work, { _tag: "Late" });
      return yield* Effect.as(to.relocation.fetch(work).pipe(to.keeping("fetch")), {} satisfies Next);
    }
    if (outcome._tag === "Done" && isSame) {
      const there = yield* to.relocation.presence(to.account).pipe(to.keeping("presence"));
      const here = yield* from.relocation.presence(from.account).pipe(from.keeping("presence"));
      if (there.state === "running" && here.state === "suspended") {
        return { step: "left", failure: null, movedAt: now, ip: there.ip } satisfies Next;
      }
    }
    // Otherwise somebody would have two accounts to work in, or none.
    yield* isGivenBack;
    if (outcome._tag === "Done") return failed(failure ?? { _tag: isSame ? "Unclear" : "Changed" });
    return step === "stopping" && failure === null
      ? ({ step: "cancelled" } satisfies Next)
      : failed(failure ?? { _tag: "Said", text: outcome.reason });
  });
  return yield* asking.pipe(
    Effect.catchIf(isRefusedByPanel, ({ detail }) =>
      Effect.as(isGivenBack, failed(failure ?? { _tag: "Said", text: detail })),
    ),
    // Until somebody knows, nothing can be done to the service. That does not last as long as a server is gone.
    Effect.catchIf(
      (error) => isOfModule(error) && isPast(run, patience, now),
      () => Effect.as(isGivenBack, failed({ _tag: "Late" })),
    ),
  );
});

/** Whether the domain of a service leads to the server where it is now, as it was seen since it is there. */
const isLed = Effect.fnUntraced(function* (id: ServiceId, since: DateTime.Utc) {
  const { read } = yield* Database;
  const look = yield* read.query.hostedLooks.findFirst({ where: { serviceId: id }, with: { look: true } });
  return look?.leading === "here" && DateTime.isGreaterThan(look.look.checkedAt, since);
});

/** What keeps the old account from being deleted, before its server is asked. */
const doubtOf = ({ fromId, movedAt, username }: Run, service: Services.Service, isDecided: boolean) =>
  Effect.gen(function* () {
    if (movedAt === null || (yield* isHeld(fromId, username))) return "record";
    // Of a service that has ended nobody waits for the domain, and staff may know better than wsctl where it leads.
    if (isDecided || !isLiveService(service.status) || (yield* isLed(service.id, movedAt))) return null;
    return "domain";
  }).pipe(Effect.map((doubt): LeavingDoubt | null => doubt));

/** Whether a service has its account at the server where it is now, as that says itself. */
const isThere = Effect.fnUntraced(
  function* ({ customerId, id }: Subject) {
    const now = yield* inquiry(
      ofAccount(customerId)(
        Effect.gen(function* () {
          const service = yield* Services.serviceOf(id);
          return Predicate.isNull(service.serverId) ? null : yield* placeAt(service, service.serverId);
        }),
      ),
    );
    if (now === null) return false;
    const { state } = yield* now.relocation.presence(now.account).pipe(now.keeping("presence"));
    return state !== "none";
  },
  // Whatever does not say so is no reason to delete the other one.
  Effect.catchTags({ ModuleError: () => Effect.succeed(false), Refused: () => Effect.succeed(false) }),
);

/** Deletes the old account, unless anything is in doubt. */
const leave = Effect.fnUntraced(function* (subject: Subject, run: Run, isDecided: boolean) {
  const now = yield* DateTime.now;
  const later = (doubt: LeavingDoubt): Next => ({ doubt, nextAt: DateTime.addDuration(now, doubted) });
  const { from, service } = yield* inquiry(
    ofAccount(subject.customerId)(
      Effect.gen(function* () {
        const found = yield* Services.serviceOf(subject.id);
        return { service: found, from: yield* placeAt(found, run.fromId) };
      }),
    ),
  );
  // The old account is called as it was then, whatever has become of the service since.
  const held = { ...from.account, ...Struct.pick(run, ["username", "domain"]) };
  const doubt = yield* inquiry(doubtOf(run, service, isDecided));
  if (doubt !== null) return later(doubt);
  // Of a service that has ended the account at the new server is gone as well, and is not missed.
  if (isLiveService(service.status) && !(yield* isThere(subject))) return later("absent");
  const { state } = yield* from.relocation.presence(held).pipe(from.keeping("presence"));
  if (state === "running") return later("running");
  return yield* from.relocation.leave(held).pipe(
    from.keeping("leave"),
    Effect.as<Next>({ step: "done", doubt: null }),
    Effect.catchIf(isRefusedByPanel, () => Effect.succeed(later("refused"))),
  );
});

/** Takes the next step of a move, and says what is to be written down of it. */
const advance = Effect.fnUntraced(function* (subject: Subject, run: Run) {
  if (run.step === "left") return yield* leave(subject, run, false);
  const places = yield* placesOf(subject, run);
  const { from, service, to } = places;
  const isSame =
    isRunningService(service.status) &&
    service.serverId === run.fromId &&
    service.username === run.username &&
    service.domain === run.domain;
  if (run.work !== null) return yield* goOnFetching(places, { ...run, work: run.work }, isSame);
  if (!isSame) return failed({ _tag: "Changed" });
  yield* inquiry(requireWhole(subject.id));
  const { read } = yield* Database;
  const server = yield* inquiry(
    known(read.query.servers.findFirst({ where: { id: run.fromId }, columns: { hostname: true } })),
  );
  return yield* prepare(from, to, { hostname: server.hostname, sshPort: run.sshPort });
});

/** The address that a service has for itself, as its customer may read it. Without one it has that of its server. */
export const ownAddress = Effect.fnUntraced(function* (service: Services.Service, ip: string) {
  const product = yield* Services.productOf(service);
  if (product === undefined || product.module === null) return "";
  const { nature } = yield* Registry.panelOf(product.module);
  return nature.hasOwnAddress(product.moduleSettings) && !isOfOwnNetwork(ip) ? ip : "";
});

/** Where a service has its account from now on, and what it is found by there, if that is something else. */
type Arrived = Pick<Run, "fromId" | "isMailed" | "toId"> &
  Pick<Services.Service, "ip"> &
  Partial<Pick<Services.Service, "awaitsMark" | "moduleData" | "username">>;

/** Writes down that the service is at the other server, with its add-ons, and tells whoever is to know. */
export const arrive = Effect.fnUntraced(function* (
  service: Services.Service,
  { fromId, isMailed, toId, ...found }: Arrived,
) {
  const writer = yield* Writer;
  const { settings } = yield* Office;
  const { domain, username } = service;
  // All websites of one user have the same name there, and an add-on can be another one.
  const isOnlyOfUser = domain === null ? sql`false` : eq(services.domain, domain);
  const isSame = (yield* hasOneUser(service)) ? isOnlyOfUser : undefined;
  yield* writer
    .update(services)
    .set({ serverId: toId, username: found.username ?? username })
    .where(
      and(eq(services.parentId, service.id), eq(services.serverId, fromId), eq(services.username, username), isSame),
    );
  yield* Services.update(service.id, { serverId: toId, ...found });
  if (Array.isReadonlyArrayNonEmpty(settings.panelLinks)) yield* provision(service.id, "links");
  yield* provision(service.id, "paidUntil");
  if (service.domain !== null) yield* (yield* Jobs).offer({ _tag: "Look", names: [service.domain] });
  if (isMailed) yield* mailCustomer(service.customerId, { _tag: "ServiceMoved", serviceId: service.id });
});

/** Writes down what has become of it. */
const settle = ({ customerId, id }: Subject, run: Run, next: Next) =>
  operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now } = yield* Office;
        const { ip = "", ...written } = next;
        const step = written.step ?? run.step;
        const isEnded = isOver(step);
        const service = yield* Services.serviceOf(id);
        // Somebody may have ordered one since the other server was told. It has copied nothing yet.
        if (step === "fetching" && run.step === "planned") yield* requireWhole(id);
        const nextAt =
          step === "left" && run.step !== "left" ? DateTime.add(now, { days: run.keptFor }) : written.nextAt;
        yield* writer
          .update(relocations)
          .set({
            ...written,
            nextAt: isEnded ? null : (nextAt ?? DateTime.addDuration(now, pause)),
            endedAt: isEnded ? now : null,
          })
          .where(eq(relocations.serviceId, id));
        if (step === run.step) return;
        // The address of its own that it had stays with the old server.
        if (step === "left") {
          const { fromId, isMailed, toId, username } = run;
          yield* arrive({ ...service, username }, { fromId, toId, isMailed, ip: yield* ownAddress(service, ip) });
        }
        const reference = yield* Services.reference(service);
        const { from, to } = yield* namesOf(run);
        const cancelled = { _tag: "RelocationCancelled", ...reference, from, to } as const;
        const activities = {
          planned: null,
          fetching: null,
          stopping: written.failure === null ? cancelled : null,
          left: { _tag: "ServiceRelocated", ...reference, from, to },
          done: { _tag: "FormerAccountDeleted", ...reference, server: from },
          failed: { _tag: "RelocationFailed", ...reference, from, to },
          // Of one that had begun this was said when somebody stopped it.
          cancelled: run.step === "planned" ? cancelled : null,
        } as const;
        const activity = activities[step];
        if (activity !== null) yield* auditAccount(activity);
      }),
    ),
  );

/** Takes up a move while nothing else is done to the account, at either server. */
const holding = <A, E, R>(
  { fromId, serviceId, toId, username }: Pick<Run, "fromId" | "serviceId" | "toId" | "username">,
  effect: Effect.Effect<A, E, R>,
) =>
  effect.pipe(
    exclusively(`service:${serviceId}`),
    exclusively(`account:${fromId}:${username}`, `account:${toId}:${username}`),
  );

const runOf = (serviceId: ServiceId) =>
  inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const run = yield* read.query.relocations.findFirst({ where: { serviceId } });
      if (run === undefined) return undefined;
      const { customerId } = yield* known(
        read.query.services.findFirst({ columns: { customerId: true }, where: { id: serviceId } }),
      );
      return { run, subject: { customerId, id: serviceId } };
    }),
  );

const goOn = Effect.fn("Relocations.goOn")(function* (serviceId: ServiceId) {
  const seen = yield* runOf(serviceId);
  if (seen === undefined) return;
  yield* holding(
    seen.run,
    Effect.gen(function* () {
      // Somebody may have been faster before the account was free.
      const found = yield* runOf(serviceId);
      const now = yield* DateTime.now;
      if (found === undefined || found.run.nextAt === null || DateTime.isGreaterThan(found.run.nextAt, now)) return;
      const { run, subject } = found;
      const next = yield* advance(subject, run).pipe(
        // A server that does not answer may do so later. Until then nobody knows what has become of the account.
        Effect.catchTag("ModuleError", (error) =>
          Effect.succeed<Next>(
            isRefusedByPanel(error) && run.step !== "left"
              ? failed({ _tag: "Said", text: error.detail })
              : { nextAt: DateTime.addDuration(now, run.step === "left" ? silent : pause) },
          ),
        ),
      );
      yield* settle(subject, run, next);
    }),
  );
});

/** Takes back a move that has not come to its end. The service stays where it is, once the other server has stopped. */
export const cancel = Effect.fn("Relocations.cancel")(function* ({ id }: Subject) {
  const seen = yield* runOf(id);
  if (seen === undefined) return yield* refuse("relocation_over");
  return yield* holding(
    seen.run,
    Effect.gen(function* () {
      const found = yield* runOf(id);
      if (found === undefined) return yield* refuse("relocation_over");
      const { run, subject } = found;
      if (run.step === "planned") return yield* settle(subject, run, { step: "cancelled" });
      if (run.step !== "fetching" || run.work === null) return yield* refuse("relocation_over");
      const { to } = yield* placesOf(subject, run);
      const outcome = yield* to.relocation.fetched(to.account, run.work).pipe(to.keeping("fetched"));
      if (outcome._tag === "Done") return yield* refuse("relocation_over");
      return yield* settle(subject, run, yield* stopping(to, run.work, null));
    }),
  );
});

/** Deletes the old account now, as staff want it. Wherever the domain leads is up to them, and nothing else is. */
export const leaveNow = Effect.fn("Relocations.leaveNow")(function* ({ id }: Subject) {
  const seen = yield* runOf(id);
  if (seen?.run.step !== "left") return yield* refuse("relocation_over");
  return yield* holding(
    seen.run,
    Effect.gen(function* () {
      const found = yield* runOf(id);
      if (found?.run.step !== "left") return yield* refuse("relocation_over");
      const next = yield* leave(found.subject, found.run, true);
      yield* settle(found.subject, found.run, next);
      return next.step === "done" ? undefined : yield* refuse("relocation_doubted");
    }),
  );
});

/** Goes on with all moves whose time has come. */
export const run = Effect.gen(function* () {
  const due = yield* inquiry(
    Effect.gen(function* () {
      const { now } = yield* Office;
      const { read } = yield* Database;
      return yield* read
        .select({ serviceId: relocations.serviceId })
        .from(relocations)
        .where(lte(relocations.nextAt, now))
        .orderBy(relocations.nextAt);
    }),
  );
  yield* Effect.forEach(
    due,
    ({ serviceId }) =>
      onItsOwn(
        // Something else is just done to the account, and it is the turn of this soon.
        goOn(serviceId).pipe(
          Effect.catchTag("Refused", (refusal) =>
            refusal.rule === "action_in_progress" ? Effect.void : Effect.fail(refusal),
          ),
        ),
        "The move of a service was left alone",
      ),
    { concurrency: 5, discard: true },
  );
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("Relocations.run"));
