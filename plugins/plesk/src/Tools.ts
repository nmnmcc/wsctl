/** What a website is made of, as Plesk keeps it: databases, accounts for FTP, and its PHP. */
import { type Failure, type Panel, Xml as Elements } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Redacted } from "effect";
import type { Xml } from "effect/encoding";

import type { Asking } from "./Mail.ts";
import { textsAt, within } from "./Reading.ts";

const { element } = Elements;

const filter = (...rules: ReadonlyArray<Xml.Element>) => element("filter", ...rules);

/** Where the files of a website are, from the root of its subscription on. */
const root = "/httpdocs";

/** What is told of each thing that was found. Where nothing was, there is a result without an ID. */
const found = (results: ReadonlyArray<Xml.Element>) =>
  Array.filter(
    Array.map(results, (result) => textsAt(result)),
    ({ id = "" }) => id !== "",
  );

const handlerProperty = "php_handler_id";

/**
 * The ways to run PHP that are switched on. One version can have several of them, so each has its own name. The one inside
 * the web server is none of them: there PHP runs as the user of all websites, and wsctl asks as the administrator, whom
 * Plesk does not hold to what the plan of a subscription may choose.
 */
const versionsIn = (results: ReadonlyArray<Xml.Element>) =>
  Array.flatMap(found(results), ({ "display-name": shown = "", "handler-status": status = "", id = "", type = "" }) =>
    status === "enabled" && type !== "module" ? [{ id, name: `PHP ${shown} (${id})` }] : [],
  );

export const toolsOf = (
  { one, read }: Asking,
  /** The subscription of a service. */
  subscriptionOf: (account: Panel.Mailed) => Effect.Effect<string, Failure.ModuleError>,
  siteOf: (account: Panel.Mailed) => Effect.Effect<string, Failure.ModuleError>,
): Panel.PanelTools => {
  const databasesOf = (account: Panel.Mailed) =>
    Effect.flatMap(subscriptionOf(account), (webspace) =>
      Effect.map(read("database", element("get-db", filter(element("webspace-id", webspace)))), found),
    );
  const usersOf = (databases: ReadonlyArray<string>) =>
    Array.isReadonlyArrayEmpty(databases)
      ? Effect.succeed([])
      : Effect.map(
          read(
            "database",
            element("get-db-users", filter(...Array.map(databases, (database) => element("db-id", database)))),
          ),
          found,
        );
  const hostOf = (servers: ReadonlyArray<string>) =>
    Option.match(Array.head(servers), {
      onNone: () => Effect.succeed("localhost"),
      onSome: (server) =>
        Effect.map(read("db_server", element("get", filter(element("id", server)))), (results) =>
          Option.match(Array.head(results), {
            onNone: () => "localhost",
            onSome: (result) => textsAt(result, "data")["host"] ?? "localhost",
          }),
        ),
    });

  return {
    databases: {
      all: Effect.fn("Plesk.databases")(function* (account) {
        const all = yield* databasesOf(account);
        const [users, host] = yield* Effect.all(
          [
            usersOf(Array.map(all, ({ id = "" }) => id)),
            hostOf(Array.flatMap(all, ({ "db-server-id": server = "" }) => (server === "" ? [] : [server]))),
          ],
          { concurrency: "unbounded" },
        );
        return {
          databases: Array.map(all, ({ id, name = "" }) => ({
            name,
            users: Array.flatMap(users, (user) => (user["db-id"] === id ? [user["login"] ?? ""] : [])),
            usedMegabytes: null,
          })),
          naming: { before: "", after: "" },
          host,
        };
      }),
      add: Effect.fn("Plesk.addDatabase")(function* (account, { name, password }) {
        const webspace = yield* subscriptionOf(account);
        const made = yield* read(
          "database",
          element("add-db", element("webspace-id", webspace), element("name", name), element("type", "mysql")),
        );
        const database = Array.map(found(made), ({ id = "" }) => id);
        yield* Effect.forEach(database, (id) =>
          one(
            "database",
            element(
              "add-db-user",
              element("db-id", id),
              element("login", name),
              element("password", Redacted.value(password)),
            ),
            // Without its user nobody gets into it, so it goes again.
          ).pipe(Effect.tapError(() => Effect.ignore(one("database", element("del-db", filter(element("id", id))))))),
        );
      }),
      // Its users go with it: in Plesk each of them belongs to one database.
      remove: Effect.fn("Plesk.removeDatabase")(function* (account, name) {
        const all = yield* databasesOf(account);
        yield* Effect.forEach(
          Array.filter(all, (database) => database["name"] === name),
          ({ id = "" }) => one("database", element("del-db", filter(element("id", id)))),
          { discard: true },
        );
      }),
      setPassword: Effect.fn("Plesk.setDatabasePassword")(function* (account, user, password) {
        const users = yield* usersOf(Array.map(yield* databasesOf(account), ({ id = "" }) => id));
        yield* Effect.forEach(
          Array.filter(users, ({ login }) => login === user),
          ({ id = "" }) =>
            one("database", element("set-db-user", element("id", id), element("password", Redacted.value(password)))),
          { discard: true },
        );
      }),
    },
    ftp: {
      all: Effect.fn("Plesk.ftp")(function* (account) {
        const webspace = yield* subscriptionOf(account);
        const results = yield* read("ftp-user", element("get", filter(element("webspace-id", webspace))));
        return {
          accounts: Array.map(found(results), ({ home = "", name = "" }) => ({
            username: name,
            folder: home === "" ? "/" : home,
          })),
          naming: { before: "", after: "" },
        };
      }),
      add: Effect.fn("Plesk.addFtp")(function* (account, { folder, name, password }) {
        yield* one(
          "ftp-user",
          element(
            "add",
            element("name", name),
            element("password", Redacted.value(password)),
            element("home", folder === "" ? root : `${root}/${folder}`),
            element("create-non-existent", "true"),
            element("quota", "-1"),
            element("permissions", element("read", "true"), element("write", "true")),
            element("webspace-id", yield* subscriptionOf(account)),
          ),
        );
      }),
      remove: (_, username) => Effect.asVoid(one("ftp-user", element("del", filter(element("name", username))))),
      setPassword: (_, username, password) =>
        Effect.asVoid(
          one(
            "ftp-user",
            element(
              "set",
              filter(element("name", username)),
              element("values", element("password", Redacted.value(password))),
            ),
          ),
        ),
    },
    php: {
      read: Effect.fn("Plesk.php")(function* (account) {
        const site = yield* siteOf(account);
        const [handlers, sites] = yield* Effect.all(
          [
            read("php-handler", element("get", filter())),
            read("site", element("get", filter(element("id", site)), element("dataset", element("hosting")))),
          ],
          { concurrency: "unbounded" },
        );
        const properties = Array.map(
          Array.flatMap(sites, (result) => within(result, "data", "hosting", "vrt_hst", "property")),
          (property) => textsAt(property),
        );
        const used = Array.findFirst(properties, ({ name }) => name === handlerProperty);
        const versions = versionsIn(handlers);
        return {
          current: Option.getOrNull(
            Option.filter(
              Option.map(used, ({ value = "" }) => value),
              (handler) => Array.some(versions, ({ id }) => id === handler),
            ),
          ),
          versions,
        };
      }),
      choose: Effect.fn("Plesk.choosePhp")(function* (account, version) {
        yield* one(
          "site",
          element(
            "set",
            filter(element("id", yield* siteOf(account))),
            element(
              "values",
              element(
                "hosting",
                element("vrt_hst", element("property", element("name", handlerProperty), element("value", version))),
              ),
            ),
          ),
        );
      }),
    },
  };
};
