import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Redacted } from "effect";

import { type Answers, clientOf, fault, open, told, websiteOf } from "./played.ts";

const { account } = Panels;
const password = Redacted.make("a long secret phrase");

const opened = Effect.fnUntraced(function* (answers: Answers = {}) {
  const { changes, panel } = yield* open(answers);
  const { databases, ftp, php, schedule } = yield* Effect.orDie(Effect.fromNullishOr(panel.tools));
  assert(databases !== undefined && ftp !== undefined && php !== undefined && schedule !== undefined);
  return { changes, databases, ftp, php, schedule };
});

const shop = { database_id: "61", database_name: "joshop_shop", database_user_id: "71", database_user: "joshop_shop" };
const blog = { ...shop, database_id: "62", database_name: "joshop_blog" };
const orphan = { database_id: "63", database_name: "joshop_old", database_user_id: null, database_user: null };

layer(database())("The tools of ISPConfig", (it) => {
  it.effect("list, make and delete databases, and keep a user that gets into another one", () =>
    Effect.gen(function* () {
      const { changes, databases } = yield* opened({
        client_get: told(clientOf({ limit_database: "-1" })),
        sites_database_get_all_by_user: told([shop, blog, orphan]),
        databasequota_get_by_user: told([{ database_id: "61", used_raw: "2097152" }]),
      });
      assert.deepStrictEqual(yield* databases.all(account), {
        databases: [
          { name: "joshop_shop", users: ["joshop_shop"], usedMegabytes: 2 },
          { name: "joshop_blog", users: ["joshop_shop"], usedMegabytes: null },
          { name: "joshop_old", users: [], usedMegabytes: null },
        ],
        naming: { before: "joshop_", after: "" },
        host: "localhost",
      });
      yield* databases.add(account, { name: "wiki", password });
      yield* databases.remove(account, "joshop_blog", []);
      yield* databases.remove(account, "joshop_old", []);
      yield* databases.setPassword(account, "joshop_shop", password);
      const [user, made, ...rest] = yield* changes;
      assert.deepStrictEqual(user, [
        "sites_database_user_add",
        {
          client_id: 5,
          params: { server_id: 0, database_user: "joshop_wiki", database_password: "a long secret phrase" },
        },
      ]);
      assert.strictEqual(made?.[0], "sites_database_add");
      assert.containsSubset(made?.[1], {
        client_id: 5,
        params: {
          server_id: 3,
          parent_domain_id: 11,
          database_name: "joshop_wiki",
          database_user_id: 21,
          remote_access: "n",
        },
      });
      assert.deepStrictEqual(rest, [
        ["sites_database_delete", { primary_id: 62 }],
        ["sites_database_delete", { primary_id: 63 }],
        [
          "sites_database_user_update",
          { client_id: 5, primary_id: 71, params: { database_password: "a long secret phrase" } },
        ],
      ]);

      const alone = yield* opened({ sites_database_get_all_by_user: told([shop]) });
      yield* alone.databases.remove(account, "joshop_shop", ["joshop_shop"]);
      assert.deepStrictEqual(yield* alone.changes, [
        ["sites_database_delete", { primary_id: 61 }],
        ["sites_database_user_delete", { primary_id: 71 }],
      ]);
    }),
  );

  it.effect("leave no user behind whose database was not made, and make none beyond the template", () =>
    Effect.gen(function* () {
      const taken = fault("data_processing_error", "The name is taken.");
      const failing = yield* opened({ sites_database_add: taken });
      assert.deepStrictEqual(yield* failureOf(failing.databases.add(account, { name: "shop", password })), {
        reason: "Refused",
        detail: "The name is taken.",
      });
      const [, , last] = yield* failing.changes;
      assert.deepStrictEqual(last, ["sites_database_user_delete", { primary_id: 21 }]);

      const full = yield* opened({ sites_database_get_all_by_user: told([shop, blog]) });
      assert.deepStrictEqual(yield* failureOf(full.databases.add(account, { name: "wiki", password })), {
        reason: "Refused",
        detail: "The client template does not allow more of these.",
      });
      assert.deepStrictEqual(yield* full.changes, []);
    }),
  );

  it.effect("let users for FTP get to folders of the website only", () =>
    Effect.gen(function* () {
      const { changes, ftp } = yield* opened({
        sites_ftp_user_get: told([
          { ftp_user_id: "81", username: "joshop_photos", dir: "/var/www/clients/client5/web11/web/photos" },
          { ftp_user_id: "82", username: "joshop_all", dir: "/var/www/clients/client5/web11" },
        ]),
      });
      assert.deepStrictEqual(yield* ftp.all(account), {
        accounts: [
          { username: "joshop_photos", folder: "/web/photos" },
          { username: "joshop_all", folder: "/" },
        ],
        naming: { before: "joshop_", after: "" },
      });
      yield* ftp.add(account, { name: "images", folder: "shop/images", password });
      yield* ftp.setPassword(account, "joshop_photos", password);
      yield* ftp.remove(account, "joshop_photos");
      yield* ftp.remove(account, "joshop_gone");
      const [made, ...rest] = yield* changes;
      assert.strictEqual(made?.[0], "sites_ftp_user_add");
      assert.containsSubset(made?.[1], {
        client_id: 5,
        params: {
          server_id: 2,
          parent_domain_id: 11,
          username: "joshop_images",
          uid: "web11",
          gid: "client5",
          dir: "/var/www/clients/client5/web11/web/shop/images",
        },
      });
      assert.deepStrictEqual(rest, [
        ["sites_ftp_user_update", { client_id: 0, primary_id: 81, params: { password: "a long secret phrase" } }],
        ["sites_ftp_user_delete", { primary_id: 81 }],
      ]);
    }),
  );

  it.effect("choose the PHP of the website, unless it runs without", () =>
    Effect.gen(function* () {
      const { changes, php } = yield* opened({
        sites_web_domain_get: told([websiteOf({ server_php_id: "4" })]),
        server_get_php_versions: told([
          { server_php_id: "4", name: "PHP 8.3" },
          { server_php_id: "5", name: "PHP 8.4" },
        ]),
      });
      assert.deepStrictEqual(yield* php.read(account), {
        current: "4",
        versions: [
          { id: "0", name: "PHP" },
          { id: "4", name: "PHP 8.3" },
          { id: "5", name: "PHP 8.4" },
        ],
      });
      yield* php.choose(account, "5");
      assert.deepStrictEqual(yield* changes, [
        ["sites_web_domain_update", { client_id: 0, primary_id: 11, params: { server_php_id: 5 } }],
      ]);
      const none = yield* opened({ sites_web_domain_get: told([websiteOf({ php: "no" })]) });
      assert.deepStrictEqual(yield* none.php.read(account), { current: null, versions: [] });
    }),
  );

  it.effect("have cron do what the template allows, and no more often", () =>
    Effect.gen(function* () {
      const task = {
        id: "91",
        run_min: "0",
        run_hour: "3",
        run_mday: "*",
        run_month: "*",
        run_wday: "*",
        command: "https://example.com/cron.php",
      };
      const { changes, schedule } = yield* opened({ sites_cron_get: told([task]) });
      assert.deepStrictEqual(yield* schedule.all(account), [
        { id: "91", schedule: "0 3 * * *", command: "https://example.com/cron.php" },
      ]);
      const command = "https://example.com/cron.php";
      const address = Redacted.make(command);
      yield* schedule.add(account, { schedule: "*/15 * * * *", command: address });
      yield* schedule.remove(account, "91");
      const [made, removed] = yield* changes;
      assert.strictEqual(made?.[0], "sites_cron_add");
      assert.containsSubset(made?.[1], {
        client_id: 5,
        params: { server_id: 2, parent_domain_id: 11, run_min: "*/15", run_hour: "*", type: "url", command },
      });
      assert.deepStrictEqual(removed, ["sites_cron_delete", { cron_id: 91 }]);

      // Each of these has two times that are less than five minutes apart, the last one from one hour to the next.
      for (const often of ["* * * * *", "*/2 * * * *", "0,3 * * * *", "10-12 * * * *", "1,58 * * * *"]) {
        assert.deepStrictEqual(yield* failureOf(schedule.add(account, { schedule: often, command: address })), {
          reason: "Refused",
          detail: "The client template lets a task run every 5 minutes at most.",
        });
      }
      const script = Redacted.make("php x.php");
      assert.deepStrictEqual(yield* failureOf(schedule.add(account, { schedule: "0 3 * * *", command: script })), {
        reason: "Refused",
        detail: "The client template allows only tasks that open an address.",
      });
      const free = yield* opened({
        sites_cron_get: told([]),
        client_get: told(clientOf({ limit_cron_type: "chrooted" })),
      });
      yield* free.schedule.add(account, { schedule: "0-999999999 3 * * *", command: address }).pipe(Effect.flip);
      yield* free.schedule.add(account, { schedule: "0 3 * * *", command: script });
      const [jailed] = yield* free.changes;
      assert.containsSubset(jailed?.[1], { params: { type: "chrooted", command: "php x.php" } });
    }),
  );
});
