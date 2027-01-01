/** What a panel does that no other knows, and what it keeps of an account: both are known by the words of its plugin. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Layer, Redacted, Ref, Schema, Struct } from "effect";

import { NotFound, Refused } from "#domain/Errors";
import type { ServiceId } from "#domain/Ids";
import { OwnAmount } from "#domain/OwnAmount";
import { isRelinked, ServiceEdit } from "#domain/Services";
import type { Settings as Rules } from "#domain/Settings";
import { HostName } from "#domain/Text";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import { Database } from "#server/database/Database";
import * as Machines from "#server/Machines";
import * as Modules from "#server/Modules";
import { inquiry, Office, operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as Servers from "#server/Servers";
import * as Services from "#server/Services";
import * as Settings from "#server/Settings";

import * as World from "../support/world.ts";

const nothing = () => Effect.void;

/** A ship that flies a flag, and rings a bell if its plan has one. */
const ship = (done: Ref.Ref<ReadonlyArray<string>>) => {
  const say = (line: string) => Ref.update(done, Array.append(line));
  return Plugin.make({
    name: "ship",
    texts: {
      en: {
        about: "It sails.",
        panels: {
          ship: {
            label: "Ship",
            about: "The panel of a ship.",
            access: { key: { label: "Token" } },
            settings: { plan: { label: "Plan" } },
            deeds: {
              flag: { label: "Hoist a flag", hint: "The one that is up comes down.", choice: "Flag" },
              bell: { label: "Ring the bell", secret: "What it rang" },
            },
            kept: { berth: { label: "Berth", hint: "Where it lies" } },
          },
        },
      },
      de: { panels: { ship: { deeds: { flag: { label: "Flagge hissen" } } } } },
    },
    provides: {
      panels: {
        ship: Panel.make({
          settings: Schema.Struct({ plan: Setting.Line }),
          access: ["key"],
          port: 443,
          usernameLength: 16,
          options: [],
          deeds: ["flag", "bell"],
          kept: ["berth"],
          driver: Effect.succeed({
            test: nothing,
            open: (_, { plan }) => ({
              create: ({ username }) => Effect.succeed({ username, data: { berth: "7", tide: "high" } }),
              earlier: () => Effect.succeedNone,
              suspend: nothing,
              unsuspend: nothing,
              terminate: nothing,
              change: nothing,
              deeds: {
                flag: {
                  choices: () =>
                    Effect.succeed([
                      { id: "1", name: "Red" },
                      { id: "2", name: "White" },
                    ]),
                  run: ({ data }: Panel.Held, choice: string | null) => say(`flag ${choice} at ${data["berth"]}`),
                },
                bell:
                  plan === "mute" ? undefined : { run: () => Effect.as(say("bell"), Redacted.make("seven strokes")) },
              },
            }),
          }),
        }),
      },
    },
  });
};

class Done extends Context.Service<Done, Ref.Ref<ReadonlyArray<string>>>()("test/server/Deeds/Done") {}

const installed = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(Done, (done) => [ship(done)]),
    ),
  ),
  Layer.provideMerge(Layer.effect(Done, Ref.make<ReadonlyArray<string>>([]))),
);

const allow = (customerActions: Rules["customerActions"]) =>
  operation(Office.use(({ settings }) => Settings.save({ ...settings, customerActions })));

/** A service at the ship whose plan is called so. */
const aboard = Effect.fn(function* (plan: string) {
  yield* operation(
    Servers.add({
      name: "Ship",
      hostname: HostName.make("ship.example.net"),
      ip: "192.0.2.7",
      port: null,
      verified: true,
      username: "",
      nameservers: [],
      maxAccounts: null,
      maxStorage: null,
      disabled: false,
      groupName: "",
      location: "",
      monthlyCost: OwnAmount.make(0),
      publicName: "",
      checks: [],
      statusUrl: null,
      module: "ship",
      secret: Redacted.make("token"),
    }),
  );
  const productId = yield* World.addProduct({
    prices: { monthly: 0 },
    values: { module: "ship", moduleSettings: { plan } },
  });
  const { id: customerId } = yield* World.addCustomer();
  const { id } = yield* World.running(customerId, productId);
  return { customerId, id };
});

const namesOf = ({ deeds }: { readonly deeds: ReadonlyArray<{ readonly name: string }> }) =>
  Array.map(deeds, Struct.get("name"));

layer(installed, { buildPerTest: true })("What only the panel of a service does", (test) => {
  test.effect("is done by staff with one of the things that can be chosen, and stands in the log in its words", () =>
    Effect.gen(function* () {
      const subject = yield* aboard("loud");
      const { deeds } = yield* Provisioning.abilities(subject);
      assert.deepStrictEqual(deeds, [
        {
          name: "flag",
          label: { en: "Hoist a flag", de: "Flagge hissen" },
          hint: { en: "The one that is up comes down." },
          choice: { en: "Flag" },
          secret: null,
        },
        {
          name: "bell",
          label: { en: "Ring the bell" },
          hint: null,
          choice: null,
          secret: { en: "What it rang" },
        },
      ]);
      assert.deepStrictEqual(Array.map(yield* Provisioning.deedChoices(subject, "flag"), Struct.get("id")), ["1", "2"]);
      assert.deepStrictEqual(yield* Machines.doDeed(subject, "flag", { choice: "2" }), { secret: null });
      const { secret } = yield* Machines.doDeed(subject, "bell", { choice: null });
      assert(secret !== null);
      assert.strictEqual(Redacted.value(secret), "seven strokes");
      assert.deepStrictEqual(yield* Effect.flatMap(Done, Ref.get), ["flag 2 at 7", "bell"]);
      const last = yield* Database.use(({ read }) => read.query.activities.findFirst({ orderBy: { id: "desc" } }));
      assert.deepInclude(last?.activity, {
        _tag: "DeedDone",
        deed: { _tag: "Name", name: { en: "Ring the bell" } },
      });
    }),
  );

  test.effect("is not done with anything that was not offered", () =>
    Effect.gen(function* () {
      const subject = yield* aboard("loud");
      assert.deepStrictEqual(yield* Effect.flip(Machines.doDeed(subject, "flag", { choice: "3" })), new NotFound());
      assert.deepStrictEqual(yield* Effect.flip(Machines.doDeed(subject, "flag", { choice: null })), new NotFound());
      assert.deepStrictEqual(yield* Effect.flip(Machines.doDeed(subject, "bell", { choice: "1" })), new NotFound());
      assert.deepStrictEqual(yield* Effect.flatMap(Done, Ref.get), []);
    }),
  );

  test.effect("is there for a customer only if the operator lets customers do it", () =>
    Effect.gen(function* () {
      const subject = yield* aboard("loud");
      const asCustomer = World.asCustomer(subject.customerId);
      assert.deepStrictEqual(namesOf(yield* asCustomer(Provisioning.abilities(subject))), []);
      const offered = new Refused({ rule: "action_not_offered" });
      assert.deepStrictEqual(
        yield* Effect.flip(asCustomer(Machines.doDeed(subject, "bell", { choice: null }))),
        offered,
      );
      assert.deepStrictEqual(yield* Effect.flip(asCustomer(Provisioning.deedChoices(subject, "flag"))), offered);
      yield* allow(["reboot", "ship:bell"]);
      assert.deepStrictEqual(namesOf(yield* asCustomer(Provisioning.abilities(subject))), ["bell"]);
      yield* asCustomer(Machines.doDeed(subject, "bell", { choice: null }));
      assert.deepStrictEqual(yield* Effect.flatMap(Done, Ref.get), ["bell"]);
    }),
  );

  test.effect("is not there where its plan makes no sense of it", () =>
    Effect.gen(function* () {
      const subject = yield* aboard("mute");
      assert.deepStrictEqual(namesOf(yield* Provisioning.abilities(subject)), ["flag"]);
      const refused = yield* Effect.flip(Machines.doDeed(subject, "bell", { choice: null }));
      assert.deepStrictEqual(refused, new Refused({ rule: "action_not_offered" }));
    }),
  );

  test.effect("is named to the staff as soon as there is a server with such a panel", () =>
    Effect.gen(function* () {
      const deeds = Effect.map(inquiry(Modules.named), ({ ship: named }) =>
        named?.kind === "panel" ? named.deeds : null,
      );
      assert.deepStrictEqual(yield* deeds, []);
      yield* aboard("loud");
      assert.deepStrictEqual(namesOf({ deeds: (yield* deeds) ?? [] }), ["flag", "bell"]);
    }),
  );
});

layer(installed, { buildPerTest: true })("What a panel keeps of an account", (test) => {
  const edit = Effect.fn(function* (id: ServiceId, values: Partial<ServiceEdit>) {
    const { first, ...view } = yield* inquiry(Services.staffView(id));
    const now = Struct.pick(view, Struct.keys(Struct.omit(ServiceEdit.fields, ["password", "billing", "firstAmount"])));
    const { customerId } = yield* World.serviceNow(id);
    yield* World.onAccount(customerId, Services.edit(id, { ...now, firstAmount: first.amount, ...values }));
  });

  test.effect("is put right by staff as far as the plugin has given it a name, and the rest stays", () =>
    Effect.gen(function* () {
      const { id } = yield* aboard("loud");
      const { kept, values } = yield* inquiry(Services.staffView(id));
      assert.deepStrictEqual(kept, [{ name: "berth", label: { en: "Berth" }, hint: { en: "Where it lies" } }]);
      assert.deepStrictEqual(values, { berth: "7" });
      yield* edit(id, { values: { berth: "9", tide: "low" } });
      assert.deepStrictEqual((yield* World.serviceNow(id)).moduleData, { berth: "9", tide: "high" });
    }),
  );

  test.effect("says whose account it is, so that it needs what the password needs", () =>
    Effect.gen(function* () {
      const { id } = yield* aboard("loud");
      const before = yield* World.serviceNow(id);
      const { serverId, username } = before;
      assert.isFalse(isRelinked(before, { serverId, username, values: { berth: "7" } }));
      assert.isTrue(isRelinked(before, { serverId, username, values: { berth: "9" } }));
    }),
  );
});
