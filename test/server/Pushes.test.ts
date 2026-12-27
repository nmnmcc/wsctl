import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Ref, Schema, String } from "effect";
import { Aead, Kdf, KeyAgreement } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { Jwk, Jwt } from "effect/jose";

import type { CustomerId } from "#domain/Ids";
import { PushNotice } from "#domain/Pushes";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Following from "#server/Following";
import { Makers } from "#server/modules/Makers";
import * as Network from "#server/Network";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Pushes from "#server/Pushes";
import * as Sessions from "#server/Sessions";

import * as World from "../support/world.ts";

const encoder = new TextEncoder();
const noticeIn = Schema.decodeEffect(Schema.fromJsonString(PushNotice));
const Claims = Schema.Struct({ aud: Schema.String, exp: Schema.Int, sub: Schema.String });

/** The maker of a browser, who sees nothing but bytes, and the browser itself, which reads them. */
const make = Effect.gen(function* () {
  const agreement = yield* KeyAgreement.KeyAgreement;
  const aead = yield* Aead.Aead;
  const kdf = yield* Kdf.Kdf;
  const keys = yield* agreement.generateKeyPair(KeyAgreement.ecdhP256);
  const publicKey = yield* KeyAgreement.toBytes(keys.publicKey);
  const secret = new Uint8Array(16).fill(7);
  const status = yield* Ref.make(201);
  const taken = yield* Ref.make<
    ReadonlyArray<{ headers: Readonly<Record<string, string | undefined>>; body: Uint8Array }>
  >([]);
  return {
    address: { endpoint: "https://push.example.net/send/one", publicKey, secret },
    status,
    taken: Ref.get(taken),
    /** Has the jobs done that wait, with this maker on the other end. */
    work: Effect.provideService(World.work, Makers, {
      hand: ({ body, headers }) =>
        Effect.andThen(
          Ref.update(taken, Array.append({ headers, body: body._tag === "Uint8Array" ? body.body : new Uint8Array() })),
          Ref.get(status),
        ),
    }),
    opened: Effect.fnUntraced(function* (body: Uint8Array) {
      const theirs = body.slice(21, 86);
      const shared = yield* agreement.deriveSharedSecret(
        keys.privateKey,
        yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, theirs),
      );
      const info = [...encoder.encode("WebPush: info\0"), ...publicKey, ...theirs];
      const material = yield* kdf.derive(Kdf.hkdfSha256, shared, {
        salt: secret,
        info: Uint8Array.from(info),
        length: 32,
      });
      const derived = (use: string, length: number) =>
        kdf.derive(Kdf.hkdfSha256, material, {
          salt: body.slice(0, 16),
          info: encoder.encode(`Content-Encoding: ${use}\0`),
          length,
        });
      const key = yield* Aead.key(Aead.aes128Gcm, yield* derived("aes128gcm", 16));
      const plain = yield* aead.decrypt(key, body.slice(86), { nonce: yield* derived("nonce", 12) });
      return yield* noticeIn(new TextDecoder().decode(plain.slice(0, -1)));
    }),
  };
});

/** Has the owner of an account say whether their browser shows notices. */
const choose = Effect.fnUntraced(function* (
  customerId: CustomerId,
  browser: Effect.Success<typeof make>["address"],
  isReader = true,
) {
  const { news, people, servers } = yield* inquiry(ofAccount(customerId)(Following.view));
  yield* World.asCustomer(customerId)(
    World.onAccount(
      customerId,
      Following.choose({
        servers: Array.flatMap(servers, ({ id, isFollowed }) => (isFollowed ? [id] : [])),
        news,
        readers: Array.flatMap(people, ({ id, isReader: isOne }) => (isOne ? [id] : [])),
        browser: { ...browser, isReader },
      }),
    ),
  );
});

/** The browsers that are kept. */
const kept = Database.use(({ read }) => read.$count(tables.pushBrowsers));

/** Staff tell of an outage of the only server. */
const outage = Effect.gen(function* () {
  const server = yield* known(Database.use(({ read }) => read.query.servers.findFirst()));
  return yield* operation(
    Network.addIssue({
      title: { en: "Websites are down" },
      kind: "outage",
      serverId: server.id,
      parts: ["web"],
      priority: "high",
      startsAt: yield* DateTime.now,
      assigneeId: null,
      update: {
        status: "investigating",
        body: { en: "We look for the **cause**." },
        endsAt: null,
        nextAt: null,
        isMailed: true,
      },
    }),
  );
});

/** A customer with a service on the only server, whose browser takes notices. */
const setting = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  yield* operation(Pushes.key);
  const browser = yield* make;
  yield* choose(customerId, browser.address);
  yield* World.work;
  return { browser, customerId };
});

layer(World.layer, { buildPerTest: true })("Notices in browsers", (test) => {
  test.effect("say what the mails say, encrypted for the browser and signed by the key that it knows", () =>
    Effect.gen(function* () {
      const { key } = yield* operation(Pushes.key);
      assert.deepStrictEqual((yield* operation(Pushes.key)).key, key);
      const { browser } = yield* setting;
      const issueId = yield* outage;
      yield* browser.work;
      const [notice, ...others] = yield* browser.taken;
      assert.isEmpty(others);
      assert.isDefined(notice);
      assert.deepStrictEqual(yield* browser.opened(notice.body), {
        title: "Websites are down (Investigating)",
        body: "We look for the cause.",
        tag: issueId,
        data: `https://my.example/status/${issueId}`,
      });

      const { authorization = "", "content-encoding": encoding, ttl } = notice.headers;
      assert.deepStrictEqual([encoding, ttl], ["aes128gcm", "86400"]);
      const [, token = "", sender = ""] = /^vapid t=([^,]+), k=(.+)$/.exec(authorization) ?? [];
      assert.strictEqual(sender, Base64Url.encode(key));
      const publicKey = yield* Jwk.importPublic(
        { kty: "EC", crv: "P-256", x: Base64Url.encode(key.slice(1, 33)), y: Base64Url.encode(key.slice(33)) },
        "ES256",
      );
      const { claims } = yield* Jwt.verify(Claims, token, publicKey, { audience: "https://push.example.net" });
      assert.strictEqual(claims.sub, "https://my.example/");
    }),
  );

  test.effect("come to nobody who has switched them off, in the browser or on the page", () =>
    Effect.gen(function* () {
      const { browser, customerId } = yield* setting;
      const seen = Effect.map(
        World.asCustomer(customerId)(inquiry(ofAccount(customerId)(Following.view))),
        ({ browsers }) => browsers,
      );
      assert.deepStrictEqual(yield* seen, [browser.address.endpoint]);
      yield* choose(customerId, browser.address, false);
      assert.deepStrictEqual(yield* seen, []);

      yield* choose(customerId, browser.address);
      yield* Ref.set(browser.status, 410);
      yield* outage;
      yield* browser.work;
      assert.lengthOf(yield* browser.taken, 1);
      assert.strictEqual(yield* kept, 0);
    }),
  );

  test.effect("end with the account, and wherever somebody signs out everywhere", () =>
    Effect.gen(function* () {
      const { browser, customerId } = yield* setting;
      const heir = yield* World.ownerOf((yield* World.addCustomer()).id);
      const owner = yield* World.ownerOf(customerId);
      const give = (ownerId: typeof heir.id) =>
        operation(
          Writer.use((writer) =>
            writer.update(tables.customers).set({ ownerId }).where(eq(tables.customers.id, customerId)),
          ),
        );
      yield* give(heir.id);
      yield* outage;
      yield* browser.work;
      assert.isEmpty(yield* browser.taken);

      yield* give(owner.id);
      assert.strictEqual(yield* kept, 1);
      yield* operation(Sessions.endAll(owner));
      assert.strictEqual(yield* kept, 0);
    }),
  );

  test.effect("are not for staff who are in an account, and a trouble with them is none for the others", () =>
    Effect.gen(function* () {
      const { browser, customerId } = yield* setting;
      const { news } = yield* inquiry(ofAccount(customerId)(Following.view));
      const choice = { servers: [], news, readers: [], browser: { ...browser.address, isReader: true } };
      const failure = yield* Effect.flip(World.onAccount(customerId, Following.choose(choice)));
      assert.strictEqual(failure._tag, "NotFound");

      yield* Ref.set(browser.status, 403);
      yield* outage;
      yield* browser.work;
      assert.lengthOf(yield* browser.taken, 1);
      assert.strictEqual(yield* Database.use(({ read }) => read.$count(tables.failures)), 0);
      // It may only be a mistake of the maker.
      assert.strictEqual(yield* kept, 1);
    }),
  );

  test.effect("are not tried again for what is no key of a browser", () =>
    Effect.gen(function* () {
      const { browser, customerId } = yield* setting;
      yield* choose(customerId, { ...browser.address, publicKey: new Uint8Array(65).fill(4) });
      yield* outage;
      yield* browser.work;
      assert.isEmpty(yield* browser.taken);
      assert.strictEqual(yield* kept, 0);
    }),
  );

  test.effect("go to the browsers that came last, if somebody has many", () =>
    Effect.gen(function* () {
      const { browser, customerId } = yield* setting;
      yield* Effect.forEach(Array.range(1, 10), (index) =>
        choose(customerId, { ...browser.address, endpoint: `https://push.example.net/send/${index}` }),
      );
      const found = yield* Database.use(({ read }) => read.select().from(tables.pushBrowsers));
      assert.lengthOf(found, 10);
      assert.isFalse(Array.some(found, ({ endpoint }) => String.endsWith("/one")(endpoint)));
    }),
  );
});
