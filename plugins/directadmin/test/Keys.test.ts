import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import { directadmin } from "../src/DirectAdmin.ts";

const { account, play, server } = Panels;

const open = Effect.fnUntraced(function* (answers: Panels.Answers) {
  const { calls, driver, received } = yield* play(directadmin, answers);
  const { keys } = yield* driver.open(server, { package: "basic", ip: "", reseller: false });
  assert(keys !== undefined);
  return { calls, keys, received };
});

const mayEnter = { CMD_API_SHOW_USER_CONFIG: { body: "ssh=ON&domain=example.com" } };
const options = '"key_options":{"from":"value"}';
const fingerprint = "07:af:73:de:8f:ab:59:d3:f7:49:50:72:c1:48:51:1d";

layer(database())("The SSH keys at DirectAdmin", (it) => {
  it.effect("are those that get into the account of the user, who alone is asked", () =>
    Effect.gen(function* () {
      const entry = `{"comment":"jo laptop","data":"AAAA","fingerprint":"${fingerprint}","keysize":"256","type":"ssh-ed25519"}`;
      const { calls, keys, received } = yield* open({
        ...mayEnter,
        CMD_SSH_KEYS: { body: `{"authorized_keys":{"${fingerprint}":${entry}},${options}}` },
        CMD_API_SSH_KEYS: { body: "error=0&text=Done" },
      });
      assert.deepStrictEqual(yield* keys.all(account), [
        { id: fingerprint, name: "jo laptop", addedAt: null, said: { key: "ssh-ed25519 AAAA" } },
      ]);
      yield* keys.add(account, { key: "ssh-ed25519 BBBB", name: "phone" });
      yield* keys.remove(account, fingerprint);
      assert.deepStrictEqual((yield* calls).slice(1), [
        ["CMD_SSH_KEYS", { json: "yes", enabled_users: "no" }],
        ["CMD_API_SSH_KEYS", { action: "authorize", type: "paste", text: "ssh-ed25519 BBBB phone" }],
        ["CMD_API_SSH_KEYS", { action: "delete", type: "authorized_keys", select0: fingerprint }],
      ]);
      const [, ...others] = yield* received;
      for (const { headers } of others) {
        assert.strictEqual(headers["authorization"], `Basic ${btoa("reseller|joshop:TOKEN123")}`);
      }
    }),
  );

  it.effect("are of no use without SSH, and an error is no empty list", () =>
    Effect.gen(function* () {
      const closed = yield* open({ CMD_API_SHOW_USER_CONFIG: { body: "ssh=OFF&domain=example.com" } });
      assert.isNull(yield* closed.keys.all(account));
      const empty = yield* open({ ...mayEnter, CMD_SSH_KEYS: { body: `{${options}}` } });
      assert.deepStrictEqual(yield* empty.keys.all(account), []);
      const broken = yield* open({ ...mayEnter, CMD_SSH_KEYS: { body: '{"error":"Cannot read the file"}' } });
      assert.strictEqual((yield* failureOf(broken.keys.all(account))).reason, "Unreachable");
    }),
  );
});
