/** What a website is made of, as ISPConfig keeps it: databases, users for FTP, its PHP, and what cron does for it. */
import { Failure, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Number, Option, Redacted, Schema, String } from "effect";

import { Figure, megabytes, requireRoom, type Session, type Within } from "./Connection.ts";

const Databases = Schema.Array(
  Schema.Struct({
    database_id: Figure,
    database_name: Schema.String,
    database_user_id: Schema.NullOr(Figure),
    /** Nothing where its user is gone. */
    database_user: Schema.NullOr(Schema.String),
  }),
);

const Sizes = Schema.Array(Schema.Struct({ database_id: Figure, used_raw: Figure }));

const FtpUsers = Schema.Array(Schema.Struct({ ftp_user_id: Figure, username: Schema.String, dir: Schema.String }));

const Jobs = Schema.Array(
  Schema.Struct({
    id: Figure,
    run_min: Schema.String,
    run_hour: Schema.String,
    run_mday: Schema.String,
    run_month: Schema.String,
    run_wday: Schema.String,
    command: Schema.String,
  }),
);

const Versions = Schema.Array(Schema.Struct({ server_php_id: Figure, name: Schema.String }));

/** The ways to run PHP that have versions beside that of the server. */
const ways = ["php-fpm", "fast-cgi"];

/** What stands for the PHP of the server itself, whose version ISPConfig does not tell. */
const ofServer = "0";

const namingOf = ({ username }: Panel.Mailed) => ({ before: `${username}_`, after: "" });

const numbered = (text: string) => Option.getOrElse(Number.parse(text), () => 0);

/** The minutes of an hour that a field of cron means, as `5`, `0-30/10` or `*`, or several of these with commas. */
const minutesIn = (field: string): ReadonlyArray<number> =>
  Array.filter(Array.range(0, 59), (minute) =>
    Array.some(String.split(field, ","), (part) => {
      const [range, step] = String.split(part, "/");
      const [first, last = step === undefined ? first : "59"] = range === "*" ? ["0", "59"] : String.split(range, "-");
      const since = minute - numbered(first);
      return since >= 0 && minute <= numbered(last) && since % Math.max(numbered(step ?? "1"), 1) === 0;
    }),
  );

/** How many minutes are between two times at least, from one hour to the next. */
const gapIn = (field: string): number => {
  const minutes = minutesIn(field);
  const [first = 0] = minutes;
  return Array.reduce(minutes, 60, (least, minute, index) =>
    Math.min(least, (minutes[index + 1] ?? first + 60) - minute),
  );
};

/** How ISPConfig runs a command, as far as the template lets the client: it asks an address, or has a shell do it. */
const kindOf = (command: string, allowed: string) => {
  if (/^https?:\/\//.test(command)) return Effect.succeed("url");
  return allowed === "url"
    ? Failure.refused("The client template allows only tasks that open an address.")
    : Effect.succeed(allowed);
};

const ftpUserOf = Effect.fn("ISPConfig.ftpUserOf")(function* (
  { ask, placeOf }: Session,
  account: Panel.Mailed,
  username: string,
) {
  const { website } = yield* placeOf(account);
  const all = yield* ask("sites_ftp_user_get", { primary_id: { parent_domain_id: website.domain_id } }, FtpUsers);
  return Array.findFirst(all, (user) => user.username === username);
});

export const toolsOf = (within: Within): Panel.PanelTools => ({
  databases: {
    all: (account) =>
      within(
        Effect.fnUntraced(function* ({ ask, clientOf }) {
          const { client_id } = yield* clientOf(account.username);
          const all = yield* ask("sites_database_get_all_by_user", { client_id }, Databases);
          const sizes = yield* ask("databasequota_get_by_user", { client_id }, Sizes);
          return {
            databases: Array.map(all, ({ database_id, database_name, database_user }) => ({
              name: database_name,
              users: database_user === null ? [] : [database_user],
              usedMegabytes: Option.match(
                Array.findFirst(sizes, (size) => size.database_id === database_id),
                { onNone: () => null, onSome: ({ used_raw }) => megabytes(used_raw) },
              ),
            })),
            naming: namingOf(account),
            host: "localhost",
          };
        }),
      ),
    add: (account, { name, password }) =>
      within(
        Effect.fnUntraced(function* ({ ask, order, placeOf }) {
          const { client, website } = yield* placeOf(account);
          const { client_id } = client;
          const all = yield* ask("sites_database_get_all_by_user", { client_id }, Databases);
          yield* requireRoom(client.limit_database, all.length);
          if (client.limit_database_quota !== -1)
            return yield* Failure.refused(
              "The client template limits the space of databases, so that they are made in ISPConfig, where each gets its part.",
            );
          const called = `${account.username}_${name}`;
          const user = yield* ask(
            "sites_database_user_add",
            {
              client_id,
              params: { server_id: 0, database_user: called, database_password: Redacted.value(password) },
            },
            Figure,
          );
          // A user without a database would keep the name from the next attempt.
          return yield* order("sites_database_add", {
            client_id,
            params: {
              server_id: client.default_dbserver,
              parent_domain_id: website.domain_id,
              type: "mysql",
              database_name: called,
              database_user_id: user,
              database_ro_user_id: 0,
              database_quota: -1,
              database_charset: "utf8mb4",
              remote_access: "n",
              remote_ips: "",
              backup_interval: "none",
              backup_copies: 1,
              active: "y",
            },
          }).pipe(Effect.tapError(() => Effect.ignore(order("sites_database_user_delete", { primary_id: user }))));
        }),
      ),
    remove: ({ username }, name) =>
      within(
        Effect.fnUntraced(function* ({ ask, clientOf, order }) {
          const { client_id } = yield* clientOf(username);
          const all = yield* ask("sites_database_get_all_by_user", { client_id }, Databases);
          const gone = Array.filter(all, ({ database_name }) => database_name === name);
          const left = Array.filter(all, ({ database_name }) => database_name !== name);
          yield* Effect.forEach(
            gone,
            ({ database_id }) => order("sites_database_delete", { primary_id: database_id }),
            { discard: true },
          );
          const users = Array.difference(
            Array.map(gone, ({ database_user_id }) => database_user_id),
            [null, ...Array.map(left, ({ database_user_id }) => database_user_id)],
          );
          yield* Effect.forEach(
            Array.dedupe(users),
            (primary_id) => order("sites_database_user_delete", { primary_id }),
            { discard: true },
          );
        }),
      ),
    setPassword: ({ username }, user, password) =>
      within(
        Effect.fnUntraced(function* ({ ask, clientOf, order }) {
          const { client_id } = yield* clientOf(username);
          const all = yield* ask("sites_database_get_all_by_user", { client_id }, Databases);
          const found = Array.findFirst(all, ({ database_user }) => database_user === user);
          if (Option.isNone(found)) return yield* Failure.refused("The user does not exist any more.");
          return yield* order("sites_database_user_update", {
            client_id,
            primary_id: found.value.database_user_id,
            params: { database_password: Redacted.value(password) },
          });
        }),
      ),
  },
  ftp: {
    all: (account) =>
      within(({ ask, placeOf }) =>
        Effect.flatMap(placeOf(account), ({ website }) =>
          Effect.map(
            ask("sites_ftp_user_get", { primary_id: { parent_domain_id: website.domain_id } }, FtpUsers),
            (all) => ({
              accounts: Array.map(all, ({ dir, username }) => ({
                username,
                folder: String.startsWith(website.document_root)(dir)
                  ? String.slice(website.document_root.length)(dir) || "/"
                  : dir,
              })),
              naming: namingOf(account),
            }),
          ),
        ),
      ),
    add: (account, { folder, name, password }) =>
      within(
        Effect.fnUntraced(function* ({ ask, order, placeOf }) {
          const { client, website } = yield* placeOf(account);
          const { client_id } = client;
          const all = yield* ask(
            "sites_ftp_user_get",
            { primary_id: { parent_domain_id: website.domain_id } },
            FtpUsers,
          );
          yield* requireRoom(client.limit_ftp_user, all.length);
          yield* order("sites_ftp_user_add", {
            client_id,
            params: {
              server_id: website.server_id,
              parent_domain_id: website.domain_id,
              username: `${account.username}_${name}`,
              password: Redacted.value(password),
              quota_size: -1,
              active: "y",
              uid: website.system_user,
              gid: website.system_group,
              dir: Array.join([website.document_root, "web", ...(folder === "" ? [] : [folder])], "/"),
              quota_files: -1,
              ul_ratio: -1,
              dl_ratio: -1,
              ul_bandwidth: -1,
              dl_bandwidth: -1,
            },
          });
        }),
      ),
    remove: (account, username) =>
      within(
        Effect.fnUntraced(function* (session) {
          const user = yield* ftpUserOf(session, account, username);
          if (Option.isSome(user))
            yield* session.order("sites_ftp_user_delete", { primary_id: user.value.ftp_user_id });
        }),
      ),
    setPassword: (account, username, password) =>
      within(
        Effect.fnUntraced(function* (session) {
          const user = yield* ftpUserOf(session, account, username);
          if (Option.isNone(user)) return yield* Failure.refused("The user does not exist any more.");
          return yield* session.order("sites_ftp_user_update", {
            client_id: 0,
            primary_id: user.value.ftp_user_id,
            params: { password: Redacted.value(password) },
          });
        }),
      ),
  },
  php: {
    read: (account) =>
      within(
        Effect.fnUntraced(function* (session) {
          const { website } = yield* session.placeOf(account);
          const { php, server_php_id } = website;
          // A website without PHP, or with a way of its own, is the business of the operator.
          if (!Array.contains(ways, php)) return { current: null, versions: [] };
          const more = yield* session.ask(
            "server_get_php_versions",
            { server_id: website.server_id, php, get_full_data: true },
            Versions,
          );
          return {
            current: `${server_php_id}`,
            versions: [
              { id: ofServer, name: "PHP" },
              ...Array.map(more, ({ name, server_php_id: id }) => ({ id: `${id}`, name })),
            ],
          };
        }),
      ),
    choose: (account, version) =>
      within(({ order, placeOf }) =>
        Effect.flatMap(placeOf(account), ({ website }) =>
          order("sites_web_domain_update", {
            client_id: 0,
            primary_id: website.domain_id,
            params: { server_php_id: numbered(version) },
          }),
        ),
      ),
  },
  schedule: {
    all: (account) =>
      within(({ ask, placeOf }) =>
        Effect.flatMap(placeOf(account), ({ website }) =>
          Effect.map(
            ask("sites_cron_get", { cron_id: { parent_domain_id: website.domain_id } }, Jobs),
            Array.map(({ command, id, run_hour, run_mday, run_min, run_month, run_wday }) => ({
              id: `${id}`,
              schedule: Array.join([run_min, run_hour, run_mday, run_month, run_wday], " "),
              command,
            })),
          ),
        ),
      ),
    add: (account, { command, schedule }) =>
      within(
        Effect.fnUntraced(function* ({ ask, order, placeOf }) {
          const { client, website } = yield* placeOf(account);
          const all = yield* ask("sites_cron_get", { cron_id: { parent_domain_id: website.domain_id } }, Jobs);
          yield* requireRoom(client.limit_cron, all.length);
          const type = yield* kindOf(Redacted.value(command), client.limit_cron_type);
          const [run_min, run_hour, run_mday, run_month, run_wday] = String.split(schedule, " ");
          if (gapIn(run_min) < client.limit_cron_frequency)
            return yield* Failure.refused(
              `The client template lets a task run every ${client.limit_cron_frequency} minutes at most.`,
            );
          return yield* order("sites_cron_add", {
            client_id: client.client_id,
            params: {
              server_id: website.server_id,
              parent_domain_id: website.domain_id,
              run_min,
              run_hour,
              run_mday,
              run_month,
              run_wday,
              type,
              command: Redacted.value(command),
              log: "n",
              active: "y",
            },
          });
        }),
      ),
    remove: (_account, id) => within(({ order }) => order("sites_cron_delete", { cron_id: numbered(id) })),
  },
});
