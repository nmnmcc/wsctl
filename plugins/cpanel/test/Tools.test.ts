import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted, Schema, Struct } from "effect";

import { cpanel } from "../src/CPanel.ts";

const { account, play, server } = Panels;

const product = {
  package: "basic",
  dedicatedIp: false,
  reseller: false,
  resellerAccounts: null,
  resellerDiskGigabytes: null,
  resellerTrafficGigabytes: null,
  oversell: false,
  keepDns: false,
};

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const encode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

/** What UAPI answers through WHM. */
const told = (data: unknown): Reply => ({
  body: encode({
    metadata: { version: 1, result: 1, reason: "OK" },
    data: { uapi: { status: 1, errors: null, data } },
  }),
});
const refusing = (reason: string): Reply => ({
  body: encode({
    metadata: { version: 1, result: 1, reason: "OK" },
    data: { uapi: { status: 0, errors: [reason], data: null } },
  }),
});

/** What the older interface answers, which has nothing around it. */
const cron = (data: unknown): Reply => ({
  body: encode({ cpanelresult: { apiversion: 2, data, event: { result: 1 } } }),
});

/** The tools of a panel that answers each function with what is given for it, and every other one with nothing. */
const open = Effect.fnUntraced(function* (answers: Readonly<Record<string, Reply>>) {
  const { calls, driver } = yield* play(cpanel, {
    uapi_cpanel: ({ body }) => answers[new URLSearchParams(body).get("cpanel.function") ?? ""] ?? told(null),
    cpanel: ({ body }) =>
      answers[new URLSearchParams(body).get("cpanel_jsonapi_func") ?? ""] ?? cron([{ status: 1, statusmsg: "done" }]),
  });
  const { tools } = yield* driver.open(server, product);
  assert(tools !== undefined);
  /** The functions that were asked for, with what they were told. */
  const asked = Effect.map(
    calls,
    Array.map(([, parameters]) => {
      const {
        "cpanel.function": newer,
        "cpanel.module": module,
        "cpanel.user": _user,
        cpanel_jsonapi_func: older,
        cpanel_jsonapi_apiversion: _version,
        cpanel_jsonapi_module: of,
        cpanel_jsonapi_user: _of,
        ...rest
      } = parameters;
      return [`${module ?? of}::${newer ?? older}`, rest] as const;
    }),
  );
  return { asked, tools };
});

const password = Redacted.make("s3cret&=x");

/** An account for FTP as cPanel tells it. */
const listed = (accttype: string, login: string, reldir: string) => ({
  accttype,
  login,
  reldir,
  diskquota: "unlimited",
});

layer(database())("What a website is made of at cPanel", (it) => {
  it.effect("has databases, each with a user of the same name", () =>
    Effect.gen(function* () {
      const { asked, tools } = yield* open({
        get_restrictions: told({ prefix: "joshop_", max_database_name_length: 64 }),
        locate_server: told({ is_remote: 1, remote_host: "db.example.net" }),
        list_databases: told([{ database: "joshop_blog", disk_usage: 3_145_728, users: ["joshop_blog"] }]),
      });
      const { databases } = tools;
      assert(databases !== undefined);
      assert.deepStrictEqual(yield* databases.all(account), {
        databases: [{ name: "joshop_blog", users: ["joshop_blog"], usedMegabytes: 3 }],
        naming: { before: "joshop_", after: "" },
        host: "db.example.net",
      });
      const before = (yield* asked).length;
      yield* databases.add(account, { name: "shop", password });
      yield* databases.setPassword(account, "joshop_shop", password);
      yield* databases.remove(account, "joshop_shop", ["joshop_shop"]);
      const both = { user: "joshop_shop", database: "joshop_shop" };
      assert.deepStrictEqual(Array.drop(yield* asked, before), [
        ["Mysql::get_restrictions", {}],
        ["Mysql::create_database", { name: "joshop_shop" }],
        ["Mysql::create_user", { name: "joshop_shop", password: "s3cret&=x" }],
        ["Mysql::set_privileges_on_database", { ...both, privileges: "ALL PRIVILEGES" }],
        ["Mysql::set_password", { user: "joshop_shop", password: "s3cret&=x" }],
        ["Mysql::delete_database", { name: "joshop_shop" }],
        ["Mysql::delete_user", { name: "joshop_shop" }],
      ]);
    }),
  );

  it.effect("keeps no database that nobody gets into", () =>
    Effect.gen(function* () {
      const { asked, tools } = yield* open({
        get_restrictions: told({ prefix: null }),
        create_user: refusing("The password is too weak."),
      });
      const { databases } = tools;
      assert(databases !== undefined);
      assert.deepStrictEqual(yield* failureOf(databases.add(account, { name: "shop", password })), {
        reason: "Refused",
        detail: "The password is too weak.",
      });
      assert.deepStrictEqual(Array.map(yield* asked, Struct.get(0)), [
        "Mysql::get_restrictions",
        "Mysql::create_database",
        "Mysql::create_user",
        "Mysql::delete_database",
      ]);
    }),
  );

  it.effect("has accounts for FTP beside its own one", () =>
    Effect.gen(function* () {
      const { asked, tools } = yield* open({
        list_ftp_with_disk: told([
          listed("main", "joshop", ""),
          listed("logaccess", "joshop_logs", "logs"),
          listed("sub", "designer@example.com", "public_html/blog"),
        ]),
      });
      const { ftp } = tools;
      assert(ftp !== undefined);
      assert.deepStrictEqual(yield* ftp.all(account), {
        accounts: [{ username: "designer@example.com", folder: "public_html/blog" }],
        naming: { before: "", after: "@example.com" },
      });
      yield* ftp.add(account, { name: "writer", folder: "", password });
      yield* ftp.add(account, { name: "designer", folder: "blog", password });
      yield* ftp.setPassword(account, "designer@example.com", password);
      yield* ftp.remove(account, "designer@example.com");
      const designer = { user: "designer", domain: "example.com" };
      const added = { domain: "example.com", pass: "s3cret&=x", quota: "0" };
      assert.deepStrictEqual(Array.drop(yield* asked, 1), [
        ["Ftp::add_ftp", { ...added, user: "writer", homedir: "public_html" }],
        ["Ftp::add_ftp", { ...added, user: "designer", homedir: "public_html/blog" }],
        ["Ftp::passwd", { ...designer, pass: "s3cret&=x" }],
        ["Ftp::delete_ftp", { ...designer, destroy: "0" }],
      ]);
    }),
  );

  it.effect("runs with one of the versions of PHP that the server has", () =>
    Effect.gen(function* () {
      const installed = told({ versions: ["ea-php82", "alt-php84", "custom"] });
      const at = (version: string) =>
        open({
          php_get_installed_versions: installed,
          php_get_vhost_versions: told([
            { vhost: "old.example.com", version: "ea-php56" },
            { vhost: "example.com", version },
          ]),
        });
      const { asked, tools } = yield* at("ea-php82");
      const { php } = tools;
      assert(php !== undefined);
      assert.deepStrictEqual(yield* php.read(account), {
        current: "ea-php82",
        versions: [
          { id: "ea-php82", name: "PHP 8.2" },
          { id: "alt-php84", name: "PHP 8.4" },
          { id: "custom", name: "custom" },
        ],
      });
      yield* php.choose(account, "alt-php84");
      assert.deepStrictEqual(Array.takeRight(yield* asked, 1), [
        ["LangPHP::php_set_vhost_versions", { vhost: "example.com", version: "alt-php84" }],
      ]);
      const gone = yield* at("ea-php56");
      assert.isNull((yield* gone.tools.php?.read(account) ?? Effect.succeed({ current: "" })).current);
    }),
  );

  it.effect("has tasks, each of which is found by what it says and not by where it stands", () =>
    Effect.gen(function* () {
      const line = { minute: "0", hour: "3", day: "*", month: "*", weekday: "1", command: "php cron.php" };
      const { asked, tools } = yield* open({
        listcron: cron([{ count: 2, linekey: "f32e", ...line }, { count: 4, linekey: "a11c", ...line }, { count: 5 }]),
      });
      const { schedule } = tools;
      assert(schedule !== undefined);
      assert.deepStrictEqual(yield* schedule.all(account), [
        { id: "f32e", schedule: "0 3 * * 1", command: "php cron.php" },
        { id: "a11c", schedule: "0 3 * * 1", command: "php cron.php" },
      ]);
      yield* schedule.add(account, { schedule: "0 3 * * 1", command: Redacted.make("php cron.php") });
      yield* schedule.remove(account, "a11c");
      yield* schedule.remove(account, "gone");
      assert.deepStrictEqual(Array.drop(yield* asked, 1), [
        ["Cron::add_line", line],
        ["Cron::listcron", {}],
        ["Cron::remove_line", { line: "4" }],
        ["Cron::listcron", {}],
      ]);
      const failing = yield* open({ add_line: cron([{ status: 0, statusmsg: "Cron is not for this account." }]) });
      assert.deepStrictEqual(
        yield* failureOf(
          failing.tools.schedule?.add(account, { schedule: "* * * * *", command: Redacted.make("php cron.php") }) ??
            Effect.void,
        ),
        { reason: "Refused", detail: "Cron is not for this account." },
      );
    }),
  );
});
