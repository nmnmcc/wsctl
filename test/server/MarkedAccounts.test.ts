/** Machines at a panel where each has the mark of its service, and those that somebody else has made there. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Layer, Option, Predicate, Record, Ref, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { Compared, PlanTakeover, Takeover } from "#domain/Comparison";
import { type CustomerId, ServiceId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import type { AccountEntry } from "#domain/Unentered";
import * as Failure from "#plugin/Failure";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Comparison from "#server/Comparison";
import { operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as Services from "#server/Services";

import * as World from "../support/world.ts";

interface Machine {
  readonly host: string;
  readonly mark: ServiceId | null;
  readonly isRunning: boolean;
}

/** The machines of the yard, by their numbers. */
class Yard extends Context.Service<Yard, Ref.Ref<Readonly<Record<string, Machine>>>>()(
  "test/server/MarkedAccounts/Yard",
) {}

/** A hypervisor that touches no machine without the mark of its service. */
const yard = (machines: typeof Yard.Service) => {
  const set = (number: string, machine: Machine) => Ref.update(machines, (all) => ({ ...all, [number]: machine }));
  const marked = Effect.fnUntraced(function* ({ data: { number = "" }, id }: Panel.Held) {
    const machine = (yield* Ref.get(machines))[number];
    if (machine?.mark !== id) return yield* Failure.refused(`The machine ${number} is not that of the service.`);
    return { number, machine };
  });
  const turn = (isRunning: boolean) => (account: Panel.Held) =>
    Effect.flatMap(marked(account), ({ machine, number }) => set(number, { ...machine, isRunning }));
  return Plugin.make({
    name: "yard",
    texts: {
      en: {
        about: "It has machines.",
        panels: {
          yard: {
            label: "Yard",
            about: "The panel of the yard.",
            access: { key: { label: "Token" } },
            settings: {},
          },
        },
      },
    },
    provides: {
      panels: {
        yard: Panel.make({
          settings: Schema.Struct({}),
          access: ["key"],
          port: 443,
          usernameLength: 16,
          options: [],
          actions: ["start"],
          driver: Effect.succeed({
            test: () => Effect.void,
            accounts: () =>
              Effect.map(Ref.get(machines), (all) =>
                Array.map(Record.toEntries(all), ([number, { host, isRunning, mark }]) => ({
                  id: number,
                  username: "",
                  domain: Panel.hostIn(host),
                  called: host,
                  name: "",
                  company: "",
                  email: null,
                  plan: "small",
                  ip: "",
                  suspended: isRunning ? false : null,
                  since: null,
                  reseller: null,
                  data: { number },
                  mark,
                })),
              ),
            open: () => ({
              adopt: ({ data: { number = "" }, id }: Panel.Held) =>
                Ref.update(machines, (all) => {
                  const machine = all[number];
                  return machine === undefined ? all : { ...all, [number]: { ...machine, mark: id } };
                }),
              create: ({ domain, id, username }: Panel.Account) =>
                Effect.as(set("1", { host: domain ?? "", mark: id, isRunning: true }), {
                  username,
                  data: { number: "1" },
                }),
              earlier: () => Effect.succeedNone,
              suspend: turn(false),
              unsuspend: turn(true),
              terminate: () => Effect.void,
              change: turn(true),
              act: { start: turn(true) },
            }),
          }),
        }),
      },
    },
  });
};

const installed = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(Yard, (machines) => [yard(machines)]),
    ),
  ),
  Layer.provideMerge(Layer.effect(Yard, Ref.make({}))),
);

/** Puts a machine into the yard that wsctl did not make. */
const put = (number: string, machine: Partial<Machine>) =>
  Effect.flatMap(Yard, (machines) =>
    Ref.update(machines, (all) => ({
      ...all,
      [number]: { host: `m${number}.example.com`, mark: null, isRunning: true, ...machine },
    })),
  );

const machine = (number: string) => Effect.map(Effect.flatMap(Yard, Ref.get), (all) => all[number]);

/** The server with one machine of wsctl, numbered 1. */
const begun = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  const subject = yield* World.machineAt({ name: "yard", settings: {} }, "yard.example.net");
  const { productId, serverId } = yield* World.serviceNow(subject.id);
  return {
    subject,
    productId: yield* Effect.fromNullishOr(productId),
    serverId: yield* Effect.fromNullishOr(serverId),
  };
});

const compare = (id: Parameters<typeof Comparison.view>[0]) =>
  Effect.filterOrFail(Comparison.view(id), (found): found is Compared => found._tag === "Compared");

const summary = ({ agreeing, different, lost, stray }: Compared) => ({
  stray: Array.map(stray, ({ account }) => account.id),
  lost: lost.length,
  different: Array.map(different, ({ differences, service }) => [
    service.id,
    Array.map(differences, ({ _tag }) => _tag),
  ]),
  agreeing: Array.map(agreeing, ({ service }) => service.id),
});

const takeover = (customerId: CustomerId | null, plan: Partial<PlanTakeover>): Takeover => ({
  customerId,
  plans: [{ plan: "small", accounts: [], productId: null, cycle: "monthly", price: Amount.Price.make(900), ...plan }],
  groupId: null,
  due: { _tag: "Anniversary" },
  invites: false,
});

/** Has a service forget everything that its panel has told of its machine, as one that was entered by its host name. */
const forget = (id: ServiceId, host: string) =>
  operation(
    Services.withOwnerOf(id)(Services.update(id, { moduleData: {}, username: "", domain: HostName.make(host) })),
  );

const ruleOf = (failure: unknown) =>
  Predicate.isTagged(failure, "Refused") && "rule" in failure ? failure.rule : null;

layer(installed, { buildPerTest: true })("A machine that somebody else has made", (test) => {
  test.effect("becomes a service of whom staff choose, and gets its mark before anything is done to it", () =>
    Effect.gen(function* () {
      const { productId, serverId, subject } = yield* begun;
      yield* put("7", {});
      const found = yield* compare(serverId);
      assert.deepStrictEqual(summary(found), { stray: ["7"], lost: 0, different: [], agreeing: [subject.id] });
      // Nobody reads the mail of a machine, and no product can be made of what one is.
      assert.isNull(found.stray[0]?.address);
      assert.isFalse(found.makesProducts);

      const { customerId } = subject;
      const nobody = yield* Comparison.takeOver(serverId, takeover(null, { accounts: ["7"], productId }));
      assert.deepStrictEqual(Array.map(nobody.left, Struct.get("rule")), ["address_unknown"]);
      const unmade = yield* Comparison.takeOver(serverId, takeover(customerId, { accounts: ["7"] }));
      assert.deepStrictEqual(Array.map(unmade.left, Struct.get("rule")), ["reference_missing"]);

      const { taken } = yield* Comparison.takeOver(serverId, takeover(customerId, { accounts: ["7"], productId }));
      assert.strictEqual(taken, 1);
      assert.isNull((yield* machine("7"))?.mark);
      // Staff are faster than the job that marks it.
      const { agreeing, different } = yield* compare(serverId);
      assert.deepStrictEqual(different[0]?.differences, [{ _tag: "Link", there: "7" }]);
      assert.lengthOf(agreeing, 1);
      const { id } = yield* Effect.fromNullishOr(different[0]?.service);
      yield* Provisioning.suspend({ customerId, id }, { _tag: "Staff", note: "" });
      assert.deepStrictEqual(yield* machine("7"), { host: "m7.example.com", mark: id, isRunning: false });
      assert.isFalse((yield* World.serviceNow(id)).awaitsMark);
      assert.lengthOf((yield* compare(serverId)).agreeing, 2);
    }),
  );

  test.effect("is found by its host name, and is linked to its service where staff want that", () =>
    Effect.gen(function* () {
      const { serverId, subject } = yield* begun;
      const { customerId, id } = subject;
      yield* put("1", { mark: null, host: "other.example.com" });
      yield* put("7", {});
      yield* forget(id, "m7.example.com");
      assert.deepStrictEqual(summary(yield* compare(serverId)), {
        stray: ["1"],
        lost: 0,
        different: [[id, ["Link"]]],
        agreeing: [],
      });
      yield* Comparison.settle(serverId, { settlements: [{ _tag: "Here", serviceId: id, kind: "Link" }] });
      yield* World.work;
      assert.strictEqual((yield* machine("7"))?.mark, id);
      assert.deepStrictEqual((yield* World.serviceNow(id)).moduleData, { number: "7" });
      assert.deepStrictEqual(summary(yield* compare(serverId)).agreeing, [id]);

      // What was restored under another number has its mark still.
      yield* put("7", { host: "gone.example.com" });
      yield* put("8", { mark: id, host: "copy.example.com" });
      assert.deepStrictEqual(summary(yield* compare(serverId)).different, [[id, ["Link", "Domain"]]]);
      yield* Comparison.settle(serverId, { settlements: [{ _tag: "Here", serviceId: id, kind: "Link" }] });
      assert.deepStrictEqual((yield* World.serviceNow(id)).moduleData, { number: "8" });
      yield* Provisioning.suspend({ customerId, id }, { _tag: "Staff", note: "" });
      assert.isFalse((yield* machine("8"))?.isRunning);
    }),
  );

  test.effect("is left alone if it has the mark of a service that is not here, and is free once that has ended", () =>
    Effect.gen(function* () {
      const { productId, serverId, subject } = yield* begun;
      const { customerId, id } = subject;
      yield* put("1", { mark: ServiceId.make("0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708") });
      assert.deepStrictEqual(summary(yield* compare(serverId)), { stray: ["1"], lost: 1, different: [], agreeing: [] });
      const chosen = takeover(customerId, { accounts: ["1"], productId });
      const { left } = yield* Comparison.takeOver(serverId, chosen);
      assert.deepStrictEqual(Array.map(left, Struct.get("rule")), ["account_marked"]);
      const entry: AccountEntry = {
        _tag: "Account",
        serverId,
        account: "1",
        customerId,
        productId,
        cycle: "monthly",
        nextDue: null,
        price: null,
      };
      const [refused] = yield* Comparison.enterChosen(serverId, [entry], { isAligned: true, isMailed: false });
      assert.strictEqual(ruleOf(Option.getOrNull(refused ?? Option.none())), "account_marked");

      yield* Comparison.settle(serverId, { settlements: [{ _tag: "End", serviceId: id }] });
      yield* put("1", { mark: id, isRunning: false });
      const [taken] = yield* Comparison.enterChosen(serverId, [entry], { isAligned: true, isMailed: false });
      assert.deepStrictEqual(taken, Option.none());
      yield* World.work;
      // It was given what its product says, and for that its mark first.
      const now = yield* machine("1");
      assert.isTrue(now?.isRunning);
      assert.deepStrictEqual(summary(yield* compare(serverId)).agreeing, Array.fromNullishOr(now?.mark));
      assert.notStrictEqual(now?.mark, id);
    }),
  );

  test.effect("says nothing of whether it is suspended while it is off", () =>
    Effect.gen(function* () {
      const { serverId, subject } = yield* begun;
      const made = yield* machine("1");
      yield* put("1", { ...made, isRunning: false });
      assert.deepStrictEqual(summary(yield* compare(serverId)).agreeing, [subject.id]);
      yield* Provisioning.suspend(subject, { _tag: "Staff", note: "" });
      yield* put("1", { ...made, isRunning: true });
      assert.deepStrictEqual(summary(yield* compare(serverId)).different, [[subject.id, ["Status"]]]);
    }),
  );
});
