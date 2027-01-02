import { assert, layer } from "@effect/vitest";
import { database, failureOf, json, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Fiber, Option, Redacted, Schema, String } from "effect";
import { TestClock } from "effect/testing";

import { cyberpanel } from "../src/CyberPanel.ts";

const { account, givePassword, play, server } = Panels;

/** CyberPanel names the websites in a text that is JSON itself. */
const websites = (...emails: ReadonlyArray<string>) =>
  json({
    fetchStatus: 1,
    error_message: "None",
    data: `[${Array.join(
      Array.map(
        emails,
        (email) => `{"website": "example.com", "php": "PHP 8.3", "package": "Small", "email": "${email}"}`,
      ),
      ",",
    )}]`,
  });

const user = (email = "jo@example.org") => json({ status: 1, email, error_message: "None" });
const nobody = json({ status: 0, error_message: "User does not exists." });

type Answers = Readonly<Record<string, Reply>>;

const Body = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

const callOf = ({ pathname }: URL) => String.replace("/api/", "")(pathname);

/** A CyberPanel that answers by the call, with the websites that it has one time after the other. */
const open = Effect.fnUntraced(function* (answers: Answers, ...lists: ReadonlyArray<Reply>) {
  const left = lists[Symbol.iterator]();
  const last = Array.last(lists).pipe(Option.getOrElse(() => websites()));
  const { driver, received } = yield* play(cyberpanel, ({ url }) => {
    const call = callOf(url);
    return call === "fetchAccountsFromRemoteServer" ? (left.next().value ?? last) : (answers[call] ?? json({}));
  });
  return {
    driver,
    received,
    panel: yield* driver.open(server, { package: "Small", php: "PHP 8.3" }),
    /** What was ordered, without the administrator that every call names. */
    changes: Effect.flatMap(received, (requests) =>
      Effect.forEach(
        Array.filter(requests, ({ url }) => !["fetchAccountsFromRemoteServer", "getUserInfo"].includes(callOf(url))),
        Effect.fnUntraced(function* ({ body, url }) {
          const { adminPass: _, adminUser: __, ...sent } = yield* Effect.orDie(Schema.decodeEffect(Body)(body));
          return [callOf(url), sent] as const;
        }),
      ),
    ),
  };
});

layer(database())("CyberPanel", (it) => {
  it.effect("makes a user with a website, and waits until it is there", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open(
        { getUserInfo: nobody, createWebsite: json({ status: 1, createWebSiteStatus: 1, error_message: "None" }) },
        websites(),
        websites(),
        websites("jo@example.org"),
      );
      const making = yield* Effect.forkChild(panel.create({ ...account, options: { package: "Large" } }));
      yield* TestClock.adjust("10 seconds");
      assert.deepStrictEqual(yield* Fiber.join(making), { username: "joshop", data: {} });
      assert.deepStrictEqual(yield* changes, [
        [
          "createWebsite",
          {
            domainName: "example.com",
            ownerEmail: "jo@example.org",
            packageName: "Large",
            websiteOwner: "joshop",
            ownerPassword: "s3cret&=x",
            phpSelection: "PHP 8.3",
            websitesLimit: 1,
            acl: "user",
          },
        ],
      ]);
    }),
  );

  it.effect("tries again later if the website does not come", () =>
    Effect.gen(function* () {
      const { panel } = yield* open({ getUserInfo: nobody, createWebsite: json({ createWebSiteStatus: 1 }) });
      const making = yield* Effect.forkChild(failureOf(panel.create(account)));
      yield* TestClock.adjust("4 minutes");
      assert.deepStrictEqual(yield* Fiber.join(making), {
        reason: "Unreachable",
        detail: "CyberPanel has not made the website within 3 minutes.",
      });
    }),
  );

  it.effect("goes on with what an earlier attempt has made, and takes nothing of anybody else", () =>
    Effect.gen(function* () {
      const again = yield* open({ getUserInfo: user() }, websites("jo@example.org"));
      assert.deepStrictEqual(yield* again.panel.create(account), { username: "joshop", data: {} });
      assert.deepStrictEqual(yield* again.changes, []);

      const named = yield* open({ getUserInfo: user("someone@example.net") }, websites());
      assert.deepStrictEqual(yield* failureOf(named.panel.create(account)), {
        reason: "Refused",
        detail: "CyberPanel has another user with the username of the service.",
      });
      assert.deepStrictEqual(yield* named.changes, []);

      for (const answers of [{ getUserInfo: nobody }, { getUserInfo: user() }]) {
        const taken = yield* open(answers, websites("someone@example.net"));
        assert.deepStrictEqual(yield* failureOf(taken.panel.create(account)), {
          reason: "Refused",
          detail: "CyberPanel has the domain for somebody else.",
        });
        assert.deepStrictEqual(yield* taken.changes, []);
        const earlier = yield* Effect.orDie(Effect.fromNullishOr(taken.panel.earlier));
        assert.isTrue(Option.isNone(yield* earlier(account)));
      }
    }),
  );

  it.effect("suspends, changes and deletes, and gives a password", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open({
        getUserInfo: user(),
        submitWebsiteStatus: json({ websiteStatus: 1 }),
        changePackageAPI: json({ changePackage: 1 }),
        changeUserPassAPI: json({ changeStatus: 1 }),
        submitUserDeletion: json({ status: 1, deleteStatus: 1 }),
      });
      yield* panel.suspend(account, "Unpaid");
      yield* panel.unsuspend(account);
      yield* panel.change({ ...account, options: { package: "Large" } });
      yield* givePassword(panel, { ...account, password: Redacted.make("a long secret phrase") });
      yield* panel.terminate(account);
      assert.deepStrictEqual(yield* changes, [
        ["submitWebsiteStatus", { websiteName: "example.com", state: "Suspend" }],
        ["submitWebsiteStatus", { websiteName: "example.com", state: "Unsuspend" }],
        ["changePackageAPI", { websiteName: "example.com", packageName: "Large" }],
        ["changeUserPassAPI", { websiteOwner: "joshop", ownerPassword: "a long secret phrase" }],
        // By the user and not by the domain, which could be somebody else's.
        ["submitUserDeletion", { accountUsername: "joshop", force: 1 }],
      ]);
      const gone = yield* open({ getUserInfo: nobody });
      yield* gone.panel.terminate(account);
      assert.deepStrictEqual(yield* gone.changes, []);
    }),
  );

  it.effect("says why it was not let in, and waits if it tried too often", () =>
    Effect.gen(function* () {
      const wrong = yield* open({
        verifyConn: json({ verifyConn: 0, error_message: "Could not authorize access to API." }, 401),
      });
      assert.deepStrictEqual(yield* failureOf(wrong.driver.test(server)), {
        reason: "Refused",
        detail: "Could not authorize access to API.",
      });
      const often = yield* open({ verifyConn: json({ verifyConn: 0, error_message: "Too many attempts." }, 429) });
      assert.deepStrictEqual(yield* failureOf(often.driver.test(server)), {
        reason: "Unreachable",
        detail: "Too many attempts.",
      });
      const limited = yield* open(
        { getUserInfo: nobody },
        json({ fetchStatus: 0, error_message: "Only an administrator account can transfer websites." }),
      );
      assert.strictEqual((yield* failureOf(limited.panel.create(account))).reason, "Refused");
      const fine = yield* open({ verifyConn: json({ verifyConn: 1, apiToken: "not to be kept" }) });
      yield* fine.driver.test(server);
    }),
  );
});
