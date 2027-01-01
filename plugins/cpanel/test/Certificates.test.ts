import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted, Schema, String } from "effect";
import { TestClock } from "effect/testing";

import { cpanel } from "../src/CPanel.ts";

const { account, play, server } = Panels;

const key = "-----BEGIN PRIVATE KEY-----\nbWFkZSB1cA==\n-----END PRIVATE KEY-----\n";
const bought = {
  certificate: "-----BEGIN CERTIFICATE-----\nb25l\n-----END CERTIFICATE-----\n",
  above: "-----BEGIN CERTIFICATE-----\ndHdv\n-----END CERTIFICATE-----\n",
  key: Redacted.make(key),
  request: "-----BEGIN CERTIFICATE REQUEST-----\nYXNr\n-----END CERTIFICATE REQUEST-----\n",
};

const product = {
  package: "reseller_basic",
  dedicatedIp: false,
  reseller: false,
  resellerAccounts: null,
  resellerDiskGigabytes: null,
  resellerTrafficGigabytes: null,
  oversell: false,
  keepDns: false,
};

const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const told = (status: 0 | 1, data: unknown, errors: ReadonlyArray<string> | null = null) =>
  Effect.map(
    Effect.orDie(json({ metadata: { result: 1, reason: "OK" }, data: { uapi: { status, errors, data } } })),
    (body): Reply => ({ body }),
  );

interface Kept {
  readonly id: string;
  readonly name: string;
  readonly isShown: boolean;
}

/** A cPanel that has some certificates, of which it has just installed the one called `next`. */
const open = Effect.fnUntraced(function* ({
  installing,
  kept = [],
  refused = [],
}: {
  readonly installing?: Reply;
  readonly kept?: ReadonlyArray<Kept>;
  readonly refused?: ReadonlyArray<string>;
}) {
  const done = yield* told(1, {});
  const no = yield* told(0, null, ["No such item."]);
  const installed = yield* told(1, { action: "update", cert_id: "next", key_id: "key_of_next" });
  const listed = yield* told(
    1,
    Array.map(kept, ({ id, isShown, name }) => ({ id, friendly_name: name, domain_is_configured: isShown ? 1 : 0 })),
  );
  const { calls, driver, received } = yield* play(cpanel, {
    uapi_cpanel: ({ body }) => {
      const name = new URLSearchParams(body).get("cpanel.function") ?? "";
      if (Array.contains(refused, name)) return no;
      return name === "install_ssl" ? (installing ?? installed) : name === "list_certs" ? listed : done;
    },
  });
  const { certificates } = yield* driver.open(server, product);
  assert(certificates !== undefined);
  return {
    certificates,
    received,
    /** What cPanel was asked for, without what is the same each time. */
    asked: Effect.map(
      calls,
      Array.map(([, { "cpanel.function": name, "cpanel.module": module, "cpanel.user": user, ...parameters }]) => {
        assert.deepStrictEqual([module, user], ["SSL", "joshop"]);
        return [name, parameters];
      }),
    ),
  };
});

const at = "1970-01-01T00:00:00.000Z";
const fresh = { id: "next", name: "example.com", isShown: true };
const named = { ...fresh, name: `wsctl example.com ${at}` };
const before = { id: "last", name: "wsctl example.com 1969-10-01T00:00:00.000Z", isShown: false };

const installing = ["install_ssl", { domain: "example.com", cert: bought.certificate, key, cabundle: bought.above }];
const naming = [
  ["set_key_friendly_name", { id: "key_of_next", new_friendly_name: named.name }],
  ["set_cert_friendly_name", { friendly_name: "example.com", new_friendly_name: named.name }],
];
const removing = [
  ["delete_key", { friendly_name: before.name }],
  ["delete_cert", { friendly_name: before.name }],
];

layer(database())("A certificate that was bought, at cPanel", (it) => {
  it.effect("is installed as the user of the account, and gets a name with its key", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(0);
      const { asked, certificates, received } = yield* open({ kept: [fresh] });
      yield* certificates.install(account, bought);
      assert.deepStrictEqual(yield* asked, [installing, ["list_certs", {}], ...naming]);
      for (const { method, url } of yield* received) {
        assert.strictEqual(method, "POST");
        assert.strictEqual(url.search, "?api.version=1");
      }
      const alone = yield* open({ kept: [named] });
      yield* alone.certificates.install(account, { ...bought, above: "" });
      const [first] = yield* alone.asked;
      assert.deepStrictEqual(first, ["install_ssl", { domain: "example.com", cert: bought.certificate, key }]);
    }),
  );

  it.effect("takes the place of the one before, which goes with its key, and of no other", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(0);
      const others = [
        { id: "own", name: "my certificate", isShown: false },
        { id: "auto", name: "example.com AutoSSL", isShown: false },
        { id: "neighbour", name: `wsctl example.com.au ${at}`, isShown: false },
        // The customer has another website show it.
        { id: "shared", name: "wsctl example.com 1969-07-01T00:00:00.000Z", isShown: true },
      ];
      const { asked, certificates } = yield* open({ kept: [...others, before, fresh] });
      yield* certificates.install(account, bought);
      assert.deepStrictEqual(yield* asked, [installing, ["list_certs", {}], ...removing, ...naming]);
    }),
  );

  it.effect("is the same one if it is installed again", () =>
    Effect.gen(function* () {
      const { asked, certificates } = yield* open({ kept: [named] });
      yield* certificates.install(account, bought);
      assert.deepStrictEqual(yield* asked, [installing, ["list_certs", {}]]);
    }),
  );

  it.effect("is at work also if cPanel does not tidy up", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(0);
      // An earlier attempt has deleted the key, and was cut off.
      const half = yield* open({ kept: [before, fresh], refused: ["delete_key"] });
      yield* half.certificates.install(account, bought);
      assert.deepStrictEqual(yield* half.asked, [installing, ["list_certs", {}], ...removing, ...naming]);
      const closed = yield* open({ refused: ["list_certs"] });
      yield* closed.certificates.install(account, bought);
    }),
  );

  it.effect("is not if cPanel refuses it, whose words do not repeat the key", () =>
    Effect.gen(function* () {
      const reply = yield* told(0, null, [`The key does not match the certificate: ${String.trim(key)}`]);
      const { asked, certificates } = yield* open({ installing: reply });
      assert.deepStrictEqual(yield* failureOf(certificates.install(account, bought)), {
        reason: "Refused",
        detail: "The key does not match the certificate: ••••••••",
      });
      assert.lengthOf(yield* asked, 1);
    }),
  );
});
