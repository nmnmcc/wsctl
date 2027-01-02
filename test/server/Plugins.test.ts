/** The plugins of the installation as staff see them, and what those that are gone left. */
import { assert, it, layer } from "@effect/vitest";
import { Array, Cause, DateTime, Effect, Exit, Layer, Option, Redacted, Result, Schema, Struct } from "effect";
import { SqlClient } from "effect/sql";

import { ModuleName, type ModuleSettings } from "#domain/Modules";
import * as Failure from "#plugin/Failure";
import * as Gateway from "#plugin/Gateway";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import * as Connections from "#server/Connections";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Modules from "#server/Modules";
import { inquiry, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import * as Plugins from "#server/Plugins";
import { bundled } from "#server/plugins/Bundled";
import * as Loader from "#server/plugins/Loader";
import * as Stores from "#server/stores/Stores";

import * as S3 from "../support/s3.ts";
import * as World from "../support/world.ts";

const pluginNamed = (name: string) =>
  Effect.map(inquiry(Plugins.list), ({ plugins }) =>
    Option.getOrUndefined(Array.findFirst(plugins, (one) => one.name === name)),
  );

/** What a plugin that is no longer installed left: the settings of its payment provider, and a table of its own. */
const leftByWorldpay = operation(
  Effect.gen(function* () {
    const writer = yield* Writer;
    const sql = yield* SqlClient.SqlClient;
    yield* writer.insert(tables.settings).values({ key: "gateway:worldpay", value: { enabled: true, sealed: "" } });
    yield* sql`CREATE SCHEMA worldpay`;
    yield* sql`CREATE TABLE worldpay.tokens (token text PRIMARY KEY)`;
    yield* sql`CREATE TABLE drizzle.plugin_worldpay (id serial PRIMARY KEY)`;
  }),
);

/** The tables that a plugin has, and whether the record of its migrations is still there. */
const tablesOf = (schema: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const [own, record] = yield* Effect.all([
      sql`SELECT FROM information_schema.tables WHERE table_schema = ${schema}`,
      sql`SELECT FROM information_schema.tables WHERE table_schema = 'drizzle' AND table_name = ${`plugin_${schema}`}`,
    ]);
    return { own: own.length, record: record.length };
  });

it.effect("A plugin that cannot be loaded keeps wsctl from starting, as a part of its own would", () =>
  Effect.gen(function* () {
    const broken: Loader.Candidate = {
      source: "directory",
      origin: "/srv/wsctl/plugins/broken",
      version: "1.0.0",
      directory: "/srv/wsctl/plugins/broken",
      exported: Result.fail("Its import failed: SyntaxError"),
    };
    const exit = yield* Effect.exit(Loader.loadable([...bundled, broken]));
    const told = Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
    assert.include(told, "The plugin /srv/wsctl/plugins/broken cannot be loaded:\n  Its import failed: SyntaxError");
    assert.lengthOf(yield* Loader.loadable(bundled), bundled.length);
  }),
);

/** Pays through a bank that operators run themselves, wherever that is. It repeats what it was told. */
const ownBank = Plugin.make({
  name: "own-bank",
  texts: {
    en: {
      about: "Payments through a bank of your own.",
      gateways: {
        "own-bank": {
          label: "Our bank",
          about: "A bank that you run yourself.",
          pay: "Pay at our bank",
          settings: { address: { label: "Address" }, key: { label: "API key" } },
        },
        "post-bank": {
          label: "Our bank by mail",
          about: "The same bank, which is written to.",
          pay: "Pay at our bank",
          settings: { server: { label: "Mail server" }, password: { label: "Password" } },
        },
        "card-bank": {
          label: "Our bank by card",
          about: "The same bank, which takes cards.",
          pay: "Pay by card",
          settings: { shop: { label: "Shop" }, taxes: { label: "Taxes" } },
        },
      },
    },
  },
  provides: {
    gateways: {
      "own-bank": Gateway.make({
        settings: Schema.Struct({ address: Setting.Address, key: Setting.Secret }),
        means: "online",
        open: ({ address, key }) =>
          Redacted.value(key) === "expired-key"
            ? Failure.refused(`${address.host} knows no expired-key.`)
            : Effect.succeed({ checkout: () => Failure.unsupported("Nobody pays here.") }),
      }),
      "post-bank": Gateway.make({
        settings: Schema.Struct({ server: Setting.Host, password: Setting.Secret }),
        means: "online",
        open: () => Effect.succeed({ checkout: () => Failure.unsupported("Nobody pays here.") }),
      }),
      "card-bank": Gateway.make({
        settings: Schema.Struct({
          shop: Setting.Line.check(Schema.isPattern(/^[A-Z]{2}-\d+$/u, Setting.like("MI-1234567"))),
          taxes: Setting.TaxNames,
        }),
        means: "online",
        open: () => Effect.succeed({ checkout: () => Failure.unsupported("Nobody pays here.") }),
      }),
    },
  },
});

const saveBank = (address: string, key?: string) =>
  Payments.saveGateway({
    name: "own-bank",
    enabled: true,
    settings: { address, ...(key === undefined ? {} : { key: Redacted.make(key) }) },
  });

const savePost = (settings: ModuleSettings) =>
  operation(Payments.saveGateway({ name: "post-bank", enabled: true, settings }));

/** Tests the settings without storing them. */
const tryBank = (address: string, key?: string) =>
  Connections.attempt("gateway", ModuleName.make("own-bank"), {
    address,
    ...(key === undefined ? {} : { key: Redacted.make(key) }),
  });

layer(World.layer.pipe(Layer.provide(Layer.succeed(World.Others, [ownBank]))), { buildPerTest: true })(
  "The settings of a plugin",
  (test) => {
    test.effect("keep the password of a mail server only for that one", () =>
      Effect.gen(function* () {
        yield* savePost({ server: "mail.example", password: Redacted.make("pass word") });
        yield* savePost({ server: "mail.example" });
        World.isWith(yield* Effect.flip(savePost({ server: "thief.example" })), {
          rule: "module_settings_incomplete",
          detail: "Password",
        });
      }),
    );

    test.effect("keep a secret only for the place that it was entered for", () =>
      Effect.gen(function* () {
        yield* saveBank("https://bank.example/", "first-key");
        yield* saveBank("https://bank.example/");
        const elsewhere = saveBank("https://thief.example/");
        World.isWith(yield* Effect.flip(elsewhere), { rule: "module_settings_incomplete", detail: "API key" });
        yield* saveBank("https://bank.example/new", "second-key");
        World.isWith(yield* Effect.flip(saveBank("http://bank.example/new", "second-key")), {
          rule: "address_not_encrypted",
          detail: "Address",
        });
        // It is there, and only wrong.
        World.isWith(yield* Effect.flip(saveBank("bank.example", "second-key")), {
          rule: "module_settings_unfit",
          detail: "Address",
        });
        World.isWith(yield* Effect.flip(saveBank("", "second-key")), {
          rule: "module_settings_incomplete",
          detail: "Address",
        });
      }),
    );

    test.effect("are refused under a name that the plugin does not know, which then says which ones it knows", () =>
      Effect.gen(function* () {
        const wrong = { rule: "field_unknown", detail: "adress", part: "settings.adress", known: ["address", "key"] };
        const given = { name: "own-bank", enabled: false, settings: { adress: "https://bank.example/" } } as const;
        World.isWith(yield* Effect.flip(Payments.saveGateway(given)), wrong);
        const trial = Connections.attempt("gateway", given.name, given.settings);
        World.isWith(yield* Effect.flip(trial), wrong);
      }),
    );

    test.effect("lend a stored secret to a test only for the place that it was entered for", () =>
      Effect.gen(function* () {
        yield* saveBank("https://bank.example/", "first-key");
        // The bank has nothing to be asked, but it was reached with the stored key.
        World.isWith((yield* tryBank("https://bank.example/")).trial, { _tag: "Untried" });
        World.isWith(yield* Effect.flip(tryBank("https://thief.example/")), {
          rule: "module_settings_incomplete",
          detail: "API key",
        });
      }),
    );

    test.effect("are told apart by what is wrong with each", () =>
      Effect.gen(function* () {
        const settings = { shop: "1234567", taxes: "20 VAT on Income\nabc" };
        const save = operation(Payments.saveGateway({ name: "card-bank", enabled: true, settings }));
        World.isWith(yield* Effect.flip(save), {
          rule: "module_settings_unfit",
          detail: "Shop and Taxes",
          problems: {
            "settings.shop": { _tag: "NotLike", like: "MI-1234567" },
            "settings.taxes": { _tag: "WrongLine", line: 2, text: "abc", shape: "tax_names" },
          },
        });
      }),
    );

    test.effect("are in nothing that it says of a failure", () =>
      Effect.gen(function* () {
        const refusal = yield* Effect.flip(saveBank("https://bank.example/", "expired-key"));
        World.isWith(refusal, { _tag: "ModuleError", detail: "bank.example knows no ••••••••." });
        World.isWith((yield* tryBank("https://bank.example/", "expired-key")).trial, {
          _tag: "Fails",
          detail: "bank.example knows no ••••••••.",
        });
      }),
    );
  },
);

layer(World.layer, { buildPerTest: true })("Plugins", (test) => {
  test.effect("are listed in their order with what each brings, and are on until staff switch one off", () =>
    Effect.gen(function* () {
      const { plugins, remains } = yield* inquiry(Plugins.list);
      assert.deepStrictEqual(Array.map(plugins, Struct.get("origin")), Array.map(bundled, Struct.get("origin")));
      assert.deepStrictEqual(remains, []);
      const stripe = yield* pluginNamed("stripe");
      World.isWith(stripe, { source: "bundled", origin: "@nmnmcc/wsctl-stripe", enabled: true });
      assert.deepStrictEqual(
        Array.map(stripe?.modules ?? [], ({ failedAt, kind, label, name }) => ({
          name,
          kind,
          label: label.en,
          failedAt,
        })),
        [
          { name: "stripe", kind: "gateway", label: "Stripe", failedAt: null },
          { name: "stripe-tax", kind: "taxService", label: "Stripe Tax", failedAt: null },
        ],
      );

      // Of what failed, only the last 30 days are counted.
      const call = { module: "stripe", action: "refund", request: "", response: "", matters: [], failed: true };
      const now = yield* DateTime.now;
      const [lately, before] = [DateTime.subtract(now, { days: 2 }), DateTime.subtract(now, { days: 40 })];
      yield* operation(
        Writer.use((writer) =>
          writer.insert(tables.moduleLogs).values([
            { ...call, createdAt: before },
            { ...call, createdAt: lately },
            { ...call, createdAt: lately, failed: false },
          ]),
        ),
      );
      World.isWith((yield* pluginNamed("stripe"))?.modules[0], { failedAt: lately, failures: 1 });

      yield* Plugins.switchTo("vies", false);
      World.isWith(yield* pluginNamed("vies"), { enabled: false });
      World.isWith(yield* Effect.flip(Plugins.switchTo("worldpay", false)), { _tag: "NotFound" });
    }),
  );

  test.effect("say of what they bring whether the operator uses it", () =>
    Effect.gen(function* () {
      const used = Effect.map(inquiry(Plugins.list), ({ plugins }) =>
        Array.flatMap(plugins, ({ modules }) =>
          Array.filterMap(modules, ({ isInUse, kind, name }) =>
            isInUse === true ? Result.succeed(`${kind}:${name}`) : Result.failVoid,
          ),
        ),
      );
      const before = yield* used;
      assert.notInclude(before, "taxService:taxjar");
      assert.notInclude(before, "fileStore:s3");

      const taxjar = { name: "taxjar", settings: { token: "one", taxCode: "", sandbox: false } };
      yield* Modules.save("taxService", { ...taxjar, enabled: true });
      yield* Stores.add({
        name: "Files",
        service: "s3",
        settings: { ...S3.keys, endpoint: "https://s3.eu-west-1.example", region: "eu-west-1", bucket: "files" },
      });
      assert.sameMembers(yield* used, [...before, "taxService:taxjar", "fileStore:s3"]);

      // An account that is switched off is set up, and yet nobody uses it.
      yield* Modules.save("taxService", { ...taxjar, enabled: false });
      assert.sameMembers(yield* used, [...before, "fileStore:s3"]);

      // A language is there as soon as its plugin is.
      const spanish = yield* pluginNamed("spanish");
      assert.deepStrictEqual(Array.map(spanish?.modules ?? [], Struct.get("isInUse")), [null]);
    }),
  );

  test.effect("show what one that is gone left, until staff forget it", () =>
    Effect.gen(function* () {
      yield* leftByWorldpay;
      const remains = Effect.map(inquiry(Plugins.list), Struct.get("remains"));
      assert.sameDeepMembers(yield* remains, [
        { kind: "gateway", name: "worldpay" },
        { kind: "plugin", name: "worldpay" },
      ]);
      yield* Plugins.forget({ kind: "gateway", name: "worldpay" });
      assert.deepStrictEqual(yield* remains, [{ kind: "plugin", name: "worldpay" }]);
      assert.deepStrictEqual(yield* tablesOf("worldpay"), { own: 1, record: 1 });
      yield* Plugins.forget({ kind: "plugin", name: "worldpay" });
      assert.deepStrictEqual(yield* remains, []);
      assert.deepStrictEqual(yield* tablesOf("worldpay"), { own: 0, record: 0 });
      // Stripe is still there, and so has left nothing behind.
      World.isWith(yield* Effect.flip(Plugins.forget({ kind: "gateway", name: "stripe" })), { _tag: "NotFound" });
    }),
  );
});
