/** What still works once the key is gone with which wsctl has sealed what it has to read again. */
import { NodeCrypto } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { eq, getColumns, getTableName, type SQL, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  Array,
  ConfigProvider,
  Context,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Record,
  Redacted,
  Ref,
  Stream,
  Struct,
} from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { SqlClient } from "effect/sql";

import { staffCookie } from "#domain/api/Access";
import type { SecretCount } from "#domain/Health";
import { CustomerId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import { Changes } from "#server/database/Changes";
import { purposeOf } from "#server/database/columns";
import { Database, Writer } from "#server/database/Database";
import * as Queue from "#server/database/Queue";
import { users } from "#server/database/schema/index";
import * as Tables from "#server/database/Tables";
import * as Health from "#server/Health";
import * as Answers from "#server/http/Answers";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import { Jobs } from "#server/Jobs";
import * as JobStore from "#server/JobStore";
import * as Modules from "#server/Modules";
import { inquiry, known, operation } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import * as Payments from "#server/Payments";
import * as Provisioning from "#server/Provisioning";
import * as SealedSecrets from "#server/SealedSecrets";
import { placeOf } from "#server/security/Sealed";
import { Vault } from "#server/security/Vault";
import * as Servers from "#server/Servers";
import * as Services from "#server/Services";
import * as Sessions from "#server/Sessions";
import * as Stores from "#server/stores/Stores";

import { addAdmin } from "../support/desk.ts";
import * as S3 from "../support/s3.ts";
import * as World from "../support/world.ts";

const checkOf = (customerId: CustomerId): Job => ({ _tag: "TaxId", customerId, number: "XI123456789" });

const services = Layer.mergeAll(Backend.layer, Changes.layer, Assets.none).pipe(
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provideMerge(World.layer),
);

const run = (statement: SQL) =>
  SqlClient.SqlClient.use((client) => {
    const { params, sql: text } = new PgDialect().sqlToQuery(statement);
    return client.unsafe(text, params);
  });

/** Has everything that is sealed be so with a key that nobody has. It is known by the first bytes, and none has these. */
const loseKey = Effect.forEach(
  SealedSecrets.places,
  ({ keeping, sealed, table }) =>
    run(sql`
      update ${table} set ${keeping(sql`overlay(${sealed} placing '\\x00000000'::bytea from 1 for 4)`)}
      where ${sealed} is not null
    `),
  { discard: true },
);

/** Staff enter the credentials of the only server again. */
const enterServer = Effect.gen(function* () {
  const { read } = yield* Database;
  const { id, ...server } = yield* known(read.query.servers.findFirst());
  yield* operation(Servers.edit(id, { ...server, secret: Redacted.make("token"), checks: [] }));
});

/** That of the small company, and one that takes its place. */
const oldKey = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
const newKey = "ZmVkY2JhOTg3NjU0MzIxMGZlZGNiYTk4NzY1NDMyMTA=";

/** What happens once `WSCTL_SECRET_KEY` has these keys. */
const withKeys = Effect.fnUntraced(function* <A, E, R>(
  keys: ReadonlyArray<string>,
  effect: Effect.Effect<A, E, R | Vault>,
) {
  const env = { WSCTL_SECRET_KEY: Array.join(keys, ",") };
  const vault = yield* Layer.build(
    Layer.provide(Layer.fresh(Vault.layer), [NodeCrypto.layer, ConfigProvider.layer(ConfigProvider.fromEnv({ env }))]),
  );
  return yield* Effect.provideContext(effect, vault);
}, Effect.scoped);

const statusOf = Effect.fnUntraced(function* (path: string, headers: Readonly<Record<string, string>> = {}) {
  const answer = yield* HttpRouter.toHttpEffect(Answers.layer);
  const request = new Request(`https://my.example.com${path}`, { headers: { "accept-language": "en", ...headers } });
  const response = HttpServerResponse.toWeb(
    yield* Effect.provideService(answer, HttpServerRequest.HttpServerRequest, HttpServerRequest.fromWeb(request)),
  );
  return response.status;
}, Effect.scoped);

layer(services, { buildPerTest: true })("Without the key of its secrets", (test) => {
  test.effect("wsctl shows all of its pages", () =>
    Effect.gen(function* () {
      yield* World.setRules({ companyName: "One Hosting" });
      const token = yield* operation(Sessions.begin({ _tag: "Admin", id: yield* addAdmin("Root") }, ["password"]));
      const staff = { cookie: `${staffCookie.key}=${Redacted.value(token)}` };
      yield* loseKey;
      const pages = ["/", "/store", "/login", "/register", "/admin/login"];
      const forStaff = ["/admin", "/admin/setup", "/admin/connections", "/admin/health"];
      const found = [
        ...(yield* Effect.forEach(pages, (path) => Effect.map(statusOf(path), (status) => [path, status] as const))),
        ...(yield* Effect.forEach(forStaff, (path) =>
          Effect.map(statusOf(path, staff), (status) => [path, status] as const),
        )),
      ];
      assert.deepStrictEqual(
        found,
        Array.map([...pages, ...forStaff], (path) => [path, 200] as const),
      );
    }),
  );

  test.effect("wsctl says how much is lost, and nothing as long as the key is there", () =>
    Effect.gen(function* () {
      const lost = Effect.map(inquiry(Health.state), ({ findings, fine }) => ({
        isFine: Array.contains(fine, "SecretsLost"),
        secrets: Array.flatMap(findings, (finding) => (finding._tag === "SecretsLost" ? finding.secrets : [])),
      }));
      assert.deepStrictEqual(yield* lost, { isFine: true, secrets: [] });
      yield* loseKey;
      // A server, a payment provider and two registrars.
      assert.deepStrictEqual(yield* lost, { isFine: false, secrets: [{ of: "connections", count: 4 }] });
    }),
  );

  test.effect("staff enter an account again, which then works as before", () =>
    Effect.gen(function* () {
      const gateway = Effect.map(inquiry(Modules.gatewayList), (all) =>
        Array.findFirst(all, ({ name }) => name === "stripe").pipe(Option.map(({ enabled }) => enabled)),
      );
      yield* loseKey;
      assert.deepStrictEqual(yield* gateway, Option.some(false));
      yield* Payments.saveGateway({
        name: "stripe",
        enabled: true,
        settings: {
          restrictedKey: Redacted.make("rk_test"),
          webhookSecret: Redacted.make("whsec"),
          keepMethods: true,
          publishableKey: "",
        },
      });
      assert.deepStrictEqual(yield* gateway, Option.some(true));
    }),
  );

  test.effect("staff enter a store for files again, whose files are then found as before", () =>
    Effect.gen(function* () {
      const settings = {
        ...S3.keys,
        endpoint: "https://s3.eu-central-1.example",
        region: "eu-central-1",
        pathStyle: false,
        bucket: "wsctl-files",
        prefix: "",
      };
      const id = yield* Stores.add({ name: "Frankfurt", service: "s3", settings });
      const file = { storeId: id, storedAs: "a" };
      yield* Stores.write(file, Stream.make(new TextEncoder().encode("One")));
      yield* loseKey;
      const [store] = (yield* inquiry(Stores.view)).stores;
      World.isWith(store, { name: "Frankfurt", settings: null, secrets: [] });
      const read = Stream.mkString(Stream.decodeText(Stores.contentOf(file)));
      assert.isTrue(Exit.isFailure(yield* Effect.exit(read)));

      World.isWith(
        yield* Effect.flip(Stores.edit(id, { name: "Frankfurt", settings: Struct.omit(settings, ["secretKey"]) })),
        { rule: "module_settings_incomplete", part: "settings.secretKey" },
      );
      yield* Stores.edit(id, { name: "Frankfurt", settings });
      assert.strictEqual(yield* read, "One");
    }),
  );

  test.effect("the pages of services open, and their accounts are worked on once their server is known again", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      const abilities = Provisioning.abilities(service);
      const usual = yield* abilities;
      World.isWith(usual, { login: true, password: "reader", obstacle: null });
      yield* loseKey;

      const obstructed = yield* abilities;
      World.isWith(obstructed, { login: false, password: null, obstacle: "secret_lost" });
      const { entries } = yield* World.onAccount(customerId, OwnServices.list({}));
      assert.deepStrictEqual(
        Array.map(entries, ({ id, signsIn }) => ({ id, signsIn })),
        [{ id: service.id, signsIn: false }],
      );
      World.isWith(
        yield* World.onAccount(customerId, OwnServices.view(World.contactOf(customerId, ["services"]), service.id)),
        {
          abilities: { ...Struct.omit(obstructed, ["obstacle"]) },
        },
      );

      yield* enterServer;
      assert.deepStrictEqual(yield* abilities, usual);
      // Only whoever wants to read the old password needs it.
      World.isWith(yield* Effect.flip(World.onAccount(customerId, Services.password(service.id))), {
        rule: "secret_lost",
      });
      yield* Provisioning.suspend(service, { _tag: "Staff", note: "" });
      yield* Provisioning.unsuspend(service, "any");
      const next = yield* Provisioning.setPassword(service, { password: null, isMailed: false });
      assert.deepStrictEqual(yield* World.onAccount(customerId, Services.password(service.id)), next);
    }),
  );

  test.effect("an account that is not made yet gets another password than the one that nobody can read", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { order } = yield* World.order(customerId, { products: [World.cartProduct(product)] });
      const { read } = yield* Database;
      const { id } = yield* known(read.query.services.findFirst({ where: { orderId: order.id } }));
      const chosen = Redacted.make("chosen before");
      const password = yield* Vault.use((vault) => vault.seal("service", chosen));
      yield* operation(Services.withOwnerOf(id)(Services.update(id, { password })));
      yield* loseKey;
      yield* enterServer;
      yield* Provisioning.create({ customerId, id }, { isWelcomed: false });
      const made = Redacted.value(yield* World.onAccount(customerId, Services.password(id)));
      assert.isAtLeast(made.length, 12);
      assert.notStrictEqual(made, Redacted.value(chosen));
    }),
  );

  test.effect("staff learn that a provider was not told to forget a payment method", () =>
    Effect.gen(function* () {
      const token = yield* Vault.use((vault) => vault.seal("payment", Redacted.make("cus_1/pm_1")));
      yield* loseKey;
      yield* World.handle({ _tag: "Forget", gateway: "stripe", token }, 1);
      const failures = yield* Database.use(({ read }) => read.query.failures.findMany({ columns: { trouble: true } }));
      assert.deepStrictEqual(failures, [{ trouble: { _tag: "Rule", rule: "secret_lost", detail: null } }]);
    }),
  );

  test.effect("a customer can still be merged into another, whose jobs nobody can read", () =>
    Effect.gen(function* () {
      const [from, to] = ["01948a3e-0000-7000-8000-000000000001", "01948a3e-0000-7000-8000-000000000002"];
      const entry = yield* JobStore.seal(checkOf(CustomerId.make(from)));
      const redirected = yield* withKeys([newKey], JobStore.redirect(entry, from, to));
      assert.deepStrictEqual(redirected, { job: entry.job, names: [to] });
    }),
  );

  test.effect("none of its sealed columns is forgotten", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const found = yield* client`select table_name || '.' || column_name as name from information_schema.columns
        where table_schema = 'public' and data_type = 'bytea' order by 1`;
      const listed = Array.flatMap(Tables.every, (table) =>
        Array.map(
          Array.filter(Record.values(getColumns(table)), (column) => Option.isSome(purposeOf(column))),
          (column) => `${getTableName(table)}.${column.name}`,
        ),
      );
      const names = Array.map(found, ({ name }) => String(name));
      assert.deepStrictEqual(
        Array.filter(names, (name) => !Array.contains(listed, name) && !/digest|fingerprint/.test(name)),
        // Digests as well, a name that a device knows, and the public halves of keys.
        [
          "authorizations.code",
          "authorizations.renewal",
          "kept_calls.caller",
          "let_ins.sign_in",
          "passkeys.credential",
          "passkeys.public_key",
          "push_browsers.public_key",
          "push_keys.public_key",
          "tries.subject",
          "wrong_tries.subject",
        ],
      );
    }),
  );

  test.effect("each purpose for which something is kept has its place", () =>
    Effect.sync(() => {
      assert.sameMembers(Array.dedupe(Array.map(SealedSecrets.places, Struct.get("purpose"))), Record.keys(placeOf));
    }),
  );
});

layer(services, { buildPerTest: true })("With another key", (test) => {
  const card = { gateway: "stripe" as const, digest: Uint8Array.of(1) };
  const pin = Redacted.make("4711");

  /** A customer with a PIN, and three jobs: one that is to be done, one with a token of its own, and one that has failed. */
  const some = Effect.gen(function* () {
    const { id } = yield* World.addCustomer();
    const owner = yield* World.ownerOf(id);
    const { seal } = yield* Vault;
    const jobs = yield* Effect.map(Layer.build(Layer.provide(Jobs.layer, Queue.layer)), Context.get(Jobs));
    yield* jobs.offer(checkOf(id));
    const token = yield* seal("payment", Redacted.make("cus_1/pm_1"));
    yield* jobs.offer({ _tag: "Forget", gateway: card.gateway, token });
    const phonePin = yield* seal("phonePin", pin);
    yield* operation(Writer.use((writer) => writer.update(users).set({ phonePin }).where(eq(users.id, owner.id))));
    return { id, owner };
  });

  const hanging = Effect.map(SealedSecrets.hanging, ({ lost, old }) => ({ lost, old }));
  const everything: ReadonlyArray<SecretCount> = [
    { of: "connections", count: 4 },
    { of: "people", count: 1 },
    { of: "others", count: 2 },
  ];

  test.effect("wsctl says what still hangs on the one before, until all of that is sealed anew", () =>
    Effect.gen(function* () {
      yield* some;
      const found = Effect.map(inquiry(Health.state), ({ findings, fine }) => ({
        isFine: Array.contains(fine, "KeyReplaced"),
        secrets: Array.flatMap(findings, (finding) => (finding._tag === "KeyReplaced" ? finding.secrets : [])),
      }));
      // Whoever has only one key reads nothing of it.
      assert.deepStrictEqual(yield* found, { isFine: false, secrets: [] });
      const both = [newKey, oldKey];
      assert.deepStrictEqual(yield* withKeys(both, found), { isFine: false, secrets: everything });
      assert.deepStrictEqual(yield* withKeys(both, SealedSecrets.reseal), { sealed: everything, old: [], lost: [] });
      assert.deepStrictEqual(yield* withKeys(both, found), { isFine: true, secrets: [] });
      assert.deepStrictEqual(yield* withKeys([newKey], hanging), { lost: [], old: [] });
      // A key that stands there twice is no old one beside itself.
      assert.deepStrictEqual(yield* withKeys([newKey, newKey], hanging), { lost: [], old: [] });

      // Once more there is nothing to do, and the log does not tell of nothing.
      assert.deepStrictEqual(yield* withKeys(both, SealedSecrets.reseal), { sealed: [], old: [], lost: [] });
      const logged = yield* Database.use(({ read }) => read.query.activities.findMany());
      assert.deepStrictEqual(
        Array.flatMap(logged, ({ activity }) => (activity._tag === "SecretsResealed" ? [activity] : [])),
        [{ _tag: "SecretsResealed", secrets: 7 }],
      );
    }).pipe(Effect.scoped),
  );

  test.effect("all of it can be read without the one before, the token in a job too", () =>
    Effect.gen(function* () {
      const { id, owner } = yield* some;
      yield* withKeys([newKey, oldKey], SealedSecrets.reseal);
      yield* withKeys(
        [newKey],
        Effect.gen(function* () {
          const { open } = yield* Vault;
          const { read } = yield* Database;
          const user = yield* read.query.users.findFirst({ where: { id: owner.id } });
          assert.isNotNull(user?.phonePin ?? null);
          if (Predicate.isNotNullish(user?.phonePin)) {
            assert.strictEqual(Redacted.value(yield* open("phonePin", user.phonePin)), Redacted.value(pin));
          }
          const gateways = yield* inquiry(Modules.gatewayList);
          assert.isTrue(Array.some(gateways, ({ enabled, name }) => name === "stripe" && enabled));
          const jobs = yield* Effect.map(Layer.build(Layer.provide(Jobs.layer, Queue.layer)), Context.get(Jobs));
          const taken = yield* Ref.make<ReadonlyArray<Job>>([]);
          const take = jobs.take("work")((job) => Ref.update(taken, Array.append(job)));
          yield* take;
          yield* take;
          const [check, forget] = yield* Ref.get(taken);
          assert.deepStrictEqual(check, checkOf(id));
          assert.strictEqual(forget?._tag, "Forget");
          if (forget?._tag === "Forget") {
            assert.strictEqual(Redacted.value(yield* open("payment", forget.token)), "cus_1/pm_1");
          }
        }),
      );
    }).pipe(Effect.scoped),
  );

  test.effect("a job has nothing in it that hangs on another key than the job itself", () =>
    Effect.gen(function* () {
      const { seal } = yield* Vault;
      const token = yield* seal("payment", Redacted.make("cus_1/pm_1"));
      const job: Job = { _tag: "Forget", gateway: card.gateway, token };
      const before = yield* JobStore.seal(job);
      const tokenIn = Effect.fnUntraced(function* (sealed: typeof before.job) {
        const opened = yield* JobStore.open(sealed);
        assert(opened._tag === "Forget");
        return Redacted.value(yield* Vault.use((vault) => vault.open("payment", opened.token)));
      });
      const both = [newKey, oldKey];
      const ordered = yield* withKeys(both, JobStore.seal(job));
      const redirected = yield* withKeys(both, JobStore.redirect(before, "one", "other"));
      for (const { job: sealed } of [ordered, redirected]) {
        assert.strictEqual(yield* withKeys([newKey], tokenIn(sealed)), "cus_1/pm_1");
      }
    }),
  );

  test.effect("what no key opens stays as it is, and is told", () =>
    Effect.gen(function* () {
      yield* some;
      yield* loseKey;
      assert.deepStrictEqual(yield* withKeys([newKey, oldKey], SealedSecrets.reseal), {
        sealed: [],
        old: [],
        lost: everything,
      });
    }).pipe(Effect.scoped),
  );
});
