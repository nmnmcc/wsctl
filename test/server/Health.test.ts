import { assert, layer } from "@effect/vitest";
import { Array, type Context, DateTime, Duration, Effect, Layer, Option, Ref, Stream, Struct } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";

import { stepsLeft } from "#domain/Health";
import { DailyRunId } from "#domain/Ids";
import { usualDelivery } from "#domain/Templates";
import { Email } from "#domain/Text";
import * as Backups from "#server/Backups";
import { Changes } from "#server/database/Changes";
import { Database, Writer } from "#server/database/Database";
import * as Queue from "#server/database/Queue";
import { tldPrices } from "#server/database/schema/index";
import * as Failures from "#server/Failures";
import { Footing } from "#server/Footing";
import * as Health from "#server/Health";
import * as HealthNotes from "#server/HealthNotes";
import { Jobs } from "#server/Jobs";
import * as Keys from "#server/Keys";
import * as Look from "#server/Look";
import * as Modules from "#server/Modules";
import { ModuleError, refused } from "#server/modules/ModuleError";
import { inquiry, known, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import * as Provisioning from "#server/Provisioning";
import * as Staff from "#server/Staff";
import { Storage } from "#server/stores/Storage";
import * as Systems from "#server/Systems";
import * as Templates from "#server/Templates";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const findings = Effect.map(inquiry(Health.state), Struct.get("findings"));
const runId = DailyRunId.make("0194a5b0-0000-7000-8000-000000000001");
/** Staff who make backups in another way are not told that there are none. */
const copiedElsewhere = Backups.save({
  target: null,
  isElsewhere: true,
  timing: { _tag: "AfterDailyWork" },
  keepDays: 30,
  withStores: true,
  isTested: true,
});
/** Looks at everything on a machine that has so much of its disk free. */
const lookWith = (free: number) =>
  HealthNotes.look.pipe(
    Effect.provideService(Footing, {
      commit: null,
      disk: Effect.succeed({ free, size: 100 }),
      mailServer: Effect.succeed(null),
      records: (domain) => Effect.succeedSome([{ proof: "DMARC", name: `_dmarc.${domain}`, text: null } as const]),
      isProxyKnown: null,
      unknownVariables: [],
      clockLead: Effect.succeed(0),
    }),
  );
const log = (module: string, response: string) =>
  Modules.log(Modules.nothing, { module, action: "ping", request: "", response, failed: response !== "", took: 20 });

layer(Layer.provideMerge(Changes.layer, World.layer), { buildPerTest: true })("The health of wsctl", (test) => {
  test.effect("is as good as what it depends on", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const before = yield* inquiry(Health.state);
      assert.match(before.program.database, /^\d+\.\d+/);
      assert.isAbove(before.vitals.databaseBytes, 0);
      // All that there is lies on one disk until somebody says otherwise.
      assert.deepStrictEqual(before.findings, [{ _tag: "BackupLate", isPlanned: false, madeAt: null }]);
      yield* copiedElsewhere;
      assert.isEmpty(yield* findings);

      yield* Desk.addAdmin("Ada");
      // What answered the last time is well again, and a refusal is an answer.
      yield* log("cpanel", "Unreachable: No answer.");
      yield* log("cpanel", "");
      yield* log("plesk", "Refused: No such plan.");
      yield* log("namesilo", "Unreachable: No answer.");
      yield* log("namesilo", "Unreachable: No answer.");
      // The log has the time of the database, not that of the test.
      yield* sql`update module_logs set created_at = '2025-01-15'`;
      assert.deepStrictEqual(yield* findings, [
        { _tag: "SystemSilent", module: "namesilo", calls: 2 },
        { _tag: "OneStepOnly", admins: 1 },
      ]);

      yield* operation(Failures.record({ _tag: "Daily", runId }, "", { _tag: "Elsewhere", detail: "" }));
      const played = findings.pipe(World.stripeWith({ isTest: true }));
      assert.deepStrictEqual(Array.map(yield* played, Struct.get("_tag")), [
        "WorkFailed",
        "SystemSilent",
        "TestMode",
        "OneStepOnly",
      ]);

      yield* sql`update admins set created_at = '2025-01-15'`;
      yield* World.setDay("2025-01-18");
      assert.deepInclude(yield* findings, { _tag: "DailyWorkLate", endedAt: null });
    }),
  );

  test.effect("counts the files of every kind, also the logo", () =>
    Effect.gen(function* () {
      const counted = Effect.map(inquiry(Health.state), ({ vitals }) => Struct.pick(vitals, ["files", "fileBytes"]));
      assert.deepStrictEqual(yield* counted, { files: 0, fileBytes: 0 });
      const logo = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>');
      yield* Look.take("logo", { name: "logo.svg", content: Stream.make(logo) });
      assert.deepStrictEqual(yield* counted, { files: 1, fileBytes: logo.length });
    }),
  );

  test.effect("says that no file can be stored, as whoever sends one is told", () =>
    Effect.gen(function* () {
      yield* copiedElsewhere;
      const id = yield* Desk.addAdmin("Ada");
      const storage = yield* Storage;
      const detail = "wsctl cannot write into /var/lib/wsctl/attachments.";
      const closed = { look: refused(detail), write: () => refused(detail) };
      const shut = Effect.provideService(Storage, { ...storage, disk: { ...storage.disk, ...closed } });
      assert.deepInclude(yield* shut(findings), { _tag: "StorageClosed", store: null, detail });
      const logo = Stream.make(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"/>'));
      const refusal = yield* Look.take("logo", { name: "logo.svg", content: logo }).pipe(
        shut,
        Effect.flip,
        Desk.asAdmin(id),
      );
      // The path is for whoever runs wsctl, and no visitor who attaches a file.
      World.isWith(refusal, { rule: "file_not_stored" });
      assert.notProperty(refusal, "detail");
      assert.include((yield* inquiry(Health.state)).fine, "StorageClosed");
    }),
  );

  test.effect("says that the directory for backups is not there, also while no backup goes to it", () =>
    Effect.gen(function* () {
      yield* copiedElsewhere;
      const storage = yield* Storage;
      const detail = "/mnt/backup is not there.";
      const found = (look: typeof storage.disk.look) =>
        inquiry(Health.state).pipe(
          Effect.provideService(Storage, { ...storage, copies: { ...storage.disk, title: "/mnt/backup", look } }),
        );
      assert.deepStrictEqual((yield* found(refused(detail))).findings, [{ _tag: "BackupDirectoryClosed", detail }]);
      assert.include((yield* found(Effect.void)).fine, "BackupDirectoryClosed");
      // Nobody has asked for one.
      const none = yield* inquiry(Health.state).pipe(Effect.provideService(Storage, { ...storage, copies: null }));
      assert.notInclude(none.fine, "BackupDirectoryClosed");
    }),
  );

  test.effect("is only as good as the machines around it", () =>
    Effect.gen(function* () {
      const from = Email.make("billing@example.com");
      const found = (ground: Partial<Context.Service.Shape<typeof Footing>>) =>
        inquiry(Health.state).pipe(
          Effect.provideService(Footing, {
            commit: null,
            disk: Effect.succeed({ free: 10, size: 100 }),
            mailServer: Effect.succeed({ address: "mail.example.com:587", from, trouble: null }),
            records: () => Effect.succeedSome([]),
            isProxyKnown: true,
            unknownVariables: [],
            clockLead: Effect.succeed(-59.4),
            ...ground,
          }),
        );
      yield* copiedElsewhere;
      const well = yield* found({});
      assert.isEmpty(well.findings);
      assert.includeMembers(
        [...well.fine],
        ["DiskFull", "MailServerClosed", "SenderUnproven", "ProxyUnknown", "ClocksApart"],
      );
      // What wsctl does not look after cannot be called well.
      assert.notInclude(well.fine, "BackupLate");

      const senderAddress = Email.make("news@offers.example");
      yield* operation(Templates.deliver("Welcome", { ...usualDelivery, senderAddress, files: [] }, []));
      const bad = yield* found({
        disk: Effect.succeed({ free: 9, size: 100 }),
        mailServer: Effect.succeed({ address: "mail.example.com:587", from, trouble: "Refused: No." }),
        records: (domain) =>
          domain === "offers.example"
            ? Effect.succeedSome([
                { proof: "SPF", name: domain, text: "v=spf1 -all" } as const,
                { proof: "DMARC", name: `_dmarc.${domain}`, text: null } as const,
              ])
            : Effect.succeedNone,
        isProxyKnown: false,
        clockLead: Effect.succeed(-3600),
      });
      assert.deepStrictEqual(bad.findings, [
        { _tag: "DiskFull", free: 9, size: 100 },
        { _tag: "MailServerClosed", address: "mail.example.com:587", detail: "Refused: No." },
        { _tag: "SenderUnproven", domain: "offers.example", lacks: ["DMARC"] },
        { _tag: "ProxyUnknown" },
        { _tag: "ClocksApart", seconds: 3600 },
      ]);
      assert.notInclude(bad.fine, "SenderUnproven");
    }),
  );

  // What tests use in place of the queue knows no time, so this one takes the real one.
  test.layer(Layer.provide(Jobs.layer, Queue.layer))((real) => {
    real.effect("is bad if nobody does the jobs", () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const jobs = yield* Jobs;
        yield* jobs.offer({ _tag: "Daily", runId });
        yield* jobs.offer({ _tag: "Daily", runId });
        assert.deepStrictEqual(yield* jobs.backlog, { jobs: 2, late: null });
        const [first] = yield* sql<{ id: string }>`select id from jobs order by sequence limit 1`;
        yield* sql`update jobs set visible_at = now() - interval '3 hours' where id = ${first?.id ?? ""}`;
        const { late } = yield* jobs.backlog;
        assert.strictEqual(late?.jobs, 1);
        assert(late !== null);
        const age = DateTime.distance(late.since, DateTime.nowUnsafe());
        assert.approximately(Duration.toMinutes(age), 180, 2);
        // One that is being done is not late.
        yield* sql`update jobs set acquired_at = now()`;
        assert.isNull((yield* jobs.backlog).late);
      }),
    );
  });

  test.effect("warns of a key a week before it ends, and until it is gone", () =>
    Effect.gen(function* () {
      const adminId = yield* Desk.addAdmin("Ada");
      const key = { permissions: ["customers" as const], networks: [] };
      const { id } = yield* operation(Keys.addForStaff(adminId, { ...key, description: "Shop", days: 30 }));
      yield* operation(Keys.addForStaff(adminId, { ...key, description: "Accounting", days: null }));
      const expiresAt = DateTime.add(yield* DateTime.now, { days: 30 });
      const keys = Effect.map(
        findings,
        Array.filter(({ _tag }) => _tag === "KeyEnding"),
      );
      const about = { _tag: "KeyEnding", name: "Shop", owner: "Ada", expiresAt } as const;

      yield* TestClock.adjust(Duration.subtract(Duration.days(23), Duration.seconds(1)));
      assert.isEmpty(yield* keys);
      yield* TestClock.adjust("1 second");
      assert.deepStrictEqual(yield* keys, [{ ...about, hasEnded: false }]);
      yield* TestClock.adjust("7 days");
      assert.deepStrictEqual(yield* keys, [{ ...about, hasEnded: true }]);
      yield* operation(Staff.removeKey(id));
      assert.isEmpty(yield* keys);
    }),
  );

  test.effect("counts a server only once it has let wsctl in, and extensions only once one has a price", () =>
    Effect.gen(function* () {
      const { trouble } = yield* World.Outside;
      const { read } = yield* Database;
      yield* operation(Writer.use((writer) => writer.delete(tldPrices)));
      const { id } = yield* known(read.query.servers.findFirst({ orderBy: { id: "asc" } }));
      const told = Effect.map(inquiry(Health.firstSteps), ({ steps }) =>
        Array.flatMap(steps, ({ isDone, lacks, step }) =>
          step === "server" || step === "extensions" ? [{ step, isDone, lacks }] : [],
        ),
      );
      const lacking = [
        { step: "server" as const, isDone: false, lacks: ["serverAnswer" as const] },
        { step: "extensions" as const, isDone: false, lacks: ["extensionPrice" as const] },
      ];
      yield* Ref.set(trouble, new ModuleError({ reason: "Unreachable", detail: "No answer." }));
      yield* Provisioning.connection(id);
      assert.deepStrictEqual(yield* told, lacking);
      yield* Ref.set(trouble, undefined);
      // Whoever only looks at the steps knocks at no server.
      assert.deepStrictEqual(yield* told, lacking);
      yield* Provisioning.connection(id);
      yield* operation(World.addExtension(".shop", { registrar: "namesilo" }));
      assert.deepStrictEqual(yield* told, [
        { step: "server", isDone: true, lacks: [] },
        { step: "extensions", isDone: true, lacks: [] },
      ]);
    }),
  );

  test.effect("is counted for every page from the database alone, with what was found elsewhere the last time", () =>
    Effect.gen(function* () {
      const changes = yield* Changes;
      const counted = Effect.flatMap(changes.now, (since) => changes.witnessed(since, inquiry(Health.problems)));
      const told = Effect.map(inquiry(Health.noted), ({ fine, findings: found }) => ({
        fine,
        found: Array.map(found, (one) => (one._tag === "SenderUnproven" ? one.domain : one._tag)),
      }));
      yield* copiedElsewhere;
      // What nobody has looked at yet is not called well.
      assert.notInclude((yield* told).fine, "DiskFull");

      yield* World.setRules({});
      yield* operation(
        Templates.deliver(
          "Welcome",
          { ...usualDelivery, senderAddress: Email.make("news@offers.example"), files: [] },
          [],
        ),
      );
      yield* lookWith(9);
      const { found } = yield* told;
      assert.includeMembers(found, ["DiskFull", "offers.example"]);
      const [first, evidence] = yield* counted;
      assert.strictEqual(first, found.length);
      assert.isTrue(Option.exists(evidence, changes.holds));

      // As long as nothing is another way, no answer that was made from it has to be made anew.
      yield* lookWith(9);
      yield* changes.now;
      assert.isTrue(Option.exists(evidence, changes.holds));

      yield* lookWith(90);
      assert.include((yield* told).fine, "DiskFull");
      assert.strictEqual((yield* counted)[0], first - 1);
      // Nobody looks anew, but no mails come from there any more.
      yield* operation(Templates.deliver("Welcome", { ...usualDelivery, files: [] }, []));
      assert.notInclude((yield* told).found, "offers.example");
      assert.strictEqual((yield* counted)[0], (yield* told).found.length);
    }),
  );

  test.effect("asks each panel again when staff have everything looked at, also while servers are not watched", () =>
    Effect.gen(function* () {
      const { trouble } = yield* World.Outside;
      yield* World.setRules({ watchServers: false });
      const panels = Effect.map(inquiry(Systems.list), (all) =>
        Array.dedupe(Array.flatMap(all, ({ state, what }) => (what._tag === "Panel" ? [state] : []))),
      );
      const silent = Effect.map(
        findings,
        Array.countBy(({ _tag }) => _tag === "SystemSilent"),
      );
      assert.deepStrictEqual(yield* panels, [null]);
      yield* Systems.check;
      assert.deepStrictEqual([yield* panels, yield* silent], [["good"], 0]);
      assert.include((yield* inquiry(Health.noted)).fine, "StorageClosed");
      yield* Ref.set(trouble, new ModuleError({ reason: "Unreachable", detail: "No answer." }));
      yield* Systems.check;
      assert.deepStrictEqual([yield* panels, (yield* silent) > 0], [["failing"], true]);
    }),
  );

  test.effect("is not asked for before customers can come, which takes some steps", () =>
    Effect.gen(function* () {
      const left = Effect.map(inquiry(Health.firstSteps), ({ steps }) => stepsLeft(steps));
      const settings = { keepMethods: false, publishableKey: "" };
      yield* Payments.saveGateway({ name: "stripe", enabled: false, settings });
      assert.deepStrictEqual(yield* left, ["company", "payment", "product"]);
      yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.setRules({
        companyEmail: Email.make("office@example.com"),
        companyAddress: {
          country: "US",
          area: "",
          locality: "New York",
          district: "",
          postcode: "10001",
          sortingCode: "",
          lines: ["1 Main Street"],
        },
      });
      yield* Payments.saveGateway({
        name: "banktransfer",
        enabled: true,
        settings: World.bankAccount,
      });
      assert.isEmpty(yield* left);

      // Each step says what there is of it, and whether that is only for tests.
      const all = yield* inquiry(Health.firstSteps);
      const steps = Array.map(all.steps, ({ holding, isTest, step }) => [step, holding, isTest]);
      World.isWith(all, { pages: "open" });
      assert.deepInclude(steps, ["payment", { _tag: "Modules", modules: ["banktransfer"] }, false]);
      assert.deepInclude(steps, ["product", { _tag: "Count", count: 1 }, false]);
      assert.deepInclude(steps, ["security", { _tag: "Switch", isOn: true }, false]);
      // What is there says when somebody saved it the last time, and what is not there says nothing.
      const areSaved = Array.filter(all.steps, ({ changedAt }) => changedAt !== null);
      const saved = Array.map(areSaved, ({ step }) => step);
      assert.include(saved, "payment");
      assert.notInclude(saved, "product");
      yield* Payments.saveGateway({
        name: "stripe",
        enabled: true,
        settings: { ...settings, publishableKey: "pk_test_1", restrictedKey: "rk_test_1", webhookSecret: "whsec_1" },
      });
      const { steps: playing } = yield* inquiry(Health.firstSteps).pipe(World.stripeWith({ isTest: true }));
      const paying = Array.findFirst(playing, ({ step }) => step === "payment");
      assert.isTrue(Option.exists(paying, ({ isTest }) => isTest));
    }),
  );
});
