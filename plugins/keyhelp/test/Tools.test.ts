import { assert, layer } from "@effect/vitest";
import { database, failureOf, json, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted, Schema, String } from "effect";

import { keyhelp } from "../src/KeyHelp.ts";

const { account, play, server } = Panels;
const password = Redacted.make("a long secret phrase");
/** What is asked for, below the address of the interface. */
const pathOf = ({ pathname }: URL) => String.replace("/api/v2", "")(pathname);

const Body = Schema.fromJsonString(Schema.Json);

const free = { value: 0, max: -1 };
const plenty: Schema.Json = {
  disk_space: free,
  traffic: free,
  domains: free,
  email_accounts: free,
  email_addresses: free,
  email_forwardings: free,
  databases: free,
  ftp_users: free,
  scheduled_tasks: free,
};

const site = (target: string, isForwarding = false, owner = 5): Reply =>
  json({
    id: 11,
    id_user: owner,
    domain: "example.com",
    is_subdomain: false,
    is_system_domain: false,
    php_version: "8.3",
    target: { target, is_forwarding: isForwarding },
  });

/** The tools of a KeyHelp, and the changes that were ordered from it. */
const open = Effect.fnUntraced(function* (answers: Readonly<Record<string, Reply>> = {}) {
  const all: Readonly<Record<string, Reply>> = {
    "GET /clients/name/joshop": json({
      id: 5,
      username: "joshop",
      email: "jo@example.org",
      is_suspended: false,
      created_at: "2026-08-15T11:29:13+02:00",
      contact_data: { first_name: "", last_name: "Jo", company: "" },
      permissions: { email_catchall: true, ftp: true },
    }),
    "GET /clients/name/joshop/stats": json(plenty),
    "GET /domains/name/example.com": site("example.com"),
    ...answers,
  };
  const { driver, received } = yield* play(
    keyhelp,
    ({ method, url }) => all[`${method} ${pathOf(url)}`] ?? json({ id: 9 }),
  );
  const { tools } = yield* driver.open(server, { plan: "Small" });
  assert(tools?.databases !== undefined && tools.ftp !== undefined);
  assert(tools.php !== undefined && tools.schedule !== undefined);
  const { databases, ftp, php, schedule } = tools;
  return {
    databases,
    ftp,
    php,
    received,
    schedule,
    changes: Effect.flatMap(received, (requests) =>
      Effect.forEach(
        Array.filter(requests, ({ method }) => method !== "GET"),
        Effect.fnUntraced(function* ({ body, method, url }) {
          const what = `${method} ${pathOf(url)}`;
          return body === "" ? [what] : [what, yield* Effect.orDie(Schema.decodeEffect(Body)(body))];
        }),
      ),
    ),
  };
});

layer(database())("What a website at KeyHelp is made of", (it) => {
  it.effect("has databases, each with a user of its own", () =>
    Effect.gen(function* () {
      const { changes, databases, received } = yield* open({
        "GET /clients/name/joshop/resources": json({
          databases: [{ id: 3, database_name: "joshop_blog", database_username: "joshop_b", size: 2 * 1024 ** 2 }],
        }),
      });
      assert.deepStrictEqual(yield* databases.all(account), {
        databases: [{ name: "joshop_blog", users: ["joshop_b"], usedMegabytes: 2 }],
        naming: { before: "joshop_", after: "" },
        host: "localhost",
      });
      const [asked] = yield* received;
      assert.strictEqual(asked?.url.searchParams.get("databases"), "true");
      assert.strictEqual(asked?.url.searchParams.get("emails"), "false");
      yield* databases.add(account, { name: "shop", password });
      yield* databases.setPassword(account, "joshop_b", password);
      yield* databases.remove(account, "joshop_blog", ["joshop_b"]);
      assert.deepStrictEqual(yield* changes, [
        [
          "POST /databases",
          {
            id_user: 5,
            database_name: "joshop_shop",
            database_username: "joshop_shop",
            password: "a long secret phrase",
          },
        ],
        ["PUT /databases/3", { password: "a long secret phrase" }],
        ["DELETE /databases/name/joshop_blog"],
      ]);
    }),
  );

  it.effect("has users for FTP, who see a folder of the website", () =>
    Effect.gen(function* () {
      const { changes, ftp } = yield* open({
        "GET /clients/name/joshop/resources": json({
          ftp_users: [{ username: "joshop_all", home_directory: "/www/" }],
        }),
      });
      assert.deepStrictEqual(yield* ftp.all(account), {
        accounts: [{ username: "joshop_all", folder: "/www/" }],
        naming: { before: "joshop_", after: "" },
      });
      yield* ftp.add(account, { name: "press", folder: "blog/images", password });
      yield* ftp.setPassword(account, "joshop_all", password);
      yield* ftp.remove(account, "joshop_all");
      assert.deepStrictEqual(yield* changes, [
        [
          "POST /ftp-users",
          {
            id_user: 5,
            username: "joshop_press",
            home_directory: "/www/example.com/blog/images/",
            password: "a long secret phrase",
          },
        ],
        ["PUT /ftp-users/name/joshop_all", { password: "a long secret phrase" }],
        ["DELETE /ftp-users/name/joshop_all"],
      ]);
      const elsewhere = yield* open({ "GET /domains/name/example.com": site("https://example.org", true) });
      assert.deepStrictEqual(yield* failureOf(elsewhere.ftp.add(account, { name: "press", folder: "", password })), {
        reason: "Refused",
        detail: "KeyHelp serves no files for this domain.",
      });
    }),
  );

  it.effect("runs with one of the versions of PHP, or with that of the server", () =>
    Effect.gen(function* () {
      const { changes, php } = yield* open({
        "GET /server": json({
          components: { php: "8.2.24" },
          additional_php_interpreters: [{ version: "8.3", version_full: "8.3.12" }],
        }),
      });
      assert.deepStrictEqual(yield* php.read(account), {
        current: "8.3",
        versions: [
          { id: "server", name: "PHP 8.2.24" },
          { id: "8.3", name: "PHP 8.3" },
        ],
      });
      yield* php.choose(account, "server");
      yield* php.choose(account, "8.3");
      assert.deepStrictEqual(yield* changes, [
        ["PUT /domains/name/example.com", { php_version: "" }],
        ["PUT /domains/name/example.com", { php_version: "8.3" }],
      ]);
    }),
  );

  it.effect("leaves a domain alone that another client has by now", () =>
    Effect.gen(function* () {
      // KeyHelp finds a domain by its name, whoever has it: the client may have deleted it, and another one added it.
      const { changes, ftp, php } = yield* open({
        "GET /domains/name/example.com": site("example.com", false, 6),
        "GET /server": json({ components: { php: "8.2.24" }, additional_php_interpreters: [] }),
      });
      const refusal = { reason: "Refused", detail: "KeyHelp has this domain for another client." };
      assert.deepStrictEqual(yield* failureOf(php.read(account)), refusal);
      assert.deepStrictEqual(yield* failureOf(php.choose(account, "8.3")), refusal);
      assert.deepStrictEqual(yield* failureOf(ftp.add(account, { name: "press", folder: "", password })), refusal);
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("has tasks, which run as the client and not as the server", () =>
    Effect.gen(function* () {
      const { changes, schedule } = yield* open({
        "GET /clients/name/joshop/resources": json({
          scheduled_tasks: [
            {
              id: 4,
              command: "php cron.php",
              schedule: { minute: "10", hour: "*/6", day_of_month: "*", month: "*", day_of_week: "*" },
            },
          ],
        }),
      });
      assert.deepStrictEqual(yield* schedule.all(account), [
        { id: "4", schedule: "10 */6 * * *", command: "php cron.php" },
      ]);
      yield* schedule.add(account, { schedule: "0 3 * * 1", command: Redacted.make("php weekly.php") });
      yield* schedule.remove(account, "4");
      assert.deepStrictEqual(yield* changes, [
        [
          "POST /scheduled-tasks",
          {
            id_user: 5,
            type: "exec",
            command: "php weekly.php",
            notify: "never",
            schedule: { minute: "0", hour: "3", day_of_month: "*", month: "*", day_of_week: "1" },
          },
        ],
        ["DELETE /scheduled-tasks/4"],
      ]);
    }),
  );
});
