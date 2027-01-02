/** The program as whoever runs it on a machine sees it: what it says, and the code with which it ends. */
import { NodeServices } from "@effect/platform-node";
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Layer, Path, Record, Schema, String, Struct } from "effect";

import { DailyForecast, DailySummary, DailyTask } from "#domain/DailyWork";
import { Examination, Status } from "#domain/Health";
import { ImportReport } from "#domain/Imports";
import * as Variables from "#server/Variables";

import * as TestDatabase from "../support/database.ts";
import {
  administrator,
  complete,
  freePort,
  installed,
  installedBy,
  meddle,
  run,
  untouched,
} from "../support/program.ts";
import * as World from "../support/world.ts";

/** Reads another system with what is given as options and as variables. */
const readFrom = (
  system: string,
  given: Readonly<Record<string, string>>,
  variables: Readonly<Record<string, string>>,
) =>
  run(
    [
      "import",
      "from",
      system,
      "moving",
      ...Array.flatMap(Record.toEntries(given), (one) => ["--with", Array.join(one, "=")]),
    ],
    variables,
  );

const examined = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(Examination)));
const told = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(Status)));

const foreseen = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(DailyForecast)));
const taken = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(ImportReport)));
const summed = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(DailySummary)));

/** As if a new version had come whose last migration was not applied yet. */
const behind = Effect.gen(function* () {
  const env = yield* installed;
  const forgotten = yield* meddle(
    env,
    (sql) => sql`delete from drizzle.__drizzle_migrations
      where name = (select max(name) from drizzle.__drizzle_migrations) returning name`,
  );
  const [{ name }] = yield* Schema.decodeUnknownEffect(Schema.Tuple([Schema.Struct({ name: Schema.String })]))(
    forgotten,
  );
  return { env, name };
});

/** Has Node.js name each file that it loads, in the errors of the program. */
const naming = `--import=data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from "node:module";
  registerHooks({ load: (url, context, next) => (console.error(url), next(url, context)) });
`)}`;

const settled = Layer.merge(NodeServices.layer, TestDatabase.copying);

layer(settled, { timeout: "2 minutes" })("The program", (it) => {
  it.effect("says at once everything that an empty environment lacks", () =>
    Effect.gen(function* () {
      const { code, err, out } = yield* run(["doctor", "--json"], {});
      const { checks } = yield* examined(out);
      const unfit = Array.filter(checks, ({ name, ok }) => name === "VariableUnfit" && !ok);
      assert.deepStrictEqual(
        Array.map(unfit, ({ says }) => String.split(says, " ")[0]),
        ["WSCTL_DATABASE_URL", "WSCTL_SECRET_KEY", "WSCTL_URL", "WSCTL_DATA_DIR"],
      );
      assert.strictEqual(err, "");
      assert.strictEqual(code, 78);

      const forPeople = yield* run(["doctor"], {});
      assert.strictEqual(forPeople.code, 78);
      for (const { ok, says } of checks) assert.include(forPeople.out, `${ok ? "✓" : "✗"} ${says}`);
      const served = yield* run(["serve"], {});
      assert.strictEqual(served.code, 78);
      for (const { ok, says } of checks) if (!ok) assert.include(served.err, says);
    }),
  );

  it.effect("names a variable that cannot be used, but never what is in it", () =>
    Effect.gen(function* () {
      const { err, code } = yield* run(["migrate"], {
        ...(yield* complete),
        WSCTL_DATABASE_URL: "mysql://ada:geheim@localhost/x",
        WSCTL_SECRET_KEY: "geheim",
        WSCTL_PORT: "80a",
      });
      for (const { name } of [Variables.databaseUrl, Variables.secretKeys, Variables.port])
        assert.include(err, `${name} `);
      assert.notInclude(err, "geheim");
      assert.strictEqual(code, 78);
    }),
  );

  it.effect.each(["127.0.0.1", "localhost"])("says in one line that nothing answers at %s", (host) =>
    Effect.gen(function* () {
      const port = yield* freePort;
      const { code, err, out } = yield* run(["migrate"], {
        ...(yield* complete),
        WSCTL_DATABASE_URL: `postgres://ada:geheim@${host}:${port}/wsctl`,
      });
      assert.match(
        err,
        new RegExp(`^The database cannot be used at ${host}:${port} \\(connect ECONNREFUSED [^)]+\\)\\. [^\n]+\n$`),
      );
      assert.notInclude(err, "geheim");
      assert.strictEqual(out, "");
      assert.strictEqual(code, 69);
    }),
  );

  it.effect("says nothing of what is broken to a mail server, which sends it on to strangers", () =>
    Effect.gen(function* () {
      const env = {
        ...(yield* complete),
        WSCTL_DATABASE_URL: `postgres://ada:geheim@127.0.0.1:${yield* freePort}/wsctl`,
      };
      const says = "This message could not be taken in for now.";
      const { code, err, out } = yield* run(["receive"], env);
      assert.deepStrictEqual({ code, said: String.trim(err + out) }, { code: 75, said: says });
      const whole = yield* run(["receive", "--log-level", "debug"], env);
      assert.include(whole.err + whole.out, "ECONNREFUSED");
      assert.notInclude(whole.err + whole.out, "geheim");
    }),
  );

  it.effect("says why nobody would get to read a mail, with the code that a mail server would get", () =>
    Effect.gen(function* () {
      // Nothing is piped in, which is a message without a sender.
      assert.deepStrictEqual(yield* run(["receive", "--dry-run"], yield* installed), {
        out: "Rejected. Nothing was taken in.\n\nReason  No sender\n",
        err: "This message has no sender.\n",
        code: 65,
      });
    }),
  );

  it.effect("says that nobody is named who may use the database", () =>
    Effect.gen(function* () {
      const { USER: _, ...env } = yield* installed;
      const { code, err } = yield* run(["migrate"], env);
      assert.match(err, /^The database cannot be used at [^\n]+No username[^\n]+ correct WSCTL_DATABASE_URL\.\n$/);
      assert.strictEqual(code, 69);
    }),
  );

  it.effect("knows which command was meant", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* run(["stauts"], {}), {
        out: "",
        err: "There is no command stauts. Did you mean status? See `wsctl --help`.\n",
        code: 64,
      });
      const { code, err } = yield* run(["recover"], {});
      assert.match(err, /^[^\n]*email[^\n]* See `wsctl recover --help`\.\n$/);
      assert.strictEqual(code, 64);
    }),
  );

  it.effect.each(["--help", "--version", "keygen", "work --help", "stauts"])(
    "has nobody wait for what other commands work with: %s",
    (command) =>
      Effect.gen(function* () {
        const { err } = yield* run(String.split(command, " "), { NODE_OPTIONS: naming });
        const loaded = String.split(err, "\n");
        assert.isTrue(Array.some(loaded, String.endsWith("/src/main.ts")), err);
        assert.deepStrictEqual(Array.filter(loaded, String.includes("/src/server/")), []);
      }),
  );

  it.effect("says of every task of the daily work what it does", () =>
    Effect.gen(function* () {
      const { code, out } = yield* run(["work", "--help"], {});
      assert.strictEqual(code, 0);
      for (const task of DailyTask.literals) assert.match(out, new RegExp(`^ +${task} +\\S`, "m"));
      const wrong = yield* run(["work", "invoise"], {});
      assert.strictEqual(wrong.code, 64);
      assert.notInclude(wrong.err, "sweep");
    }),
  );

  it.effect("serves nothing before the tables are up to date, and names what they lack", () =>
    Effect.gen(function* () {
      const { env, name } = yield* behind;
      const served = yield* run(["serve"], env);
      assert.strictEqual(served.err, `The tables are not up to date. Run \`wsctl migrate\`, which applies ${name}.\n`);
      assert.strictEqual(served.code, 78);

      const status = yield* run(["status", "--json"], env);
      const { migrations } = yield* told(status.out);
      assert.deepStrictEqual(migrations.pending, [name]);
      assert.isAbove(migrations.applied, 0);
      assert.strictEqual(status.code, 78);
      assert.include((yield* run(["status"], env)).out, served.err);
      // Whoever only looks brings nothing up to date.
      assert.isEmpty(yield* meddle(env, (sql) => sql`select from drizzle.__drizzle_migrations where name = ${name}`));
    }),
  );

  it.effect("says that nobody can sign in before it is set up, and leads to no page until then", () =>
    Effect.gen(function* () {
      const env = yield* installed;
      const status = yield* run(["status", "--json"], env);
      World.isWith(yield* told(status.out), { isSetUp: false });
      assert.strictEqual(status.code, 1);
      const says =
        "Nobody can sign in yet. Run `wsctl install`, or open the link that `wsctl serve` writes into its log";
      const { checks } = yield* examined((yield* run(["doctor", "--json"], env)).out);
      assert.deepInclude(checks, { name: "NotSetUp", ok: false, says });
      for (const command of ["doctor", "status"]) {
        const { code, out } = yield* run([command], env);
        assert.include(out, `✗ ${says}\n`);
        assert.notInclude(out, "/admin");
        assert.strictEqual(code, 1);
      }
      const { err } = yield* run(["serve"], yield* untouched);
      assert.include(err, "`wsctl migrate` and then `wsctl serve` to set wsctl up in a browser");
    }),
  );

  it.effect("tells how an installation is, to people and to programs alike", () =>
    Effect.gen(function* () {
      const env = { ...(yield* installed), WSCTL_TRUSTED_PROXIES: "", WSCTL_SMTP_HOTS: "mail.example.com" };
      yield* meddle(env, (sql) => sql`insert into settings (key, value) values ('settings', '{}') returning key`);
      assert.deepStrictEqual(yield* run(["migrate"], env), {
        out: "The tables were up to date already.\n",
        err: "",
        code: 0,
      });
      const status = yield* run(["status", "--json"], env);
      assert.strictEqual(status.err, "");
      assert.strictEqual(status.code, 1);
      const found = yield* told(status.out);
      assert("findings" in found);
      assert.isEmpty(found.migrations.pending);
      const names = Array.map(found.findings, Struct.get("_tag"));
      assert.include(names, "ProxyUnknown");
      assert.include(names, "MailsOnlyLogged");

      const { checks } = yield* examined((yield* run(["doctor", "--json"], env)).out);
      const bad = Array.filter(checks, ({ ok }) => !ok);
      assert.deepStrictEqual(Array.map(bad, Struct.get("name")), names);
      const forPeople = yield* run(["status"], env);
      for (const { says } of bad) assert.include(forPeople.out, says);
      // Each comes with what to do about it, on the machine or on a page.
      const saidOf = (tag: string) =>
        Array.join(
          Array.map(
            Array.filter(bad, ({ name }) => name === tag),
            Struct.get("says"),
          ),
          "\n",
        );
      assert.match(saidOf("VariableUnknown"), /WSCTL_SMTP_HOTS\. Correct the name, or take it out$/);
      assert.match(saidOf("MailsOnlyLogged"), /\. Set WSCTL_SMTP_HOST, or add an email account\. See https:\S+$/);
      assert.match(saidOf("BackupLate"), /\. See https:\/\/my\.example\.com\/admin\/backups\?do=settings$/);
    }),
  );

  it.effect("ends with a line for a mistake of its own, and shows on request where it was", () =>
    Effect.gen(function* () {
      const env = yield* installed;
      yield* meddle(env, (sql) => sql`alter table admins rename to elsewhere`);
      const plain = yield* run(["recover", "ada@example.com"], env);
      assert.match(plain.err, /^wsctl has made a mistake: [^\n]+ --log-level debug[^\n]+\n$/);
      assert.notInclude(plain.err + plain.out, "node_modules");
      assert.strictEqual(plain.code, 70);
      const whole = yield* run(["recover", "ada@example.com", "--log-level", "debug"], env);
      assert.match(whole.err, /relation "admins" does not exist/);
      assert.match(whole.err, /^ +at .+$/m);
      assert.strictEqual(whole.code, 70);
    }),
  );

  it.effect("says what is wrong with an answer as a person would, and takes a currency however it is written", () =>
    Effect.gen(function* () {
      const env = yield* installed;
      const said = (flags: Readonly<Record<string, string>>, more: Readonly<Record<string, string>> = {}) =>
        run(
          [
            "install",
            ...Array.flatMap(Struct.keys({ ...whole, ...flags }), (name): ReadonlyArray<string> => [
              `--${name}`,
              { ...whole, ...flags }[name] ?? "",
            ]),
          ],
          { ...env, WSCTL_ADMIN_PASSWORD: "correct horse battery staple", ...more },
        );
      const whole: Readonly<Record<string, string>> = {
        company: "Ada",
        language: "de",
        "time-zone": "Europe/Kyiv",
        currency: "eur",
        name: "Ada",
        email: "ada@example.com",
      };
      const found = yield* Effect.forEach(
        [
          said({ currency: "ZZZ" }),
          said({ "time-zone": "Asia/Tokio" }),
          said({ company: "" }),
          said({}, { WSCTL_ADMIN_PASSWORD: "short" }),
          said({ currency: "ZZZ", email: "ada" }, { WSCTL_ADMIN_PASSWORD: "short" }),
        ],
        Effect.map(({ code, err }) => ({ code, err: String.trim(err) })),
      );
      assert.deepStrictEqual(found, [
        { code: 64, err: "--currency: Not a currency of ISO 4217, such as EUR or JPY" },
        { code: 64, err: "--time-zone: Not the name of a time zone, such as Asia/Tokyo" },
        { code: 64, err: "--company: Required" },
        { code: 78, err: "WSCTL_ADMIN_PASSWORD: At least 12 characters" },
        // Nobody corrects one only to read of the next.
        {
          code: 64,
          err: Array.join(
            [
              "--currency: Not a currency of ISO 4217, such as EUR or JPY",
              "--email: Not an email address",
              "WSCTL_ADMIN_PASSWORD: At least 12 characters",
            ],
            "\n",
          ),
        },
      ]);
      // The way leads on to what is left to do. A second time changes nothing.
      const [first, second] = [yield* said({}), yield* said({})];
      assert.deepStrictEqual(
        Array.map([first, second], ({ code, out }) => ({ code, out: String.trim(out) })),
        [
          {
            code: 0,
            out: "Done. As soon as `wsctl serve` runs, sign in at https://my.example.com/admin/first-steps",
          },
          { code: 0, out: "There is an administrator already." },
        ],
      );
    }),
  );

  it.effect(
    "names all that it is not told where nobody could answer a question, and asks for nothing that is done",
    () =>
      Effect.gen(function* () {
        const env = yield* installed;
        const flags = ["--company", "Ada", "--time-zone", "Europe/Berlin", "--currency", "EUR"];
        assert.deepStrictEqual(yield* run(["install", ...flags], env), {
          out: "",
          err: "There is no terminal to ask on. Give --language, --name, --email, WSCTL_ADMIN_PASSWORD with the command.\n",
          code: 64,
        });
        yield* meddle(env, (sql) => sql`insert into settings (key, value) values ('settings', '{}') returning key`);
        const again = yield* run(["install"], env);
        assert.deepStrictEqual(again, { out: "There is an administrator already.\n", err: "", code: 0 });
      }),
  );

  it.effect("lets an administrator back in, and says that their second steps are gone", () =>
    Effect.gen(function* () {
      const { resolve } = yield* Path.Path;
      const env = yield* installedBy(resolve("."));
      const plain = yield* run(["recover", administrator.email], env);
      assert.match(plain.out, /^Choose a new password within an hour: https:\/\/\S+\n$/);
      yield* meddle(
        env,
        (
          sql,
        ) => sql`insert into passkeys (admin_id, credential, public_key, algorithm, name, is_verified, is_kept, counter)
          select id, '\\x01', '\\x02', -7, 'Laptop', true, true, 0 from admins returning name`,
      );
      const { code, out } = yield* run(["recover", administrator.email], env);
      assert.match(out, /\nTwo-step sign-in and all passkeys are removed\. Set them up again after that\.\n$/);
      assert.strictEqual(code, 0);
    }),
  );

  it.effect("says what was refused", () =>
    Effect.gen(function* () {
      const env = yield* installed;
      assert.deepStrictEqual(yield* run(["recover", "nobody@example.com"], env), {
        out: "",
        err: "No administrator has this address.\n",
        code: 65,
      });
      assert.deepStrictEqual(yield* run(["recover", "nobody"], env), {
        out: "",
        err: 'Invalid value for argument <email>: "nobody". Expected an email address. See `wsctl recover --help`.\n',
        code: 64,
      });
      const { code, err } = yield* run(["import", "try", "/not/there"], env);
      assert.strictEqual(code, 64);
      assert.include(err, 'argument <folder>: "/not/there". Path does not exist: /not/there. See');
    }),
  );

  it.effect("lets staff in from everywhere again", () =>
    Effect.gen(function* () {
      const env = yield* installed;
      yield* meddle(
        env,
        (sql) => sql`insert into settings (key, value) values ('settings', '{"staffNetworks": ["192.0.2.0/24"]}')
          on conflict (key) do update set value = excluded.value returning key`,
      );
      const { code, err } = yield* run(["unlock"], env);
      assert.deepStrictEqual({ code, err }, { code: 0, err: "" });
      const [{ networks }] = yield* Schema.decodeUnknownEffect(
        Schema.Tuple([Schema.Struct({ networks: Schema.Array(Schema.String) })]),
      )(
        yield* meddle(
          env,
          (sql) => sql`select value -> 'staffNetworks' as networks from settings where key = 'settings'`,
        ),
      );
      assert.deepStrictEqual(networks, []);
    }),
  );

  it.effect("lets staff in without the service of their company, also when the last emergency account is lost", () =>
    Effect.gen(function* () {
      const env = yield* installedBy((yield* Path.Path).resolve("."));
      yield* meddle(
        env,
        (sql) => sql`with emergency as (update admins set is_emergency = true returning id), key as (
            insert into passkeys (admin_id, credential, public_key, algorithm, name, is_verified, is_kept, counter)
            select id, '\\x01', '\\x02', -7, 'Key in the safe', true, true, 0 from emergency)
          insert into identity_providers
            (slug, name, kind, issuer, client_id, secret, realm, claim, enabled, demanded, registers)
          values ('company', 'Company', 'oidc', 'https://id.example.com', 'wsctl', '\\x01', 'staff', 'groups', true, true, false)
          returning id`,
      );
      assert.deepStrictEqual(yield* run(["recover", administrator.email], env), {
        out: "",
        err: "This is the last emergency account, and staff need a sign-in service. Lift that first with: wsctl unlock\n",
        code: 65,
      });
      assert.strictEqual((yield* run(["unlock"], env)).code, 0);
      assert.strictEqual((yield* run(["recover", administrator.email], env)).code, 0);
    }),
  );

  it.effect("does a task of the daily work, or only tells what there is to do", () =>
    Effect.gen(function* () {
      const env = yield* installed;
      yield* meddle(
        env,
        (sql) => sql`insert into daily_runs (id, day, cause, ordered_at)
          values (uuidv7(), '2020-01-01', 'command', '2020-01-01') returning id`,
      );
      // To look twice makes no difference.
      yield* run(["work", "delete", "--dry-run"], env);
      const looked = yield* run(["work", "delete", "--dry-run", "--json"], env);
      assert.strictEqual(looked.code, 0, looked.err);
      assert.deepStrictEqual((yield* foreseen(looked.out)).due, [{ task: "delete", count: 1, subjects: [] }]);

      const worked = yield* run(["work", "delete", "--json"], env);
      assert.strictEqual(worked.code, 0, worked.err);
      const { counts, run: last } = yield* summed(worked.out);
      assert.deepStrictEqual(
        Array.map(counts, ({ done, failed, task }) => ({ done, failed, task })),
        [{ task: "delete", done: 1, failed: 0 }],
      );
      assert.deepStrictEqual(last.cause, { _tag: "Command" });
      assert.strictEqual((yield* run(["work", "delete", "--dry-run"], env)).out, "Nothing to do now\n");

      // What fails is said in a line, and known to programs by the code.
      yield* meddle(env, (sql) => sql`alter table incoming_mails rename to elsewhere`);
      const failed = yield* run(["work", "delete"], env);
      assert.match(failed.out, /^delete {2}0 done, 1 failed, [^\n]+\n✗ delete: Error in wsctl; [^\n]+\n$/);
      assert.strictEqual(failed.code, 1);

      yield* meddle(
        env,
        (sql) => sql`insert into leases (subject, holder, until)
          values ('daily work', uuidv7(), now() + interval '1 hour') returning subject`,
      );
      const busy = yield* run(["work"], env);
      assert.match(busy.err, /^Already in progress$/m);
      assert.strictEqual(busy.code, 65);
      assert.strictEqual((yield* run(["work", "remindd"], env)).code, 64);
    }),
  );

  it.effect("takes over what another system has from a folder, and says what is refused", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const { join, resolve } = yield* Path.Path;
      const home = yield* files.makeTempDirectoryScoped();
      const [folder, report] = [join(home, "moving"), join(home, "tried")];

      // Writing a sample needs no installation.
      assert.strictEqual((yield* run(["import", "sample", folder], {})).code, 0);
      const again = yield* run(["import", "sample", folder], {});
      assert.match(again.err, /is there already\. Choose another folder\.$/m);
      assert.strictEqual(again.code, 65);

      const early = yield* run(["import", "try", folder], yield* installed);
      assert.match(early.err, /^wsctl is not set up yet\. `wsctl install` does it\.$/m);
      assert.strictEqual(early.code, 78);

      const env = yield* installedBy(resolve("."));
      // It brings all that its records need.
      const whole = yield* run(["import", "try", folder], env);
      assert.include(whole.out, "Nothing was imported, as this was only a trial.");
      assert.strictEqual(whole.code, 0, whole.out);
      const tables = yield* files.readDirectory(folder);
      yield* Effect.forEach(
        Array.filter(tables, (name) => /^(?:products|options|values|prices|choices)\./.test(name)),
        (name) => files.remove(join(folder, name)),
      );
      const tried = yield* run(["import", "try", folder, "--report", report], env);
      assert.include(tried.out, "✗ services.csv:2 product: No “1” in wsctl");
      assert.include(tried.out, "Nothing was imported, as something is rejected.");
      assert.strictEqual(tried.code, 1, tried.err);
      assert.include(yield* files.readFileString(join(report, "refused", "services.csv")), "problem");
      const { mode } = yield* files.stat(join(report, "report.csv"));
      assert.strictEqual(mode & 0o777, 0o600);

      // What is wrong everywhere stands there once, with what helps.
      const awry = join(home, "awry");
      yield* files.makeDirectory(awry);
      yield* files.writeFileString(join(awry, "import.json"), '{"source": "old-system"}');
      yield* files.writeFileString(
        join(awry, "customers.csv"),
        'id,email,name,registeredOn,credit,status\n1,a@b.example,A,31.12.2019,1,Active\n2,c@d.example,C,30.12.2019,2,Gone\n3,e@f.example,E,29.12.2019,"3,50",Gone\n',
      );
      const { out: advised } = yield* run(["import", "try", awry], env);
      for (const line of [
        "✗ customers.csv:2 registeredOn: “31.12.2019”: Format: 2026-12-31 (and 2 more lines)",
        "✗ customers.csv:3 status: “Gone”: Not possible here (and 1 more line)",
        "✗ customers.csv:4 credit: “3,50”: Number such as 1,234.5",
        'Days are read as 2026-12-31. import.json can say otherwise: "days": "ymd" for 2026-12-31, "dmy" for 31.12.2026, "mdy" for 12/31/2026.',
        'Amounts are read with “.” before the decimals. import.json can say otherwise: "decimal": ",".',
        "Settings → Imports → New import on the pages of the staff offers a choice for each of them.",
      ])
        assert.include(advised, line);

      const customers = join(home, "customers");
      yield* files.makeDirectory(customers);
      yield* Effect.forEach(["customers.csv", "contacts.csv", "import.json"], (name) =>
        files.copyFile(join(folder, name), join(customers, name)),
      );
      const done = yield* run(["import", "run", customers], env);
      assert.include(done.out, "Everything was imported from old-system.");
      assert.strictEqual(done.code, 0, done.err);
      const twice = yield* run(["import", "run", customers, "--json"], env);
      assert.strictEqual(twice.code, 0, twice.err);
      const { counts, isDone } = yield* taken(twice.out);
      assert.isFalse(isDone);
      assert.deepStrictEqual(
        Array.flatMap(counts, ({ added, kind, known }) => (added + known === 0 ? [] : [[kind, added, known]])),
        [
          ["customers", 0, 1],
          ["contacts", 0, 1],
        ],
      );
    }),
  );

  it.effect("lets wsctl invoice some days beside another system, and says where the two differ", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const { join, resolve } = yield* Path.Path;
      const home = yield* files.makeTempDirectoryScoped();
      const [first, later] = [join(home, "first"), join(home, "later")];
      const write = (folder: string, contents: Readonly<Record<string, string>>) =>
        Effect.andThen(
          files.makeDirectory(folder, { recursive: true }),
          Effect.forEach(Record.toEntries(contents), ([name, text]) => files.writeFileString(join(folder, name), text)),
        );
      const env = yield* installedBy(resolve("."));
      yield* write(first, {
        "import.json": '{"source": "old-system", "readOn": "2025-01-15"}',
        "customers.csv": "id,email,name\n7,grace@navy.example,Grace\n8,ken@bell.example,Ken\n",
        "services.csv":
          "id,customer,name,status,cycle,recurringAmount,registeredOn,paidUntil\n1,7,Hosting,active,monthly,10,2024-02-01,2025-02-01\n2,8,Hosting,active,monthly,5,2024-02-01,2025-02-01\n",
      });
      yield* write(later, {
        "import.json": '{"source": "old-system"}',
        "invoices.csv":
          "id,customer,number,status,issuedOn,total\n1,7,A-1,unpaid,2025-01-18,10\n2,8,A-2,unpaid,2025-01-19,6\n",
        "lines.csv": "invoice,description,amount,service\n1,Hosting,10,1\n2,Hosting,6,2\n",
      });
      const undated = yield* run(["import", "compare", first, later], env);
      assert.include(undated.err, `Say it with --until 2026-12-31, or as "readOn" in its import.json.`);
      assert.strictEqual(undated.code, 64);
      const before = yield* run(["import", "compare", first, later, "--until", "2025-01-10"], env);
      assert.include(before.err, "The later folder has to be written after the first one");

      const { code, err, out } = yield* run(["import", "compare", first, later, "--until", "2025-01-31"], env);
      assert.match(out, /^✗ Ken \(8\): A-2, .*6\.00, Hosting, but here .*5\.00 on /m, err);
      assert.match(out, /^The same +1 invoice$/m);
      assert.match(out, /^Different +1 invoice$/m);
      assert.match(out, /^Together +\S*16\.00 there, \S*15\.00 here$/m);
      assert.strictEqual(code, 1, err);
    }),
  );

  it.effect("says which other systems can be read, and what each asks for", () =>
    Effect.gen(function* () {
      const { code, err, out } = yield* run(["import", "systems"], {});
      assert.deepStrictEqual([code, err], [0, ""]);
      assert.match(out, /^whmcs: WHMCS\. [^\n]+\.\n {2}[^\n]+: --with address=… or WSCTL_IMPORT_ADDRESS\n/);
      assert.match(out, /\n {2}[^\n]+: WSCTL_IMPORT_ACCESS_KEY, if there is one\n/);
      assert.match(out, /\nfossbilling: FOSSBilling\./);
    }),
  );

  it.effect("asks another system for its records only over TLS, and with a secret that nobody sees", () =>
    Effect.gen(function* () {
      const address = "https://billing.example.com";
      const plain = yield* readFrom(
        "hostbill",
        { address: "http://billing.example.com", identifier: "one" },
        { WSCTL_IMPORT_SECRET: "two" },
      );
      assert.match(
        plain.err,
        /^Nothing is asked at the address that you name: the address has no https:\/\/, [^\n]+\.\n$/,
      );
      assert.strictEqual(plain.code, 64);
      const silent = yield* readFrom("whmcs", { address }, {});
      assert.match(
        silent.err,
        /^whmcs asks for more:\n {2}[^\n]+ WSCTL_IMPORT_IDENTIFIER\n {2}[^\n]+: WSCTL_IMPORT_SECRET\n$/,
      );
      assert.strictEqual(silent.code, 78);
      const open = yield* readFrom("fossbilling", { address, key: "two" }, {});
      assert.match(open.err, /^Everyone on the machine could read key [^\n]+ Set WSCTL_IMPORT_KEY instead\.\n$/);
      assert.strictEqual(open.code, 64);
      const strange = yield* readFrom("fossbilling", { adress: address }, {});
      assert.match(strange.err, /^FOSSBilling does not ask for adress\. /);
      assert.strictEqual(strange.code, 64);
      const nobody = yield* readFrom("abacus", {}, {});
      assert.match(
        nobody.err,
        /^No plugin reads abacus\. There are whmcs, hostbill, fossbilling, blesta, clientexec, wisecp\.\n$/,
      );
      assert.strictEqual(nobody.code, 64);
      // What ends the command is said once, and not in its log as well.
      const away = yield* readFrom(
        "whmcs",
        { address: "https://nobody.invalid", identifier: "one" },
        { WSCTL_IMPORT_SECRET: "two" },
      );
      assert.lengthOf(Array.fromIterable(String.matchAll(/nobody\.invalid/g)(away.err)), 1, away.err);
    }),
  );

  it.effect("says that something else listens where it should", () =>
    Effect.gen(function* () {
      const { address } = yield* NodeSocketServer.make({ port: 0, host: "127.0.0.1" });
      assert(address._tag === "InetAddressV4");
      const { code, err } = yield* run(["serve"], { ...(yield* installed), WSCTL_PORT: `${address.port}` });
      assert.match(err, new RegExp(`^wsctl cannot listen \\([^\n]*EADDRINUSE[^\n]*:${address.port}\\)\\. [^\n]+\n$`));
      assert.strictEqual(code, 69);
    }),
  );
});
