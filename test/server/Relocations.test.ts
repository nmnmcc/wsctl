/** The account of a service goes to another server of its panel, or stays where it is. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Predicate, Redacted, Ref, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import type { AdminId, ServerId, ServiceId } from "#domain/Ids";
import type { ArrivalCheck, RelocationInput } from "#domain/Relocations";
import { HostName } from "#domain/Text";
import type { Failure } from "#plugin/index";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import type * as Panel from "#server/modules/Panel";
import * as Notices from "#server/Notices";
import { inquiry, operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as Relocations from "#server/Relocations";
import { Vault } from "#server/security/Vault";
import * as Servers from "#server/Servers";
import * as Services from "#server/Services";
import * as SiteMail from "#server/SiteMail";
import * as SiteRedirects from "#server/SiteRedirects";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const one = "one.example.net";
const two = "two.example.net";

const ready: Array.NonEmptyReadonlyArray<ArrivalCheck> = [{ _tag: "Key", name: "wsctl", isMet: true }];

/** What the two servers say from now on. */
const play = (values: {
  readonly checks?: Array.NonEmptyReadonlyArray<ArrivalCheck>;
  readonly fetched?: Panel.Fetched;
  readonly presence?: Readonly<Record<string, Panel.Presence["state"]>>;
  readonly silent?: string | null;
}) => World.Outside.use(({ relocation }) => Ref.update(relocation, (all) => ({ ...all, ...values })));

/** All of the account is at the other server, and the old one is suspended. */
const arrived = play({ fetched: { _tag: "Done" }, presence: { [one]: "suspended", [two]: "running" } });

const trouble = (error: Failure.ModuleError | undefined) =>
  World.Outside.use((outside) => Ref.set(outside.trouble, error));

/** What the servers were told to do, in its order. */
const told = World.Outside.use(({ calls }) =>
  Effect.map(
    Ref.get(calls),
    Array.filter((call) => /^(prepare|fetch|stop|leave|unsuspend|suspend|password)/.test(call)),
  ),
);

/** Lets time go by, and the moves go on. */
const after = (time: "1 minute" | "3 days" | "7 days" | "8 days" | "49 hours") =>
  Effect.andThen(TestClock.adjust(time), Relocations.run);

const ruleOf = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (error) => (Predicate.hasProperty(error, "rule") ? error.rule : error));

/** What the log says of moves, in its order. */
const noted = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } })),
  (all) =>
    Array.filter(
      Array.map(all, ({ activity }) => activity._tag),
      (tag) => /Relocat|FormerAccount/.test(tag),
    ),
);

/** A website at the server One, whose operator has a second server of the same panel. */
const setting = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  const admin = yield* Desk.addAdmin("Ada");
  const { id: customerId } = yield* World.addCustomer();
  const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  const [other] = yield* operation(
    Effect.gen(function* () {
      const vault = yield* Vault;
      const writer = yield* Writer;
      return yield* writer
        .insert(tables.servers)
        .values({
          name: "Two",
          module: "cpanel",
          hostname: HostName.make(two),
          username: "root",
          secret: yield* vault.seal("server", Redacted.make("token")),
          nameservers: [],
        })
        .returning({ id: tables.servers.id });
    }),
  );
  assert.isDefined(other);
  yield* play({ checks: ready, presence: { [one]: "running", [two]: "none" } });
  const { username } = yield* World.serviceNow(service.id);
  return {
    admin,
    customerId,
    here: service.serverId,
    service,
    subject: { customerId, id: service.id },
    there: other.id,
    username,
  };
});

const order = (
  admin: AdminId,
  subject: Provisioning.Subject,
  serverId: ServerId,
  values: Partial<RelocationInput> = {},
) =>
  Relocations.order(subject, { serverId, startsAt: null, sshPort: 22, keptFor: 7, isMailed: true, ...values }).pipe(
    Desk.asAdmin(admin),
  );

const lastOf = (subject: Provisioning.Subject) => Effect.map(Relocations.view(subject), ({ relocation }) => relocation);

/** A minute later somebody sees where the domain of a service leads: to its server, or elsewhere. */
const seen = (id: ServiceId, leading: "elsewhere" | "here") =>
  Effect.andThen(
    TestClock.adjust("1 minute"),
    operation(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const look = {
          checkedAt: yield* DateTime.now,
          addresses: ["203.0.113.10"],
          nameservers: null,
          certificate: { _tag: "Missing", reason: "no_answer", detail: null } as const,
          certificateState: "missing" as const,
        };
        const name = HostName.make("example.com");
        yield* writer
          .insert(tables.looks)
          .values({ name, ...look })
          .onConflictDoUpdate({ target: tables.looks.name, set: look });
        yield* writer
          .insert(tables.hostedLooks)
          .values({ serviceId: id, domain: name, leading, mailLeading: leading })
          .onConflictDoUpdate({ target: tables.hostedLooks.serviceId, set: { leading } });
      }),
    ),
  );

/** Changes the record of a service as nobody can by wsctl. */
const set = (id: ServiceId, values: Partial<typeof tables.services.$inferInsert>) =>
  operation(Writer.use((writer) => writer.update(tables.services).set(values).where(eq(tables.services.id, id))));

/** Whether the old account was deleted by now, and what was in doubt otherwise. */
const outcome = (subject: Provisioning.Subject) =>
  Effect.gen(function* () {
    const isGone = Array.some(yield* told, String.startsWith("leave"));
    const last = yield* lastOf(subject);
    return isGone ? "gone" : (last?.doubt ?? "kept");
  });

/** A service that has just come to the other server, whose old account is still there. */
const moved = Effect.gen(function* () {
  const place = yield* setting;
  yield* order(place.admin, place.subject, place.there);
  yield* Relocations.run;
  yield* after("1 minute");
  yield* arrived;
  yield* after("1 minute");
  assert.strictEqual((yield* lastOf(place.subject))?.step, "left");
  return place;
});

layer(World.layer, { buildPerTest: true })("A service", (test) => {
  test.effect("goes to another server once all of it is there, and its old account some days later", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there, username } = yield* setting;
      assert.deepStrictEqual((yield* Relocations.view(subject)).targets, [{ id: there, name: "Two" }]);
      yield* order(admin, subject, there, { sshPort: 2222 });
      assert.strictEqual((yield* lastOf(subject))?.step, "planned");
      assert.deepStrictEqual(yield* told, []);

      yield* Relocations.run;
      assert.deepStrictEqual(yield* told, [`prepare ${username} from ${one}:2222 at ${two}`]);
      yield* Relocations.run;
      yield* after("1 minute");
      assert.strictEqual((yield* lastOf(subject))?.step, "fetching");
      World.isWith(yield* World.serviceNow(service.id), { serverId: here });

      yield* arrived;
      yield* after("1 minute");
      World.isWith(yield* World.serviceNow(service.id), { serverId: there, username, status: "active" });
      World.isWith((yield* lastOf(subject)) ?? {}, { step: "left", doubt: null });
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("ServiceMoved"), 1);
      assert.notInclude(Array.join(yield* told, "\n"), "leave");

      yield* TestClock.adjust("6 days");
      yield* seen(service.id, "here");
      yield* Relocations.run;
      assert.notInclude(Array.join(yield* told, "\n"), "leave", "its days are not over");
      yield* after("3 days");
      assert.strictEqual(Array.takeRight(yield* told, 1)[0], `leave ${username} example.com at ${one}`);
      assert.strictEqual((yield* lastOf(subject))?.step, "done");
      assert.deepStrictEqual(yield* noted, ["RelocationOrdered", "ServiceRelocated", "FormerAccountDeleted"]);
    }),
  );

  test.effect("tells beforehand who answers for its domain, and whether that follows by itself", () =>
    Effect.gen(function* () {
      const { here, subject, there } = yield* setting;
      assert(here !== null);
      const { websites } = yield* World.Outside;
      const answering = (...nameservers: ReadonlyArray<string>) =>
        Effect.andThen(
          Ref.set(websites, { "example.com": { addresses: ["203.0.113.10"], nameservers, shows: null } }),
          Effect.map(Relocations.arrivalAt(subject, there), Struct.get("zone")),
        );
      const ours = ["ns1.aoi.example", "ns2.aoi.example"];
      yield* operation(
        Writer.use((writer) =>
          writer
            .update(tables.servers)
            .set({ nameservers: Array.map(ours, (host) => HostName.make(host)) })
            .where(eq(tables.servers.id, here)),
        ),
      );
      assert.deepStrictEqual(yield* answering(...ours), { nameservers: ours, isAutomatic: true });
      assert.deepStrictEqual(yield* answering("ns1.other.example"), {
        nameservers: ["ns1.other.example"],
        isAutomatic: false,
      });
      // Nobody answers for it, such as for a name that was never registered.
      assert.isNull(yield* answering());
    }),
  );

  test.effect("goes when its time has come, and whoever ordered it hears of that", () =>
    Effect.gen(function* () {
      const { admin, subject, there } = yield* setting;
      const startsAt = DateTime.add(yield* DateTime.now, { days: 3 });
      yield* order(admin, subject, there, { startsAt, isMailed: false });
      yield* after("1 minute");
      assert.deepStrictEqual(yield* told, []);
      yield* after("3 days");
      assert.lengthOf(yield* told, 1);
      const watched = yield* inquiry(Notices.watched).pipe(Desk.asAdmin(admin));
      assert.deepStrictEqual(watched, [{ _tag: "Service", id: subject.id }]);
      yield* arrived;
      yield* after("1 minute");
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("ServiceMoved"), 0);
    }),
  );

  test.effect("stays where it is if the copy fails, and its account there goes on", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there } = yield* setting;
      yield* order(admin, subject, there);
      yield* Relocations.run;
      yield* after("1 minute");
      yield* play({ fetched: { _tag: "Failed", reason: "The disk is full." }, presence: { [one]: "suspended" } });
      yield* after("1 minute");
      World.isWith(yield* World.serviceNow(service.id), { serverId: here, status: "active" });
      World.isWith((yield* lastOf(subject)) ?? {}, {
        step: "failed",
        movedAt: null,
        failure: { _tag: "Said", text: "The disk is full." },
      });
      assert.include(yield* told, "unsuspend example.com");
      assert.deepStrictEqual(yield* noted, ["RelocationOrdered", "RelocationFailed"]);
      yield* after("8 days");
      assert.notInclude(Array.join(yield* told, "\n"), "leave");
      // Whatever had come of it, it can be tried again.
      yield* order(admin, subject, there);
    }),
  );

  test.effect("stays unless both servers say that it has moved", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there } = yield* setting;
      const half: ReadonlyArray<Readonly<Record<string, Panel.Presence["state"]>>> = [
        { [one]: "running", [two]: "running" },
        { [one]: "suspended", [two]: "none" },
        { [one]: "suspended", [two]: "suspended" },
        { [one]: "none", [two]: "running" },
      ];
      yield* Effect.forEach(
        half,
        (presence) =>
          Effect.gen(function* () {
            yield* play({ fetched: { _tag: "Running" }, presence: { [one]: "running" } });
            yield* order(admin, subject, there);
            yield* Relocations.run;
            yield* after("1 minute");
            yield* play({ fetched: { _tag: "Done" }, presence });
            yield* after("1 minute");
            World.isWith(yield* World.serviceNow(service.id), { serverId: here });
            World.isWith((yield* lastOf(subject)) ?? {}, { step: "failed", failure: { _tag: "Unclear" } });
          }),
        { discard: true },
      );
    }),
  );

  test.effect("is where it was as long as nobody knows, and stays if the panel refuses to go on", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there } = yield* setting;
      yield* order(admin, subject, there);
      yield* Relocations.run;
      yield* after("1 minute");
      yield* arrived;
      yield* trouble(World.unreachable);
      yield* after("1 minute");
      assert.strictEqual((yield* lastOf(subject))?.step, "fetching");
      World.isWith(yield* World.serviceNow(service.id), { serverId: here });
      yield* trouble(undefined);
      yield* after("1 minute");
      World.isWith(yield* World.serviceNow(service.id), { serverId: there });
    }),
  );

  test.effect("is not waited for forever, and goes on where it was once the other server has stopped", () =>
    Effect.gen(function* () {
      const { admin, subject, there } = yield* setting;
      yield* order(admin, subject, there);
      yield* Relocations.run;
      yield* after("1 minute");
      yield* play({ presence: { [one]: "suspended" } });
      yield* after("49 hours");
      // It may still come to its end, and then the old account is suspended by that.
      assert.strictEqual((yield* lastOf(subject))?.step, "stopping");
      assert.deepStrictEqual(Array.takeRight(yield* told, 1), [`stop work-1 at ${two}`]);
      yield* play({ fetched: { _tag: "Failed", reason: "ABORTED" } });
      yield* after("1 minute");
      World.isWith((yield* lastOf(subject)) ?? {}, { step: "failed", failure: { _tag: "Late" } });
      assert.deepStrictEqual(Array.takeRight(yield* told, 2), [`stop work-1 at ${two}`, "unsuspend example.com"]);
    }),
  );

  test.effect("does not wait for a server that is gone", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there } = yield* setting;
      yield* order(admin, subject, there);
      yield* Relocations.run;
      yield* play({ presence: { [one]: "suspended" }, silent: two });
      yield* after("3 days");
      World.isWith((yield* lastOf(subject)) ?? {}, { step: "failed", failure: { _tag: "Late" } });
      assert.include(yield* told, "unsuspend example.com");
      World.isWith(yield* World.serviceNow(service.id), { serverId: here });
      yield* Provisioning.setPassword(subject, World.password(null));
    }),
  );

  test.effect("does not wait for one that never stops", () =>
    Effect.gen(function* () {
      const { admin, subject, there } = yield* setting;
      yield* order(admin, subject, there);
      yield* Relocations.run;
      yield* Relocations.cancel(subject).pipe(Desk.asAdmin(admin));
      yield* after("3 days");
      assert.strictEqual((yield* lastOf(subject))?.step, "stopping");
      yield* after("3 days");
      World.isWith((yield* lastOf(subject)) ?? {}, { step: "failed", failure: { _tag: "Unclear" } });
    }),
  );

  test.effect("is left alone at its panel while another server gets it", () =>
    Effect.gen(function* () {
      const { admin, subject, there } = yield* setting;
      yield* order(admin, subject, there);
      // Until its time has come nothing is different.
      yield* Provisioning.setPassword(subject, World.password(null));
      yield* Relocations.run;
      const password = Provisioning.setPassword(subject, World.password(null));
      assert.strictEqual(yield* ruleOf(password), "action_in_progress");
      const suspend = Provisioning.work(subject, World.suspending("Holidays"));
      assert.strictEqual(yield* ruleOf(suspend), "action_in_progress");
      assert.strictEqual(yield* ruleOf(SiteMail.removeMailbox(subject, "a@example.com")), "action_in_progress");
      const redirect = SiteRedirects.change(subject, { added: null, removed: null });
      assert.strictEqual(yield* ruleOf(redirect), "action_in_progress");
      yield* after("1 minute");
      yield* arrived;
      yield* after("1 minute");
      yield* Provisioning.setPassword(subject, World.password(null));
    }),
  );

  test.effect("waits until a backup of it is restored", () =>
    Effect.gen(function* () {
      const { admin, subject, there } = yield* setting;
      yield* order(admin, subject, there, { startsAt: DateTime.add(yield* DateTime.now, { minutes: 1 }) });
      const restoring = (isOver: boolean) =>
        operation(
          Effect.gen(function* () {
            const writer = yield* Writer;
            const now = yield* DateTime.now;
            const run = {
              step: isOver ? ("done" as const) : ("restoring" as const),
              nextAt: isOver ? null : now,
              endedAt: isOver ? now : null,
            };
            yield* writer
              .insert(tables.siteBackupRuns)
              .values({ serviceId: subject.id, known: [], startedAt: now, ...run })
              .onConflictDoUpdate({ target: tables.siteBackupRuns.serviceId, set: run });
          }),
        );
      yield* restoring(false);
      yield* after("1 minute");
      assert.strictEqual((yield* lastOf(subject))?.step, "planned");
      assert.deepStrictEqual(yield* told, []);
      yield* restoring(true);
      yield* Relocations.run;
      assert.strictEqual((yield* lastOf(subject))?.step, "fetching");
      yield* Relocations.cancel(subject).pipe(Desk.asAdmin(admin));
      yield* play({ fetched: { _tag: "Failed", reason: "ABORTED" } });
      yield* after("1 minute");
      yield* restoring(false);
      assert.strictEqual(yield* ruleOf(order(admin, subject, there)), "action_in_progress");
    }),
  );

  test.effect("is not opened again if it was suspended before the move began", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there } = yield* setting;
      yield* order(admin, subject, there, { startsAt: DateTime.add(yield* DateTime.now, { days: 3 }) });
      yield* Provisioning.work(subject, World.suspending("Unpaid"));
      yield* play({ presence: { [one]: "suspended" } });
      yield* after("3 days");
      World.isWith((yield* lastOf(subject)) ?? {}, { step: "failed", failure: { _tag: "Changed" } });
      World.isWith(yield* World.serviceNow(service.id), { serverId: here, status: "suspended" });
      assert.deepStrictEqual(yield* told, ["suspend example.com"]);
    }),
  );

  test.effect("stays if staff take the move back, unless it was over before", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there, username } = yield* setting;
      const stay = Relocations.cancel(subject).pipe(Desk.asAdmin(admin));
      assert.strictEqual(yield* ruleOf(stay), "relocation_over");
      yield* order(admin, subject, there);
      yield* stay;
      assert.deepStrictEqual(yield* told, []);
      assert.strictEqual((yield* lastOf(subject))?.step, "cancelled");

      yield* order(admin, subject, there);
      yield* Relocations.run;
      yield* play({ presence: { [one]: "suspended" } });
      yield* stay;
      assert.strictEqual((yield* lastOf(subject))?.step, "stopping");
      assert.strictEqual(yield* ruleOf(stay), "relocation_over");
      // Nothing is given back that the other server may still take.
      const begun = [`prepare ${username} from ${one}:22 at ${two}`, `stop work-1 at ${two}`];
      yield* after("1 minute");
      assert.deepStrictEqual(yield* told, begun);
      assert.strictEqual(yield* ruleOf(Provisioning.work(subject, World.suspending("Holidays"))), "action_in_progress");
      yield* play({ fetched: { _tag: "Failed", reason: "ABORTED" } });
      yield* after("1 minute");
      assert.deepStrictEqual(yield* told, [...begun, "unsuspend example.com"]);
      World.isWith((yield* lastOf(subject)) ?? {}, { step: "cancelled", failure: null });
      World.isWith(yield* World.serviceNow(service.id), { serverId: here });
      assert.deepStrictEqual(yield* noted, [
        "RelocationOrdered",
        "RelocationCancelled",
        "RelocationOrdered",
        "RelocationCancelled",
      ]);
    }),
  );

  test.effect("has moved if the other server came to the end before it could be stopped", () =>
    Effect.gen(function* () {
      const { admin, service, subject, there } = yield* setting;
      const stay = Relocations.cancel(subject).pipe(Desk.asAdmin(admin));
      yield* order(admin, subject, there);
      yield* Relocations.run;
      yield* arrived;
      assert.strictEqual(yield* ruleOf(stay), "relocation_over");
      yield* play({ fetched: { _tag: "Running" } });
      yield* stay;
      yield* arrived;
      yield* after("1 minute");
      World.isWith(yield* World.serviceNow(service.id), { serverId: there });
      World.isWith((yield* lastOf(subject)) ?? {}, { step: "left", failure: null });
      assert.strictEqual(yield* ruleOf(stay), "relocation_over");
    }),
  );

  test.effect("goes nowhere if it does not run, others have its account, or the other server lacks something", () =>
    Effect.gen(function* () {
      const { admin, customerId, here, service, subject, there, username } = yield* setting;
      const going = order(admin, subject, there);
      assert.isNotNull(here);
      assert.strictEqual(yield* ruleOf(order(admin, subject, here)), "module_unavailable");
      yield* play({ checks: [...ready, { _tag: "Space", needed: 100, free: null, isMet: false }] });
      assert.strictEqual(yield* ruleOf(going), "relocation_unready");
      yield* play({ checks: ready });

      yield* set(service.id, { isTemporaryDomain: true });
      assert.strictEqual(yield* ruleOf(going), "relocation_temporary");
      yield* set(service.id, { isTemporaryDomain: false });

      const twin = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      yield* set(twin.id, { username, serverId: here });
      assert.strictEqual(yield* ruleOf(going), "relocation_shared");
      // The other server has nobody of that name yet, but soon will.
      yield* play({ checks: [...ready, { _tag: "Username", name: username, isMet: true }] });
      yield* set(twin.id, { serverId: there, status: "pending" });
      assert.strictEqual(yield* ruleOf(going), "relocation_unready");
      yield* set(twin.id, { username: "other" });

      yield* Provisioning.work(subject, World.suspending("Unpaid"));
      assert.strictEqual(yield* ruleOf(going), "service_not_active");
      assert.deepStrictEqual((yield* Relocations.view(subject)).targets, []);
      assert.deepStrictEqual(yield* noted, []);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The old account of a service that has moved", (test) => {
  test.effect("stays as long as the domain does not lead to the new server, or nobody knows", () =>
    Effect.gen(function* () {
      const { service, subject } = yield* moved;
      yield* after("8 days");
      assert.strictEqual(yield* outcome(subject), "domain", "nobody has looked");
      yield* seen(service.id, "elsewhere");
      yield* after("3 days");
      assert.strictEqual(yield* outcome(subject), "domain");
      yield* seen(service.id, "here");
      yield* after("3 days");
      assert.strictEqual(yield* outcome(subject), "gone");
    }),
  );

  test.effect("stays if what was seen of the domain is older than the move", () =>
    Effect.gen(function* () {
      const place = yield* setting;
      yield* seen(place.service.id, "here");
      yield* order(place.admin, place.subject, place.there);
      yield* Relocations.run;
      yield* after("1 minute");
      yield* arrived;
      yield* after("1 minute");
      yield* after("8 days");
      assert.strictEqual(yield* outcome(place.subject), "domain");
    }),
  );

  test.effect("stays as long as any service stands for it, whosever it is", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, username } = yield* moved;
      const { id: customerId } = yield* World.addCustomer("Grace Hopper");
      const theirs = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      yield* set(theirs.id, { username, serverId: here });
      yield* seen(service.id, "here");
      yield* after("8 days");
      assert.strictEqual(yield* outcome(subject), "record");
      const leave = Relocations.leaveNow(subject).pipe(Desk.asAdmin(admin));
      assert.strictEqual(yield* ruleOf(leave), "relocation_doubted");
      assert.strictEqual(yield* outcome(subject), "record", "staff do not get around that");
      yield* set(theirs.id, { username: "other" });
      yield* after("3 days");
      assert.strictEqual(yield* outcome(subject), "gone");
    }),
  );

  test.effect("stays if somebody uses it, or its server does not answer", () =>
    Effect.gen(function* () {
      const { admin, service, subject } = yield* moved;
      yield* seen(service.id, "here");
      yield* play({ silent: one });
      yield* after("8 days");
      assert.strictEqual(yield* outcome(subject), "kept");
      yield* play({ silent: null });
      yield* trouble(World.unreachable);
      yield* after("3 days");
      assert.strictEqual(yield* outcome(subject), "absent", "neither answers");
      yield* trouble(undefined);
      yield* play({ presence: { [one]: "running", [two]: "running" } });
      yield* after("3 days");
      assert.strictEqual(yield* outcome(subject), "running");
      const leave = Relocations.leaveNow(subject).pipe(Desk.asAdmin(admin));
      assert.strictEqual(yield* ruleOf(leave), "relocation_doubted");
      assert.strictEqual(yield* outcome(subject), "running");
    }),
  );

  test.effect("stays if it may be the only one, as the new server has none or does not answer", () =>
    Effect.gen(function* () {
      const { admin, service, subject } = yield* moved;
      const leave = Relocations.leaveNow(subject).pipe(Desk.asAdmin(admin));
      yield* seen(service.id, "here");
      yield* play({ presence: { [one]: "suspended", [two]: "none" } });
      yield* after("8 days");
      assert.strictEqual(yield* outcome(subject), "absent");
      assert.strictEqual(yield* ruleOf(leave), "relocation_doubted");
      yield* play({ presence: { [one]: "suspended", [two]: "running" }, silent: two });
      assert.strictEqual(yield* ruleOf(leave), "relocation_doubted");
      yield* after("3 days");
      assert.strictEqual(yield* outcome(subject), "absent");
      // One that is suspended there is there.
      yield* play({ presence: { [one]: "suspended", [two]: "suspended" }, silent: null });
      yield* after("3 days");
      assert.strictEqual(yield* outcome(subject), "gone");
    }),
  );

  test.effect("is that of nobody at another port of the same name", () =>
    Effect.gen(function* () {
      const { here, service, subject, there } = yield* moved;
      assert.isNotNull(here);
      const ports = operation(
        Writer.use((writer) =>
          Effect.forEach(
            [
              [here, 2087],
              [there, 2088],
            ] as const,
            ([id, port]) =>
              writer
                .update(tables.servers)
                .set({ hostname: HostName.make(one), port })
                .where(eq(tables.servers.id, id)),
            { discard: true },
          ),
        ),
      );
      yield* ports;
      yield* seen(service.id, "here");
      yield* play({ presence: { [one]: "suspended" } });
      yield* after("8 days");
      assert.strictEqual(yield* outcome(subject), "gone");
    }),
  );

  test.effect("stays if a service stands for it at another record of the same server", () =>
    Effect.gen(function* () {
      const { here, service, subject } = yield* moved;
      assert.isNotNull(here);
      yield* seen(service.id, "here");
      const [again] = yield* operation(
        Effect.gen(function* () {
          const { read } = yield* Database;
          const writer = yield* Writer;
          const found = yield* read.query.servers.findFirst({ where: { id: here } });
          assert.isDefined(found);
          const { id: _, ...same } = found;
          return yield* writer
            .insert(tables.servers)
            .values({ ...same, name: "One again" })
            .returning({ id: tables.servers.id });
        }),
      );
      assert.isDefined(again);
      // Staff have put its record right by hand, and what the panel shows there is the old account itself.
      yield* set(service.id, { serverId: again.id });
      yield* after("8 days");
      assert.strictEqual(yield* outcome(subject), "record");
    }),
  );

  test.effect("is deleted by staff wherever the domain leads", () =>
    Effect.gen(function* () {
      const { admin, service, subject } = yield* moved;
      yield* seen(service.id, "elsewhere");
      const leave = Relocations.leaveNow(subject).pipe(Desk.asAdmin(admin));
      yield* leave;
      assert.strictEqual(yield* outcome(subject), "gone");
      assert.strictEqual((yield* lastOf(subject))?.step, "done");
      assert.strictEqual(yield* ruleOf(leave), "relocation_over");
    }),
  );

  test.effect("is not forgotten: until it is gone, neither the service nor a server leaves the records", () =>
    Effect.gen(function* () {
      const { admin, here, service, subject, there } = yield* moved;
      assert.isNotNull(here);
      yield* Provisioning.work(subject, { _tag: "Terminate" });
      const forgetting = [
        operation(Services.withOwnerOf(service.id)(Services.remove(service.id))),
        operation(Servers.remove(here)),
        operation(Servers.remove(there)),
      ] as const;
      yield* Effect.forEach(forgetting, (forget) => Effect.map(ruleOf(forget), (rule) => assert.isString(rule)));
      // Of a service that has ended, nobody waits for the domain any more.
      yield* after("8 days");
      assert.strictEqual(yield* outcome(subject), "gone");
      yield* operation(Servers.remove(here)).pipe(Desk.asAdmin(admin));
    }),
  );

  test.effect("cannot be written down as deleted before the service has moved", () =>
    Effect.gen(function* () {
      const { admin, subject, there } = yield* setting;
      yield* order(admin, subject, there);
      const { relocations } = tables;
      const claim = operation(
        Writer.use((writer) =>
          Effect.gen(function* () {
            const now = yield* DateTime.now;
            yield* writer
              .update(relocations)
              .set({ step: "done", work: "work-1", nextAt: null, endedAt: now })
              .where(eq(relocations.serviceId, subject.id));
          }),
        ),
      );
      assert.isTrue(yield* Effect.map(Effect.exit(claim), ({ _tag }) => _tag === "Failure"));
    }),
  );
});
