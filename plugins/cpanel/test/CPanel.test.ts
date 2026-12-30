import { assert, describe, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Option, Record, Redacted, Result, Schema, String } from "effect";

import { cpanel } from "../src/CPanel.ts";

const { account, addRecords, givePassword, play, server } = Panels;

const accepted = (data = "{}"): Reply => ({
  body: `{"metadata":{"version":1,"result":1,"reason":"OK"},"data":${data}}`,
});
const denied = (reason: string): Reply => ({
  body: `{"metadata":{"version":1,"result":0,"reason":"${reason}"}}`,
});

const nobody = accepted('{"acct":[]}');
const listed = (email: string, suspended: 0 | 1) =>
  accepted(
    `{"acct":[{"user":"joshop","domain":"example.com","email":"${email}","ip":"192.0.2.10","suspended":${suspended}}]}`,
  );
const active = listed("jo@example.org", 0);
const suspended = listed("jo@example.org", 1);

const lookup = [
  "listaccts",
  { searchtype: "user", searchmethod: "exact", search: "joshop", want: "user,domain,email,ip,suspended" },
] as const;

const product = {
  package: "reseller_basic",
  dedicatedIp: false,
  reseller: false,
  resellerAccounts: null,
  resellerDiskGigabytes: null,
  resellerTrafficGigabytes: null,
  oversell: false,
  keepDns: false,
};

/** What cPanel's own API answers that did what it was asked to. */
const done = (data: string) => accepted(`{"uapi":{"status":1,"errors":null,"data":${data}}}`);
const refusing = accepted('{"uapi":{"status":0,"errors":["The function does not exist."],"data":null}}');

/** What asks a function of it for the account of these tests. */
const asking = (name: string, parameters: Readonly<Record<string, string>> = {}, module = "Email") =>
  [
    "uapi_cpanel",
    { "cpanel.user": "joshop", "cpanel.module": module, "cpanel.function": name, ...parameters },
  ] as const;

/** The backup of a day, of which WHM tells no more. */
const day = (text: string) => ({
  id: text,
  madeAt: text,
  parts: ["files", "databases", "mail"],
  megabytes: null,
});

const backupsOf = ({ backups }: Panel.Panel) =>
  backups === undefined ? Effect.die("There are no backups.") : Effect.succeed(backups);

/** How it brings back what is in them. */
const restoringOf = (panel: Panel.Panel) =>
  Effect.flatMap(backupsOf(panel), ({ restoring }) =>
    restoring === undefined ? Effect.die("Nothing can be brought back.") : Effect.succeed(restoring),
  );

const encodeJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** The settings of WHM for backups, as a new server has them, with backups on two days of the week. */
const configured = {
  backupenable: 1,
  backup_daily_enable: 1,
  backupdays: "1,3",
  backup_daily_retention: 5,
  backup_weekly_enable: 0,
  backup_weekly_day: "0",
  backup_weekly_retention: 4,
  backup_monthly_enable: "1",
  backup_monthly_dates: "1,15",
  backup_monthly_retention: "2",
};

const mailOf = ({ mail }: Panel.Panel) => (mail === undefined ? Effect.die("There is no mail.") : Effect.succeed(mail));

const relocationOf = ({ relocation }: Panel.Panel) =>
  relocation === undefined ? Effect.die("Accounts stay where they are.") : Effect.succeed(relocation);

const open = (answers: Panels.Answers, settings: Schema.Json = product) =>
  Effect.gen(function* () {
    const { calls, driver } = yield* play(cpanel, answers);
    return { calls, panel: yield* driver.open(server, settings) };
  });

/** What an account is made with of the language that it is to have. */
const saidOf = (language: Domain.Language) =>
  Effect.gen(function* () {
    const { calls, panel } = yield* open({ createacct: accepted() });
    yield* panel.create({ ...account, owner: { ...account.owner, language } });
    return Array.map(yield* calls, ([, parameters]) => parameters["language"]);
  });

// oxlint-disable-next-line effecttsgo/schema-sync -- It is plain JSON that cannot fail.
const json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

/** A record as cPanel is told of it. */
const added = (dname: string, record_type: string, ...data: ReadonlyArray<string>) =>
  json({ dname, ttl: 3600, record_type, data });

const session = "tokyo1copya20261227094121abcd";
const inState = (state: string) => accepted(`{"state_name":"${state}"}`);
/** The log of a transfer, a line for each of these. */
const logOf = (...lines: ReadonlyArray<object>) =>
  accepted(
    json({
      log: Array.join(
        Array.map(lines, (contents) => json({ type: "control", pid: 1, contents })),
        "\n",
      ),
    }),
  );
const item = (action: string, queue: string, msg: object = { size: 1 }, name = "joshop") => ({
  action,
  queue,
  item: name,
  item_type: "AccountRemoteRoot",
  msg,
});
const begun = { action: "start", time: 1, child_number: 0 };
const copied = item("success-item", "TRANSFER", { warnings: 0, message: null });
const restored = item("success-item", "RESTORE", { warnings: 2, message: null });
const ready = {
  listpkgs: accepted('{"pkg":[{"name":"reseller_basic"},{"name":"default"}]}'),
  getdiskusage: accepted(
    '{"partition":[{"mount":"/","available":1048576},{"mount":"/home","available":10485760},{"mount":"/boot","available":1}]}',
  ),
  listsshkeys: accepted('{"keys":[{"file":"wsctl","private":1,"authorized":0,"comment":"","ctime":1,"mtime":1}]}'),
  verify_new_username_for_restore: accepted(),
};

/** Whether a transfer in a state is begun. */
const begins = (state: string) =>
  Effect.gen(function* () {
    const { calls, panel } = yield* open({
      get_transfer_session_state: inState(state),
      start_transfer_session: accepted('{"pid":1}'),
    });
    yield* (yield* relocationOf(panel)).fetch(session);
    return Array.some(yield* calls, ([name]) => name === "start_transfer_session");
  });

/** Whether one is stopped. */
const stops = (state: string) =>
  Effect.gen(function* () {
    const { calls, panel } = yield* open({
      get_transfer_session_state: inState(state),
      abort_transfer_session: accepted(),
    });
    yield* (yield* relocationOf(panel)).stop(session);
    return Array.some(yield* calls, ([name]) => name === "abort_transfer_session");
  });

/** What is said of one with this in its log. */
const saidOfTransfer = (state: string, ...lines: ReadonlyArray<object>) =>
  Effect.gen(function* () {
    const { panel } = yield* open({
      get_transfer_session_state: inState(state),
      fetch_transfer_session_log: logOf(begun, ...lines),
    });
    return yield* (yield* relocationOf(panel)).fetched(account, session);
  });

const failed = (reason: string) => ({ _tag: "Failed" as const, reason });

/** What becomes of the old account that WHM lists so. */
const leaving = (reply: Reply) =>
  Effect.gen(function* () {
    const { calls, panel } = yield* open({ listaccts: reply, removeacct: accepted() });
    const { leave, presence } = yield* relocationOf(panel);
    const there = yield* presence(account);
    const isRefused = yield* Effect.isFailure(leave(account));
    const removed = Array.filterMap(yield* calls, ([name, parameters]) =>
      name === "removeacct" ? Result.succeed(parameters) : Result.failVoid,
    );
    return { there, isRefused, removed };
  });

/** When a server with these settings makes backups. */
const scheduleOf = (settings: Partial<typeof configured>) =>
  Effect.gen(function* () {
    const config = yield* Effect.orDie(encodeJson({ backup_config: { ...configured, ...settings } }));
    const { panel } = yield* open({ backup_config_get: accepted(config) });
    const { schedule } = yield* backupsOf(panel);
    assert(schedule !== undefined);
    return yield* schedule(account);
  });

layer(database())("cPanel", (it) => {
  it.effect("signs in with a token, at the usual port, to a server with a valid certificate", () =>
    Effect.gen(function* () {
      const { driver, received } = yield* play(cpanel, { version: accepted('{"version":"11.118.0.5"}') });
      yield* driver.test(server);
      const [request] = yield* received;
      assert.strictEqual(request?.method, "POST");
      assert.strictEqual(request?.url.href, "https://panel.example.net:2087/json-api/version?api.version=1");
      assert.strictEqual(request?.headers["authorization"], "whm reseller:TOKEN123");
      assert.isTrue(request?.isVerified);
    }),
  );

  it.effect("goes to another port and takes any certificate if it is told to", () =>
    Effect.gen(function* () {
      const { driver, received } = yield* play(cpanel, { version: accepted('{"version":"11.118.0.5"}') });
      yield* driver.test({ ...server, port: 8443, verified: false });
      const [request] = yield* received;
      assert.strictEqual(request?.url.host, "panel.example.net:8443");
      assert.isFalse(request?.isVerified);
    }),
  );

  it.effect("tells a wrong token from a server that makes no sense", () =>
    Effect.gen(function* () {
      const closed = yield* play(cpanel, { version: { status: 403, body: "<html>Access denied</html>" } });
      assert.deepStrictEqual(yield* failureOf(closed.driver.test(server)), {
        reason: "Refused",
        detail: "WHM does not accept the user or the token.",
      });
      const broken = yield* play(cpanel, { version: { status: 502, body: "<html>Bad gateway</html>" } });
      assert.strictEqual((yield* failureOf(broken.driver.test(server))).reason, "Unreachable");
      const other = yield* play(cpanel, { version: accepted() });
      assert.strictEqual((yield* failureOf(other.driver.test(server))).reason, "Unreachable");
    }),
  );

  it.effect("tells the language of the account, if cPanel brings it along", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* saidOf("ja"), ["ja"]);
      assert.deepStrictEqual(yield* saidOf("fr"), [undefined]);
    }),
  );

  it.effect("creates an account", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ createacct: accepted() });
      assert.deepStrictEqual(yield* panel.create(account), { username: "joshop", data: {} });
      assert.deepStrictEqual(yield* calls, [
        [
          "createacct",
          {
            username: "joshop",
            domain: "example.com",
            password: "s3cret&=x",
            plan: "reseller_basic",
            contactemail: "jo@example.org",
            language: "en",
          },
        ],
      ]);
    }),
  );

  it.effect("gives an account what the product has, and first what was chosen", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open(
        { createacct: accepted(), changepackage: accepted(), setresellerlimits: accepted() },
        { ...product, dedicatedIp: true, reseller: true, resellerAccounts: 50 },
      );
      const chosen: Panel.Account = { ...account, options: { package: "reseller_pro" } };
      yield* panel.create(chosen);
      yield* panel.change(chosen);
      yield* panel.change(account);
      const [[, created] = [], ...rest] = yield* calls;
      assert.deepInclude(created, { plan: "reseller_pro", ip: "y", reseller: "1" });
      const limited = [
        "setresellerlimits",
        {
          user: "joshop",
          enable_account_limit: "1",
          account_limit: "50",
          enable_resource_limits: "0",
          enable_overselling: "0",
          enable_overselling_diskspace: "0",
          enable_overselling_bandwidth: "0",
        },
      ] as const;
      assert.deepStrictEqual(rest, [
        limited,
        ["changepackage", { user: "joshop", pkg: "reseller_pro" }],
        limited,
        ["changepackage", { user: "joshop", pkg: "reseller_basic" }],
        limited,
      ]);
    }),
  );

  it.effect("lets a reseller have disk and traffic in all, and sell more of it if the product says so", () =>
    Effect.gen(function* () {
      const settings = { ...product, reseller: true, resellerDiskGigabytes: 100, resellerTrafficGigabytes: 1000 };
      const { calls, panel } = yield* open(
        { createacct: accepted(), setresellerlimits: accepted() },
        { ...settings, oversell: true },
      );
      yield* panel.create(account);
      const [, [, limited] = []] = yield* calls;
      assert.deepStrictEqual(limited, {
        user: "joshop",
        enable_account_limit: "0",
        enable_resource_limits: "1",
        diskspace_limit: "102400",
        bandwidth_limit: "1024000",
        enable_overselling: "1",
        enable_overselling_diskspace: "1",
        enable_overselling_bandwidth: "1",
      });
      const halfLimited = { ...settings, resellerTrafficGigabytes: null };
      assert.isFalse(Schema.is(cpanel.settings)(halfLimited));
      // Nobody is asked for the limits of an account that is no reseller, so nothing can be wrong with them.
      assert.isTrue(Schema.is(cpanel.settings)({ ...halfLimited, reseller: false }));
    }),
  );

  it.effect("gives an account the limits of its options instead of those of its package", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({
        createacct: accepted(),
        editquota: accepted(),
        limitbw: accepted(),
        modifyacct: accepted(),
        changepackage: accepted(),
      });
      const limited: Panel.Account = {
        ...account,
        options: { disk: "2.5", traffic: "unlimited", mailboxes: "25", shell: "0", cgi: "1", cores: "4" },
      };
      yield* panel.create(limited);
      yield* panel.change(limited);
      const [, ...after] = yield* calls;
      const limits = [
        ["editquota", { user: "joshop", quota: "2560" }],
        ["limitbw", { user: "joshop", bwlimit: "unlimited" }],
        ["modifyacct", { user: "joshop", MAXPOP: "25", HASCGI: "1", HASSHELL: "0" }],
      ] as const;
      assert.deepStrictEqual(after, [
        ...limits,
        ["changepackage", { user: "joshop", pkg: "reseller_basic" }],
        ...limits,
      ]);
    }),
  );

  it.effect("refuses a limit that it cannot read, before it makes anything", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ createacct: accepted(), modifyacct: accepted() });
      const failure = yield* failureOf(panel.create({ ...account, options: { mailboxes: "many" } }));
      assert.strictEqual(failure.reason, "Refused");
      assert.deepStrictEqual(yield* calls, []);
    }),
  );

  it.effect("creates nothing without a domain", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ createacct: accepted() });
      assert.strictEqual((yield* failureOf(panel.create({ ...account, domain: null }))).reason, "Refused");
      assert.deepStrictEqual(yield* calls, []);
    }),
  );

  it.effect("finds the account that it has created already, and not someone else's", () =>
    Effect.gen(function* () {
      const reason = "This system already has an account named “joshop”.";
      const again = yield* open({ createacct: denied(reason), listaccts: active });
      assert.deepStrictEqual(yield* again.panel.create(account), { username: "joshop", data: {} });
      assert.deepStrictEqual((yield* again.calls)[1], lookup);
      assert.deepStrictEqual(yield* again.panel.earlier(account), Option.some({ username: "joshop", data: {} }));
      const refused = { reason: "Refused", detail: reason };
      const taken = yield* open({ createacct: denied(reason), listaccts: listed("someone@example.net", 0) });
      assert.deepStrictEqual(yield* failureOf(taken.panel.create(account)), refused);
      assert.deepStrictEqual(yield* taken.panel.earlier(account), Option.none());
      const missing = yield* open({ createacct: denied(reason), listaccts: nobody });
      assert.deepStrictEqual(yield* failureOf(missing.panel.create(account)), refused);
      assert.deepStrictEqual(yield* missing.panel.earlier(account), Option.none());
    }),
  );

  it.effect("suspends an account and lifts the suspension", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ suspendacct: accepted(), unsuspendacct: accepted() });
      yield* panel.suspend(account, "Überfällig: Rechnung 7");
      yield* panel.unsuspend(account);
      assert.deepStrictEqual(yield* calls, [
        ["suspendacct", { user: "joshop", reason: "Überfällig: Rechnung 7" }],
        ["unsuspendacct", { user: "joshop" }],
      ]);
    }),
  );

  it.effect("minds no suspension that is as it should be", () =>
    Effect.gen(function* () {
      const no = denied("Not possible.");
      const isSuspended = yield* open({ suspendacct: no, unsuspendacct: no, listaccts: suspended });
      yield* isSuspended.panel.suspend(account, "");
      assert.strictEqual((yield* failureOf(isSuspended.panel.unsuspend(account))).detail, "Not possible.");
      const isActive = yield* open({ suspendacct: no, unsuspendacct: no, listaccts: active });
      yield* isActive.panel.unsuspend(account);
      assert.strictEqual((yield* failureOf(isActive.panel.suspend(account, ""))).detail, "Not possible.");
    }),
  );

  it.effect("deletes an account, and does not mind if it is gone", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ removeacct: accepted() });
      yield* panel.terminate(account);
      assert.deepStrictEqual(yield* calls, [["removeacct", { username: "joshop", keepdns: "0" }]]);
      const gone = yield* open({ removeacct: denied("No such account."), listaccts: nobody });
      yield* gone.panel.terminate(account);
      const keeping = yield* open({ removeacct: accepted() }, { ...product, keepDns: true });
      yield* keeping.panel.terminate(account);
      assert.deepStrictEqual(yield* keeping.calls, [["removeacct", { username: "joshop", keepdns: "1" }]]);
    }),
  );

  it.effect("does not take an account for deleted that is there or that it may not see", () =>
    Effect.gen(function* () {
      const no = denied("You may not do this.");
      const refused = { reason: "Refused", detail: "You may not do this." };
      const kept = yield* open({ removeacct: no, listaccts: active });
      assert.deepStrictEqual(yield* failureOf(kept.panel.terminate(account)), refused);
      const hidden = yield* open({ removeacct: no, listaccts: denied("Nor this.") });
      assert.deepStrictEqual(yield* failureOf(hidden.panel.terminate(account)), refused);
      const silent = yield* open({ removeacct: no, listaccts: { status: 502, body: "" } });
      assert.strictEqual((yield* failureOf(silent.panel.terminate(account))).reason, "Unreachable");
    }),
  );

  it.effect("sets a password", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ passwd: accepted() });
      yield* givePassword(panel, account);
      assert.deepStrictEqual(yield* calls, [["passwd", { user: "joshop", password: "s3cret&=x" }]]);
    }),
  );

  it.effect("reads how much is used, in every unit", () =>
    Effect.gen(function* () {
      const usage = Effect.fnUntraced(function* (used: string, limit: string, resources = refusing) {
        const { panel } = yield* open({
          accountsummary: accepted(`{"acct":[{"diskused":"${used}","disklimit":"${limit}"}]}`),
          uapi_cpanel: resources,
        });
        return yield* panel.usage?.(account) ?? Effect.die("There is no usage.");
      });
      // An older version, or a package without that, tells the disk alone.
      const diskOf = (used: string, limit: string) => Effect.map(usage(used, limit), ({ disk }) => disk);
      assert.deepStrictEqual(yield* diskOf("150M", "2G"), { used: 150, limit: 2048 });
      assert.deepStrictEqual(yield* diskOf("0M", "unlimited"), { used: 0, limit: null });
      assert.deepStrictEqual(yield* diskOf("2048K", "1.5G"), { used: 2, limit: 1536 });
      assert.deepStrictEqual(yield* diskOf("100", "1T"), { used: 100, limit: 1_048_576 });
      assert.deepStrictEqual(
        yield* usage(
          "150M",
          "2G",
          done(
            json([
              { id: "disk_usage", usage: 157_286_400, maximum: 2_147_483_648, formatter: "format_bytes" },
              { id: "bandwidth", usage: "3221225472", maximum: 10_737_418_240, formatter: "format_bytes" },
              { id: "addon_domains", usage: 2, maximum: 4, formatter: null },
              { id: "email_accounts", usage: 7, maximum: null, formatter: null },
              // What an extension adds has a form of its own.
              { id: "lvecpu", usage: "1.5 cores", maximum: {}, formatter: "percent" },
            ]),
          ),
        ),
        {
          disk: { used: 150, limit: 2048 },
          traffic: { used: 3072, limit: 10_240 },
          websites: { used: 3, limit: 5 },
          mailboxes: { used: 7, limit: null },
          databases: undefined,
        },
      );
      yield* Effect.forEach(["", "M", "-1M", "NaN", "Infinity", "lots"], (nonsense) =>
        Effect.map(failureOf(usage(nonsense, "1G")), ({ reason }) => assert.strictEqual(reason, "Unreachable")),
      );
    }),
  );

  it.effect("lists all accounts, and tells those of resellers", () =>
    Effect.gen(function* () {
      const { calls, driver } = yield* play(cpanel, {
        listaccts: accepted(
          '{"acct":[' +
            '{"user":"joshop","domain":"example.com","email":"jo@example.org","plan":"reseller_basic",' +
            '"ip":"192.0.2.10","suspended":0,"unix_startdate":1700000000,"owner":"root","diskused":"6144M"},' +
            '{"user":"bo","domain":"bo.example","email":"*unknown*","plan":"agency_small",' +
            '"ip":"192.0.2.11","suspended":1,"unix_startdate":1600000000,"owner":"agency","diskused":"unknown"}]}',
        ),
      });
      const all = yield* driver.accounts?.(server) ?? Effect.die("There is no list.");
      assert.deepStrictEqual(yield* calls, [
        ["listaccts", { want: "user,domain,email,plan,ip,suspended,unix_startdate,owner,diskused" }],
      ]);
      assert.deepStrictEqual(all, [
        {
          id: "joshop",
          username: "joshop",
          domain: Domain.HostName.make("example.com"),
          name: "",
          company: "",
          email: Domain.Email.make("jo@example.org"),
          plan: "reseller_basic",
          ip: "192.0.2.10",
          suspended: false,
          since: Domain.CalendarDate.make("2023-11-14"),
          usedMegabytes: 6144,
          reseller: null,
          data: {},
        },
        {
          id: "bo",
          username: "bo",
          domain: Domain.HostName.make("bo.example"),
          name: "",
          company: "",
          email: null,
          plan: "agency_small",
          ip: "192.0.2.11",
          suspended: true,
          since: Domain.CalendarDate.make("2020-09-13"),
          reseller: "agency",
          data: {},
        },
      ]);
    }),
  );

  it.effect("signs a customer in", () =>
    Effect.gen(function* () {
      const login = Effect.fnUntraced(function* (url: string) {
        const { calls, panel } = yield* open({ create_user_session: accepted(`{"url":"${url}"}`) });
        const link = yield* panel.login?.(account, null) ?? Effect.die("There is no login.");
        assert.deepStrictEqual(yield* calls, [["create_user_session", { user: "joshop", service: "cpaneld" }]]);
        return link.href;
      });
      const url = "https://panel.example.net:2083/cpsess1/login/?session=joshop%3Ax";
      assert.strictEqual(yield* login(url), url);
      assert.strictEqual((yield* failureOf(login("javascript:alert(1)"))).reason, "Unreachable");
      assert.strictEqual((yield* failureOf(login("/login"))).reason, "Unreachable");
    }),
  );

  it.effect("signs a customer in to a part of cPanel, or to webmail", () =>
    Effect.gen(function* () {
      const url = "https://panel.example.net:2083/cpsess1/login/?session=joshop%3Ax";
      const { calls, panel } = yield* open({ create_user_session: accepted(`{"url":"${url}"}`) });
      const login = (to: Panel.Shortcut) => panel.login?.(account, to) ?? Effect.die("There is no login.");
      yield* login("mail");
      yield* login("webmail");
      assert.deepStrictEqual(yield* calls, [
        ["create_user_session", { user: "joshop", service: "cpaneld", app: "Email_Accounts" }],
        ["create_user_session", { user: "joshop", service: "webmaild" }],
      ]);
    }),
  );

  it.effect("makes a mailbox through WHM with cPanel's own API, and says why cPanel refuses one", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ uapi_cpanel: done('"info+example.com"') });
      const mailbox = {
        name: "info",
        password: Redacted.make("a long secret phrase"),
        quotaMegabytes: null,
        tells: null,
      };
      yield* (yield* mailOf(panel)).addMailbox(account, mailbox);
      assert.deepStrictEqual(yield* calls, [
        asking("add_pop", { email: "info", domain: "example.com", password: "a long secret phrase" }),
      ]);
      const taken = accepted('{"uapi":{"status":0,"errors":["The account info@example.com already exists."]}}');
      const mail = yield* mailOf((yield* open({ uapi_cpanel: taken })).panel);
      const failure = yield* failureOf(mail.addMailbox(account, { ...mailbox, quotaMegabytes: 500 }));
      assert.deepStrictEqual(failure, { reason: "Refused", detail: "The account info@example.com already exists." });
    }),
  );

  it.effect("lists the mailboxes of an account without its main account, and says why cPanel refuses", () =>
    Effect.gen(function* () {
      // As cPanel documents them, with the main account among the mailboxes.
      const pops = `[
        {"email":"Main Account","login":"joshop","user":"joshop","domain":"example.com","_diskused":2097152,
          "_diskquota":0,"diskquota":"unlimited","suspended_login":0,"suspended_incoming":0,"mtime":1415894498},
        {"email":"info@example.com","login":"info@example.com","user":"info","domain":"example.com","_diskused":524288,
          "_diskquota":262144000,"diskquota":250,"txtdiskquota":250,"suspended_login":0,"suspended_incoming":0,
          "suspended_outgoing":0,"mtime":1415894498},
        {"email":"old@shop.example","login":"old@shop.example","user":"old","domain":"shop.example","_diskused":0,
          "_diskquota":0,"diskquota":"unlimited","txtdiskquota":"unlimited","suspended_login":1,"suspended_incoming":0,
          "mtime":1415894498}
      ]`;
      const { calls, panel } = yield* open({ uapi_cpanel: done(pops) });
      assert.deepStrictEqual(yield* (yield* mailOf(panel)).mailboxes(account), [
        { address: "info@example.com", usedMegabytes: 0.5, quotaMegabytes: 250, suspended: false },
        { address: "old@shop.example", usedMegabytes: 0, quotaMegabytes: null, suspended: true },
      ]);
      assert.deepStrictEqual(yield* calls, [asking("list_pops_with_disk")]);
      const suspending = yield* open({
        uapi_cpanel: accepted('{"uapi":{"status":0,"errors":["The account is suspended."],"data":null}}'),
      });
      const failure = yield* failureOf((yield* mailOf(suspending.panel)).mailboxes(account));
      assert.deepStrictEqual(failure, { reason: "Refused", detail: "The account is suspended." });
    }),
  );

  it.effect("changes the space and, if there is a new one, the password of a mailbox, and deletes it", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({ uapi_cpanel: done("null") });
      const mail = yield* mailOf(panel);
      const password = Redacted.make("a long secret phrase");
      yield* mail.editMailbox(account, "info@example.com", { password: null, quotaMegabytes: null });
      yield* mail.editMailbox(account, "info@shop.example", { password, quotaMegabytes: 250 });
      yield* mail.removeMailbox(account, "info@shop.example");
      const other = { email: "info", domain: "shop.example" };
      assert.deepStrictEqual(yield* calls, [
        asking("edit_pop_quota", { email: "info", domain: "example.com", quota: "0" }),
        asking("edit_pop_quota", { ...other, quota: "250" }),
        asking("passwd_pop", { ...other, password: "a long secret phrase" }),
        asking("delete_pop", other),
      ]);
    }),
  );

  it.effect("lists what is forwarded to addresses alone, and makes new forwards before it deletes old ones", () =>
    Effect.gen(function* () {
      const forwarders = `[
        {"dest":"team@example.com","forward":"mira@example.org","html_dest":"team@example.com"},
        {"dest":"robot@example.com","forward":"|/home/joshop/bin/answer"},
        {"dest":"nobody@example.com","forward":":fail: No such person"}
      ]`;
      const listing = yield* open({ uapi_cpanel: done(forwarders) });
      const old = { mailbox: "team", target: Domain.Email.make("mira@example.org") };
      assert.deepStrictEqual(yield* (yield* mailOf(listing.panel)).forwards(account), [old]);
      assert.deepStrictEqual(yield* listing.calls, [asking("list_forwarders", { domain: "example.com" })]);
      const { calls, panel } = yield* open({ uapi_cpanel: done("null") });
      const next = { mailbox: "team", target: Domain.Email.make("noor@example.org") };
      yield* (yield* mailOf(panel)).changeForwards(account, { added: [next], removed: [old] });
      assert.deepStrictEqual(yield* calls, [
        asking("add_forwarder", { domain: "example.com", email: "team", fwdopt: "fwd", fwdemail: next.target }),
        asking("delete_forwarder", { address: "team@example.com", forwarder: old.target }),
      ]);
    }),
  );

  it.effect("tells and changes what becomes of mail to addresses that nobody has", () =>
    Effect.gen(function* () {
      const told = (value: string) =>
        Effect.gen(function* () {
          const quoted = String.replaceAll('"', '\\"')(value);
          const all = `[
            {"domain":"shop.example","defaultaddress":":blackhole:"},
            {"domain":"example.com","defaultaddress":"${quoted}"}
          ]`;
          const { calls, panel } = yield* open({ uapi_cpanel: done(all) });
          const unmatched = yield* (yield* mailOf(panel)).unmatched(account);
          assert.deepStrictEqual(yield* calls, [asking("list_default_address", { user: "joshop" })]);
          return unmatched;
        });
      assert.deepStrictEqual(yield* told('":fail: No Such User Here"'), { _tag: "Refused" });
      assert.deepStrictEqual(yield* told(":blackhole:"), { _tag: "Discarded" });
      assert.deepStrictEqual(yield* told("info@example.com"), { _tag: "Kept", mailbox: "info@example.com" });
      // The main account of cPanel and programs are nothing that customers choose here.
      assert.isNull(yield* told("joshop"));
      assert.isNull(yield* told('"|/home/joshop/bin/answer@night"'));
      const { calls, panel } = yield* open({ uapi_cpanel: done("null") });
      const mail = yield* mailOf(panel);
      yield* mail.setUnmatched(account, { _tag: "Refused" });
      yield* mail.setUnmatched(account, { _tag: "Discarded" });
      yield* mail.setUnmatched(account, { _tag: "Kept", mailbox: "info@example.com" });
      const domain = "example.com";
      assert.deepStrictEqual(yield* calls, [
        asking("set_default_address", { domain, fwdopt: "fail", failmsgs: "No such person at this address" }),
        asking("set_default_address", { domain, fwdopt: "blackhole" }),
        asking("set_default_address", { domain, fwdopt: "fwd", fwdemail: "info@example.com" }),
      ]);
    }),
  );

  it.effect("leads addresses of the website on to others, those of its domain alone", () =>
    Effect.gen(function* () {
      const both = `[
        {"domain":"example.com","sourceurl":"/catalogue","targeturl":"https://shop.example.org/2027",
          "type":"permanent","statuscode":"301","wildcard":1,"matchwww":1},
        {"domain":"example.com","sourceurl":"/news","targeturl":"https://example.org/news",
          "type":"temporary","statuscode":"302","wildcard":0,"matchwww":1},
        {"domain":"example.com","sourceurl":"(.*)","targeturl":"https://example.org/$1","type":"permanent","wildcard":0},
        {"domain":"other.example","sourceurl":"/","targeturl":"https://example.org/","type":"permanent","wildcard":1}
      ]`;
      const redirectsAt = Effect.fnUntraced(function* (body: string) {
        const { calls, panel } = yield* open({ uapi_cpanel: done(body) });
        const { redirects } = panel;
        return { calls, redirects: redirects ?? (yield* Effect.die("There are no redirects.")) };
      });
      const catalogue: Panel.SiteRedirect = {
        path: "/catalogue",
        url: new URL("https://shop.example.org/2027"),
        isPermanent: true,
        withRest: true,
      };
      const news = { path: "/news", url: new URL("https://example.org/news"), isPermanent: false, withRest: false };
      const listing = yield* redirectsAt(both);
      assert.deepStrictEqual(yield* listing.redirects.all(account), [catalogue, news]);
      const { calls, redirects } = yield* redirectsAt("null");
      yield* redirects.add(account, catalogue);
      yield* redirects.add(account, news);
      yield* redirects.remove(account, catalogue);
      const asked = { domain: "example.com", src: "/catalogue" };
      assert.deepStrictEqual(yield* calls, [
        asking(
          "add_redirect",
          {
            ...asked,
            redirect: "https://shop.example.org/2027",
            type: "permanent",
            redirect_wildcard: "1",
            redirect_www: "0",
          },
          "Mime",
        ),
        asking(
          "add_redirect",
          {
            domain: "example.com",
            src: "/news",
            redirect: "https://example.org/news",
            type: "temp",
            redirect_wildcard: "0",
            redirect_www: "0",
          },
          "Mime",
        ),
        asking("delete_redirect", asked, "Mime"),
      ]);
    }),
  );

  it.effect("gets records beside its domain, each for the zone as the one before has left it", () =>
    Effect.gen(function* () {
      const zone = done(`[
        {"line_index":0,"type":"control","text_b64":"JFRUTCAxNDQwMA=="},
        {"line_index":1,"type":"record","record_type":"SOA","ttl":86400,"dname_b64":"ZXhhbXBsZS5jb20u",
          "data_b64":["bnMxLmV4YW1wbGUubmV0Lg==","aG9zdG1hc3Rlci5leGFtcGxlLm5ldC4=","MjAyNjEyMzEwMA==","MzYwMA=="]}
      ]`);
      const { calls, panel } = yield* open({
        uapi_cpanel: ({ body }) => {
          const asked = new URLSearchParams(body);
          return asked.get("cpanel.function") === "parse_zone"
            ? zone
            : done(`{"new_serial":${globalThis.Number(asked.get("serial")) + 1}}`);
        },
      });
      assert.deepStrictEqual(yield* addRecords(panel, account), [
        "A @",
        "AAAA www",
        "CNAME shop",
        "MX @",
        "TXT @",
        "TXT motto",
        "SRV _sip._tcp",
        "CAA @",
        "NS lab",
      ]);
      const [first, ...changes] = yield* calls;
      assert.deepStrictEqual(first, asking("parse_zone", { zone: "example.com" }, "DNS"));
      assert.deepStrictEqual(
        changes,
        Array.map(
          [
            added("example.com.", "A", "192.0.2.20"),
            added("www", "AAAA", "2001:db8::20"),
            added("shop", "CNAME", "pages.example.net."),
            added("example.com.", "MX", "20", "mail.example.org."),
            added("example.com.", "TXT", "v=spf1 include:example.org ~all"),
            added("motto", "TXT", 'We call it "home"'),
            added("_sip._tcp", "SRV", "10", "5", "5060", "sip.example.org."),
            added("example.com.", "CAA", "0", "issue", "ca.example.org"),
            added("lab", "NS", "ns1.example.org."),
          ],
          (add, index) =>
            asking("mass_edit_zone", { zone: "example.com", serial: `${2_026_123_100 + index}`, add }, "DNS"),
        ),
      );
    }),
  );

  it.effect("tells the days of which the server has a backup of the account", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({
        backup_set_list: accepted(
          '{"backup_set":[{"user":"other","backup_date":["2025-01-12"]},{"user":"joshop","backup_date":["2025-01-13","2025-01-14T00:00:00.000Z"]}]}',
        ),
      });
      const backups = yield* backupsOf(panel);
      assert.deepStrictEqual<unknown>(yield* backups.all(account), {
        backups: [day("2025-01-13"), day("2025-01-14")],
        most: null,
      });
      // The files bring back the password of the account, and so they never come back without it.
      const { always, passwords } = yield* restoringOf(panel);
      assert.includeMembers([...passwords], [...always]);
      assert.deepStrictEqual(yield* calls, [["backup_set_list", {}]]);
    }),
  );

  it.effect("tells what takes the space of an account, as far as its version of cPanel knows that", () =>
    Effect.gen(function* () {
      const answers: Readonly<Record<string, string>> = {
        fetchdiskusagewithextras:
          '[{"homedir":{"contained_usage":104857600},"mailaccounts":"20971520","mailarchives":null,"mysql":5242880,"pgsql":0}]',
        fetchdiskusage: '[{"contents":[{"name":"uploads","contained_usage":52428800,"contents":2}]}]',
        list_databases: '[{"database":"joshop_wp","disk_usage":5242880,"users":[]}]',
      };
      const playing = (known: ReadonlyArray<string>) =>
        open({
          uapi_cpanel: ({ body }) => {
            const name = new URLSearchParams(body).get("cpanel.function") ?? "";
            return Array.contains(known, name)
              ? accepted(`{"uapi":{"status":1,"errors":null,"data":${answers[name]}}}`)
              : accepted('{"uapi":{"status":0,"errors":["The function does not exist."]}}');
          },
        });
      const { panel } = yield* playing(Record.keys(answers));
      const eachDatabase = [{ name: "joshop_wp", megabytes: 5 }];
      assert.deepStrictEqual(yield* panel.space?.(account) ?? Effect.die("Nothing is told."), {
        files: 80,
        mail: 20,
        databases: 5,
        eachDatabase,
        folders: [{ path: "/uploads", megabytes: 50, files: null, changedAt: null }],
      });
      const old = yield* playing(["list_databases"]);
      assert.deepStrictEqual(yield* old.panel.space?.(account) ?? Effect.die("Nothing is told."), {
        files: null,
        mail: null,
        databases: null,
        eachDatabase,
        folders: null,
      });
    }),
  );

  it.effect("tells when the server makes backups, and how many it keeps of each kind", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* scheduleOf({}), [
        { _tag: "Daily", weekdays: [1, 3], kept: 5 },
        { _tag: "Monthly", dates: [1, 15], kept: 2 },
      ]);
      assert.deepStrictEqual(yield* scheduleOf({ backupenable: 0 }), []);
    }),
  );

  it.effect("puts an account into the queue of what is restored once, and knows when that is over", () =>
    Effect.gen(function* () {
      const state = (pending: string) => accepted(`{"active":[],"completed":[],"is_active":0,"pending":[${pending}]}`);
      const task = '{"user":"joshop","restore_point":"2025-01-13T00:00:00.000Z","options":{"mysql":0}}';
      const others = { restore_queue_add_task: accepted(), restore_queue_activate: accepted() };
      const { calls, panel } = yield* open({ ...others, restore_queue_state: state("") });
      yield* (yield* restoringOf(panel)).restore(account, "2025-01-13", ["files", "mail"]);
      assert.deepStrictEqual(yield* calls, [
        ["restore_queue_state", {}],
        [
          "restore_queue_add_task",
          { user: "joshop", restore_point: "2025-01-13", mysql: "0", mail_config: "1", subdomains: "1", give_ip: "0" },
        ],
        ["restore_queue_activate", {}],
      ]);
      const again = yield* open({ ...others, restore_queue_state: state(task) });
      yield* (yield* restoringOf(again.panel)).restore(account, "2025-01-13", ["files", "mail"]);
      assert.deepStrictEqual(
        Array.map(yield* again.calls, ([name]) => name),
        ["restore_queue_state", "restore_queue_activate"],
      );

      const since = DateTime.makeUnsafe("2025-01-15T12:00:00Z");
      const outcome = (pending: string, finished: string) =>
        Effect.gen(function* () {
          const asked = yield* open({
            restore_queue_state: state(pending),
            restore_queue_list_completed: accepted(`{"restore_job":[${finished}]}`),
          });
          return yield* (yield* restoringOf(asked.panel)).restored(account, "2025-01-13", since);
        });
      const ended = (at: string, result: number) =>
        `{"restore_job":${task},"status_info":{"finished":"${DateTime.toEpochMillis(DateTime.makeUnsafe(at)) / 1000}","result":${result}}}`;
      const byScript = '{"restore_job":{"options":{}},"status_info":{"finished":"1736942700","result":1}}';
      assert.strictEqual(yield* outcome(task, ""), "running");
      assert.strictEqual(yield* outcome("", ended("2025-01-14T12:00:00Z", 1)), "running");
      assert.strictEqual(yield* outcome("", `${byScript},${ended("2025-01-15T12:03:00Z", 1)}`), "done");
      assert.strictEqual(yield* outcome("", ended("2025-01-15T12:03:00Z", 2)), "done");
      assert.strictEqual(yield* outcome("", ended("2025-01-15T12:03:00Z", 0)), "failed");
    }),
  );

  it.effect("signs staff in to WHM as its own user", () =>
    Effect.gen(function* () {
      const url = "https://panel.example.net:2087/cpsess2/login/?session=reseller%3Ay";
      const { calls, driver } = yield* play(cpanel, { create_user_session: accepted(`{"url":"${url}"}`) });
      const link = yield* driver.signIn?.(server, "198.51.100.7") ?? Effect.die("There is no sign-in.");
      assert.strictEqual(link.href, url);
      assert.deepStrictEqual(yield* calls, [["create_user_session", { user: "reseller", service: "whostmgrd" }]]);
    }),
  );

  it.effect("puts links back to wsctl into an account, and leaves those of others", () =>
    Effect.gen(function* () {
      const { calls, panel } = yield* open({
        list_integration_links: accepted(
          '{"links":[{"app":"billing_tickets"},{"app":"billing_invoices"},{"app":"forum"}]}',
        ),
        remove_integration_link: accepted(),
        create_integration_link: accepted(),
      });
      const entrance = new URL("https://my.example/panel/entrance");
      yield* (
        panel.links?.(account, [
          {
            name: "invoices",
            kind: "billing",
            label: "Invoices",
            page: new URL("https://my.example/invoices"),
            entrance,
            token: Redacted.make("T1"),
          },
          {
            name: "upgrade",
            kind: "upgrade",
            label: "More room",
            page: new URL("https://my.example/services/1/upgrade"),
            entrance,
            token: Redacted.make("T2"),
          },
        ]) ?? Effect.die("There are no links.")
      );
      const made = (app: string, implements_: string, label: string, order: string, url: string, token: string) =>
        [
          "create_integration_link",
          {
            user: "joshop",
            app,
            implements: implements_,
            label,
            order,
            url,
            autologin_token_url: entrance.href,
            token,
            subscriber_unique_id: account.id,
          },
        ] as const;
      assert.deepStrictEqual(yield* calls, [
        ["list_integration_links", { user: "joshop" }],
        ["remove_integration_link", { user: "joshop", app: "billing_tickets" }],
        made("billing_invoices", "billing", "Invoices", "1", "https://my.example/invoices", "T1"),
        made("billing_upgrade", "upgrade", "More room", "2", "https://my.example/services/1/upgrade", "T2"),
      ]);
    }),
  );

  it.effect("tells the name servers that are set up in WHM", () =>
    Effect.gen(function* () {
      const { calls, driver } = yield* play(cpanel, {
        get_nameserver_config: accepted('{"nameservers":["ns1.example.net","ns2.example.net","",""]}'),
      });
      const nameservers = yield* driver.nameservers?.(server) ?? Effect.die("It tells none.");
      assert.deepStrictEqual(yield* calls, [["get_nameserver_config", {}]]);
      assert.deepStrictEqual(nameservers, [
        Domain.HostName.make("ns1.example.net"),
        Domain.HostName.make("ns2.example.net"),
      ]);
    }),
  );

  it.effect("tells its packages with what they allow, however WHM writes that", () =>
    Effect.gen(function* () {
      const { calls, driver } = yield* play(cpanel, {
        listpkgs: accepted(
          '{"pkg":[' +
            '{"name":"reseller_basic","QUOTA":"10240","BWLIMIT":102400,"MAXADDON":"0","MAXPOP":5,"MAXSQL":"1"},' +
            '{"name":"reseller_gold","QUOTA":0,"BWLIMIT":"unlimited","MAXADDON":"unlimited","MAXPOP":null}]}',
        ),
      });
      const packages = yield* driver.packages?.(server) ?? Effect.die("There are no packages.");
      assert.deepStrictEqual(yield* calls, [["listpkgs", {}]]);
      assert.deepStrictEqual(packages, [
        // The main domain of an account is none of those that are added.
        { name: "reseller_basic", limits: { disk: 10240, traffic: 102400, websites: 1, mailboxes: 5, databases: 1 } },
        {
          name: "reseller_gold",
          limits: { disk: null, traffic: null, websites: null, mailboxes: null, databases: undefined },
        },
      ]);
    }),
  );

  describe("takes an account to another server", () => {
    it.effect("once it has all that it needs, and asks for no private key to know that", () =>
      Effect.gen(function* () {
        const { calls, panel } = yield* open(ready);
        const { arrival } = yield* relocationOf(panel);
        assert.deepStrictEqual(yield* arrival(account, 4000.2), [
          { _tag: "Plan", name: "reseller_basic", isMet: true },
          { _tag: "Space", needed: 8002, free: 10_240, isMet: true },
          { _tag: "Username", name: "joshop", isMet: true },
          { _tag: "Key", name: "wsctl", isMet: true },
        ]);
        const asked = Array.findFirst(yield* calls, ([name]) => name === "listsshkeys");
        assert.deepStrictEqual(
          asked,
          Option.some(["listsshkeys", { files: "wsctl", private: "1", private_texts: "0", public_texts: "0" }]),
        );
      }),
    );

    it.effect("not while something is missing, or nobody knows whether it is", () =>
      Effect.gen(function* () {
        const { panel } = yield* open({
          listpkgs: accepted('{"pkg":[{"name":"default"}]}'),
          getdiskusage: accepted('{"partition":[{"mount":"/","available":1024}]}'),
          listsshkeys: accepted('{"keys":[{"file":"wsctl","private":0}]}'),
          verify_new_username_for_restore: denied("The name joshop is taken."),
        });
        const { arrival } = yield* relocationOf(panel);
        const met = (megabytes: number | null) =>
          Effect.map(
            arrival(account, megabytes),
            Array.map(({ _tag, isMet }) => `${_tag} ${isMet}`),
          );
        assert.deepStrictEqual(yield* met(4000), ["Plan false", "Space false", "Username false", "Key false"]);
        assert.include(yield* met(null), "Space false");
      }),
    );

    it.effect("without a password, and with the old server sending everybody on at the end", () =>
      Effect.gen(function* () {
        const { calls, panel } = yield* open({
          create_remote_root_transfer_session: accepted(`{"transfer_session_id":"${session}"}`),
          enqueue_transfer_item: accepted(),
        });
        const { prepare } = yield* relocationOf(panel);
        const from = { hostname: Domain.HostName.make("tokyo1.example.net"), sshPort: 2222 };
        assert.strictEqual(yield* prepare(account, from), session);
        const [create, enqueue, ...more] = yield* calls;
        assert.lengthOf(more, 0, "nothing has begun");
        const { password, root_password: rootPassword, ...asked } = create?.[1] ?? {};
        assert.isUndefined(password ?? rootPassword);
        assert.include(asked, {
          host: "tokyo1.example.net",
          port: "2222",
          user: "root",
          sshkey_name: "wsctl",
          unencrypted: "0",
          unrestricted_restore: "0",
        });
        assert.strictEqual(enqueue?.[0], "enqueue_transfer_item");
        assert.include(enqueue?.[1], {
          transfer_session_id: session,
          module: "AccountRemoteRoot",
          user: "joshop",
          localuser: "joshop",
          domain: "example.com",
          live_transfer: "1",
          force: "0",
          overwrite_with_delete: "0",
        });
      }),
    );

    it.effect("beginning once, however often it is asked", () =>
      Effect.gen(function* () {
        assert.isTrue(yield* begins("PENDING"));
        assert.isTrue(yield* begins("PAUSED"));
        assert.isFalse(yield* begins("TRANSFER_INPROGRESS"));
        assert.isFalse(yield* begins("COMPLETED"));
      }),
    );

    it.effect("stopping what is not over yet", () =>
      Effect.gen(function* () {
        assert.isTrue(yield* stops("RESTORE_INPROGRESS"));
        assert.isFalse(yield* stops("COMPLETED"));
      }),
    );

    it.effect("and takes it for done only if the panel says so of this account", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* saidOfTransfer("RESTORE_INPROGRESS", copied), { _tag: "Running" });
        assert.deepStrictEqual(yield* saidOfTransfer("COMPLETED", copied, restored), { _tag: "Done" });
        assert.deepStrictEqual(yield* saidOfTransfer("COMPLETED"), failed("COMPLETED"));
        assert.deepStrictEqual(yield* saidOfTransfer("COMPLETED", copied), failed("COMPLETED"), "it is only copied");
        assert.deepStrictEqual(
          yield* saidOfTransfer("COMPLETED", item("success-item", "RESTORE", {}, "other")),
          failed("COMPLETED"),
          "that is another account",
        );
        assert.deepStrictEqual(yield* saidOfTransfer("ABORTED", copied, restored), failed("ABORTED"));
        const reason = "The account “joshop” already exists.";
        assert.deepStrictEqual(
          yield* saidOfTransfer("COMPLETED", copied, item("failed-item", "RESTORE", { size: 1, failure: reason })),
          failed(reason),
        );
      }),
    );

    it.effect("and deletes the old one only if it is this one, and suspended", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* leaving(suspended), {
          there: { state: "suspended", ip: "192.0.2.10" },
          isRefused: false,
          removed: [{ username: "joshop", keepdns: "1" }],
        });
        assert.deepStrictEqual(yield* leaving(active), {
          there: { state: "running", ip: "192.0.2.10" },
          isRefused: true,
          removed: [],
        });
        const foreign = accepted(
          '{"acct":[{"user":"joshop","domain":"other.example","email":"jo@example.org","ip":"192.0.2.10","suspended":1}]}',
        );
        assert.deepStrictEqual(yield* leaving(foreign), {
          there: { state: "none", ip: "" },
          isRefused: true,
          removed: [],
        });
        assert.deepStrictEqual(yield* leaving(nobody), {
          there: { state: "none", ip: "" },
          isRefused: false,
          removed: [],
        });
      }),
    );

    it.effect("unless it is a reseller, whose accounts would stay behind", () =>
      Effect.gen(function* () {
        const { panel } = yield* open({}, { ...product, reseller: true });
        assert.isUndefined(panel.relocation);
      }),
    );
  });
});
