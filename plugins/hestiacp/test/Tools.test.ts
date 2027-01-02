import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Predicate, Record, Redacted, String } from "effect";

import { hestiacp } from "../src/HestiaCP.ts";

const { account, play, server } = Panels;

const answer = (body = "", code = 0): Reply => ({ headers: { "Hestia-Exit-Code": `${code}` }, body });

const commandOf = ({ body }: Received): ReadonlyArray<string> => {
  const parameters = Record.fromEntries(new URLSearchParams(body));
  return [
    parameters["cmd"] ?? "",
    ...Array.takeWhile(
      Array.makeBy(8, (index) => parameters[`arg${index + 1}`]),
      Predicate.isNotUndefined,
    ),
  ];
};

/** The tools of a HestiaCP that lists what is given for each command, and the commands that change something. */
const open = Effect.fnUntraced(function* (
  lists: Readonly<Record<string, string>>,
  refusals: Readonly<Record<string, string>> = {},
) {
  const { driver, received } = yield* play(hestiacp, (request) => {
    const [command = ""] = commandOf(request);
    return command in refusals ? answer(refusals[command], 2) : answer(lists[command]);
  });
  const { tools } = yield* driver.open(server, { package: "default", ip: "" });
  assert(tools?.databases !== undefined && tools.ftp !== undefined);
  assert(tools.php !== undefined && tools.schedule !== undefined);
  const { databases, ftp, php, schedule } = tools;
  return {
    changes: Effect.map(received, (all) =>
      Array.filter(Array.map(all, commandOf), ([command = ""]) => !String.startsWith("v-list")(command)),
    ),
    databases,
    ftp,
    php,
    schedule,
  };
});

const password = Redacted.make("a long secret phrase");
const fromFile = Redacted.make("/tmp/of-the-server");

const databaseOf = (user: string) =>
  `{"DBUSER":"${user}","HOST":"localhost","TYPE":"mysql","CHARSET":"UTF8MB4","U_DISK":"3","SUSPENDED":"no"}`;
const website = (users: string, paths: string, backend = "PHP-8_3") =>
  `{"example.com":{"DOCUMENT_ROOT":"/home/joshop/web/example.com/public_html/","FTP_USER":"${users}","FTP_PATH":"${paths}","BACKEND":"${backend}"}}`;

layer(database())("What a website is made of at HestiaCP", (it) => {
  it.effect("has databases, whose users are found by what they get into", () =>
    Effect.gen(function* () {
      const { changes, databases } = yield* open({
        "v-list-databases": `{"joshop_blog":${databaseOf("joshop_all")},"joshop_shop":${databaseOf("joshop_shop")},"joshop_old":${databaseOf("joshop_all")}}`,
      });
      assert.deepStrictEqual(yield* databases.all(account), {
        databases: [
          { name: "joshop_blog", users: ["joshop_all"], usedMegabytes: 3 },
          { name: "joshop_shop", users: ["joshop_shop"], usedMegabytes: 3 },
          { name: "joshop_old", users: ["joshop_all"], usedMegabytes: 3 },
        ],
        naming: { before: "joshop_", after: "" },
        host: "localhost",
      });
      yield* databases.add(account, { name: "news", password });
      yield* databases.setPassword(account, "joshop_all", password);
      yield* databases.remove(account, "joshop_shop", ["joshop_shop"]);
      assert.strictEqual(
        (yield* failureOf(databases.add(account, { name: "x", password: fromFile }))).reason,
        "Refused",
      );
      assert.deepStrictEqual(yield* changes, [
        ["v-add-database", "joshop", "news", "news", "a long secret phrase"],
        ["v-change-database-password", "joshop", "joshop_blog", "a long secret phrase"],
        ["v-change-database-password", "joshop", "joshop_old", "a long secret phrase"],
        ["v-delete-database", "joshop", "joshop_shop"],
      ]);
      const none = yield* open({ "v-list-databases": "{\n}" });
      assert.deepStrictEqual((yield* none.databases.all(account)).databases, []);
    }),
  );

  it.effect("has accounts for FTP that get to a folder of the website", () =>
    Effect.gen(function* () {
      const { changes, ftp } = yield* open({
        "v-list-web-domain": website("joshop_all:joshop_blog", ":/public_html/blog"),
      });
      assert.deepStrictEqual(yield* ftp.all(account), {
        accounts: [
          { username: "joshop_all", folder: "/" },
          { username: "joshop_blog", folder: "/public_html/blog" },
        ],
        naming: { before: "joshop_", after: "" },
      });
      yield* ftp.add(account, { name: "writer", folder: "", password });
      yield* ftp.add(account, { name: "shop", folder: "shop/new", password });
      yield* ftp.setPassword(account, "joshop_shop", password);
      yield* ftp.remove(account, "joshop_shop");
      const its = ["joshop", "example.com"];
      assert.deepStrictEqual(yield* changes, [
        ["v-add-web-domain-ftp", ...its, "writer", "a long secret phrase", "public_html"],
        ["v-add-web-domain-ftp", ...its, "shop", "a long secret phrase", "public_html/shop/new"],
        ["v-change-web-domain-ftp-password", ...its, "joshop_shop", "a long secret phrase"],
        ["v-delete-web-domain-ftp", ...its, "joshop_shop"],
      ]);
      const none = yield* open({ "v-list-web-domain": website("", "") });
      assert.deepStrictEqual((yield* none.ftp.all(account)).accounts, []);
    }),
  );

  it.effect("runs with a version of PHP, which is a template of the server", () =>
    Effect.gen(function* () {
      const templates = '["PHP-7_4","PHP-8_3","default","no-php"]';
      const { changes, php } = yield* open({
        "v-list-web-domain": website("", ""),
        "v-list-web-templates-backend": templates,
      });
      const versions = [
        { id: "PHP-7_4", name: "PHP 7.4" },
        { id: "PHP-8_3", name: "PHP 8.3" },
      ];
      assert.deepStrictEqual(yield* php.read(account), { current: "PHP-8_3", versions });
      yield* php.choose(account, "PHP-7_4");
      assert.deepStrictEqual(yield* changes, [["v-change-web-domain-backend-tpl", "joshop", "example.com", "PHP-7_4"]]);
      const plain = yield* open({
        "v-list-web-domain": website("", "", "default"),
        "v-list-web-templates-backend": templates,
      });
      assert.deepStrictEqual(yield* plain.php.read(account), { current: null, versions });
    }),
  );

  it.effect("has tasks, whose commands stay readable", () =>
    Effect.gen(function* () {
      const { changes, schedule } = yield* open({
        "v-list-cron-jobs": `{"3":{"MIN":"*/5","HOUR":"*","DAY":"*","MONTH":"*","WDAY":"1","CMD":"php \\"a b.php\\"","JOB":"3","SUSPENDED":"no"}}`,
      });
      assert.deepStrictEqual(yield* schedule.all(account), [
        { id: "3", schedule: "*/5 * * * 1", command: 'php "a b.php"' },
      ]);
      yield* schedule.add(account, { schedule: "0 3 * * *", command: Redacted.make("php cron.php") });
      yield* schedule.remove(account, "3");
      const unreadable = schedule.add(account, { schedule: "0 3 * * *", command: Redacted.make("printf a\\n") });
      assert.strictEqual((yield* failureOf(unreadable)).reason, "Refused");
      // A command can have a password in it, and HestiaCP repeats one that it does not like.
      const command = "curl -u jo:a-long-secret-phrase https://example.com/run";
      const strict = yield* open({}, { "v-add-cron-job": `Error: invalid cron_command format :: ${command}` });
      const secret = { schedule: "0 3 * * *", command: Redacted.make(command) };
      assert.deepStrictEqual(yield* failureOf(strict.schedule.add(account, secret)), {
        reason: "Refused",
        detail: "Error: invalid cron_command format :: •••••••• (code 2)",
      });
      assert.deepStrictEqual(yield* changes, [
        ["v-add-cron-job", "joshop", "0", "3", "*", "*", "*", "php cron.php"],
        ["v-delete-cron-job", "joshop", "3"],
      ]);
    }),
  );
});
