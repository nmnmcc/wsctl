/** What a plugin brings does what that does which comes with wsctl, and records name nothing that is not there. */
import { assert, layer } from "@effect/vitest";
import {
  Array,
  Cause,
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Redacted,
  Ref,
  Result,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { SqlClient } from "effect/sql";

import { CalendarDate } from "#domain/CalendarDate";
import { FieldKey } from "#domain/CustomFields";
import type { Variant } from "#domain/Electronic";
import { ModuleName } from "#domain/Modules";
import { OwnAmount } from "#domain/OwnAmount";
import { HostName } from "#domain/Text";
import * as AccessPoint from "#plugin/AccessPoint";
import * as Connector from "#plugin/Connector";
import * as Failure from "#plugin/Failure";
import * as FileStore from "#plugin/FileStore";
import * as Gateway from "#plugin/Gateway";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Registrar from "#plugin/Registrar";
import * as Setting from "#plugin/Setting";
import * as Connections from "#server/Connections";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Modules from "#server/Modules";
import { inquiry, known, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import * as Plugins from "#server/Plugins";
import { bundled } from "#server/plugins/Bundled";
import * as Enrolment from "#server/plugins/Enrolment";
import type { Candidate } from "#server/plugins/Loader";
import * as Provisioning from "#server/Provisioning";
import * as Servers from "#server/Servers";
import * as Store from "#server/Store";
import * as Stores from "#server/stores/Stores";

import * as World from "../support/world.ts";

/** What the panel, the registrar and the place for files were told, one after the other. */
class Told extends Context.Service<Told, Ref.Ref<ReadonlyArray<string>>>()("wsctl/test/Told") {}

const member = {
  key: FieldKey.make("member"),
  name: { en: "Membership number" },
  description: { en: "" },
  shape: { _tag: "Line", most: 20, pattern: "[0-9]+" },
  required: "always",
  isChangeable: true,
} as const satisfies Registrar.RegistryField;

const shelfOf = (say: (line: string) => Effect.Effect<void>, folder: string): FileStore.Place => ({
  title: "Acme",
  look: Effect.void,
  write: (name, content) =>
    Effect.tap(
      Effect.map(Stream.mkUint8Array(content), ({ length }) => length),
      () => say(`keep ${folder}${name}`),
    ),
  read: () => Stream.make(new TextEncoder().encode("wsctl tries whether it can keep files here.")),
  remove: (name) => say(`remove ${folder}${name}`),
  list: Stream.empty,
});

const acme = (told: Ref.Ref<ReadonlyArray<string>>) => {
  const say = (line: string) => Ref.update(told, Array.append(line));
  return Plugin.make({
    name: "acme",
    texts: {
      en: {
        about: "Everything at Acme.",
        panels: {
          "acme-panel": {
            label: "Acme Panel",
            about: "The panel of Acme.",
            access: { key: { label: "Token" } },
            settings: { plan: { label: "Plan" } },
          },
        },
        registrars: {
          "acme-names": { label: "Acme Names", about: "The registrar Acme.", settings: { apiKey: { label: "Key" } } },
        },
        gateways: { "acme-pay": { label: "Acme Pay", about: "Money for Acme.", pay: "Pay at Acme", settings: {} } },
        accessPoints: { "acme-post": { label: "Acme Post", about: "The post of Acme.", settings: {} } },
        fileStores: { "acme-shelf": { label: "Acme Shelf", about: "Files at Acme.", settings: {} } },
      },
    },
    provides: {
      panels: {
        "acme-panel": Panel.make({
          settings: Schema.Struct({ plan: Setting.Line }),
          access: ["key"],
          port: 8443,
          usernameLength: 16,
          plan: "plan",
          options: ["plan"],
          driver: Effect.succeed({
            test: (server) => say(`test ${server.hostname}`),
            open: (_, { plan }) => ({
              create: ({ domain, username }) =>
                Effect.as(say(`create ${domain} at ${plan}`), { username, data: { number: "7" } }),
              earlier: () => Effect.succeedNone,
              suspend: ({ data }) => say(`suspend ${data["number"]}`),
              unsuspend: ({ data }) => say(`unsuspend ${data["number"]}`),
              terminate: ({ data }) => say(`terminate ${data["number"]}`),
              change: () => Effect.void,
              setPassword: () => Effect.void,
              paidUntil: ({ data }, day) =>
                say(`${data["number"]} is paid ${day === null ? "for good" : `until ${day}`}`),
              usage: () => Failure.unsupported("Nobody counts here."),
            }),
          }),
        }),
      },
      registrars: {
        "acme-names": Registrar.make({
          settings: Schema.Struct({ apiKey: Setting.Secret }),
          abilities: [],
          fields: { ".coop": [member] },
          open: () =>
            Effect.succeed({
              isTest: true,
              check: (names) =>
                Effect.succeed(Array.map(names, (name) => ({ name, isAvailable: true, premium: null }))),
              find: (name) =>
                Effect.flatMap(Ref.get(told), (lines) =>
                  Array.some(lines, String.startsWith(`register ${name} `))
                    ? Effect.succeed({
                        status: "active" as const,
                        expiresOn: CalendarDate.make("2026-01-15"),
                        nameservers: [],
                        isLocked: true,
                      })
                    : Failure.refused("Acme has no such domain."),
                ),
              register: ({ fields, name }) =>
                Effect.as(say(`register ${name} for member ${fields[member.key]}`), "active" as const),
              transfer: ({ name }) => say(`transfer ${name}`),
              renew: ({ name }) => say(`renew ${name}`),
              setNameservers: (name) => say(`name servers of ${name}`),
              setLock: (name) => say(`lock of ${name}`),
            }),
        }),
      },
      gateways: {
        "acme-pay": Gateway.make({
          settings: Schema.Struct({}),
          means: "online",
          open: () => Failure.unsupported("Nobody pays here."),
        }),
      },
      accessPoints: {
        "acme-post": AccessPoint.make({
          settings: Schema.Struct({}),
          variants: ["jp"],
          open: () =>
            Effect.succeed({
              trial: Effect.void,
              upload: () => Failure.unsupported("Nobody writes here."),
              send: () => Failure.unsupported("Nobody writes here."),
              progress: () => Failure.unsupported("Nobody writes here."),
              inbox: null,
            }),
        }),
      },
      fileStores: {
        "acme-shelf": FileStore.make({
          settings: Schema.Struct({}),
          where: [],
          open: () => Effect.succeed({ ...shelfOf(say, ""), folder: (name) => shelfOf(say, `${name}/`) }),
        }),
      },
    },
  });
};

/** Counts points for what customers pay, here and at another system. */
const club = Plugin.make({
  name: "club",
  texts: {
    en: {
      about: "Points for payments.",
      connectors: { "club-points": { label: "Club points", about: "Counts points.", settings: {} } },
    },
  },
  provides: {
    connectors: {
      "club-points": Connector.make({
        settings: Schema.Struct({}),
        open: () => Effect.succeed({ trial: Effect.void }),
        listens: { InvoicePaid: () => Effect.void },
      }),
    },
  },
  listens: { InvoicePaid: () => Effect.void },
});

const installed = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(Told, (told) => [acme(told)]),
    ),
  ),
  Layer.provideMerge(Layer.effect(Told, Ref.make<ReadonlyArray<string>>([]))),
);

const told = Told.use(Ref.get);

const addServer = operation(
  Servers.add({
    name: "Acme",
    hostname: HostName.make("acme.example.net"),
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
    module: "acme-panel",
    secret: Redacted.make("token"),
  }),
);

/** A service at the panel of the plugin. */
const hosted = Effect.gen(function* () {
  yield* addServer;
  const { id } = yield* World.addCustomer();
  const product = yield* World.addProduct({
    prices: { monthly: 1000 },
    values: { module: "acme-panel", moduleSettings: { plan: "basic" } },
  });
  return yield* World.running(id, product);
});

const cooperative = HostName.make("example.coop");
const cartOf = (answers: Readonly<Record<string, Redacted.Redacted>>) => ({
  products: [],
  domains: [World.cartDomain(cooperative, { answers })],
  renewals: [],
  renewedServices: [],
  renewedNames: [],
  promotion: null,
});

const useRegistrar = Effect.gen(function* () {
  yield* Modules.save("registrar", { name: "acme-names", enabled: true, settings: { apiKey: Redacted.make("key") } });
  yield* operation(World.addExtension(".coop", { registrar: "acme-names" }));
});

/** A domain at the registrar of the plugin. */
const registered = Effect.gen(function* () {
  yield* useRegistrar;
  const { id } = yield* World.addCustomer();
  const { invoice } = yield* World.order(id, cartOf({ member: Redacted.make("4711") }));
  yield* World.pay(invoice, "domain");
  yield* World.work;
  return yield* World.onlyDomain;
});

/** Migrates as if the plugin was removed. Says why not, if it is refused. */
const shelf = { name: "Shelf", service: ModuleName.make("acme-shelf"), settings: {} };

const without = (...forgotten: ReadonlyArray<string>) =>
  SqlClient.SqlClient.use((sql) => Effect.exit(sql.withTransaction(Enrolment.run(bundled, forgotten)))).pipe(
    Effect.map((exit) => (Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "")),
  );

layer(installed, { buildPerTest: true })("A plugin", (test) => {
  test.effect("brings a panel, on which services are set up", () =>
    Effect.gen(function* () {
      const service = yield* hosted;
      assert.deepStrictEqual(service.moduleData, { number: "7" });
      yield* Provisioning.terminate(service, "asked");
      assert.deepStrictEqual(yield* told, ["create example.com at basic", "7 is paid until 2025-02-15", "terminate 7"]);
      const panels = yield* inquiry(Modules.panelList);
      const panel = Array.findFirst(panels, ({ name }) => name === "acme-panel");
      World.isWith(Option.getOrUndefined(panel), { plugin: "acme", options: ["plan"], lists: false, signsIn: false });
    }),
  );

  test.effect("tells its panel until when an account is paid for, and when that is another day", () =>
    Effect.gen(function* () {
      const { customerId } = yield* hosted;
      const { read } = yield* Database;
      const news = Effect.gen(function* () {
        yield* World.work;
        return yield* Ref.getAndSet(yield* Told, []);
      });
      yield* news;
      yield* World.liveThrough("2025-02-08");
      assert.deepStrictEqual(yield* news, [], "nobody has paid yet");
      const renewal = yield* known(read.query.invoices.findFirst({ where: { status: "unpaid" } }));
      yield* World.pay(renewal, "renewal");
      assert.deepStrictEqual(yield* news, ["7 is paid until 2025-03-15"]);
      const payment = yield* known(read.query.transactions.findFirst({ where: { reference: "renewal" } }));
      yield* Payments.strike(payment.id);
      assert.deepStrictEqual(yield* news, ["7 is paid until 2025-02-15"]);

      const forGood = yield* World.addProduct({
        prices: { onetime: 1000 },
        values: { payType: "onetime", module: "acme-panel", moduleSettings: { plan: "basic" } },
      });
      const { invoice } = yield* World.order(customerId, {
        products: [{ ...World.cartProduct(forGood), cycle: "onetime" }],
      });
      yield* World.pay(invoice, "once");
      assert.deepStrictEqual(yield* news, ["create example.com at basic", "7 is paid for good"]);
    }),
  );

  test.effect("brings a registrar, whose registries ask what it says", () =>
    Effect.gen(function* () {
      yield* useRegistrar;
      const { id } = yield* World.addCustomer();
      const quote = yield* inquiry(Store.quote(cartOf({}), { language: "en", customerId: id }));
      const asked = Array.flatMap(quote.domains, ({ fields }) => fields);
      assert.deepStrictEqual(Array.map(asked, Struct.pick(["key", "name"])), [
        { key: member.key, name: { en: "Membership number" } },
      ]);
      const wrong = World.order(id, cartOf({ member: Redacted.make("none") }));
      World.isWith(yield* Effect.flip(wrong), { rule: "field_answer", detail: "member" });

      const { invoice } = yield* World.order(id, cartOf({ member: Redacted.make("4711") }));
      yield* World.pay(invoice, "domain");
      yield* World.work;
      assert.deepStrictEqual(yield* told, ["register example.coop for member 4711"]);
      World.isWith(yield* World.onlyDomain, { status: "active", registrar: "acme-names" });
      assert.deepStrictEqual(yield* inquiry(Modules.inTestMode), ["acme-names"]);
      assert.deepStrictEqual(yield* World.failures, []);
    }),
  );

  test.effect("that is switched off sets up nothing new, and what runs at its panel goes on", () =>
    Effect.gen(function* () {
      const service = yield* hosted;
      yield* Plugins.switchTo("acme", false);
      World.isWith(yield* Effect.flip(addServer), { rule: "module_unavailable" });
      yield* Provisioning.suspend(service, { _tag: "Staff", note: "" });
      assert.deepStrictEqual(yield* told, ["create example.com at basic", "7 is paid until 2025-02-15", "suspend 7"]);
    }),
  );

  test.effect("that is switched off takes no new store, and keeps files in those that are there", () =>
    Effect.gen(function* () {
      const id = yield* Stores.add(shelf);
      yield* Plugins.switchTo("acme", false);
      World.isWith(yield* Effect.flip(Stores.add({ ...shelf, name: "Another" })), { rule: "module_unavailable" });
      yield* Stores.write({ storeId: id, storedAs: "a" }, Stream.make(Uint8Array.of(1)));
      assert.deepStrictEqual(yield* told, ["keep wsctl-trial", "remove wsctl-trial", "keep a"]);
    }),
  );
});

/** The access point for what follows a variant of Peppol, or why there is none. */
const postFor = (variant: Variant | null) =>
  inquiry(Modules.accessPointFor(variant)).pipe(
    Effect.match({
      onFailure: (trouble) => (trouble._tag === "Refused" ? trouble.rule : trouble._tag),
      onSuccess: Struct.get("name"),
    }),
  );

layer(installed, { buildPerTest: true })("The database", (test) => {
  test.effect("holds nothing that names a driver which is not there", () =>
    Effect.gen(function* () {
      const nobody = { registrar: "nobody" };
      const refused = yield* Effect.flip(operation(World.addExtension(".nobody", nobody)));
      World.isWith(refused, { rule: "reference_missing" });
      const sql = yield* SqlClient.SqlClient;
      assert.isTrue(Exit.isFailure(yield* Effect.exit(sql`UPDATE servers SET module = 'nobody'`)));
    }),
  );

  test.effect("keeps the drivers of a plugin that is gone until nothing needs them", () =>
    Effect.gen(function* () {
      const service = yield* hosted;
      const domain = yield* registered;
      assert.includeMembers((yield* Enrolment.progress(bundled)).gone, [
        "acme/acme-panel",
        "acme/acme-names",
        "acme/acme-pay",
        "acme/acme-post",
      ]);
      const refusal = yield* without();
      assert.include(refusal, "the panel acme-panel of acme (servers that need it: 1, products that need it: 1)");
      assert.include(refusal, "the registrar acme-names of acme (extensions that need it: 1, domains that need it: 1)");
      assert.include(refusal, "the registrar acme-names of acme (it is switched on, domains that it has or had: 1)");

      yield* Provisioning.terminate(service, "asked");
      if (service.serverId !== null) yield* operation(Servers.remove(service.serverId));
      yield* operation(
        Writer.use((writer) =>
          Effect.all([
            writer.update(tables.products).set({ module: null, moduleSettings: {} }),
            writer.update(tables.tlds).set({ registrar: null }),
            writer.update(tables.domains).set({ status: "transferred_away" }),
          ]),
        ),
      );
      yield* Modules.save("registrar", { name: "acme-names", enabled: false, settings: {} });
      assert.include(yield* without(), "the registrar acme-names of acme (domains that it has or had: 1)");
      World.isWith(yield* World.domainNow(domain.id), { registrar: "acme-names", status: "transferred_away" });
      assert.strictEqual(yield* without("acme-names"), "");
      assert.deepStrictEqual(yield* Enrolment.progress(bundled), { added: [], gone: [] });
      World.isWith(yield* World.domainNow(domain.id), { registrar: null, status: "transferred_away" });
    }),
  );

  test.effect("keeps a service that keeps files until there is no store at it", () =>
    Effect.gen(function* () {
      const id = yield* Stores.add(shelf);
      assert.include(
        yield* without(),
        "the service that keeps files acme-shelf of acme (stores for files that need it: 1)",
      );
      yield* operation(Stores.remove(id));
      assert.strictEqual(yield* without(), "");
    }),
  );

  test.effect("sends what follows a variant of Peppol only through an access point that says it does", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* postFor("jp"), "einvoice_no_access_point");
      yield* Modules.save("accessPoint", { name: "acme-post", enabled: true, settings: {} });
      assert.deepStrictEqual(yield* Effect.forEach([null, "jp", "sg"] as const, postFor), [
        "acme-post",
        "acme-post",
        "einvoice_variant_unsupported",
      ]);
    }),
  );

  test.effect("keeps what customers have at a provider that is gone until somebody has it forgotten", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const { invoice } = yield* World.order(customerId, {
        products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
        domains: [World.cartDomain(HostName.make("example.com"), {})],
      });
      yield* World.pay(invoice, "before");
      yield* World.addPayMethod(customerId, "mandate", "acme-pay");
      yield* operation(
        Writer.use((writer) =>
          Effect.all([
            writer.insert(tables.ways).values({ gateway: "acme-pay", name: { en: "Acme" }, position: 1 }),
            writer.update(tables.customers).set({ gateway: "acme-pay" }),
            writer.update(tables.services).set({ gateway: "acme-pay" }),
            writer.update(tables.domains).set({ gateway: "acme-pay" }),
            writer.update(tables.invoices).set({ gateway: "acme-pay" }),
            writer
              .insert(tables.deliveries)
              .values({ invoiceId: invoice.id, state: "delivered", accessPoint: "acme-post", reference: "1" }),
          ]),
        ),
      );
      const kept = Database.use(({ read }) =>
        Effect.all({
          payMethods: read.query.payMethods.findMany({ columns: { gateway: true, label: true } }),
          ways: read.query.ways.findMany({ columns: { gateway: true, name: true } }),
          customers: read.query.customers.findMany({ columns: { gateway: true } }),
          services: read.query.services.findMany({ columns: { gateway: true } }),
          domains: read.query.domains.findMany({ columns: { gateway: true } }),
          invoices: read.query.invoices.findMany({ columns: { gateway: true } }),
          deliveries: read.query.deliveries.findMany({ columns: { accessPoint: true, reference: true } }),
        }),
      );
      const before = yield* kept;

      const refusal = yield* without();
      const atProvider = [
        "payment methods that customers keep: 1",
        "settings of how customers see it: 1",
        "customers who chose it: 1",
        "services that are paid with it: 1",
        "domains that are paid with it: 1",
        "invoices that are paid with it: 1",
      ];
      assert.include(refusal, `the payment provider acme-pay of acme (${Array.join(atProvider, ", ")})`);
      assert.include(refusal, "the access point acme-post of acme (documents that were handed to it: 1)");
      assert.include(refusal, "wsctl migrate --forget acme-post --forget acme-pay");
      assert.notInclude(yield* without("acme-pay"), "acme-pay");
      assert.include(yield* without("acme-pay", "acme-post", "stripe"), "stripe");
      assert.deepStrictEqual(yield* kept, before);

      assert.strictEqual(yield* without("acme-pay", "acme-post"), "");
      const nobody = [{ gateway: null }];
      assert.deepStrictEqual(yield* kept, {
        payMethods: [],
        ways: [],
        customers: nobody,
        services: nobody,
        domains: nobody,
        invoices: nobody,
        deliveries: [{ accessPoint: null, reference: "1" }],
      });
    }),
  );

  test.effect("lets no driver go that a record names, whoever forgets to look", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      yield* World.addPayMethod(id, "mandate", "acme-pay");
      const sql = yield* SqlClient.SqlClient;
      assert.isTrue(Exit.isFailure(yield* Effect.exit(sql`DELETE FROM gateways WHERE name = 'acme-pay'`)));
    }),
  );
});

layer(World.layer.pipe(Layer.provide(Layer.succeed(World.Others, [club]))), { buildPerTest: true })(
  "What is on",
  (test) => {
    test.effect("does not go without a word, but only once somebody gives it up", () =>
      Effect.gen(function* () {
        yield* Connections.save("connector", { name: "club-points", enabled: true, settings: {} });
        const progress = Enrolment.progress(bundled);
        assert.deepStrictEqual(yield* progress, { added: [], gone: ["club/club-points", "club"] });
        // It can be that it is there and cannot be loaded, which is said of it instead.
        const broken: Candidate = {
          source: "directory",
          origin: "/srv/club",
          version: "",
          directory: "/srv/club",
          exported: Result.fail("Importing it failed."),
        };
        assert.deepStrictEqual(yield* Enrolment.progress([...bundled, broken]), { added: [], gone: [] });
        const refusal = yield* without();
        assert.include(refusal, "the connector club-points of club (it is switched on)");
        assert.include(refusal, "the plugin club (it hears of what happens)");
        assert.include(refusal, "wsctl migrate --forget club-points --forget club");
        assert.include(yield* without("club"), "the connector club-points of club (it is switched on)");

        assert.strictEqual(yield* without("club", "club-points"), "");
        assert.deepStrictEqual(yield* progress, { added: [], gone: [] });
        // Once it is back, it asks nobody before staff have it switched on again.
        const connector = Effect.map(
          inquiry(Modules.list("connector")),
          Array.findFirst(({ name }) => name === "club-points"),
        );
        World.isWith(Option.getOrUndefined(yield* connector), { enabled: false });
      }),
    );

    test.effect("goes with its plugin if that was switched off before", () =>
      Effect.gen(function* () {
        yield* Connections.save("connector", { name: "club-points", enabled: true, settings: {} });
        yield* Plugins.switchTo("club", false);
        assert.strictEqual(yield* without(), "");
      }),
    );
  },
);
