import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels } from "@nmnmcc/wsctl/plugin/testing";
import { Effect, Redacted, type Schema } from "effect";

import { type Answers, clientOf, open, told } from "./played.ts";

const { account } = Panels;
const password = Redacted.make("a long secret phrase");
const megabyte = 1024 ** 2;

const mailbox = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  mailuser_id: "41",
  email: "info@example.com",
  cc: "",
  postfix: "y",
  quota_raw: 100 * megabyte,
  used_raw: megabyte,
  ...values,
});

const forwarding = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  forwarding_id: "51",
  source: "sales@example.com",
  destination: "jo@example.org",
  type: "forward",
  ...values,
});

const mails = (boxes: ReadonlyArray<Schema.Json>, forwardings: ReadonlyArray<Schema.Json>): Answers => ({
  mailquota_get_by_user: told(boxes),
  mail_forward_get: told(forwardings),
});

const rest = forwarding({
  forwarding_id: "52",
  source: "@example.com",
  destination: "info@example.com",
  type: "catchall",
});

const to = (name: string, target: string): Panel.SiteForward => ({ mailbox: name, target: Domain.Email.make(target) });

const opened = Effect.fnUntraced(function* (answers: Answers = {}) {
  const { changes, panel } = yield* open(answers);
  return { changes, mail: yield* Effect.orDie(Effect.fromNullishOr(panel.mail)) };
});

layer(database())("The mail of ISPConfig", (it) => {
  it.effect("is that of the domain of the service", () =>
    Effect.gen(function* () {
      const { mail } = yield* opened(
        mails(
          [
            mailbox({ cc: "jo@example.org, al@example.org" }),
            mailbox({ mailuser_id: "42", email: "info@second.example" }),
          ],
          [forwarding(), rest],
        ),
      );
      assert.deepStrictEqual(yield* mail.mailboxes(account), [
        { address: "info@example.com", usedMegabytes: 1, quotaMegabytes: 100, suspended: false },
      ]);
      assert.deepStrictEqual(yield* mail.forwards(account), [
        to("sales", "jo@example.org"),
        to("info", "jo@example.org"),
        to("info", "al@example.org"),
      ]);
      assert.deepStrictEqual(yield* mail.unmatched(account), { _tag: "Kept", mailbox: "info@example.com" });

      const other = yield* opened({ mail_domain_get_by_domain: told([{ sys_groupid: "8", server_id: "1" }]) });
      assert.deepStrictEqual(yield* failureOf(other.mail.mailboxes(account)), {
        reason: "Refused",
        detail: "The client has no mail for the domain of the service.",
      });
    }),
  );

  it.effect("gets a mailbox as long as the template has room, also for an address that only led on", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* opened(mails([mailbox()], [forwarding()]));
      yield* mail.addMailbox(account, { name: "sales", password, quotaMegabytes: 900, tells: null });
      assert.deepStrictEqual(yield* changes, [
        [
          "mail_user_add",
          {
            client_id: 5,
            params: {
              server_id: 1,
              email: "sales@example.com",
              login: "sales@example.com",
              password: "a long secret phrase",
              name: "sales",
              quota: 900 * megabyte,
              cc: "jo@example.org",
              postfix: "y",
            },
          },
        ],
        ["mail_forward_delete", { primary_id: 51 }],
      ]);
      for (const quotaMegabytes of [901, null]) {
        assert.deepStrictEqual(
          yield* failureOf(mail.addMailbox(account, { name: "new", password, quotaMegabytes, tells: null })),
          { reason: "Refused", detail: "The client template leaves 900 MB for this mailbox." },
        );
      }
      const full = yield* opened({ ...mails([mailbox()], []), client_get: told(clientOf({ limit_mailbox: "1" })) });
      assert.deepStrictEqual(
        yield* failureOf(full.mail.addMailbox(account, { name: "new", password, quotaMegabytes: 1, tells: null })),
        { reason: "Refused", detail: "The client template does not allow more of these." },
      );
    }),
  );

  it.effect("changes a mailbox, and still forwards once it is gone", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* opened(mails([mailbox({ cc: "jo@example.org" })], []));
      yield* mail.editMailbox(account, "info@example.com", { password: null, quotaMegabytes: 1000 });
      yield* mail.removeMailbox(account, "info@example.com");
      assert.deepStrictEqual(yield* changes, [
        ["mail_user_update", { client_id: 0, primary_id: 41, params: { quota: 1000 * megabyte } }],
        ["mail_user_delete", { primary_id: 41 }],
        [
          "mail_forward_add",
          {
            client_id: 5,
            params: {
              server_id: 1,
              source: "info@example.com",
              destination: "jo@example.org",
              type: "forward",
              active: "y",
            },
          },
        ],
      ]);
    }),
  );

  it.effect("goes where the customer says", () =>
    Effect.gen(function* () {
      const { changes, mail } = yield* opened(mails([mailbox({ cc: "jo@example.org" })], [forwarding()]));
      yield* mail.changeForwards(account, {
        added: [to("new", "jo@example.org")],
        removed: [to("info", "jo@example.org"), to("sales", "jo@example.org")],
      });
      assert.sameDeepMembers(
        [...(yield* changes)],
        [
          ["mail_user_update", { client_id: 0, primary_id: 41, params: { cc: "" } }],
          ["mail_forward_delete", { primary_id: 51 }],
          [
            "mail_forward_add",
            {
              client_id: 5,
              params: {
                server_id: 1,
                source: "new@example.com",
                destination: "jo@example.org",
                type: "forward",
                active: "y",
              },
            },
          ],
        ],
      );
    }),
  );

  it.effect("gives the rest to one mailbox, if the template allows it", () =>
    Effect.gen(function* () {
      const without = yield* opened(mails([mailbox()], []));
      assert.deepStrictEqual(yield* without.mail.unmatched(account), { _tag: "Refused" });
      yield* without.mail.setUnmatched(account, { _tag: "Refused" });
      yield* without.mail.setUnmatched(account, { _tag: "Kept", mailbox: "info@example.com" });
      assert.deepStrictEqual(yield* without.changes, [
        [
          "mail_catchall_add",
          {
            client_id: 5,
            params: {
              server_id: 1,
              source: "@example.com",
              destination: "info@example.com",
              type: "catchall",
              active: "y",
            },
          },
        ],
      ]);
      const kept = yield* opened(mails([mailbox()], [rest]));
      yield* kept.mail.setUnmatched(account, { _tag: "Refused" });
      assert.deepStrictEqual(yield* kept.changes, [["mail_catchall_delete", { primary_id: 52 }]]);

      const limited = yield* opened({
        ...mails([mailbox()], []),
        client_get: told(clientOf({ limit_mailcatchall: "0" })),
      });
      assert.deepStrictEqual(
        yield* failureOf(limited.mail.setUnmatched(account, { _tag: "Kept", mailbox: "info@example.com" })),
        { reason: "Refused", detail: "The client template does not allow to keep all other mail." },
      );
    }),
  );
});
