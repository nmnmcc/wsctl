import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, json, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Redacted, Schema, String } from "effect";

import { keyhelp } from "../src/KeyHelp.ts";

const { account, enter, givePassword, play, server } = Panels;

const made = json({ id: 7 }, 201);
const missing = json({ code: "404 Not Found", message: "No such thing." }, 404);

const clientOf = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  id: 5,
  username: "joshop",
  email: "jo@example.org",
  is_suspended: false,
  created_at: "2026-08-15T11:29:13+02:00",
  contact_data: { first_name: "", last_name: "Jo", company: "" },
  permissions: { email_catchall: true, ftp: true },
  ...values,
});

const siteOf = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  id: 11,
  id_user: 5,
  domain: "example.com",
  is_subdomain: false,
  is_system_domain: false,
  php_version: "",
  target: { target: "example.com", is_forwarding: false },
  ...values,
});

const gigabyte = 1024 ** 3;
const stats = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  disk_space: { value: gigabyte, max: 10 * gigabyte },
  traffic: { value: gigabyte / 2, max: -1 },
  domains: { value: 1, max: 5 },
  email_accounts: { value: 2, max: 10 },
  email_addresses: { value: 2, max: -1 },
  email_forwardings: { value: 1, max: -1 },
  databases: { value: 1, max: 1 },
  ftp_users: { value: 0, max: -1 },
  scheduled_tasks: { value: 0, max: -1 },
  ...values,
});

const plan = (id: number, name: string): Schema.Json => ({
  id,
  name,
  resources: { disk_space: 10 * gigabyte, traffic: -1, domains: 5, email_accounts: 10, databases: 1 },
});

type Answers = Readonly<Record<string, Reply>>;

const usual: Answers = {
  "GET /hosting-plans": json([plan(1, "Small"), plan(2, "Large")]),
  "GET /clients/name/joshop": json(clientOf()),
  "GET /clients/name/joshop/stats": json(stats()),
  "GET /domains/name/example.com": json(siteOf()),
};

/** What is asked for, below the address of the interface. */
const pathOf = ({ pathname }: URL) => String.replace("/api/v2", "")(pathname);

const Body = Schema.fromJsonString(Schema.Json);

/** A KeyHelp that answers what it is asked for, and the changes that were ordered from it. */
const open = Effect.fnUntraced(function* (answers: Answers = {}) {
  const all = { ...usual, ...answers };
  const { driver, received } = yield* play(keyhelp, ({ method, url }) => {
    const path = pathOf(url);
    return all[`${method} ${path}`] ?? (method === "POST" ? made : method === "GET" ? missing : json({ id: 7 }));
  });
  return {
    driver,
    received,
    panel: yield* driver.open(server, { plan: "Small" }),
    changes: Effect.flatMap(received, (requests) =>
      Effect.forEach(
        Array.filter(requests, ({ method }) => method !== "GET"),
        Effect.fnUntraced(function* ({ body, method, url }) {
          const what = `${method} ${pathOf(url)}`;
          return body === "" ? [what] : [what, yield* Effect.orDie(Schema.decodeEffect(Body)(body))];
        }),
      ),
    ),
  };
});

const mailOf = ({ mail }: Panel.Panel) => Effect.orDie(Effect.fromNullishOr(mail));
const password = Redacted.make("a long secret phrase");

layer(database())("KeyHelp", (it) => {
  it.effect("makes a client with the plan of the product, and its domain", () =>
    Effect.gen(function* () {
      const { changes, panel, received } = yield* open();
      assert.deepStrictEqual(yield* panel.create({ ...account, options: { plan: "Large" } }), {
        username: "joshop",
        data: {},
      });
      assert.deepStrictEqual(yield* changes, [
        [
          "POST /clients",
          {
            username: "joshop",
            email: "jo@example.org",
            password: "s3cret&=x",
            id_hosting_plan: 2,
            send_login_credentials: false,
            create_system_domain: false,
            contact_data: { last_name: "Jo", company: "" },
            language: "en",
          },
        ],
        ["POST /domains", { id_user: 5, domain: "example.com", is_email_domain: true }],
      ]);
      const [first] = yield* received;
      assert.strictEqual(first?.url.origin, "https://panel.example.net");
      assert.strictEqual(first?.headers["x-api-key"], "TOKEN123");
    }),
  );

  it.effect("makes nobody for a plan that is not there", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open();
      assert.deepStrictEqual(yield* failureOf(panel.create({ ...account, options: { plan: "Huge" } })), {
        reason: "Refused",
        detail: 'KeyHelp has no hosting plan with the name "Huge".',
      });
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("goes on with a client whose making was not heard of, and takes nobody else's", () =>
    Effect.gen(function* () {
      const taken = json({ code: "400 Bad Request", message: "The username is taken." }, 400);
      const again = yield* open({ "POST /clients": taken, "POST /domains": taken });
      yield* again.panel.create(account);
      const other = yield* open({
        "POST /clients": taken,
        "GET /clients/name/joshop": json(clientOf({ email: "someone@example.net" })),
      });
      assert.deepStrictEqual(yield* failureOf(other.panel.create(account)), {
        reason: "Refused",
        detail: "The username is taken.",
      });
      assert.isTrue(Option.isSome(yield* again.panel.earlier(account)));
      assert.isTrue(Option.isNone(yield* other.panel.earlier(account)));
      const none = yield* open({ "GET /clients/name/joshop": missing });
      assert.isTrue(Option.isNone(yield* none.panel.earlier(account)));
    }),
  );

  it.effect("suspends, changes and deletes a client, and gives it a password", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open({ "DELETE /clients/name/joshop": missing });
      yield* panel.suspend(account, "Unpaid");
      yield* panel.unsuspend(account);
      yield* panel.change(account);
      yield* givePassword(panel, { ...account, password });
      yield* panel.terminate(account);
      assert.deepStrictEqual(yield* changes, [
        ["PUT /clients/name/joshop", { is_suspended: true }],
        ["PUT /clients/name/joshop", { is_suspended: false }],
        ["PUT /clients/name/joshop", { id_hosting_plan: 1 }],
        ["PUT /clients/name/joshop", { password: "a long secret phrase", send_login_credentials: false }],
        ["DELETE /clients/name/joshop"],
      ]);
    }),
  );

  it.effect("waits while the web server of KeyHelp starts anew", () =>
    Effect.gen(function* () {
      const { panel } = yield* open({ "PUT /clients/name/joshop": { status: 503, body: "<html></html>" } });
      assert.deepStrictEqual(yield* failureOf(panel.suspend(account, "")), {
        reason: "Unreachable",
        detail: "KeyHelp answered with status 503.",
      });
    }),
  );

  it.effect("says what a client uses, and signs its customer in", () =>
    Effect.gen(function* () {
      const { panel } = yield* open({
        "GET /login/name/joshop": json({ url: "https://panel.example.net/index.php?sso_request=a&sso_token=b" }),
      });
      const usage = yield* Effect.orDie(Effect.fromNullishOr(panel.usage));
      assert.deepStrictEqual(yield* usage(account), {
        disk: { used: 1024, limit: 10_240 },
        traffic: { used: 512, limit: null },
        websites: { used: 1, limit: 5 },
        mailboxes: { used: 2, limit: 10 },
        databases: { used: 1, limit: 1 },
      });
      assert.strictEqual(
        (yield* enter(panel, account)).href,
        "https://panel.example.net/index.php?sso_request=a&sso_token=b",
      );
      const strange = yield* open({ "GET /login/name/joshop": json({ url: "javascript:void(0)" }) });
      assert.strictEqual((yield* failureOf(enter(strange.panel, account))).reason, "Unreachable");
    }),
  );

  it.effect("lists its clients with their first main domain, and its hosting plans", () =>
    Effect.gen(function* () {
      const { driver } = yield* open({
        "GET /clients": json([clientOf(), clientOf({ id: 6, username: "other", is_suspended: true })]),
        "GET /domains": json([siteOf(), siteOf({ id: 12, domain: "second.example" })]),
      });
      const accounts = yield* Effect.orDie(Effect.fromNullishOr(driver.accounts));
      assert.deepStrictEqual(
        Array.map(yield* accounts(server), ({ domain, since, suspended, username }) => [
          username,
          domain,
          suspended,
          `${since}`,
        ]),
        [
          ["joshop", "example.com", false, "2026-08-15"],
          ["other", null, true, "2026-08-15"],
        ],
      );
      const packages = yield* Effect.orDie(Effect.fromNullishOr(driver.packages));
      assert.deepStrictEqual(
        Array.head(yield* packages(server)),
        Option.some({
          name: "Small",
          limits: { disk: 10_240, traffic: null, websites: 5, mailboxes: 10, databases: 1 },
        }),
      );
    }),
  );
});

const address = (values: Readonly<Record<string, Schema.Json>>): Schema.Json => ({
  email: "info@example.com",
  size: 1024 ** 2,
  max_size: 100 * 1024 ** 2,
  catch_all: false,
  store_forwarded_emails: true,
  forwardings: [],
  ...values,
});

const mails = (...each: ReadonlyArray<Schema.Json>): Answers => ({
  "GET /clients/name/joshop/resources": json({ emails: each }),
});

const to = (mailbox: string, target: string): Panel.SiteForward => ({
  mailbox,
  target: Domain.Email.make(target),
});

layer(database())("The mail of KeyHelp", (it) => {
  it.effect("tells mailboxes from what only forwards", () =>
    Effect.gen(function* () {
      const { panel } = yield* open(
        mails(
          address({ catch_all: true, forwardings: ["jo@example.org"] }),
          address({ email: "sales@example.com", store_forwarded_emails: false, forwardings: ["jo@example.org"] }),
          address({ email: "info@second.example" }),
        ),
      );
      const mail = yield* mailOf(panel);
      assert.deepStrictEqual(yield* mail.mailboxes(account), [
        { address: "info@example.com", usedMegabytes: 1, quotaMegabytes: 100, suspended: false },
      ]);
      assert.deepStrictEqual(yield* mail.forwards(account), [
        to("info", "jo@example.org"),
        to("sales", "jo@example.org"),
      ]);
      assert.deepStrictEqual(yield* mail.unmatched(account), { _tag: "Kept", mailbox: "info@example.com" });
    }),
  );

  it.effect("makes a mailbox as long as the plan has room, also of an address that only forwards", () =>
    Effect.gen(function* () {
      const forwarder = mails(
        address({ email: "sales@example.com", store_forwarded_emails: false, forwardings: ["jo@example.org"] }),
      );
      const { changes, panel } = yield* open(forwarder);
      const mail = yield* mailOf(panel);
      yield* mail.addMailbox(account, { name: "info", password, quotaMegabytes: null, tells: null });
      yield* mail.addMailbox(account, { name: "sales", password, quotaMegabytes: 10, tells: null });
      assert.deepStrictEqual(yield* changes, [
        [
          "POST /emails",
          {
            id_user: 5,
            email: "info@example.com",
            password: "a long secret phrase",
            max_size: -1,
            store_forwarded_emails: true,
          },
        ],
        [
          "PUT /emails/name/sales%40example.com",
          { password: "a long secret phrase", max_size: 10 * 1024 ** 2, store_forwarded_emails: true },
        ],
      ]);
      const full = yield* open({
        ...forwarder,
        "GET /clients/name/joshop/stats": json(stats({ email_accounts: { value: 10, max: 10 } })),
      });
      const crowded = yield* mailOf(full.panel);
      assert.deepStrictEqual(
        yield* failureOf(crowded.addMailbox(account, { name: "info", password, quotaMegabytes: null, tells: null })),
        { reason: "Refused", detail: "The hosting plan does not allow more of these." },
      );
    }),
  );

  it.effect("changes where mail goes, and deletes what goes nowhere any more", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open(
        mails(
          address({ forwardings: ["jo@example.org"] }),
          address({ email: "sales@example.com", store_forwarded_emails: false, forwardings: ["jo@example.org"] }),
        ),
      );
      const mail = yield* mailOf(panel);
      yield* mail.changeForwards(account, {
        added: [to("new", "jo@example.org")],
        removed: [to("info", "jo@example.org"), to("sales", "jo@example.org")],
      });
      yield* mail.removeMailbox(account, "info@example.com");
      assert.deepStrictEqual(yield* changes, [
        [
          "POST /emails",
          {
            id_user: 5,
            email: "new@example.com",
            forwardings: ["jo@example.org"],
            store_forwarded_emails: false,
          },
        ],
        ["PUT /emails/name/info%40example.com", { forwardings: [] }],
        ["DELETE /emails/name/sales%40example.com"],
        ["DELETE /emails/name/info%40example.com"],
        [
          "POST /emails",
          {
            id_user: 5,
            email: "info@example.com",
            forwardings: ["jo@example.org"],
            store_forwarded_emails: false,
          },
        ],
      ]);
    }),
  );

  it.effect("gives the rest to one mailbox, if the plan allows it", () =>
    Effect.gen(function* () {
      const two = mails(address({ catch_all: true }), address({ email: "jo@example.com" }));
      const { changes, panel } = yield* open(two);
      const mail = yield* mailOf(panel);
      yield* mail.setUnmatched(account, { _tag: "Kept", mailbox: "jo@example.com" });
      yield* mail.setUnmatched(account, { _tag: "Refused" });
      assert.deepStrictEqual(yield* changes, [
        ["PUT /emails/name/info%40example.com", { catch_all: false }],
        ["PUT /emails/name/jo%40example.com", { catch_all: true }],
        ["PUT /emails/name/info%40example.com", { catch_all: false }],
      ]);
      const without = yield* open({
        ...two,
        "GET /clients/name/joshop": json(clientOf({ permissions: { email_catchall: false, ftp: true } })),
      });
      const limited = yield* mailOf(without.panel);
      assert.deepStrictEqual(
        yield* failureOf(limited.setUnmatched(account, { _tag: "Kept", mailbox: "jo@example.com" })),
        { reason: "Refused", detail: "The hosting plan does not allow to keep all other mail." },
      );
    }),
  );
});
