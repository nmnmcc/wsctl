import { assert, layer } from "@effect/vitest";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted, Schema, String } from "effect";

import { enhance } from "../src/Enhance.ts";

const { account: shop, play, server } = Panels;

const main = "8b7f2a51-6c3e-4f0a-9d2b-1e4c5a6b7c8d";
const customer = "3d1c9e72-0b4a-4c8e-a5f1-6e2d7b9a0c13";
const website = "a9e3c1f7-5d2b-4e80-9c6a-1b7f4d0e2a68";
const app = "5b0d3c8e-4a17-4f92-8c6d-2e9f1a7b3d40";
const account = { ...shop, data: { orgId: customer, subscriptionId: "42" } };

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const written = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const json = (body: unknown): Reply => ({ headers: { "Content-Type": "application/json" }, body: written(body) });

const org = `/api/orgs/${customer}`;
const site = `${org}/websites/${website}`;
const sites = (phpVersion: string) =>
  json({
    items: [
      { id: website, domain: { domain: "example.com", documentRoot: "public_html" }, subscriptionId: 42, phpVersion },
    ],
    total: 1,
  });

/** The tools of an Enhance that answers each request by its method and path, and the requests that change something. */
const open = Effect.fnUntraced(function* (answers: Readonly<Record<string, Reply>>) {
  const all: Readonly<Record<string, Reply>> = { [`GET ${org}/websites`]: sites("php83"), ...answers };
  const { driver, received } = yield* play(
    enhance,
    ({ method, url }) => all[`${method} ${url.pathname}`] ?? { status: method === "GET" ? 404 : 204, body: null },
  );
  const { tools } = yield* driver.open({ ...server, username: main }, { plan: "Basic" });
  assert(tools?.wordpress !== undefined && tools.ftp !== undefined && tools.php !== undefined);
  const { ftp, php, wordpress } = tools;
  return {
    changes: Effect.map(
      received,
      Array.flatMap(({ body, method, url }) =>
        method === "GET" ? [] : [Array.filter([`${method} ${url.pathname}${url.search}`, body], String.isNonEmpty)],
      ),
    ),
    ftp,
    php,
    wordpress,
  };
});

const password = Redacted.make("a long secret phrase");

layer(database())("What a website is made of at Enhance", (it) => {
  it.effect("has a WordPress, into which its first user gets where nobody was chosen", () =>
    Effect.gen(function* () {
      const wp = `${site}/apps/${app}/wordpress`;
      const answers = {
        [`GET ${site}/apps`]: json({
          items: [
            { id: app, app: "wordpress", version: "6.8.3", path: "blog" },
            { app: "joomla", version: "5.3" },
          ],
        }),
        [`GET ${wp}/info`]: json({
          version: "6.8.3",
          site_url: "https://example.com/blog",
          plugin_count: 2,
          user_count: 2,
          has_woocommerce: false,
        }),
        "GET /api/utils/wordpress/latest": json({ version: "6.9" }),
        [`GET ${wp}/users`]: json({
          items: [
            { id: 4, login: "editor", email: "e@example.org" },
            { id: 1, login: "jo", email: "jo@example.org" },
          ],
        }),
        [`GET ${wp}/users/1/sso`]: json("https://example.com/blog/?sso=first"),
        [`GET ${wp}/users/4/sso`]: json("https://example.com/blog/?sso=chosen"),
      };
      const { changes, wordpress } = yield* open(answers);
      assert.deepStrictEqual(yield* wordpress.all(account), [
        { id: app, url: new URL("https://example.com/blog"), title: null, version: "6.8.3", newest: "6.9" },
      ]);
      assert(wordpress.signIn !== undefined && wordpress.update !== undefined);
      assert.strictEqual((yield* wordpress.signIn(account, app)).search, "?sso=first");
      yield* wordpress.update(account, app);
      const jo = { username: "jo", email: account.owner.email, password };
      yield* wordpress.install(account, { ...jo, folder: "" });
      yield* wordpress.install(account, { ...jo, folder: "blog" });
      const its = '"adminUsername":"jo","adminPassword":"a long secret phrase","adminEmail":"jo@example.org"}';
      assert.deepStrictEqual(yield* changes, [
        [`PATCH ${wp}/version`, "{}"],
        [`POST ${site}/apps`, `{"app":"wordpress",${its}`],
        [`POST ${site}/apps`, `{"app":"wordpress","path":"blog",${its}`],
      ]);
      const chosen = yield* open({
        ...answers,
        [`GET ${wp}/users/default`]: json({ id: 4, login: "editor", email: "" }),
      });
      assert(chosen.wordpress.signIn !== undefined);
      assert.strictEqual((yield* chosen.wordpress.signIn(account, app)).search, "?sso=chosen");
      // Where a WordPress signs somebody in is up to what is in its database, and is an address on the web or nothing.
      const strange = yield* open({ ...answers, [`GET ${wp}/users/1/sso`]: json("javascript:void(0)") });
      assert(strange.wordpress.signIn !== undefined);
      assert.strictEqual((yield* failureOf(strange.wordpress.signIn(account, app))).reason, "Unreachable");
      const none = yield* open({ [`GET ${site}/apps`]: json({ items: [] }) });
      assert.deepStrictEqual(yield* none.wordpress.all(account), []);
    }),
  );

  it.effect("has accounts for FTP that get to a folder of the website", () =>
    Effect.gen(function* () {
      const { changes, ftp } = yield* open({
        [`GET ${site}/ftp/users`]: json({ items: [{ account: "designer@example.com", homeDir: "public_html/blog" }] }),
      });
      assert.deepStrictEqual(yield* ftp.all(account), {
        accounts: [{ username: "designer@example.com", folder: "/public_html/blog" }],
        naming: { before: "", after: "@example.com" },
      });
      yield* ftp.add(account, { name: "writer", folder: "shop", password });
      yield* ftp.setPassword(account, "writer@example.com", password);
      yield* ftp.remove(account, "writer@example.com");
      const one = `${site}/ftp/users/writer%40example.com`;
      assert.deepStrictEqual(yield* changes, [
        [
          `POST ${site}/ftp/users?createHome=true`,
          '{"account":"writer","password":"a long secret phrase","homeDir":"public_html/shop"}',
        ],
        [`PATCH ${one}`, '{"password":"a long secret phrase"}'],
        [`DELETE ${one}`],
      ]);
    }),
  );

  it.effect("runs with a version of PHP that its subscription allows", () =>
    Effect.gen(function* () {
      const allowed = json({ id: 42, allowedPhpVersions: ["php83", "php84"], defaultPhpVersion: "php83" });
      const { changes, php } = yield* open({ [`GET ${org}/subscriptions/42`]: allowed });
      const versions = [
        { id: "php83", name: "PHP 8.3" },
        { id: "php84", name: "PHP 8.4" },
      ];
      assert.deepStrictEqual(yield* php.read(account), { current: "php83", versions });
      yield* php.choose(account, "php84");
      assert.deepStrictEqual(yield* changes, [[`PATCH ${site}`, '{"phpVersion":"php84"}']]);
      const old = yield* open({ [`GET ${org}/subscriptions/42`]: allowed, [`GET ${org}/websites`]: sites("php74") });
      assert.deepStrictEqual(yield* old.php.read(account), { current: null, versions });
    }),
  );
});
