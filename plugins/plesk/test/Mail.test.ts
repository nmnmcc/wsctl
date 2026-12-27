import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Redacted, String } from "effect";

import { plesk } from "../src/Plesk.ts";

const { account: shop, play, server } = Panels;
const account = { ...shop, data: { webspaceId: "12" } };

const start = '<?xml version="1.0" encoding="UTF-8"?><packet>';
const done = (inner = "") => `<result><status>ok</status>${inner}</result>`;

/** A website, with the subscription that it belongs to. */
const site = (id: string, webspace: string) =>
  done(
    `<id>${id}</id><data><gen_info><name>example.com</name><ascii-name>example.com</ascii-name>` +
      `<webspace-id>${webspace}</webspace-id></gen_info></data>`,
  );

const mailbox = (quota: number, usage: number) =>
  `<mailbox><enabled>true</enabled><quota>${quota}</quota><usage>${usage}</usage></mailbox>`;
const none = "<mailbox><enabled>false</enabled><quota>-1</quota></mailbox>";
const forwarding = (...targets: ReadonlyArray<string>) =>
  `<forwarding><enabled>true</enabled>${Array.join(
    Array.map(targets, (target) => `<address>${target}</address>`),
    "",
  )}</forwarding>`;
/** A mail account, as `get_info` tells of it. */
const mailname = (name: string, ...parts: ReadonlyArray<string>) =>
  done(`<mailname><id>5</id><name>${name}</name>${Array.join(parts, "")}<password/><antivir>off</antivir></mailname>`);

const info = mailname("info", mailbox(524_288_000, 13_107_200), forwarding("mira@example.org"), "<alias>jo</alias>");
const team = mailname("team", none, forwarding("mira@example.org", "noor@example.org"));
const plain = mailname("old", mailbox(-1, 0), "<forwarding><enabled>false</enabled></forwarding>");

/** A request without what is the same in all of them. */
const contentOf = ({ body }: { readonly body: string }) => String.slice(start.length, -"</packet>".length)(body);
const answer = (operator: string, operation: string, results: string): Reply => ({
  body: `<packet><${operator}><${operation}>${results}</${operation}></${operator}></packet>`,
});

/** The mail of an account at a Plesk with these mail accounts, and the packets that change something. */
const open = Effect.fnUntraced(function* ({ accounts = done(), rest = "<reject/>", sites = site("31", "12") } = {}) {
  const { driver, received } = yield* play(plesk, (request): Reply => {
    const packet = contentOf(request);
    if (String.startsWith("<site>")(packet)) return answer("site", "get", sites);
    if (String.startsWith("<mail><get_info>")(packet)) return answer("mail", "get_info", accounts);
    if (String.startsWith("<mail><get_prefs>")(packet)) {
      const prefs = `<site-id>31</site-id><prefs><nonexistent-user>${rest}</nonexistent-user></prefs>`;
      return answer("mail", "get_prefs", done(prefs));
    }
    // An update has the way in which it is done between itself and its result.
    return answer("mail", "update", `<set>${done("<mailname><name>info</name></mailname>")}</set>`);
  });
  const { mail } = yield* driver.open(server, { plan: "Default Domain", ip: "", reseller: false });
  return {
    mail: yield* Effect.orDie(Effect.fromNullishOr<Panel.PanelMail | undefined>(mail)),
    packets: Effect.map(received, Array.map(contentOf)),
    changes: Effect.map(received, (all) =>
      Array.filter(Array.map(all, contentOf), (packet) => !/^<(?:site|mail><get_)/.test(packet)),
    ),
  };
});

const to = (name: string, target: string) => ({ mailbox: name, target: Domain.Email.make(target) });
const password = Redacted.make("a long secret phrase");
const secret = "<password><value>a long secret phrase</value></password>";
const at = "<site-id>31</site-id>";

const setting = (rest: string) =>
  `<mail><set_prefs><filter>${at}</filter><prefs><nonexistent-user>${rest}</nonexistent-user></prefs></set_prefs></mail>`;

layer(database())("The mail at Plesk", (it) => {
  it.effect("is that of the website that the subscription has for the domain", () =>
    Effect.gen(function* () {
      const { mail, packets } = yield* open({ accounts: `${info}${team}${plain}` });
      assert.deepStrictEqual(yield* mail.mailboxes(account), [
        { address: "info@example.com", usedMegabytes: 12.5, quotaMegabytes: 500, suspended: false },
        { address: "old@example.com", usedMegabytes: 0, quotaMegabytes: null, suspended: false },
      ]);
      assert.deepStrictEqual(yield* packets, [
        "<site><get><filter><name>example.com</name></filter><dataset><gen_info></gen_info></dataset></get></site>",
        `<mail><get_info><filter>${at}</filter><mailbox></mailbox><mailbox-usage></mailbox-usage>` +
          "<forwarding></forwarding><aliases></aliases><autoresponder></autoresponder></get_info></mail>",
      ]);
      assert.deepStrictEqual(yield* mail.forwards(account), [
        to("info", "mira@example.org"),
        to("team", "mira@example.org"),
        to("team", "noor@example.org"),
      ]);
      const empty = yield* open();
      assert.deepStrictEqual(yield* empty.mail.mailboxes(account), []);
      const foreign = yield* open({ accounts: info, sites: site("31", "99") });
      assert.deepStrictEqual(yield* failureOf(foreign.mail.mailboxes(account)), {
        reason: "Refused",
        detail: "The subscription at Plesk has no website example.com.",
      });
    }),
  );

  it.effect("gets and changes mailboxes, which keep all else that Plesk has of them", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* open({ accounts: `${info}${team}` });
      yield* mail.addMailbox(account, { name: "sales", password, quotaMegabytes: 250, tells: null });
      yield* mail.addMailbox(account, { name: "team", password, quotaMegabytes: null, tells: null });
      yield* mail.editMailbox(account, "info@example.com", { password: null, quotaMegabytes: 1 });
      const large = "<mailbox><enabled>true</enabled><quota>-1</quota></mailbox>";
      assert.deepStrictEqual(yield* changes, [
        `<mail><create><filter>${at}<mailname><name>sales</name>` +
          `<mailbox><enabled>true</enabled><quota>262144000</quota></mailbox>${secret}</mailname></filter></create></mail>`,
        `<mail><update><set><filter>${at}<mailname><name>team</name>${large}` +
          `${forwarding("mira@example.org", "noor@example.org")}${secret}<antivir>off</antivir></mailname></filter></set></update></mail>`,
        `<mail><update><set><filter>${at}<mailname><name>info</name>` +
          "<mailbox><enabled>true</enabled><quota>1048576</quota></mailbox>" +
          `${forwarding("mira@example.org")}<alias>jo</alias><antivir>off</antivir></mailname></filter></set></update></mail>`,
      ]);
      const failure = yield* failureOf(
        mail
          .editMailbox(account, "team@example.org", { password: null, quotaMegabytes: null })
          .pipe(Effect.andThen(mail.editMailbox(account, "no@example.com", { password: null, quotaMegabytes: null }))),
      );
      assert.strictEqual(failure.detail, "Plesk has no such mailbox.");
    }),
  );

  it.effect("loses mailboxes, and goes on to forward what was forwarded besides", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* open({ accounts: `${info}${plain}` });
      yield* mail.removeMailbox(account, "old@example.com");
      yield* mail.removeMailbox(account, "info@example.com");
      const off = "<mailbox><enabled>false</enabled></mailbox>";
      assert.deepStrictEqual(yield* changes, [
        `<mail><remove><filter>${at}<name>old</name></filter></remove></mail>`,
        `<mail><remove><filter>${at}<name>info</name></filter></remove></mail>`,
        `<mail><create><filter>${at}<mailname><name>info</name>${off}${forwarding("mira@example.org")}</mailname></filter></create></mail>`,
      ]);
    }),
  );

  it.effect("forwards more before it forwards less", () =>
    Effect.gen(function* () {
      const single = mailname("gone", none, forwarding("mira@example.org"));
      const { changes, mail } = yield* open({ accounts: `${info}${single}` });
      yield* mail.changeForwards(account, {
        added: [to("info", "sam@example.org"), to("new", "sam@example.org")],
        removed: [to("info", "mira@example.org"), to("gone", "mira@example.org")],
      });
      const change = (how: string, inner: string) =>
        `<mail><update><${how}><filter>${at}<mailname><name>info</name>${inner}</mailname></filter></${how}></update></mail>`;
      assert.deepStrictEqual(yield* changes, [
        change("add", forwarding("sam@example.org")),
        change("remove", "<forwarding><address>mira@example.org</address></forwarding>"),
        `<mail><create><filter>${at}<mailname><name>new</name><mailbox><enabled>false</enabled></mailbox>` +
          `${forwarding("sam@example.org")}</mailname></filter></create></mail>`,
        `<mail><remove><filter>${at}<name>gone</name></filter></remove></mail>`,
      ]);
    }),
  );

  it.effect("goes back or to a mailbox if nobody has the address", () =>
    Effect.gen(function* () {
      const told = (rest: string) => Effect.flatMap(open({ rest }), ({ mail }) => mail.unmatched(account));
      const kept = { _tag: "Kept", mailbox: "info@example.com" } as const;
      assert.deepStrictEqual(yield* told("<reject/>"), { _tag: "Refused" });
      assert.deepStrictEqual(yield* told("<bounce>This address no longer accepts mail.</bounce>"), { _tag: "Refused" });
      assert.deepStrictEqual(yield* told("<forward>info@example.com</forward>"), kept);
      const { changes, mail } = yield* open();
      assert.deepStrictEqual(mail.fates, ["Refused", "Kept"]);
      yield* mail.setUnmatched(account, { _tag: "Refused" });
      yield* mail.setUnmatched(account, kept);
      assert.deepStrictEqual(yield* changes, [
        setting("<reject></reject>"),
        setting("<forward>info@example.com</forward>"),
      ]);
      const failure = yield* failureOf(mail.setUnmatched(account, { _tag: "Discarded" }));
      assert.strictEqual(failure.reason, "Unsupported");
    }),
  );
});
