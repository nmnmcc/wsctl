import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Redacted, String } from "effect";

import { plesk } from "../src/Plesk.ts";

const { account: shop, play, server } = Panels;
const account = { ...shop, data: { webspaceId: "12" } };

const start = '<?xml version="1.0" encoding="UTF-8"?><packet>';
const done = (inner = "") => `<result><status>ok</status>${inner}</result>`;
const refusing = (text: string) =>
  `<result><status>error</status><errcode>1007</errcode><errtext>${text}</errtext></result>`;

/** A request without what is the same in all of them. */
const contentOf = ({ body }: { readonly body: string }) => String.slice(start.length, -"</packet>".length)(body);

const site = done(
  "<id>31</id><data><gen_info><name>example.com</name><webspace-id>12</webspace-id></gen_info><hosting><vrt_hst>" +
    "<property><name>php</name><value>true</value></property>" +
    "<property><name>php_handler_id</name><value>plesk-php83-fpm</value></property></vrt_hst></hosting></data>",
);

/** The tools of a Plesk that answers each operation with what is given for it, and the packets that change something. */
const open = Effect.fnUntraced(function* (answers: Readonly<Record<string, string>>) {
  const { driver, received } = yield* play(plesk, (request): Reply => {
    const packet = contentOf(request);
    const [, operator = "", operation = ""] = Option.getOrElse(
      String.match(/^<([\w-]+)><([\w-]+)/)(packet),
      (): ReadonlyArray<string> => [],
    );
    const results = answers[`${operator} ${operation}`] ?? done("<id>9</id>");
    return { body: `<packet><${operator}><${operation}>${results}</${operation}></${operator}></packet>` };
  });
  const { tools } = yield* driver.open(server, { plan: "Default Domain", ip: "", reseller: false });
  assert(tools?.databases !== undefined && tools.ftp !== undefined && tools.php !== undefined);
  const { databases, ftp, php } = tools;
  return {
    databases,
    ftp,
    php,
    changes: Effect.map(received, (all) =>
      Array.filter(Array.map(all, contentOf), (packet) => !/^<[\w-]+><get/.test(packet)),
    ),
  };
});

const password = Redacted.make("a long secret phrase");

const databaseNamed = (id: number, name: string) =>
  done(
    `<filter-id>12</filter-id><id>${id}</id><name>${name}</name><type>mysql</type><webspace-id>12</webspace-id><db-server-id>1</db-server-id>`,
  );
const userNamed = (id: number, login: string, of: number) =>
  done(`<filter-id>${of}</filter-id><id>${id}</id><login>${login}</login><db-id>${of}</db-id>`);

/** A way to run PHP. */
const handler = (id: string, shown: string, status: string, type = "fpm") =>
  done(
    `<id>${id}</id><display-name>${shown}</display-name><version>8.3</version><type>${type}</type><handler-status>${status}</handler-status>`,
  );

layer(database())("What a website is made of at Plesk", (it) => {
  it.effect("has databases, each of which takes its users along", () =>
    Effect.gen(function* () {
      const { changes, databases } = yield* open({
        "database get-db": databaseNamed(5, "blog") + databaseNamed(6, "shop"),
        "database get-db-users":
          userNamed(15, "blog", 5) + userNamed(16, "reports", 5) + done("<filter-id>6</filter-id>"),
        "db_server get": done("<id>1</id><data><host>db.example.net</host><port>3306</port></data>"),
        "database add-db": done("<id>7</id>"),
      });
      assert.deepStrictEqual(yield* databases.all(account), {
        databases: [
          { name: "blog", users: ["blog", "reports"], usedMegabytes: null },
          { name: "shop", users: [], usedMegabytes: null },
        ],
        naming: { before: "", after: "" },
        host: "db.example.net",
      });
      yield* databases.add(account, { name: "news", password });
      yield* databases.setPassword(account, "reports", password);
      yield* databases.remove(account, "blog", ["blog", "reports"]);
      assert.deepStrictEqual(yield* changes, [
        "<database><add-db><webspace-id>12</webspace-id><name>news</name><type>mysql</type></add-db></database>",
        "<database><add-db-user><db-id>7</db-id><login>news</login><password>a long secret phrase</password></add-db-user></database>",
        "<database><set-db-user><id>16</id><password>a long secret phrase</password></set-db-user></database>",
        "<database><del-db><filter><id>5</id></filter></del-db></database>",
      ]);
    }),
  );

  it.effect("keeps no database that nobody gets into, and is content without any", () =>
    Effect.gen(function* () {
      const taken = yield* open({
        "database add-db": done("<id>7</id>"),
        "database add-db-user": refusing("User already exists"),
      });
      assert.deepStrictEqual(yield* failureOf(taken.databases.add(account, { name: "news", password })), {
        reason: "Refused",
        detail: "User already exists (error 1007)",
      });
      assert.deepStrictEqual(
        Option.getOrNull(Array.last(yield* taken.changes)),
        "<database><del-db><filter><id>7</id></filter></del-db></database>",
      );
      const empty = yield* open({ "database get-db": done("<filter-id>12</filter-id>") });
      assert.deepStrictEqual(yield* empty.databases.all(account), {
        databases: [],
        naming: { before: "", after: "" },
        host: "localhost",
      });
    }),
  );

  it.effect("has accounts for FTP that get to a folder of the website", () =>
    Effect.gen(function* () {
      const { changes, ftp } = yield* open({
        "ftp-user get": `${done("<id>16</id><name>jenny</name><home/><webspace-id>12</webspace-id>")}${done("<id>17</id><name>designer</name><home>/httpdocs/blog</home><webspace-id>12</webspace-id>")}`,
      });
      assert.deepStrictEqual(yield* ftp.all(account), {
        accounts: [
          { username: "jenny", folder: "/" },
          { username: "designer", folder: "/httpdocs/blog" },
        ],
        naming: { before: "", after: "" },
      });
      yield* ftp.add(account, { name: "writer", folder: "shop", password });
      yield* ftp.setPassword(account, "writer", password);
      yield* ftp.remove(account, "writer");
      const secret = "<password>a long secret phrase</password>";
      assert.deepStrictEqual(yield* changes, [
        `<ftp-user><add><name>writer</name>${secret}<home>/httpdocs/shop</home><create-non-existent>true</create-non-existent><quota>-1</quota><permissions><read>true</read><write>true</write></permissions><webspace-id>12</webspace-id></add></ftp-user>`,
        `<ftp-user><set><filter><name>writer</name></filter><values>${secret}</values></set></ftp-user>`,
        "<ftp-user><del><filter><name>writer</name></filter></del></ftp-user>",
      ]);
    }),
  );

  it.effect("runs with a version of PHP, of which Plesk has several ways to run it", () =>
    Effect.gen(function* () {
      const { changes, php } = yield* open({
        "site get": site,
        "php-handler get":
          handler("plesk-php74-fpm", "7.4.33", "disabled") +
          handler("plesk-php83-fpm", "8.3.10", "enabled") +
          handler("plesk-php83-cgi", "8.3.10", "enabled", "cgi") +
          // Inside the web server PHP runs as the user of all websites, so no customer gets a website there.
          handler("module", "8.3.6", "enabled", "module"),
      });
      assert.deepStrictEqual(yield* php.read(account), {
        current: "plesk-php83-fpm",
        versions: [
          { id: "plesk-php83-fpm", name: "PHP 8.3.10 (plesk-php83-fpm)" },
          { id: "plesk-php83-cgi", name: "PHP 8.3.10 (plesk-php83-cgi)" },
        ],
      });
      yield* php.choose(account, "plesk-php83-cgi");
      assert.deepStrictEqual(yield* changes, [
        "<site><set><filter><id>31</id></filter><values><hosting><vrt_hst><property><name>php_handler_id</name><value>plesk-php83-cgi</value></property></vrt_hst></hosting></values></set></site>",
      ]);
    }),
  );
});
