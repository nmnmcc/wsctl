/** What a website is made of, as the newer interface of DirectAdmin keeps it: WordPress and databases. */
import { Failure, Http, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Number, Option, Redacted, Schema, Struct } from "effect";

/** The connection as the user of an account. */
interface Working {
  readonly ask: <S extends Schema.Constraint>(
    path: string,
    schema: S,
  ) => Effect.Effect<S["Type"], Failure.ModuleError, S["DecodingServices"]>;
  readonly tell: (
    method: "DELETE" | "POST",
    path: string,
    payload?: Schema.JsonObject,
  ) => Effect.Effect<Http.Answer, Failure.ModuleError>;
}

/** The places where a WordPress is or could be. A place without one has none. */
const Locations = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    /** From the home directory of the user on. */
    filePath: Schema.String,
    host: Schema.String,
    webPath: Schema.optionalKey(Schema.String),
    wordpress: Schema.optionalKey(
      Schema.NullOr(
        Schema.Struct({
          siteURL: Schema.optionalKey(Schema.String),
          title: Schema.optionalKey(Schema.String),
          version: Schema.optionalKey(Schema.String),
        }),
      ),
    ),
  }),
);
const Users = Schema.Array(Schema.Struct({ id: Schema.Int, roles: Schema.Array(Schema.String) }));
const Link = Schema.Struct({ url: Http.Link });

const Databases = Schema.Array(Schema.Struct({ database: Schema.String, sizeBytes: Schema.Finite }));
const DatabaseUsers = Schema.Array(Schema.Struct({ dbuser: Schema.String }));
const DatabaseServer = Schema.Struct({ address: Schema.String, unixSocket: Schema.Boolean });

/** Where a WordPress says that it is, which is what is in its database. What is no address on the web is none. */
const urlIn = Schema.decodeOption(Http.Link);

const part = encodeURIComponent;

export const toolsOf = (as: (account: Panel.Held) => Working): Panel.PanelTools => {
  const locationsOf = (account: Panel.Mailed) =>
    as(account).ask(`/api/wordpress/locations?domain=${part(account.domain)}`, Locations);
  const usersOf = (account: Panel.Mailed, id: string) =>
    as(account).ask(`/api/wordpress/locations/${part(id)}/users`, Users);

  return {
    wordpress: {
      all: (account) =>
        Effect.map(locationsOf(account), (locations) =>
          Array.getSomes(
            Array.map(locations, ({ id, wordpress }) =>
              Option.map(urlIn(wordpress?.siteURL ?? ""), (url) => ({
                id,
                url,
                title: wordpress?.title ?? null,
                version: wordpress?.version ?? "",
                newest: null,
              })),
            ),
          ),
        ),
      install: Effect.fn("DirectAdmin.installWordPress")(function* (account, { email, folder, password, username }) {
        const website = Array.findFirst(
          yield* locationsOf(account),
          ({ host, webPath = "" }) => host === account.domain && (webPath === "" || webPath === "/"),
        );
        if (Option.isNone(website)) return yield* Failure.refused("DirectAdmin has no place for a WordPress here.");
        const { filePath } = website.value;
        return yield* Effect.asVoid(
          as(account).tell("POST", "/api/wordpress/install-quick", {
            filePath: folder === "" ? filePath : `${filePath}/${folder}`,
            title: account.domain,
            adminName: username,
            adminEmail: email,
            adminPass: Redacted.value(password),
          }),
        );
      }),
      signIn: Effect.fn("DirectAdmin.enterWordPress")(function* (account, id) {
        const administrators = Array.filter(yield* usersOf(account, id), ({ roles }) =>
          Array.contains(roles, "administrator"),
        );
        // The first one is who it was installed for.
        const first = Array.head(Array.sortWith(administrators, ({ id: user }) => user, Number.Order));
        if (Option.isNone(first)) return yield* Failure.refused("Nobody looks after this WordPress.");
        const answered = yield* as(account).tell(
          "POST",
          `/api/wordpress/locations/${part(id)}/users/${first.value.id}/sso-login`,
        );
        return (yield* Http.json(Link)(answered)).url;
      }),
    },
    databases: {
      all: Effect.fn("DirectAdmin.databases")(function* (account) {
        const { ask } = as(account);
        const [all, { address, unixSocket }] = yield* Effect.all(
          [ask("/api/db-show/databases", Databases), ask("/api/db-show/info", DatabaseServer)],
          { concurrency: "unbounded" },
        );
        const databases = yield* Effect.forEach(
          all,
          ({ database, sizeBytes }) =>
            Effect.map(ask(`/api/db-show/databases/${part(database)}/users`, DatabaseUsers), (users) => ({
              name: database,
              users: Array.map(users, Struct.get("dbuser")),
              usedMegabytes: sizeBytes / 1024 / 1024,
            })),
          { concurrency: 4 },
        );
        return {
          databases,
          naming: { before: `${account.username}_`, after: "" },
          host: unixSocket ? "localhost" : address,
        };
      }),
      add: (account, { name, password }) => {
        const full = `${account.username}_${name}`;
        return Effect.asVoid(
          as(account).tell("POST", "/api/db-manage/create-db-with-user", {
            database: full,
            dbuser: full,
            password: Redacted.value(password),
          }),
        );
      },
      remove: Effect.fn("DirectAdmin.removeDatabase")(function* (account, name, users) {
        const { tell } = as(account);
        yield* tell("DELETE", `/api/db-manage/databases/${part(name)}`);
        yield* Effect.forEach(users, (user) => tell("DELETE", `/api/db-manage/users/${part(user)}`), {
          discard: true,
        });
      }),
      setPassword: (account, user, password) =>
        Effect.asVoid(
          as(account).tell("POST", `/api/db-manage/users/${part(user)}/change-password`, {
            newPassword: Redacted.value(password),
          }),
        ),
    },
  };
};
