/** What a website is made of, as HestiaCP keeps it: databases, accounts for FTP, its PHP, and what cron does for it. */
import { Failure, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Record, Redacted, Schema, String } from "effect";

import { type Commands, passwordIn } from "./Mail.ts";

const Databases = Schema.Record(
  Schema.String,
  Schema.Struct({ DBUSER: Schema.String, HOST: Schema.String, U_DISK: Schema.FiniteFromString }),
);

/** A website, by its name. The accounts for FTP and where each of them gets to are two lists with colons. */
const Website = Schema.Record(
  Schema.String,
  Schema.Struct({ FTP_USER: Schema.String, FTP_PATH: Schema.String, BACKEND: Schema.optionalKey(Schema.String) }),
);

const Templates = Schema.Array(Schema.String);

const Jobs = Schema.Record(
  Schema.String,
  Schema.Struct({
    MIN: Schema.String,
    HOUR: Schema.String,
    DAY: Schema.String,
    MONTH: Schema.String,
    WDAY: Schema.String,
    CMD: Schema.String,
  }),
);

/** The version in the name of a template such as `PHP-8_3`. The others turn PHP off, or were made by the operator. */
const versionIn = (template: string) =>
  Option.map(String.match(/^PHP-(\d+)_(\d+)$/)(template), ([, major = "", minor = ""]) => ({
    id: template,
    name: `PHP ${major}.${minor}`,
  }));

const inParts = (list: string): ReadonlyArray<string> => String.split(list, ":");

export const toolsOf = ({ read, run }: Commands): Panel.PanelTools => {
  const databasesOf = (username: string) => read(Databases, "v-list-databases", username, "json");
  const websiteOf = ({ domain, username }: Panel.Mailed) =>
    Effect.flatMap(read(Website, "v-list-web-domain", username, domain, "json"), (websites) =>
      Option.match(Record.get(websites, domain), { onNone: () => Failure.undocumented, onSome: Effect.succeed }),
    );

  return {
    databases: {
      all: ({ username }) =>
        Effect.map(databasesOf(username), (all) => ({
          databases: Array.map(Record.toEntries(all), ([name, { DBUSER, U_DISK }]) => ({
            name,
            users: [DBUSER],
            usedMegabytes: U_DISK,
          })),
          naming: { before: `${username}_`, after: "" },
          // Almost every server keeps its databases itself, and says so of each of them.
          host: Option.match(Array.head(Record.values(all)), { onNone: () => "localhost", onSome: ({ HOST }) => HOST }),
        })),
      add: ({ username }, { name, password }) =>
        Effect.flatMap(passwordIn(password), (text) =>
          Effect.asVoid(run("v-add-database", username, name, name, text)),
        ),
      // HestiaCP deletes the user with their last database.
      remove: ({ username }, name) => Effect.asVoid(run("v-delete-database", username, name)),
      // It is told a database, and changes the password of its user.
      setPassword: Effect.fn("HestiaCP.setDatabasePassword")(function* ({ username }, user, password) {
        const text = yield* passwordIn(password);
        const own = Record.filter(yield* databasesOf(username), ({ DBUSER }) => DBUSER === user);
        yield* Effect.forEach(Record.keys(own), (name) => run("v-change-database-password", username, name, text), {
          discard: true,
        });
      }),
    },
    ftp: {
      all: (account) =>
        Effect.map(websiteOf(account), ({ FTP_PATH, FTP_USER }) => {
          const folders = inParts(FTP_PATH);
          return {
            accounts: Array.flatMap(inParts(FTP_USER), (username, index) =>
              username === "" ? [] : [{ username, folder: folders[index] || "/" }],
            ),
            naming: { before: `${account.username}_`, after: "" },
          };
        }),
      add: ({ domain, username }, { folder, name, password }) =>
        Effect.flatMap(passwordIn(password), (text) =>
          Effect.asVoid(
            run(
              "v-add-web-domain-ftp",
              username,
              domain,
              name,
              text,
              folder === "" ? "public_html" : `public_html/${folder}`,
            ),
          ),
        ),
      remove: ({ domain, username }, account) =>
        Effect.asVoid(run("v-delete-web-domain-ftp", username, domain, account)),
      setPassword: ({ domain, username }, account, password) =>
        Effect.flatMap(passwordIn(password), (text) =>
          Effect.asVoid(run("v-change-web-domain-ftp-password", username, domain, account, text)),
        ),
    },
    php: {
      read: Effect.fn("HestiaCP.php")(function* (account) {
        const [{ BACKEND: used = "" }, templates] = yield* Effect.all(
          [websiteOf(account), read(Templates, "v-list-web-templates-backend", "json")],
          { concurrency: "unbounded" },
        );
        return {
          current: Option.isSome(versionIn(used)) ? used : null,
          versions: Array.getSomes(Array.map(templates, versionIn)),
        };
      }),
      choose: ({ domain, username }, version) =>
        Effect.asVoid(run("v-change-web-domain-backend-tpl", username, domain, version)),
    },
    schedule: {
      all: ({ username }) =>
        Effect.map(read(Jobs, "v-list-cron-jobs", username, "json"), (jobs) =>
          Array.map(Record.toEntries(jobs), ([id, { CMD, DAY, HOUR, MIN, MONTH, WDAY }]) => ({
            id,
            schedule: `${MIN} ${HOUR} ${DAY} ${MONTH} ${WDAY}`,
            command: CMD,
          })),
        ),
      add: ({ username }, { command, schedule }) =>
        // HestiaCP writes it into its list of tasks as it is, which nobody can read then.
        String.includes("\\")(Redacted.value(command))
          ? Failure.refused("HestiaCP keeps no command with a backslash.")
          : Effect.asVoid(run("v-add-cron-job", username, ...String.split(schedule, " "), Redacted.value(command))),
      remove: ({ username }, id) => Effect.asVoid(run("v-delete-cron-job", username, id)),
    },
  };
};
