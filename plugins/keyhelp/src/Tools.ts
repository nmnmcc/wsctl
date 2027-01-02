/** What a website is made of, as KeyHelp keeps it: databases, users for FTP, its PHP, and what cron does for it. */
import { Failure, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Redacted, Schema, String } from "effect";

import { at, type Connection, Site } from "./Connection.ts";

const Database = Schema.Struct({
  id: Schema.Int,
  database_name: Schema.String,
  database_username: Schema.String,
  size: Schema.Finite,
});

const FtpUser = Schema.Struct({ username: Schema.String, home_directory: Schema.String });

const Task = Schema.Struct({
  id: Schema.Int,
  command: Schema.String,
  schedule: Schema.Struct({
    minute: Schema.String,
    hour: Schema.String,
    day_of_month: Schema.String,
    month: Schema.String,
    day_of_week: Schema.String,
  }),
});

const Interpreters = Schema.Struct({
  components: Schema.Struct({ php: Schema.String }),
  additional_php_interpreters: Schema.Array(Schema.Struct({ version: Schema.String })),
});

/** What stands for the PHP of the server itself, which a domain has as long as it names none. */
const ofServer = "server";

const namingOf = ({ username }: Panel.Mailed) => ({ before: `${username}_`, after: "" });

export const toolsOf = ({ add, change, clientOf, held, read, remove, withRoom }: Connection): Panel.PanelTools => {
  /**
   * The domain of a service, as long as its client has it. KeyHelp finds one by its name, whoever has it: the client may
   * have deleted it since, and another one added it.
   */
  const siteOf = Effect.fn("KeyHelp.siteOf")(function* ({ domain, username }: Panel.Mailed) {
    const [site, { id }] = yield* Effect.all([read(at`/domains/name/${domain}`, Site), clientOf(username)], {
      concurrency: "unbounded",
    });
    return site.id_user === id ? site : yield* Failure.refused("KeyHelp has this domain for another client.");
  });

  return {
    databases: {
      all: (account) =>
        Effect.map(held(account.username, "databases", Database), (all) => ({
          databases: Array.map(all, ({ database_name, database_username, size }) => ({
            name: database_name,
            users: [database_username],
            usedMegabytes: size / 1024 ** 2,
          })),
          naming: namingOf(account),
          host: "localhost",
        })),
      add: Effect.fn("KeyHelp.addDatabase")(function* ({ username }, { name, password }) {
        const { id } = yield* withRoom(username, "databases");
        yield* add("/databases", {
          id_user: id,
          database_name: `${username}_${name}`,
          database_username: `${username}_${name}`,
          password: Redacted.value(password),
        });
      }),
      // Each database has a user of its own, who goes with it.
      remove: (_account, name) => remove(at`/databases/name/${name}`),
      setPassword: Effect.fn("KeyHelp.setDatabasePassword")(function* ({ username }, user, password) {
        const all = yield* held(username, "databases", Database);
        yield* Effect.forEach(
          Array.filter(all, ({ database_username }) => database_username === user),
          ({ id }) => change(at`/databases/${id}`, { password: Redacted.value(password) }),
          { discard: true },
        );
      }),
    },
    ftp: {
      all: (account) =>
        Effect.map(held(account.username, "ftp_users", FtpUser), (all) => ({
          accounts: Array.map(all, ({ home_directory, username }) => ({ username, folder: home_directory })),
          naming: namingOf(account),
        })),
      add: Effect.fn("KeyHelp.addFtpUser")(function* (account, { folder, name, password }) {
        const { id, permissions } = yield* withRoom(account.username, "ftp_users");
        if (!permissions.ftp) return yield* Failure.refused("The hosting plan does not allow FTP.");
        const { target } = yield* siteOf(account);
        // A domain that leads on to another address has no folder.
        if (target.is_forwarding) return yield* Failure.refused("KeyHelp serves no files for this domain.");
        const parts = Array.filter(["www", ...String.split(target.target, "/"), folder], String.isNonEmpty);
        return yield* add("/ftp-users", {
          id_user: id,
          username: `${account.username}_${name}`,
          home_directory: `/${Array.join(parts, "/")}/`,
          password: Redacted.value(password),
        });
      }),
      remove: (_account, username) => remove(at`/ftp-users/name/${username}`),
      setPassword: (_account, username, password) =>
        change(at`/ftp-users/name/${username}`, { password: Redacted.value(password) }),
    },
    php: {
      read: (account) =>
        Effect.map(
          Effect.all([siteOf(account), read("/server?meta=false&utilization=false&resources=false", Interpreters)], {
            concurrency: "unbounded",
          }),
          ([{ php_version }, { additional_php_interpreters, components }]) => ({
            current: php_version || ofServer,
            versions: [
              { id: ofServer, name: `PHP ${components.php}` },
              ...Array.map(additional_php_interpreters, ({ version }) => ({ id: version, name: `PHP ${version}` })),
            ],
          }),
        ),
      choose: (account, version) =>
        Effect.andThen(
          siteOf(account),
          change(at`/domains/name/${account.domain}`, { php_version: version === ofServer ? "" : version }),
        ),
    },
    schedule: {
      all: ({ username }) =>
        Effect.map(
          held(username, "scheduled_tasks", Task),
          Array.map(({ command, id, schedule }) => ({
            id: `${id}`,
            schedule: Array.join(
              [schedule.minute, schedule.hour, schedule.day_of_month, schedule.month, schedule.day_of_week],
              " ",
            ),
            command,
          })),
        ),
      add: Effect.fn("KeyHelp.addTask")(function* ({ username }, { command, schedule }) {
        // Without the ID of a client KeyHelp would run it as the administrator of the server.
        const { id } = yield* withRoom(username, "scheduled_tasks");
        const [minute, hour, day_of_month, month, day_of_week] = String.split(schedule, " ");
        yield* add("/scheduled-tasks", {
          id_user: id,
          type: "exec",
          command: Redacted.value(command),
          notify: "never",
          schedule: { minute, hour, day_of_month, month, day_of_week },
        });
      }),
      remove: (_account, id) => remove(at`/scheduled-tasks/${id}`),
    },
  };
};
