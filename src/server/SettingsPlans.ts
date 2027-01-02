/** Rules of the draft that hold by themselves from a time on, which the usual ones can. */
import { and, eq, inArray, lte } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import type { SettingsPlanId } from "#domain/Ids";
import type { SettingsPlan } from "#domain/SettingsVersions";

import { actingAdmin, Actor, inPerson, system } from "./Actor.ts";
import * as Colleagues from "./Colleagues.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Jobs from "./Jobs.ts";
import { first, inquiry, known, Office, operation, requireAll } from "./Operation.ts";
import * as Publishing from "./Publishing.ts";
import * as Settings from "./Settings.ts";

const { settingDrafts, settingPlans } = tables;

/** Has rules that wait be published by themselves at a time, or without a time only by somebody. */
export const plan = Effect.fn("SettingsPlans.plan")(function* ({
  at,
  note = "",
  rules,
  tellsCustomers = false,
}: SettingsPlan) {
  const writer = yield* Writer;
  const now = yield* Settings.locked;
  const { rules: waiting } = yield* Settings.drafted;
  // Nobody is there to correct them once their time has come.
  if (at !== null) yield* Settings.verified({ ...now, ...Struct.pick(waiting, rules) });
  const planned =
    at === null
      ? null
      : yield* known(
          first(
            writer
              .insert(settingPlans)
              .values({ publishAt: at, note, tellsCustomers, adminId: yield* actingAdmin })
              .returning({ id: settingPlans.id }),
          ),
        );
  const found = yield* writer
    .update(settingDrafts)
    .set({ planId: planned?.id ?? null })
    .where(inArray(settingDrafts.rule, [...rules]))
    .returning({ rule: settingDrafts.rule });
  yield* requireAll(rules, Array.map(found, Struct.get("rule")));
});

/** Orders that what is planned holds once its time has come. */
export const order = operation(
  Effect.gen(function* () {
    const writer = yield* Writer;
    const { now } = yield* Office;
    const due = yield* writer
      .update(settingPlans)
      .set({ isOrdered: true })
      .where(and(eq(settingPlans.isOrdered, false), lte(settingPlans.publishAt, now)))
      .returning({ id: settingPlans.id });
    yield* Effect.forEach(due, ({ id }) => Jobs.publishRules(id), { discard: true });
  }),
).pipe(Effect.provideService(Actor, system), Effect.withSpan("SettingsPlans.order"));

/** The rules of a plan that still wait for it. What somebody has changed since has left it. */
const rulesOf = Effect.fnUntraced(function* (planId: SettingsPlanId) {
  const { read } = yield* Database;
  const rows = yield* read.query.settingDrafts.findMany({
    where: { planId },
    columns: { rule: true },
    orderBy: { rule: "asc" },
  });
  return Array.map(rows, Struct.get("rule"));
});

/** What the rules of a plan are called. */
export const nameOf = (id: SettingsPlanId) => Effect.flatMap(rulesOf(id), Settings.namesOf);

/** Publishes the rules of a plan, for whoever wanted that. */
export const publish = Effect.fn("SettingsPlans.publish")(function* (id: SettingsPlanId) {
  const planned = yield* inquiry(
    Database.use(({ read }) =>
      read.query.settingPlans.findFirst({
        where: { id },
        columns: { adminId: true, note: true, tellsCustomers: true },
      }),
    ),
  );
  // Somebody else was faster.
  if (planned === undefined) return;
  const { adminId, ...saying } = planned;
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* Settings.locked;
      if (adminId !== null) yield* Colleagues.requireStill(adminId, "settings.change");
      const { rules } = yield* Settings.drafted;
      const due = yield* rulesOf(id);
      if (Array.isReadonlyArrayNonEmpty(due)) {
        yield* Publishing.publish({ ...Struct.pick(rules, due), ...saying });
      }
      yield* writer.delete(settingPlans).where(eq(settingPlans.id, id));
    }),
  ).pipe(Effect.provideService(Actor, adminId === null ? system : inPerson(adminId)));
});
