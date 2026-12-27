import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Predicate, Record, Redacted, Schema, String } from "effect";

import { hestiacp } from "../src/HestiaCP.ts";

const { account, play, server } = Panels;

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const written = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const answer = (body = "", code = 0): Reply => ({ headers: { "Hestia-Exit-Code": `${code}` }, body });

/** A mail account as `v-list-mail-accounts` writes it. */
const mailAccount = (values: Readonly<Record<string, string>> = {}) => ({
  ALIAS: "",
  FWD: "",
  FWD_ONLY: "",
  AUTOREPLY: "no",
  QUOTA: "unlimited",
  U_DISK: "0",
  SUSPENDED: "no",
  TIME: "10:15:02",
  DATE: "2025-04-02",
  ...values,
});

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

/** The mail of an account at a HestiaCP with these mail accounts, and the commands that change something. */
const open = Effect.fnUntraced(function* (
  accounts: Readonly<Record<string, ReturnType<typeof mailAccount>>> | readonly [],
  { catchall = "", refusing = "" } = {},
) {
  const { driver, received } = yield* play(hestiacp, (request) => {
    const [command = ""] = commandOf(request);
    if (command === refusing) return answer("Error: invalid email format", 2);
    if (command === "v-list-mail-accounts") return answer(written(accounts));
    if (command !== "v-list-mail-domain") return answer();
    return answer(written({ "example.com": { ANTIVIRUS: "no", CATCHALL: catchall, ACCOUNTS: "2" } }));
  });
  const { mail } = yield* driver.open(server, { package: "default", ip: "" });
  return {
    mail: yield* Effect.orDie(Effect.fromNullishOr<Panel.PanelMail | undefined>(mail)),
    changes: Effect.map(received, (all) =>
      Array.filter(Array.map(all, commandOf), ([command = ""]) => !String.startsWith("v-list")(command)),
    ),
  };
});

const to = (mailbox: string, target: string) => ({ mailbox, target: Domain.Email.make(target) });
const password = Redacted.make("a long secret phrase");
const its = ["joshop", "example.com"] as const;

layer(database())("The mail at HestiaCP", (it) => {
  it.effect("lists the mailboxes apart from what only forwards", () =>
    Effect.gen(function* () {
      const { mail } = yield* open({
        info: mailAccount({ QUOTA: "500", U_DISK: "12", FWD: "mira@example.org,noor@example.org" }),
        old: mailAccount({ SUSPENDED: "yes" }),
        team: mailAccount({ FWD: "mira@example.org", FWD_ONLY: "yes" }),
        gone: mailAccount({ FWD: ":blackhole:", FWD_ONLY: "yes" }),
      });
      assert.deepStrictEqual(yield* mail.mailboxes(account), [
        { address: "info@example.com", usedMegabytes: 12, quotaMegabytes: 500, suspended: false },
        { address: "old@example.com", usedMegabytes: 0, quotaMegabytes: null, suspended: true },
      ]);
      assert.deepStrictEqual(yield* mail.forwards(account), [
        to("info", "mira@example.org"),
        to("info", "noor@example.org"),
        to("team", "mira@example.org"),
      ]);
      const none = yield* open([]);
      assert.deepStrictEqual(yield* none.mail.mailboxes(account), []);
    }),
  );

  it.effect("gets, changes and loses mailboxes, and keeps what is forwarded besides", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* open({
        team: mailAccount({ FWD: "mira@example.org", FWD_ONLY: "yes" }),
        info: mailAccount({ FWD: "noor@example.org" }),
      });
      yield* mail.addMailbox(account, { name: "sales", password, quotaMegabytes: 250, tells: null });
      yield* mail.addMailbox(account, { name: "team", password, quotaMegabytes: null, tells: null });
      yield* mail.editMailbox(account, "info@example.com", { password, quotaMegabytes: null });
      yield* mail.removeMailbox(account, "info@example.com");
      const done = yield* changes;
      const secret = done[7]?.[4] ?? "";
      assert.match(secret, /^[a-zA-Z2-9]{24}$/);
      assert.deepStrictEqual(done, [
        ["v-add-mail-account", ...its, "sales", "a long secret phrase", "250"],
        ["v-change-mail-account-password", ...its, "team", "a long secret phrase"],
        ["v-change-mail-account-quota", ...its, "team", "unlimited"],
        ["v-delete-mail-account-fwd-only", ...its, "team"],
        ["v-change-mail-account-quota", ...its, "info", "unlimited"],
        ["v-change-mail-account-password", ...its, "info", "a long secret phrase"],
        ["v-delete-mail-account", ...its, "info"],
        ["v-add-mail-account", ...its, "info", secret],
        ["v-add-mail-account-forward", ...its, "info", "noor@example.org"],
        ["v-add-mail-account-fwd-only", ...its, "info"],
      ]);
      const failure = yield* failureOf(
        mail.addMailbox(account, { name: "x", password: Redacted.make("/tmp/x"), quotaMegabytes: null, tells: null }),
      );
      assert.strictEqual(failure.reason, "Refused");
    }),
  );

  it.effect("forwards an address without a mailbox, and leaves nothing behind that nobody can open", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* open({
        info: mailAccount({ FWD: "mira@example.org" }),
        team: mailAccount({ FWD: "mira@example.org", FWD_ONLY: "yes" }),
        full: mailAccount({ FWD: "mira@example.org", FWD_ONLY: "yes", U_DISK: "3" }),
      });
      yield* mail.changeForwards(account, {
        added: [to("info", "noor@example.org")],
        removed: [to("info", "mira@example.org"), to("team", "mira@example.org"), to("full", "mira@example.org")],
      });
      assert.deepStrictEqual(yield* changes, [
        ["v-add-mail-account-forward", ...its, "info", "noor@example.org"],
        ["v-delete-mail-account-forward", ...its, "info", "mira@example.org"],
        ["v-delete-mail-account", ...its, "team"],
        // There is mail in it from before.
        ["v-delete-mail-account-forward", ...its, "full", "mira@example.org"],
      ]);

      const refusing = yield* open({}, { refusing: "v-add-mail-account-forward" });
      const change = { added: [to("new", "mira@example.org")], removed: [] };
      assert.strictEqual((yield* failureOf(refusing.mail.changeForwards(account, change))).reason, "Refused");
      assert.deepStrictEqual(
        Array.map(yield* refusing.changes, ([command]) => command),
        ["v-add-mail-account", "v-add-mail-account-forward", "v-delete-mail-account"],
      );
    }),
  );

  it.effect("goes back or to a mailbox if nobody has the address, and is never discarded", () =>
    Effect.gen(function* () {
      const kept = { _tag: "Kept", mailbox: "info@example.com" } as const;
      const without = yield* open({});
      const having = yield* open({}, { catchall: "info@example.com" });
      assert.deepStrictEqual(yield* without.mail.unmatched(account), { _tag: "Refused" });
      assert.deepStrictEqual(yield* having.mail.unmatched(account), kept);
      assert.deepStrictEqual(without.mail.fates, ["Refused", "Kept"]);
      yield* without.mail.setUnmatched(account, { _tag: "Refused" });
      yield* without.mail.setUnmatched(account, kept);
      yield* having.mail.setUnmatched(account, kept);
      yield* having.mail.setUnmatched(account, { _tag: "Refused" });
      assert.strictEqual(
        (yield* failureOf(having.mail.setUnmatched(account, { _tag: "Discarded" }))).reason,
        "Unsupported",
      );
      assert.deepStrictEqual(yield* without.changes, [["v-add-mail-domain-catchall", ...its, "info@example.com"]]);
      assert.deepStrictEqual(yield* having.changes, [
        ["v-change-mail-domain-catchall", ...its, "info@example.com"],
        ["v-delete-mail-domain-catchall", ...its],
      ]);
    }),
  );
});
