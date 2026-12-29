/** What of the rules waits, what holds, and what once did. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Record, Schema, Struct } from "effect";

import { OwnAmount } from "#domain/OwnAmount";
import { SettingsDraft, type SettingsPlan } from "#domain/SettingsVersions";
import { CurrencyCode } from "#domain/Text";
import * as Currencies from "#server/Currencies";
import { Writer } from "#server/database/Database";
import { admins } from "#server/database/schema/index";
import * as Departures from "#server/Departures";
import { inquiry, office, operation } from "#server/Operation";
import * as Reports from "#server/Reports";
import * as Settings from "#server/Settings";
import * as SettingsPlans from "#server/SettingsPlans";
import * as Staff from "#server/Staff";

import { answerOf } from "../support/desk.ts";
import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const save = (rules: Parameters<typeof Settings.save>[0]) => operation(Settings.save(rules));
const draft = (rules: Parameters<typeof Settings.draft>[0]) => operation(Settings.draft(rules));

const plan = (what: SettingsPlan) => operation(SettingsPlans.plan(what));
const soon = DateTime.makeUnsafe("2025-01-20T12:00:00Z");

const drafted = inquiry(Settings.drafted);
/** What each rule that waits waits for, by its name. */
const times = Effect.map(drafted, ({ changes }) =>
  Record.fromEntries(Array.map(changes, ({ publishAt, rule }) => [rule, publishAt])),
);
const waiting = Effect.map(drafted, ({ rules }) => rules);
const versions = Effect.map(inquiry(Settings.versions({})), ({ entries }) => entries);
const version = (number: number) => inquiry(Settings.version(number));

layer(World.layer, { buildPerTest: true })("The versions of the rules", (test) => {
  test.effect("say what each of them changed, who did it and why", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* save({ suspendAfter: 5, companyName: "Aoi" }).pipe(Desk.asAdmin(ada));
      yield* save({ suspendAfter: 9, companyName: "Aoi", note: "More time" }).pipe(Desk.asAdmin(ada));
      // Nothing is another than before.
      assert.strictEqual(yield* save({ suspendAfter: 9, note: "Again" }).pipe(Desk.asAdmin(ada)), 3);

      const [third, second, first, ...others] = yield* versions;
      World.isWith(third, { number: 3, note: "More time", rules: ["suspendAfter"], admin: "Ada" });
      World.isWith(second, { number: 2, note: "" });
      assert.sameMembers([...(second?.rules ?? [])], ["suspendAfter", "companyName"]);
      World.isWith(first, { number: 1, rules: [], admin: null });
      assert.isEmpty(others);

      const { before, until, values } = yield* version(3);
      assert.deepStrictEqual(before, { suspendAfter: 5 });
      assert.isNull(until);
      World.isWith(values, { suspendAfter: 9, companyName: "Aoi" });
      assert.deepStrictEqual((yield* version(2)).until, third?.publishedAt);
      World.isWith((yield* version(2)).values, { suspendAfter: 5, companyName: "Aoi" });
      // What was there before anybody changed it is known as well.
      World.isWith((yield* version(2)).before, { suspendAfter: 3 });
      assert.strictEqual(yield* answerOf(version(4)), "NotFound");
    }),
  );

  test.effect("come again by saving what was in one of them", () =>
    Effect.gen(function* () {
      yield* save({ suspendAfter: 5, companyName: "Aoi" });
      yield* save({ suspendAfter: 9, companyName: "Midori" });
      yield* save(Struct.pick((yield* version(2)).values, ["suspendAfter"]));
      World.isWith((yield* office).settings, { suspendAfter: 5, companyName: "Midori" });
      assert.deepStrictEqual(Array.map(yield* versions, Struct.get("number")), [4, 3, 2, 1]);
    }),
  );

  test.effect("never have rules that do not fit each other", () =>
    Effect.gen(function* () {
      const numbers = { format: "R-{NUMBER}", restarts: "never" as const };
      assert.strictEqual(yield* answerOf(save({ terminateAfter: 1 })), "termination_before_suspension");
      assert.strictEqual(
        yield* answerOf(save({ invoiceNumbers: numbers, creditNoteNumbers: numbers })),
        "numbers_alike",
      );
      assert.strictEqual(yield* answerOf(save({ untaxedCategory: "E" })), "exemption_unexplained");
      assert.lengthOf(yield* versions, 1);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The draft of the rules", (test) => {
  test.effect("changes nothing until it is published, and says who wanted what", () =>
    Effect.gen(function* () {
      const [ada, ben] = [yield* Desk.addAdmin("Ada"), yield* Desk.addAdmin("Ben")];
      yield* draft({ suspendAfter: 9, companyName: "Aoi" }).pipe(Desk.asAdmin(ada));
      yield* World.setDay("2025-01-16");
      // A form sends all of its rules. Ben changed only one.
      yield* draft({ suspendAfter: 9, companyName: "Midori" }).pipe(Desk.asAdmin(ben));

      const { changes, now, rules } = yield* drafted;
      assert.deepStrictEqual(rules, { suspendAfter: 9, companyName: "Midori" });
      World.isWith(now, { suspendAfter: 3, companyName: "wsctl" });
      assert.deepStrictEqual(
        Array.map(changes, ({ admin, rule }) => [rule, admin]),
        [
          ["companyName", "Ben"],
          ["suspendAfter", "Ada"],
        ],
      );
      World.isWith((yield* office).settings, { suspendAfter: 3, companyName: "wsctl" });
      assert.lengthOf(yield* versions, 1);
      // The workbench says how many wait.
      World.isWith(yield* inquiry(Reports.overview), { settingDrafts: 2 });

      yield* save({ suspendAfter: 9 }).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(yield* waiting, { companyName: "Midori" });
      // What waits no more holds in the same answer, so that no form goes back to what was before.
      World.isWith((yield* drafted).now, { suspendAfter: 9, companyName: "wsctl" });
      World.isWith(yield* inquiry(Reports.overview), { settingDrafts: 1 });
    }),
  );

  test.effect("keeps no rule that is already as it is to be", () =>
    Effect.gen(function* () {
      yield* draft({ suspendAfter: 9, terminateAfter: 30, companyName: "Aoi" });
      yield* draft({ suspendAfter: 3 });
      assert.deepStrictEqual(yield* waiting, { terminateAfter: 30, companyName: "Aoi" });
      // Somebody else, or a program, may have it hold meanwhile. What they set to something else still waits.
      yield* save({ terminateAfter: 30, companyName: "Midori" });
      assert.deepStrictEqual(yield* waiting, { companyName: "Aoi" });
      yield* operation(Settings.undo("companyName"));
      assert.deepStrictEqual(yield* waiting, {});
    }),
  );

  test.effect("is there to be read with rules that do not fit others, however it came to that", () =>
    Effect.gen(function* () {
      const read = Effect.map(inquiry(Settings.proposed), Struct.pick(["suspendAfter", "terminateAfter"]));
      const sent = Schema.encodeEffect(Schema.toCodecJson(SettingsDraft));
      // Both fit until one of them is taken out.
      yield* draft({ suspendAfter: 1, terminateAfter: 2 });
      yield* operation(Settings.undo("suspendAfter"));
      assert.deepStrictEqual(yield* read, { suspendAfter: 3, terminateAfter: 2 });
      yield* sent(yield* drafted);
      // It fits until another one holds.
      yield* draft({ terminateAfter: 5 });
      yield* save({ suspendAfter: 9 });
      assert.deepStrictEqual(yield* read, { suspendAfter: 9, terminateAfter: 5 });
      yield* sent(yield* drafted);
      // The other amounts of the draft are said in another currency all the same.
      yield* operation(Currencies.makeStandard(CurrencyCode.make("JPY")));
      assert.deepStrictEqual(yield* waiting, { terminateAfter: 5 });
      assert.strictEqual(yield* answerOf(save({ terminateAfter: 5 })), "termination_before_suspension");
    }),
  );

  test.effect("keeps that a rule is to have no value", () =>
    Effect.gen(function* () {
      yield* draft({ suspendAfter: null });
      assert.deepStrictEqual(yield* waiting, { suspendAfter: null });
      yield* operation(Settings.undo(null));
      assert.deepStrictEqual(yield* waiting, {});
    }),
  );
});

layer(World.layer, { buildPerTest: true })("Rules that hold from a time on", (test) => {
  test.effect("become one version then, by whoever wanted that", () =>
    Effect.gen(function* () {
      const [ada, ben] = [yield* Desk.addAdmin("Ada"), yield* Desk.addAdmin("Ben")];
      yield* draft({ suspendAfter: 9, companyName: "Aoi", firstInvoiceDays: 33 }).pipe(Desk.asAdmin(ben));
      yield* plan({
        rules: ["suspendAfter", "companyName"],
        at: soon,
        note: "New year",
        tellsCustomers: true,
      }).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(yield* times, { suspendAfter: soon, companyName: soon, firstInvoiceDays: null });
      // What has its time waits for nobody.
      World.isWith(yield* inquiry(Reports.overview), { settingDrafts: 1 });

      yield* SettingsPlans.order;
      assert.isEmpty(yield* World.waiting);
      yield* World.setDay("2025-01-21");
      yield* SettingsPlans.order;
      // It is ordered once, however long that takes.
      yield* SettingsPlans.order;
      assert.deepStrictEqual(yield* World.waiting, ["publishRules"]);
      yield* World.work;
      World.isWith((yield* office).settings, { suspendAfter: 9, companyName: "Aoi" });
      assert.deepStrictEqual(yield* waiting, { firstInvoiceDays: 33 });
      const [newest] = yield* versions;
      World.isWith(newest, { number: 2, admin: "Ada", note: "New year" });
      World.isWith(yield* inquiry(Settings.version(2)), { tellsCustomers: true });
    }),
  );

  test.effect("wait without one once somebody changes them again, or takes it back", () =>
    Effect.gen(function* () {
      yield* draft({ suspendAfter: 9, companyName: "Aoi", firstInvoiceDays: 33 });
      yield* plan({ rules: ["suspendAfter", "companyName", "firstInvoiceDays"], at: soon });
      yield* plan({ rules: ["companyName"], at: null });
      // Who saves the same again has changed nothing.
      yield* draft({ suspendAfter: 10, firstInvoiceDays: 33 });
      assert.deepStrictEqual(yield* times, { suspendAfter: null, companyName: null, firstInvoiceDays: soon });

      yield* World.setDay("2025-01-21");
      yield* SettingsPlans.order;
      // The worker comes to it only after this.
      yield* World.setDay("2025-01-22");
      yield* draft({ firstInvoiceDays: 34 });
      yield* World.work;
      assert.deepStrictEqual(yield* waiting, { suspendAfter: 10, companyName: "Aoi", firstInvoiceDays: 34 });
      assert.lengthOf(yield* versions, 1);
      assert.strictEqual(yield* answerOf(plan({ rules: ["terminateAfter"], at: soon })), "NotFound");
    }),
  );

  test.effect("wait without one once whoever planned that is signed out everywhere or leaves", () =>
    Effect.gen(function* () {
      yield* Desk.addAdmin("Ada");
      const [ben, cleo] = [yield* Desk.addAdmin("Ben"), yield* Desk.addAdmin("Cleo")];
      yield* draft({ suspendAfter: 9, companyName: "Aoi", firstInvoiceDays: 33 });
      yield* plan({ rules: ["suspendAfter"], at: soon }).pipe(Desk.asAdmin(ben));
      yield* plan({ rules: ["companyName"], at: soon }).pipe(Desk.asAdmin(cleo));
      yield* plan({ rules: ["firstInvoiceDays"], at: soon });

      yield* operation(Staff.endSessions(ben, null));
      assert.deepStrictEqual(yield* times, { suspendAfter: null, companyName: soon, firstInvoiceDays: soon });
      yield* World.setDay("2025-01-21");
      yield* SettingsPlans.order;
      // It is ordered already when Cleo leaves, and does not happen even so.
      const heirs = { tickets: null, todos: null, projects: null, waiting: null };
      yield* operation(Departures.leave(cleo, { at: null, heirs, removesKeys: true }));
      yield* World.work;
      assert.deepStrictEqual(yield* waiting, { suspendAfter: 9, companyName: "Aoi" });
      assert.isEmpty(yield* World.failures);
    }),
  );

  test.effect("do not hold in the name of somebody who may not change them any more", () =>
    Effect.gen(function* () {
      yield* Desk.addAdmin("Ada");
      const ben = yield* Desk.addClerk("Ben", ["settings.change"]);
      yield* draft({ suspendAfter: 9 });
      yield* plan({ rules: ["suspendAfter"], at: soon }).pipe(Desk.asAdmin(ben));
      const roleId = yield* operation(Staff.addRole({ name: "Readers", permissions: ["settings"], leavesOut: [] }));
      yield* operation(Writer.use((writer) => writer.update(admins).set({ roleId }).where(eq(admins.id, ben))));
      yield* World.setDay("2025-01-21");
      yield* SettingsPlans.order;
      yield* World.work;
      const [failure, ...others] = yield* World.failures;
      assert.isEmpty(others);
      World.isWith(failure, { task: "publishRules", trouble: { _tag: "Rule", rule: "permission_lost", detail: null } });
      assert.deepStrictEqual(yield* times, { suspendAfter: null });
      assert.lengthOf(yield* versions, 1);
    }),
  );

  test.effect("have to fit when they are planned, and are told to staff if they do not any more", () =>
    Effect.gen(function* () {
      yield* draft({ terminateAfter: 1 });
      const terminate = plan({ rules: ["terminateAfter"], at: soon });
      assert.strictEqual(yield* answerOf(terminate), "termination_before_suspension");
      yield* draft({ terminateAfter: 5 });
      yield* terminate;
      yield* save({ suspendAfter: 9 });
      yield* World.setDay("2025-01-21");
      yield* SettingsPlans.order;
      yield* World.work;
      const [failure, ...others] = yield* World.failures;
      assert.isEmpty(others);
      World.isWith(failure, {
        task: "publishRules",
        trouble: { _tag: "Rule", rule: "termination_before_suspension", detail: null },
      });
      assert.deepStrictEqual(yield* times, { terminateAfter: null });
    }),
  );
});

layer(World.layer, { buildPerTest: true })("Amounts in the rules", (test) => {
  test.effect("are in the default currency in every version and in the draft", () =>
    Effect.gen(function* () {
      const [ten, twenty] = [OwnAmount.make(1000), OwnAmount.make(2000)];
      yield* save({ creditMinimum: ten });
      yield* save({ creditMinimum: twenty });
      yield* draft({ creditMinimum: ten, companyName: "Aoi" });
      yield* operation(Currencies.makeStandard(CurrencyCode.make("JPY")));

      const { creditMinimum: now } = (yield* office).settings;
      const { creditMinimum: first } = (yield* version(2)).values;
      assert.notStrictEqual(now, twenty);
      assert.notStrictEqual(first, ten);
      assert.strictEqual((yield* version(3)).values.creditMinimum, now);
      assert.deepStrictEqual((yield* version(3)).before, { creditMinimum: first });
      assert.deepStrictEqual(yield* waiting, { creditMinimum: first, companyName: "Aoi" });
      // Nobody has changed a rule.
      assert.lengthOf(yield* versions, 3);
    }),
  );
});
