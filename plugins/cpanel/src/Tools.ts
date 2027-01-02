/** What a website is made of, as cPanel keeps it: databases, accounts for FTP, its PHP, and what cron does for it. */
import { type Failure, Http, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Redacted, Schema, String } from "effect";

/** Has cPanel itself do something in an account, as its user. */
type Change = (
  username: string,
  name: string,
  parameters: Readonly<Record<string, string | number>>,
  module: "Ftp" | "LangPHP" | "Mysql",
) => Effect.Effect<Http.Answer, Failure.ModuleError>;

/** Has cron do something in an account. */
type Cron = (
  username: string,
  name: string,
  parameters: Readonly<Record<string, string | number>>,
) => Effect.Effect<Http.Answer, Failure.ModuleError>;

/** What a function of cPanel tells. */
const told = <S extends Schema.Constraint>(data: S) =>
  Schema.Struct({ data: Schema.Struct({ uapi: Schema.Struct({ data }) }) });

const Restrictions = told(Schema.Struct({ prefix: Schema.NullOr(Schema.String) }));
const Place = told(
  Schema.Struct({ is_remote: Schema.Literals([0, 1]), remote_host: Schema.optionalKey(Schema.NullOr(Schema.String)) }),
);
const Databases = told(
  Schema.Array(
    Schema.Struct({ database: Schema.String, disk_usage: Schema.Finite, users: Schema.Array(Schema.String) }),
  ),
);
const Ftp = told(Schema.Array(Schema.Struct({ accttype: Schema.String, login: Schema.String, reldir: Schema.String })));
const Installed = told(Schema.Struct({ versions: Schema.Array(Schema.String) }));
const Used = told(Schema.Array(Schema.Struct({ vhost: Schema.String, version: Schema.String })));

/** The lines of cron. The last one only says which number a new one would have. */
const Lines = Schema.Struct({
  cpanelresult: Schema.Struct({
    data: Schema.Array(
      Schema.Struct({
        count: Schema.Finite,
        command: Schema.optionalKey(Schema.String),
        linekey: Schema.optionalKey(Schema.String),
        minute: Schema.optionalKey(Schema.String),
        hour: Schema.optionalKey(Schema.String),
        day: Schema.optionalKey(Schema.String),
        month: Schema.optionalKey(Schema.String),
        weekday: Schema.optionalKey(Schema.String),
      }),
    ),
  }),
});

const bytesEach = 1_048_576;

/** What people call a version, such as PHP 8.3 for `ea-php83`. What others have built is called what they call it. */
const phpName = (version: string): string =>
  Option.match(String.match(/^(?:ea|alt)-php(\d)(\d+)$/)(version), {
    onNone: () => version,
    onSome: ([, major = "", minor = ""]) => `PHP ${major}.${minor}`,
  });

export const toolsOf = (change: Change, cron: Cron): Panel.PanelTools => {
  const ask = <S extends Schema.Constraint>(username: string, name: string, module: Parameters<Change>[3], schema: S) =>
    Effect.flatMap(change(username, name, {}, module), Http.json(schema));
  const order = (...call: Parameters<Change>) => Effect.asVoid(change(...call));

  const prefixOf = (username: string) =>
    Effect.map(ask(username, "get_restrictions", "Mysql", Restrictions), ({ data }) => data.uapi.data.prefix ?? "");

  const linesOf = Effect.fnUntraced(function* (username: string) {
    const { cpanelresult } = yield* Effect.flatMap(cron(username, "listcron", {}), Http.json(Lines));
    return Array.flatMap(cpanelresult.data, ({ command, count, linekey, ...when }) =>
      command === undefined || linekey === undefined
        ? []
        : [
            {
              count,
              id: linekey,
              schedule: Array.join(
                Array.map([when.minute, when.hour, when.day, when.month, when.weekday], (field) => field ?? "*"),
                " ",
              ),
              command,
            },
          ],
    );
  });

  return {
    databases: {
      all: Effect.fn("CPanel.databases")(function* ({ username }) {
        const [before, place, all] = yield* Effect.all(
          [
            prefixOf(username),
            ask(username, "locate_server", "Mysql", Place),
            ask(username, "list_databases", "Mysql", Databases),
          ],
          { concurrency: "unbounded" },
        );
        const { is_remote, remote_host } = place.data.uapi.data;
        return {
          databases: Array.map(all.data.uapi.data, ({ database, disk_usage, users }) => ({
            name: database,
            users,
            usedMegabytes: disk_usage / bytesEach,
          })),
          naming: { before, after: "" },
          host: is_remote === 1 ? (remote_host ?? "localhost") : "localhost",
        };
      }),
      add: Effect.fn("CPanel.addDatabase")(function* ({ username }, { name, password }) {
        const full = `${yield* prefixOf(username)}${name}`;
        yield* order(username, "create_database", { name: full }, "Mysql");
        // Without its user nobody gets into it, so it goes again.
        yield* order(username, "create_user", { name: full, password: Redacted.value(password) }, "Mysql").pipe(
          Effect.tapError(() => Effect.ignore(order(username, "delete_database", { name: full }, "Mysql"))),
        );
        yield* order(
          username,
          "set_privileges_on_database",
          { user: full, database: full, privileges: "ALL PRIVILEGES" },
          "Mysql",
        );
      }),
      remove: Effect.fn("CPanel.removeDatabase")(function* ({ username }, name, users) {
        yield* order(username, "delete_database", { name }, "Mysql");
        yield* Effect.forEach(users, (user) => order(username, "delete_user", { name: user }, "Mysql"), {
          discard: true,
        });
      }),
      setPassword: ({ username }, user, password) =>
        order(username, "set_password", { user, password: Redacted.value(password) }, "Mysql"),
    },
    ftp: {
      all: Effect.fn("CPanel.ftp")(function* ({ domain, username }) {
        const { data } = yield* ask(username, "list_ftp_with_disk", "Ftp", Ftp);
        const own = Array.filter(data.uapi.data, ({ accttype }) => accttype === "sub");
        return {
          accounts: Array.map(own, ({ login, reldir }) => ({ username: login, folder: reldir })),
          naming: { before: "", after: `@${domain}` },
        };
      }),
      add: ({ domain, username }, { folder, name, password }) =>
        order(
          username,
          "add_ftp",
          {
            user: name,
            domain,
            pass: Redacted.value(password),
            homedir: folder === "" ? "public_html" : `public_html/${folder}`,
            quota: 0,
          },
          "Ftp",
        ),
      remove: ({ username }, account) => order(username, "delete_ftp", { ...apart(account), destroy: 0 }, "Ftp"),
      setPassword: ({ username }, account, password) =>
        order(username, "passwd", { ...apart(account), pass: Redacted.value(password) }, "Ftp"),
    },
    php: {
      read: Effect.fn("CPanel.php")(function* ({ domain, username }) {
        const [installed, used] = yield* Effect.all(
          [
            ask(username, "php_get_installed_versions", "LangPHP", Installed),
            ask(username, "php_get_vhost_versions", "LangPHP", Used),
          ],
          { concurrency: "unbounded" },
        );
        const { versions } = installed.data.uapi.data;
        const own = Array.findFirst(used.data.uapi.data, ({ vhost }) => vhost === domain);
        return {
          current: Option.getOrNull(
            Option.filter(
              Option.map(own, ({ version }) => version),
              (version) => Array.contains(versions, version),
            ),
          ),
          versions: Array.map(versions, (version) => ({ id: version, name: phpName(version) })),
        };
      }),
      choose: ({ domain, username }, version) =>
        order(username, "php_set_vhost_versions", { vhost: domain, version }, "LangPHP"),
    },
    schedule: {
      all: ({ username }) =>
        Effect.map(
          linesOf(username),
          Array.map(({ command, id, schedule }) => ({ id, schedule, command })),
        ),
      add: ({ username }, { command, schedule }) => {
        const [minute, hour = "*", day = "*", month = "*", weekday = "*"] = String.split(schedule, " ");
        const line = { command: Redacted.value(command), minute, hour, day, month, weekday };
        return Effect.asVoid(cron(username, "add_line", line));
      },
      // A line is removed by its number, which changes with every line above it that goes.
      remove: Effect.fn("CPanel.removeTask")(function* ({ username }, id) {
        const lines = yield* linesOf(username);
        const line = Array.findFirst(lines, (one) => one.id === id);
        if (Option.isSome(line)) yield* cron(username, "remove_line", { line: line.value.count });
      }),
    },
  };
};

/** An account for FTP as cPanel takes it: its name, and the domain behind it. */
const apart = (account: string) => {
  const [user, domain = ""] = String.split(account, "@");
  return domain === "" ? { user } : { user, domain };
};
