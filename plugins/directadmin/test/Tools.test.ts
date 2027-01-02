import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted } from "effect";

import { directadmin } from "../src/DirectAdmin.ts";

const { account, play, server } = Panels;

/** The tools of a panel that answers at each address of its newer interface with what is given for it. */
const open = Effect.fnUntraced(function* (answers: Readonly<Record<string, Reply>>) {
  const { driver, received } = yield* play(
    directadmin,
    ({ method, url }) => answers[`${method} ${url.pathname}`] ?? { status: 204, body: null },
  );
  const { tools } = yield* driver.open(server, { package: "basic", ip: "", reseller: false });
  assert(tools?.databases !== undefined && tools.wordpress !== undefined);
  /** What was changed, and with what. */
  const changed = Effect.map(
    received,
    Array.flatMap(({ body, method, url }) => (method === "GET" ? [] : [[`${method} ${url.pathname}`, body] as const])),
  );
  return { changed, databases: tools.databases, received, wordpress: tools.wordpress };
});

const password = Redacted.make("s3cret&=x");

const places = {
  body: `[
    {"id":"a1","filePath":"domains/example.com/public_html","host":"example.com","webPath":"","wordpress":null},
    {"id":"b2","filePath":"domains/example.com/public_html/blog","host":"example.com","webPath":"blog",
      "wordpress":{"siteURL":"https://example.com/blog","title":"News","version":"6.8.3","error":""}},
    {"id":"c3","filePath":"domains/shop.example.com/public_html","host":"shop.example.com","webPath":""},
    {"id":"d4","filePath":"domains/example.com/public_html/old","host":"example.com","webPath":"old",
      "wordpress":{"siteURL":"javascript:void(0)","title":"Old","version":"6.8.3","error":""}}
  ]`,
};

layer(database())("What a website is made of at DirectAdmin", (it) => {
  it.effect("has a WordPress, which is installed beneath the website and looked after by its first administrator", () =>
    Effect.gen(function* () {
      const { changed, received, wordpress } = yield* open({
        "GET /api/wordpress/locations": places,
        "GET /api/wordpress/locations/b2/users": {
          body: '[{"id":7,"roles":["administrator"]},{"id":1,"roles":["editor"]},{"id":2,"roles":["administrator"]}]',
        },
        "POST /api/wordpress/locations/b2/users/2/sso-login": {
          body: '{"url":"https://example.com/blog/?login=once"}',
        },
      });
      assert.deepStrictEqual(yield* wordpress.all(account), [
        { id: "b2", url: new URL("https://example.com/blog"), title: "News", version: "6.8.3", newest: null },
      ]);
      const jo = { username: "jo", email: account.owner.email, password };
      yield* wordpress.install(account, { ...jo, folder: "shop/new" });
      assert(wordpress.signIn !== undefined);
      assert.strictEqual((yield* wordpress.signIn(account, "b2")).href, "https://example.com/blog/?login=once");
      assert.deepStrictEqual(yield* changed, [
        [
          "POST /api/wordpress/install-quick",
          '{"filePath":"domains/example.com/public_html/shop/new","title":"example.com","adminName":"jo","adminEmail":"jo@example.org","adminPass":"s3cret&=x"}',
        ],
        ["POST /api/wordpress/locations/b2/users/2/sso-login", ""],
      ]);
      const [first] = yield* received;
      assert.strictEqual(first?.url.search, "?domain=example.com");
      assert.strictEqual(first?.headers["authorization"], `Basic ${btoa("reseller|joshop:TOKEN123")}`);
      // Whoever writes into the database of a WordPress says where it is, and that is an address on the web or nothing.
      const strange = yield* open({
        "GET /api/wordpress/locations": places,
        "GET /api/wordpress/locations/b2/users": { body: '[{"id":2,"roles":["administrator"]}]' },
        "POST /api/wordpress/locations/b2/users/2/sso-login": { body: '{"url":"javascript:void(0)"}' },
      });
      assert(strange.wordpress.signIn !== undefined);
      assert.strictEqual((yield* failureOf(strange.wordpress.signIn(account, "b2"))).reason, "Unreachable");
      const taken = yield* open({
        "GET /api/wordpress/locations": places,
        "POST /api/wordpress/install-quick": { status: 490, body: '{"type":"WORDPRESS_ALREADY_INSTALLED"}' },
      });
      assert.deepStrictEqual(yield* failureOf(taken.wordpress.install(account, { ...jo, folder: "blog" })), {
        reason: "Refused",
        detail: "WORDPRESS_ALREADY_INSTALLED",
      });
    }),
  );

  it.effect("has databases, each with a user of the same name", () =>
    Effect.gen(function* () {
      const { changed, databases } = yield* open({
        "GET /api/db-show/databases": {
          body: '[{"database":"joshop_blog","sizeBytes":3145728,"tableCount":12,"userCount":1}]',
        },
        "GET /api/db-show/databases/joshop_blog/users": {
          body: '[{"dbuser":"joshop_blog","hostPatterns":["localhost"]}]',
        },
        "GET /api/db-show/info": { body: '{"address":"/var/lib/mysql/mysql.sock","unixSocket":true}' },
        "POST /api/db-manage/create-db-with-user": { body: '{"database":"joshop_shop","dbuser":"joshop_shop"}' },
      });
      assert.deepStrictEqual(yield* databases.all(account), {
        databases: [{ name: "joshop_blog", users: ["joshop_blog"], usedMegabytes: 3 }],
        naming: { before: "joshop_", after: "" },
        host: "localhost",
      });
      yield* databases.add(account, { name: "shop", password });
      yield* databases.setPassword(account, "joshop_shop", password);
      yield* databases.remove(account, "joshop_shop", ["joshop_shop"]);
      assert.deepStrictEqual(yield* changed, [
        [
          "POST /api/db-manage/create-db-with-user",
          '{"database":"joshop_shop","dbuser":"joshop_shop","password":"s3cret&=x"}',
        ],
        ["POST /api/db-manage/users/joshop_shop/change-password", '{"newPassword":"s3cret&=x"}'],
        ["DELETE /api/db-manage/databases/joshop_shop", ""],
        ["DELETE /api/db-manage/users/joshop_shop", ""],
      ]);
    }),
  );
});
