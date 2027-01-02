/** What customers do with the programs of their websites, and what these need, as the panel has it. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Ref, String } from "effect";

import { Email } from "#domain/Text";
import { Database } from "#server/database/Database";
import * as Provisioning from "#server/Provisioning";
import * as SiteTools from "#server/SiteTools";

import * as World from "../support/world.ts";

const setting = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  const { id } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  return { subject: { customerId, id }, as: World.asCustomer(customerId) };
});

/** What the panel was told to do, beside making the account. */
const orders = Effect.map(
  Effect.flatMap(World.Outside, ({ calls }) => Ref.get(calls)),
  Array.filter((call) => !String.startsWith("create ")(call)),
);

/** What the log of the account says of it, the latest first. */
const noted = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "desc" }, limit: 6 })),
  (all) =>
    Array.flatMap(all, ({ activity }) =>
      "tool" in activity ? [`${activity._tag} ${activity.tool} ${activity.name}`] : [],
    ),
);

/** With what somebody is turned away. */
const tagOf = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), ({ _tag }) => _tag);

const password = Redacted.make("correct horse battery staple");
const jo = { username: "jo", email: Email.make("jo@example.org"), password };

layer(World.layer, { buildPerTest: true })("What a website is made of", (test) => {
  test.effect("has a WordPress that its customer installs, gets into and updates without the panel", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      assert.deepStrictEqual(yield* as(SiteTools.wordPress(subject)), { sites: [], signsIn: true, updates: true });
      yield* as(SiteTools.installWordPress(subject, { ...jo, folder: "blog" }));
      const link = yield* as(SiteTools.enterWordPress(subject, "blog"));
      assert.strictEqual(link.href, "https://panel.example.net/wordpress/blog?once");
      yield* as(SiteTools.updateWordPress(subject, "blog"));
      const { sites } = yield* as(SiteTools.wordPress(subject));
      assert.deepStrictEqual(
        Array.map(sites, ({ newest, url, version }) => [url.href, version, newest]),
        [["https://example.com/blog", "6.9", "6.9"]],
      );
      assert.deepStrictEqual(yield* orders, ["wordpress example.com/blog", "wordpress blog updated"]);
      assert.deepStrictEqual(yield* noted, [
        "SiteThingChanged wordpress https://example.com/blog",
        "SiteThingEntered wordpress https://example.com/blog",
        "SiteThingMade wordpress example.com/blog",
      ]);
      // What the panel does not list for this account is that of somebody else.
      assert.strictEqual(yield* tagOf(as(SiteTools.enterWordPress(subject, "other"))), "NotFound");
    }),
  );

  test.effect("has databases, whose users go with them unless they get into another one", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteTools.addDatabase(subject, { name: "shop", password }));
      yield* as(SiteTools.addDatabase(subject, { name: "blog", password }));
      yield* as(SiteTools.setDatabasePassword(subject, "kim_blog", { password }));
      const { tools } = yield* World.Outside;
      yield* Ref.update(tools, (things) => ({
        ...things,
        databases: Array.map(things.databases, (one) => ({ ...one, users: [...one.users, "kim_reports"] })),
      }));
      yield* as(SiteTools.removeDatabase(subject, "kim_shop"));
      assert.deepStrictEqual(yield* orders, [
        "database kim_shop",
        "database kim_blog",
        "password of kim_blog",
        "database kim_shop removed with kim_shop",
      ]);
      const { databases } = yield* as(SiteTools.databases(subject));
      assert.deepStrictEqual(databases, [{ name: "kim_blog", users: ["kim_blog", "kim_reports"], usedMegabytes: 0 }]);
      assert.strictEqual(yield* tagOf(as(SiteTools.removeDatabase(subject, "other_shop"))), "NotFound");
      assert.strictEqual(
        yield* tagOf(as(SiteTools.setDatabasePassword(subject, "other_shop", { password }))),
        "NotFound",
      );
    }),
  );

  test.effect("has accounts for FTP, a version of PHP and tasks, of which no log has the command", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* as(SiteTools.addFtp(subject, { name: "designer", folder: "blog", password }));
      yield* as(SiteTools.setFtpPassword(subject, "designer@example.com", { password }));
      yield* as(SiteTools.removeFtp(subject, "designer@example.com"));
      yield* as(SiteTools.choosePhp(subject, "8.4"));
      assert.strictEqual(yield* tagOf(as(SiteTools.choosePhp(subject, "5.6"))), "NotFound");
      yield* as(SiteTools.addTask(subject, { schedule: "0 3 * * *", command: "curl https://example.com/?key=secret" }));
      assert.lengthOf((yield* as(SiteTools.tasks(subject))).tasks, 1);
      yield* as(SiteTools.removeTask(subject, "1"));
      assert.deepStrictEqual(yield* orders, [
        "ftp designer in /blog",
        "password of designer@example.com",
        "ftp designer@example.com removed",
        "php 8.4",
        "task 0 3 * * *",
        "task 1 removed",
      ]);
      assert.deepStrictEqual(yield* noted, [
        "SiteThingRemoved schedule 0 3 * * *",
        "SiteThingMade schedule 0 3 * * *",
        "SiteThingChanged php PHP 8.4",
        "SiteThingRemoved ftp designer@example.com",
        "SiteThingChanged ftp designer@example.com",
        "SiteThingMade ftp designer",
      ]);
    }),
  );

  test.effect("is changed by one at a time, as each change looks first at what is there", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      // A panel counts for nobody who comes with the rights of the operator, so two who count at once both find room.
      const answers = yield* Effect.forEach(
        ["shop", "blog"],
        (name) =>
          Effect.match(as(SiteTools.addDatabase(subject, { name, password })), {
            onSuccess: () => "done",
            onFailure: (refusal) => ("rule" in refusal ? refusal.rule : refusal._tag),
          }),
        { concurrency: "unbounded" },
      );
      assert.sameMembers(answers, ["done", "action_in_progress"]);
      assert.lengthOf((yield* as(SiteTools.databases(subject))).databases, 1);
      yield* as(SiteTools.addDatabase(subject, { name: "later", password }));
    }),
  );

  test.effect("is not touched while the service is suspended", () =>
    Effect.gen(function* () {
      const { as, subject } = yield* setting;
      yield* Provisioning.suspend(subject, { _tag: "Staff", note: "" });
      const service = yield* World.serviceNow(subject.id);
      assert.deepStrictEqual((yield* as(Provisioning.abilities(subject))).tools, []);
      assert.strictEqual(service.status, "suspended");
      assert.strictEqual(yield* tagOf(as(SiteTools.addDatabase(subject, { name: "shop", password }))), "Refused");
    }),
  );
});
