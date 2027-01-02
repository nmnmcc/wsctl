/** What a panel answers of an account that it has made, where it knows better than what it was told. */
import { assert, layer } from "@effect/vitest";
import { Effect, Layer, Redacted, Schema } from "effect";

import { OwnAmount } from "#domain/OwnAmount";
import { HostName } from "#domain/Text";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import { operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as Servers from "#server/Servers";

import * as World from "../support/world.ts";

const nothing = () => Effect.void;

/** A panel that gives each account a name and a password of its own. */
const lodge = Panel.make({
  settings: Schema.Struct({ plan: Setting.Line }),
  access: ["key"],
  port: 443,
  usernameLength: 16,
  options: [],
  driver: Effect.succeed({
    test: nothing,
    open: () => ({
      create: () =>
        Effect.succeed({
          username: "guest-7",
          password: Redacted.make("chosen-there"),
          ip: "203.0.113.9",
          data: { room: "7" },
        }),
      earlier: () => Effect.succeedNone,
      suspend: nothing,
      unsuspend: nothing,
      terminate: nothing,
      change: nothing,
    }),
  }),
});

const plugin = Plugin.make({
  name: "lodge",
  texts: {
    en: {
      about: "It says who is who.",
      panels: {
        lodge: {
          label: "Lodge",
          about: "The panel of the lodge.",
          access: { key: { label: "Token" } },
          settings: { plan: { label: "Plan" } },
        },
      },
    },
  },
  provides: { panels: { lodge } },
});

const installed = World.layer.pipe(Layer.provide(Layer.succeed(World.Others, [plugin])));

layer(installed)("An account that its panel names itself", (test) => {
  test.effect("has the name, the password and the address that the panel gave it", () =>
    Effect.gen(function* () {
      yield* operation(
        Servers.add({
          name: "Lodge",
          hostname: HostName.make("lodge.example.net"),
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
          module: "lodge",
          secret: Redacted.make("token"),
        }),
      );
      const productId = yield* World.addProduct({
        prices: { monthly: 0 },
        values: { module: "lodge", moduleSettings: { plan: "room" } },
      });
      const { id: customerId } = yield* World.addCustomer();
      const { id, ip, moduleData, username } = yield* World.running(customerId, productId);
      assert.deepStrictEqual(
        { ip, moduleData, username },
        { ip: "203.0.113.9", moduleData: { room: "7" }, username: "guest-7" },
      );
      const password = yield* World.onAccount(customerId, Provisioning.password(id));
      assert.strictEqual(Redacted.value(password), "chosen-there");
    }),
  );
});
