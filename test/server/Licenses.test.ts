/** Who gets a license key, where its program may run, and what it is told. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect serves with what this makes.
import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Duration, Effect, FileSystem, Layer, Path, pipe, Schema, String, Struct } from "effect";
import { HttpServer } from "effect/http";
import { Jwk, Jwt } from "effect/jose";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { CalendarDate } from "#domain/CalendarDate";
import type { ServiceId } from "#domain/Ids";
import { LicenseAnswer, LicenseKey, type LicenseQuestion, type LicenseTerms, placeName } from "#domain/Licenses";
import * as Endings from "#server/Endings";
import { Backend } from "#server/http/Backend";
import * as LicenseAnswers from "#server/LicenseAnswers";
import * as Licenses from "#server/Licenses";
import { inquiry, operation } from "#server/Operation";
import * as Products from "#server/Products";
import * as Provisioning from "#server/Provisioning";
import * as Search from "#server/Search";
import * as Services from "#server/Services";
import * as SigningKeys from "#server/SigningKeys";
import * as Staff from "#server/Staff";

import { addAdmin, answerOf, asAdmin } from "../support/desk.ts";
import { ended } from "../support/program.ts";
import * as World from "../support/world.ts";

const terms: LicenseTerms = { prefix: "SHOP", binds: ["domain"], moves: 1, trustedDays: 7 };

/** What a product says that has nothing to set up. */
const software = { kind: "other", module: null, moduleSettings: {}, needsNothing: true } as const;

/** The plugin of the operator, with the licenses that it makes. */
const plugin = (given: Partial<LicenseTerms> = {}) =>
  Effect.andThen(
    operation(SigningKeys.prepareLicenses),
    World.addProduct({ prices: { monthly: 1000 }, values: { ...software, license: { ...terms, ...given } } }),
  );

const keyOf = (id: ServiceId) =>
  Effect.flatMap(inquiry(Licenses.view(id)), (license) =>
    Effect.map(Effect.fromNullishOr(license), ({ key }) => key),
  ).pipe(Effect.orDie);

/** A customer who has bought the plugin, and the key that they got. */
const bought = Effect.fnUntraced(function* (given: Partial<LicenseTerms> = {}) {
  const { id: customerId } = yield* World.addCustomer("Ada Lovelace", { company: "Engines" });
  const productId = yield* plugin(given);
  const { id } = yield* World.running(customerId, productId);
  return { customerId, productId, id, key: yield* keyOf(id) };
});

/** What a program reads that asks from a place, once it has checked the signature with what it has built in. */
const ask = Effect.fnUntraced(function* (
  key: string,
  domain = "shop.example",
  { ip = "198.51.100.7", ...others }: Partial<LicenseQuestion> & { readonly ip?: string } = {},
) {
  const question = { key, domain, directory: "/srv/shop", version: "2.1", nonce: "b7e1c0d2", ...others };
  const { token } = yield* operation(LicenseAnswers.answer(question, ip));
  const { publicKey } = yield* Effect.fromNullishOr(yield* inquiry(LicenseAnswers.licensing)).pipe(Effect.orDie);
  const signer = yield* Effect.orDie(Jwk.importPublic({ kty: "OKP", crv: "Ed25519", x: publicKey }, "EdDSA"));
  const { claims } = yield* Effect.orDie(Jwt.verify(LicenseAnswer, token, signer));
  return claims;
});

const stateAt = (...asked: Parameters<typeof ask>) => Effect.map(ask(...asked), Struct.get("state"));

const release = ({ customerId, id }: Effect.Success<ReturnType<typeof bought>>, isOwn: boolean) =>
  answerOf(World.onAccount(customerId, Services.releaseLicense(id, { isOwn })));

const replace = ({ customerId, id }: Effect.Success<ReturnType<typeof bought>>, key: string | null) =>
  answerOf(
    World.onAccount(customerId, Services.replaceLicenseKey(id, { key: key === null ? null : LicenseKey.make(key) })),
  );

layer(World.layer, { buildPerTest: true })("A license for software", (test) => {
  test.effect("belongs to the first place that asks, and every other one hears that it runs elsewhere", () =>
    Effect.gen(function* () {
      const { id, key, productId } = yield* bought();
      assert.match(key, /^SHOP(?:-[A-Z\d]{5}){4}$/);
      const first = yield* ask(key);
      World.isWith(first, {
        iss: "https://my.example",
        nonce: "b7e1c0d2",
        key,
        domain: "shop.example",
        directory: "/srv/shop",
        state: "active",
        product: { id: productId, name: "Plan 1" },
        customer: "Engines",
        paidUntil: "2025-02-15",
        quantity: 1,
        addons: [],
      });
      assert.strictEqual(first.exp - first.iat, 7 * 24 * 60 * 60);
      // It is the same website, whatever its address is written like.
      for (const same of ["www.shop.example", "https://Shop.Example:8443/start", "shop.example."]) {
        assert.strictEqual(yield* stateAt(key, same), "active");
      }
      const other = yield* ask(key, "copy.example", { ip: "203.0.113.4" });
      // An answer says about which place it is, so that it is of no use at another one.
      World.isWith(other, { state: "elsewhere", domain: "copy.example", features: {}, addons: [] });
      // It asks again soon, as the license may have been released by then.
      assert.strictEqual(other.exp - other.iat, 60 * 60);
      yield* TestClock.adjust(Duration.seconds(1));
      assert.strictEqual(yield* stateAt(key), "active");

      const license = yield* Effect.fromNullishOr(yield* inquiry(Licenses.staffView(id, { seesKey: true })));
      World.isWith(license, { key, binds: ["domain"], movesLeft: 1 });
      assert.strictEqual(license.place?.domain, "shop.example");
      assert.deepStrictEqual(
        Array.map(license.uses, ({ answer, count, domain }) => [domain, answer, count]),
        [
          ["shop.example", "active", 5],
          ["copy.example", "elsewhere", 1],
        ],
      );
    }),
  );

  test.effect("goes to one of two places that ask for the first time at once", () =>
    Effect.gen(function* () {
      const { key } = yield* bought();
      const states = yield* Effect.forEach(["one.example", "two.example", "three.example"], (at) => stateAt(key, at), {
        concurrency: "unbounded",
      });
      assert.deepStrictEqual(Array.sort(states, String.Order), ["active", "elsewhere", "elsewhere"]);
    }),
  );

  test.effect("is known by all that its product says, and runs everywhere if that is nothing", () =>
    Effect.gen(function* () {
      const both = yield* bought({ binds: ["address", "directory"] });
      assert.strictEqual(yield* stateAt(both.key), "active");
      assert.strictEqual(yield* stateAt(both.key, "other.example"), "active");
      assert.strictEqual(yield* stateAt(both.key, "shop.example", { directory: "/srv/copy" }), "elsewhere");
      assert.strictEqual(yield* stateAt(both.key, "shop.example", { ip: "203.0.113.4" }), "elsewhere");

      const free = yield* bought({ binds: [], prefix: "" });
      assert.match(free.key, /^[A-Z\d]{5}(?:-[A-Z\d]{5}){3}$/);
      assert.strictEqual(yield* stateAt(free.key, "one.example"), "active");
      assert.strictEqual(yield* stateAt(free.key, "two.example"), "active");
      assert.strictEqual(yield* release(free, true), "license_unbound");
    }),
  );

  test.effect("has a key that all of it finds, and no part of it", () =>
    Effect.gen(function* () {
      const { key } = yield* bought();
      // Somebody has to be able to do everything before another one can do less.
      yield* addAdmin("Ada");
      const roleId = yield* operation(Staff.addRole({ name: "Support", permissions: ["services"], leavesOut: [] }));
      const support = asAdmin(yield* addAdmin("Noor", [], { roleId }));
      const found = (q: string) =>
        Effect.map(support(inquiry(Search.find({ q }))), (groups) =>
          Array.flatMap(groups, ({ entries }) => Array.map(entries, Struct.get("_tag"))),
        );
      // Customers write it to the support. Its parts would tell it piece by piece to whoever may not read it.
      assert.deepStrictEqual(yield* found(key), ["Service"]);
      assert.deepStrictEqual(yield* found(` ${String.toLowerCase(key)} `), ["Service"]);
      assert.deepStrictEqual(yield* found(String.slice(0, 12)(key)), []);
      assert.deepStrictEqual(yield* found(String.takeRight(11)(key)), []);
    }),
  );

  test.effect("moves as often a year as its product says, and by staff always", () =>
    Effect.gen(function* () {
      const mine = yield* bought();
      assert.strictEqual(yield* release(mine, true), "license_unbound");
      assert.strictEqual(yield* stateAt(mine.key, "old.example"), "active");
      assert.strictEqual(yield* release(mine, true), "done");
      assert.strictEqual(yield* stateAt(mine.key, "new.example"), "active");
      assert.strictEqual(yield* stateAt(mine.key, "old.example"), "elsewhere");
      assert.strictEqual(yield* release(mine, true), "license_moves_used");

      assert.strictEqual(yield* release(mine, false), "done");
      assert.strictEqual(yield* stateAt(mine.key, "third.example"), "active");
      assert.strictEqual(yield* release(mine, true), "license_moves_used");
      // What staff have moved counts for nothing, and what was a year ago neither.
      yield* TestClock.adjust(Duration.days(366));
      assert.strictEqual(yield* release(mine, true), "done");

      const { id: stranger } = yield* World.addCustomer("Charles Babbage");
      assert.strictEqual(yield* release({ ...mine, customerId: stranger }, true), "NotFound");
      assert.strictEqual(yield* replace({ ...mine, customerId: stranger }, null), "NotFound");
    }),
  );

  test.effect("follows its service, and says nothing of what a stranger asks", () =>
    Effect.gen(function* () {
      const { customerId, id, key } = yield* bought();
      const subject = { customerId, id };
      assert.strictEqual(yield* stateAt(key), "active");
      yield* Provisioning.suspend(subject, { _tag: "Staff", note: "" });
      World.isWith(yield* ask(key), { state: "suspended", features: {} });
      yield* Provisioning.unsuspend(subject, "any");
      assert.strictEqual(yield* stateAt(key), "active");
      yield* World.onAccount(
        customerId,
        Endings.decide(id, {
          endsOn: CalendarDate.make("2025-01-17"),
          cause: "wish",
          reason: "",
          isRefunded: false,
          stopDomain: false,
          isMailed: false,
        }),
      );
      // Nobody can trust an answer beyond the day on which the service ends.
      const { exp } = yield* ask(key);
      assert.strictEqual(DateTime.formatIso(DateTime.makeUnsafe(exp * 1000)), "2025-01-17T00:00:00.000Z");
      yield* World.liveThrough("2025-01-17");
      yield* World.work;
      assert.strictEqual(yield* stateAt(key), "ended");

      const nobody = yield* ask("SHOP-MADE-UP");
      World.isWith(nobody, { state: "unknown", product: null, customer: "", key: "SHOP-MADE-UP" });
      assert.strictEqual(nobody.exp - nobody.iat, 60 * 60);
    }),
  );

  test.effect("tells the program what was bought with it", () =>
    Effect.gen(function* () {
      const { customerId, productId } = yield* bought();
      const addonId = yield* World.addAddon(productId, 300, 0, "monthly", { name: { en: "Reports" } });
      const seats = yield* World.addAddon(productId, 200, 0, "monthly", {
        name: { en: "More seats" },
        feature: { key: "seats", value: "50" },
      });
      const plain = yield* World.running(customerId, productId);
      World.isWith(yield* ask(yield* keyOf(plain.id)), { features: { seats: "" }, addons: [] });
      const { id } = yield* World.running(customerId, productId, {
        products: [
          {
            ...World.cartProduct(productId),
            addons: [
              { productId: addonId, quantity: 1 },
              { productId: seats, quantity: 1 },
            ],
          },
        ],
      });
      const { addons, features } = yield* ask(yield* keyOf(id));
      assert.deepStrictEqual(features, { seats: "50" });
      assert.deepStrictEqual(Array.map(addons, Struct.get("name")), ["Reports", "More seats"]);
    }),
  );

  test.effect("gets no IP address, as it is on no server, unlike what staff set up", () =>
    Effect.gen(function* () {
      const { id } = yield* bought();
      const { id: customerId } = yield* World.addCustomer("Grace Hopper");
      const byHand = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      assert.isTrue((yield* inquiry(Services.staffView(id))).needsNothing);
      assert.isFalse((yield* inquiry(Services.staffView(byHand.id))).needsNothing);
    }),
  );

  test.effect("is there for services that were bought before their product made any", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer("Ada Lovelace");
      const productId = yield* World.addProduct({ prices: { monthly: 1000 }, values: software });
      const { id } = yield* World.running(customerId, productId);
      assert.isNull(yield* inquiry(Licenses.view(id)));
      assert.isNull(yield* inquiry(LicenseAnswers.licensing));

      const change = (given: Partial<LicenseTerms>) =>
        operation(
          Effect.flatMap(Products.view(productId), (product) =>
            Products.edit(productId, { ...product, delivery: { _tag: "License", terms: { ...terms, ...given } } }),
          ),
        );
      yield* change({});
      const key = yield* keyOf(id);
      const signer = yield* inquiry(LicenseAnswers.licensing);
      assert.strictEqual(yield* stateAt(key), "active");
      // Neither the keys nor what answers are signed with changes again, as programs have both.
      yield* change({ prefix: "NEW", trustedDays: 1 });
      assert.strictEqual(yield* keyOf(id), key);
      assert.deepStrictEqual(yield* inquiry(LicenseAnswers.licensing), signer);
      const { exp, iat } = yield* ask(key);
      assert.strictEqual(exp - iat, 24 * 60 * 60);
    }),
  );

  test.effect("gets another key from staff, such as the one that the customer has had elsewhere", () =>
    Effect.gen(function* () {
      const mine = yield* bought();
      const other = yield* bought();
      assert.strictEqual(yield* stateAt(mine.key), "active");
      assert.strictEqual(yield* replace(mine, "Owned-1a2b3c4d"), "done");
      assert.strictEqual(yield* stateAt("Owned-1a2b3c4d"), "active");
      assert.strictEqual(yield* stateAt(mine.key), "unknown");
      assert.strictEqual(yield* replace(other, "Owned-1a2b3c4d"), "licenses_key_taken");
      assert.strictEqual(yield* replace(mine, null), "done");
      assert.match(yield* keyOf(mine.id), /^SHOP-/);
    }),
  );

  test.effect("is asked about no more than 60 times an hour", () =>
    Effect.gen(function* () {
      const { key } = yield* bought();
      for (const _ of Array.range(1, 60)) assert.strictEqual(yield* stateAt(key), "active");
      const again = yield* Effect.flip(ask(key));
      assert.strictEqual(again._tag, "TooMany");
      yield* TestClock.adjust(Duration.hours(1));
      assert.strictEqual(yield* stateAt(key), "active");
    }),
  );
});

const answering = Backend.layer.pipe(
  Layer.provideMerge(NodeHttpServer.layer(createServer, { port: 0, host: "localhost" })),
  Layer.provideMerge(World.layer),
);

/** What the program of the guide is run with: its settings, the time, and where it keeps the last answer. */
const around = `
import { readFile, writeFile } from "node:fs/promises";
import { license } from "./license.ts";

const [url, publicKey, key, domain, now] = process.argv.slice(2);
Date.now = () => Number(now);
const found = await license({
  url,
  publicKey,
  key,
  domain,
  read: () => readFile("kept.json", "utf8").catch(() => null),
  write: (kept) => writeFile("kept.json", kept),
});
console.log(JSON.stringify(found?.state ?? null));
`;

layer(answering, { buildPerTest: true })("The program of the guide", (test) => {
  test.effect("knows whether it may run, also while wsctl is away", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const mine = yield* bought();
      const { publicKey } = yield* Effect.fromNullishOr(yield* inquiry(LicenseAnswers.licensing));
      const { answer } = yield* Backend;
      const server = yield* HttpServer.HttpServer;
      yield* HttpServer.serveEffect(answer);
      const here = pipe(HttpServer.formatAddress(server.address), String.replace(/127\.0\.0\.1|\[::1?\]/, "localhost"));

      const guide = yield* files.readFileString("docs/licenses.md");
      const [, program = ""] = yield* Effect.fromNullishOr(
        /^```ts\n(export interface Settings[^]*?)^```$/m.exec(guide),
      );
      const place = yield* files.makeTempDirectoryScoped();
      yield* files.writeFileString(path.join(place, "license.ts"), program);
      yield* files.writeFileString(path.join(place, "start.ts"), around);
      const start = Effect.fnUntraced(function* (
        domain: string,
        { days = 0, url = `${here}/api/license-checks` } = {},
      ) {
        const now = DateTime.toEpochMillis(DateTime.add(yield* DateTime.now, { days }));
        const run = yield* spawner.spawn(
          ChildProcess.make("node", ["start.ts", url, publicKey, mine.key, domain, `${now}`], { cwd: place }),
        );
        const { code, err, out } = yield* ended(run);
        assert.strictEqual(code, 0, err);
        return yield* Schema.decodeEffect(Schema.fromJsonString(Schema.NullOr(Schema.String)))(out);
      }, Effect.scoped);
      const away = "http://localhost:9/";

      assert.strictEqual(yield* start("shop.example", { url: away }), null);
      // It has just tried in vain, and leaves wsctl alone for a while.
      assert.strictEqual(yield* start("shop.example"), null);
      assert.strictEqual(yield* start("shop.example", { days: 1 }), "active");
      // What it has kept is about one place, and is no answer at another one, whoever has put the file there.
      assert.strictEqual(yield* start("copy.example", { days: 2, url: away }), null);
      assert.strictEqual(yield* start("shop.example", { days: 5, url: away }), "active");
      assert.strictEqual(yield* start("shop.example", { days: 8, url: away }), null);
      yield* files.remove(path.join(place, "kept.json"));
      assert.strictEqual(yield* start("copy.example"), "elsewhere");
    }),
  );
});

layer(Layer.empty)("The name of a website", (test) => {
  test.effect("says where it is, and nothing of how its address is written", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(Array.map(["", "localhost:3000", "WWW.Example.com/shop", "www.test"], placeName), [
        "",
        "localhost",
        "example.com",
        "www.test",
      ]);
    }),
  );
});
