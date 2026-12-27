import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted, Struct } from "effect";

import { directadmin } from "../src/DirectAdmin.ts";

const { account, play, server } = Panels;
const { domain } = account;

const done: Reply = { body: "error=0&text=Done&details=" };
const to = (mailbox: string, target: string) => ({ mailbox, target: Domain.Email.make(target) });
const password = Redacted.make("a long secret phrase");
const passwords = { passwd: "a long secret phrase", passwd2: "a long secret phrase" };

/** The mail of an account at a DirectAdmin that answers so. */
const open = (answers: Panels.Answers) =>
  Effect.gen(function* () {
    const { calls, driver, received } = yield* play(directadmin, answers);
    const { mail } = yield* driver.open(server, { package: "basic", ip: "", reseller: false });
    return { calls, mail: yield* Effect.orDie(Effect.fromNullishOr<Panel.PanelMail | undefined>(mail)), received };
  });

layer(database())("The mail at DirectAdmin", (it) => {
  it.effect("is asked for as the user of the account, and lists its mailboxes", () =>
    Effect.gen(function* () {
      const list =
        "info=limit%3D200%26quota%3D50%26sent%3D0%26suspended%3Dno%26usage%3D12.5" +
        "&error=quota%3D0%26sent%3D0%26suspended%3Dyes";
      const { calls, mail, received } = yield* open({ CMD_API_POP: { body: list } });
      assert.deepStrictEqual(yield* mail.mailboxes(account), [
        { address: "info@example.com", usedMegabytes: 12.5, quotaMegabytes: 50, suspended: false },
        // It has the name of an error, and DirectAdmin need not count what mailboxes use.
        { address: "error@example.com", usedMegabytes: null, quotaMegabytes: null, suspended: true },
      ]);
      assert.deepStrictEqual(yield* calls, [["CMD_API_POP", { action: "full_list", domain }]]);
      const [request] = yield* received;
      assert.strictEqual(request?.headers["authorization"], `Basic ${btoa("reseller|joshop:TOKEN123")}`);

      const none = yield* open({ CMD_API_POP: { body: "" } });
      assert.deepStrictEqual(yield* none.mail.mailboxes(account), []);
      const refused = yield* open({ CMD_API_POP: { body: "error=1&text=Cannot%20show&details=Not%20your%20domain" } });
      assert.deepStrictEqual(yield* failureOf(refused.mail.mailboxes(account)), {
        reason: "Refused",
        detail: "Cannot show: Not your domain",
      });
    }),
  );

  it.effect("gets, changes and loses mailboxes", () =>
    Effect.gen(function* () {
      const { calls, mail } = yield* open({ CMD_API_POP: done });
      yield* mail.addMailbox(account, { name: "info", password, quotaMegabytes: 250, tells: null });
      yield* mail.addMailbox(account, { name: "all", password, quotaMegabytes: null, tells: null });
      yield* mail.editMailbox(account, "info@example.com", { password: null, quotaMegabytes: 500 });
      yield* mail.editMailbox(account, "info@example.com", { password, quotaMegabytes: null });
      yield* mail.removeMailbox(account, "info@example.com");
      assert.deepStrictEqual(
        Array.map(yield* calls, ([, parameters]) => parameters),
        [
          { action: "create", domain, user: "info", ...passwords, quota: "250" },
          { action: "create", domain, user: "all", ...passwords, quota: "0" },
          { action: "modify", domain, user: "info", quota: "500MB" },
          { action: "modify", domain, user: "info", ...passwords, quota: "0" },
          { action: "delete", domain, user: "info" },
        ],
      );
    }),
  );

  it.effect("forwards, with all targets of an address in one text, of which others than addresses stay", () =>
    Effect.gen(function* () {
      const list =
        "team=mira%40example.org%2Cnoor%40example.org&robot=%7C%2Fhome%2Fjoshop%2Fanswer%2Cmira%40example.org" +
        "&old=mira%40example.org&gone=%3Ablackhole%3A";
      const { calls, mail } = yield* open({
        CMD_API_EMAIL_FORWARDERS: ({ method }) => (method === "GET" ? { body: list } : done),
      });
      assert.deepStrictEqual(yield* mail.forwards(account), [
        to("team", "mira@example.org"),
        to("team", "noor@example.org"),
        to("robot", "mira@example.org"),
        to("old", "mira@example.org"),
      ]);
      yield* mail.changeForwards(account, {
        added: [to("team", "sam@example.org"), to("new", "sam@example.org"), to("new", "mira@example.org")],
        removed: [to("team", "mira@example.org"), to("robot", "mira@example.org"), to("old", "mira@example.org")],
      });
      assert.deepStrictEqual(
        Array.map(Array.drop(yield* calls, 2), ([, parameters]) => parameters),
        [
          { action: "modify", domain, user: "team", email: "noor@example.org,sam@example.org" },
          { action: "create", domain, user: "new", email: "sam@example.org,mira@example.org" },
          { action: "modify", domain, user: "robot", email: "|/home/joshop/answer" },
          { action: "delete", domain, select0: "old" },
        ],
      );
    }),
  );

  it.effect("goes where the customer says if nobody has the address", () =>
    Effect.gen(function* () {
      const told = (value: string) =>
        Effect.flatMap(open({ CMD_API_EMAIL_CATCH_ALL: { body: `value=${encodeURIComponent(value)}` } }), ({ mail }) =>
          mail.unmatched(account),
        );
      assert.deepStrictEqual(yield* told(":fail:"), { _tag: "Refused" });
      assert.deepStrictEqual(yield* told(":blackhole:"), { _tag: "Discarded" });
      assert.deepStrictEqual(yield* told("info@example.com"), { _tag: "Kept", mailbox: "info@example.com" });
      // The user of the system has a mailbox that is none of the list.
      assert.isNull(yield* told("joshop"));
      const { calls, mail } = yield* open({ CMD_API_EMAIL_CATCH_ALL: done });
      assert.deepStrictEqual(mail.fates, ["Refused", "Discarded", "Kept"]);
      yield* mail.setUnmatched(account, { _tag: "Refused" });
      yield* mail.setUnmatched(account, { _tag: "Discarded" });
      yield* mail.setUnmatched(account, { _tag: "Kept", mailbox: "info@example.com" });
      assert.deepStrictEqual(
        Array.map(yield* calls, ([, parameters]) => Struct.omit(parameters, ["domain", "update"])),
        [{ catch: ":fail:" }, { catch: ":blackhole:" }, { catch: "address", value: "info@example.com" }],
      );
    }),
  );
});
