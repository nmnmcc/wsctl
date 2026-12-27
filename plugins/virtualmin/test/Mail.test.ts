import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Record, Redacted, Schema, String } from "effect";

import { virtualmin } from "../src/Virtualmin.ts";

const { account, play, server } = Panels;

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const written = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const json = (body: object): Reply => ({ headers: { "Content-Type": "application/json" }, body: written(body) });

type Listed = Readonly<Record<string, Readonly<Record<string, ReadonlyArray<string>>>>>;

const listing = (all: Listed): Reply =>
  json({ status: "success", data: Array.map(Record.toEntries(all), ([name, values]) => ({ name, values })) });

/** The program of a request, and its parameters without the domain, which is always the same. */
const programOf = ({ body }: Received) => {
  const parameters = new URLSearchParams(body);
  const others = Array.filter(
    [...parameters],
    ([name]) => !Array.contains(["domain", "json", "multiline", "program"], name),
  );
  return [
    parameters.get("program") ?? "",
    Array.join(
      Array.map(others, ([name, value]) => `${name}=${value}`),
      " ",
    ),
  ] as const;
};

/** The mail of an account at a Virtualmin with these users and aliases, and the programs that change something. */
const open = Effect.fnUntraced(function* (
  { aliases = {}, users = {} }: { readonly aliases?: Listed; readonly users?: Listed },
  { owner = "joshop", refusing = "" } = {},
) {
  const { driver, received } = yield* play(virtualmin, (request) => {
    const [program, parameters] = programOf(request);
    if (refusing !== "" && String.includes(refusing)(parameters)) {
      return json({ status: "failure", error: "Invalid destination" });
    }
    if (program === "list-domains") return listing({ "example.com": { username: [owner] } });
    if (program === "list-users") return listing(users);
    if (program === "list-aliases") return listing(aliases);
    return json({ status: "success", output: "" });
  });
  const { mail } = yield* driver.open(server, { plan: "Default Plan" });
  return {
    mail: yield* Effect.orDie(Effect.fromNullishOr<Panel.PanelMail | undefined>(mail)),
    changes: Effect.map(received, (all) =>
      Array.filter(Array.map(all, programOf), ([program]) => !String.startsWith("list-")(program)),
    ),
  };
});

const user = (address: string, values: Readonly<Record<string, ReadonlyArray<string>>> = {}) => ({
  disabled: ["No"],
  home_byte_quota: ["0"],
  home_byte_quota_used: ["0"],
  email_address: [address],
  ...values,
});
const to = (mailbox: string, target: string) => ({ mailbox, target: Domain.Email.make(target) });
const password = Redacted.make("a long secret phrase");

/** The same with an alias of everything. */
const having = (...targets: ReadonlyArray<string>) => open({ aliases: { "@example.com": { to: targets } } });

layer(database())("The mail at Virtualmin", (it) => {
  it.effect("lists the users that have an address, of a server that is the account's", () =>
    Effect.gen(function* () {
      const users = {
        "info.example": user("info@example.com", {
          home_byte_quota: ["524288000"],
          home_byte_quota_used: ["13107200"],
          forward_mail_to: ["\\info.example", "mira@example.org"],
        }),
        "old.example": user("old@example.com", { disabled: ["Yes"] }),
        "ftp.example": { disabled: ["No"] },
      };
      const aliases = {
        "team@example.com": { to: ["mira@example.org", "|/home/joshop/bin/answer"] },
        "@example.com": { to: ["info@example.com"] },
      };
      const { mail } = yield* open({ aliases, users });
      assert.deepStrictEqual(yield* mail.mailboxes(account), [
        { address: "info@example.com", usedMegabytes: 12.5, quotaMegabytes: 500, suspended: false },
        { address: "old@example.com", usedMegabytes: 0, quotaMegabytes: null, suspended: true },
      ]);
      assert.deepStrictEqual(yield* mail.forwards(account), [
        to("info", "mira@example.org"),
        to("team", "mira@example.org"),
      ]);
      assert.deepStrictEqual(yield* mail.unmatched(account), { _tag: "Kept", mailbox: "info@example.com" });

      const { mail: foreign } = yield* open({ aliases, users }, { owner: "somebody" });
      assert.strictEqual((yield* failureOf(foreign.mailboxes(account))).reason, "Refused");
      assert.strictEqual((yield* failureOf(foreign.setUnmatched(account, { _tag: "Refused" }))).reason, "Refused");
    }),
  );

  it.effect("gets, changes and loses mailboxes, by what Virtualmin calls their users", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* open({ users: { "jo.info": user("info@example.com") } });
      yield* mail.addMailbox(account, { name: "sales", password, quotaMegabytes: 250, tells: null });
      yield* mail.addMailbox(account, { name: "all", password, quotaMegabytes: null, tells: null });
      yield* mail.editMailbox(account, "info@example.com", { password, quotaMegabytes: null });
      yield* mail.editMailbox(account, "info@example.com", { password: null, quotaMegabytes: 1 });
      yield* mail.removeMailbox(account, "info@example.com");
      assert.deepStrictEqual(yield* changes, [
        ["create-user", "user=sales pass=a long secret phrase quota=256000"],
        ["create-user", "user=all pass=a long secret phrase"],
        ["modify-user", "user=jo.info pass=a long secret phrase quota=UNLIMITED"],
        ["modify-user", "user=jo.info quota=1024"],
        ["delete-user", "user=jo.info"],
      ]);
      assert.strictEqual((yield* failureOf(mail.removeMailbox(account, "no@example.com"))).reason, "Refused");
    }),
  );

  it.effect("forwards with aliases, which are made anew, and with the users themselves", () =>
    Effect.gen(function* () {
      const state = {
        users: { info: user("info@example.com", { forward_mail_to: ["\\info", "mira@example.org"] }) },
        aliases: {
          "team@example.com": { to: ["mira@example.org", "noor@example.org"] },
          "old@example.com": { to: ["mira@example.org"] },
        },
      };
      const change = {
        added: [to("info", "noor@example.org"), to("team", "sam@example.org"), to("new", "sam@example.org")],
        removed: [to("info", "mira@example.org"), to("team", "mira@example.org"), to("old", "mira@example.org")],
      };
      const { changes, mail } = yield* open(state);
      yield* mail.changeForwards(account, change);
      assert.deepStrictEqual(yield* changes, [
        ["modify-user", "user=info add-forward=noor@example.org del-forward=mira@example.org"],
        ["delete-alias", "from=team"],
        ["create-alias", "from=team to=noor@example.org to=sam@example.org"],
        ["create-alias", "from=new to=sam@example.org"],
        ["delete-alias", "from=old"],
      ]);

      // A target that Virtualmin does not take costs nobody the others.
      const refusing = yield* open(state, { refusing: "sam@example.org" });
      const only = { added: [to("team", "sam@example.org")], removed: [] };
      assert.strictEqual((yield* failureOf(refusing.mail.changeForwards(account, only))).detail, "Invalid destination");
      assert.deepStrictEqual((yield* refusing.changes).at(-1), [
        "create-alias",
        "from=team to=mira@example.org to=noor@example.org",
      ]);
    }),
  );

  it.effect("goes back or to a mailbox if nobody has the address", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* open({});
      assert.deepStrictEqual(yield* mail.unmatched(account), { _tag: "Refused" });
      assert.isNull(yield* (yield* having("a@example.org", "b@example.org")).mail.unmatched(account));
      assert.isNull(yield* (yield* having("BOUNCE")).mail.unmatched(account));
      assert.deepStrictEqual(mail.fates, ["Refused", "Kept"]);
      yield* mail.setUnmatched(account, { _tag: "Refused" });
      yield* mail.setUnmatched(account, { _tag: "Kept", mailbox: "info@example.com" });
      assert.deepStrictEqual(yield* changes, [["create-alias", "from=* to=info@example.com"]]);
      const other = yield* having("old@example.com");
      yield* other.mail.setUnmatched(account, { _tag: "Refused" });
      assert.deepStrictEqual(yield* other.changes, [["delete-alias", "from=*"]]);
      const failure = yield* failureOf(mail.setUnmatched(account, { _tag: "Discarded" }));
      assert.strictEqual(failure.reason, "Unsupported");
    }),
  );
});
