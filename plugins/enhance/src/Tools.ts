/** What a website is made of, as Enhance keeps it: WordPress, accounts for FTP, and its PHP. */
import { Failure, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Number, Option, Redacted, Schema, String, Struct } from "effect";
import { HttpClientRequest } from "effect/http";

/** The website of a service, and where the API has it. */
interface Place {
  readonly path: string;
  readonly subscription: string;
  readonly website: {
    readonly domain: { readonly domain: string; readonly documentRoot?: string | undefined };
    readonly phpVersion?: string | undefined;
  };
}

interface Connection {
  readonly ask: <A>(
    request: HttpClientRequest.HttpClientRequest,
    data: Schema.Codec<A, unknown>,
  ) => Effect.Effect<A, Failure.ModuleError>;
  readonly order: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<void, Failure.ModuleError>;
}

const Apps = Schema.Struct({
  items: Schema.Array(Schema.Struct({ id: Schema.optional(Schema.String), app: Schema.String })),
});
const Info = Schema.Struct({ version: Schema.String, site_url: Schema.URLFromString });
const Version = Schema.Struct({ version: Schema.String });
const User = Schema.Struct({ id: Schema.Int });
const Users = Schema.Struct({ items: Schema.Array(User) });

const FtpUsers = Schema.Struct({
  items: Schema.Array(Schema.Struct({ account: Schema.String, homeDir: Schema.String })),
});

const Allowed = Schema.Struct({ allowedPhpVersions: Schema.Array(Schema.String) });

const { bodyJsonUnsafe, delete: del, get, patch, post } = HttpClientRequest;

const appAt = ({ path }: Place, id: string) => `${path}/apps/${encodeURIComponent(id)}/wordpress`;
const ftpAt = ({ path }: Place, username: string) => `${path}/ftp/users/${encodeURIComponent(username)}`;

/** What people call a version such as `php83`. */
const phpName = (version: string): string =>
  Option.match(String.match(/^php(\d)(\d+)$/)(version), {
    onNone: () => version,
    onSome: ([, major = "", minor = ""]) => `PHP ${major}.${minor}`,
  });

export const toolsOf = (
  { ask, order }: Connection,
  placeOf: (account: Panel.Held) => Effect.Effect<Place, Failure.ModuleError>,
): Panel.PanelTools => {
  return {
    wordpress: {
      all: Effect.fn("Enhance.wordPress")(function* (account) {
        const place = yield* placeOf(account);
        const { items } = yield* ask(get(`${place.path}/apps`), Apps);
        const ids = Array.flatMap(items, ({ app, id }) => (app === "wordpress" && id !== undefined ? [id] : []));
        if (Array.isReadonlyArrayEmpty(ids)) return [];
        // Without the newest version, those that are there are told all the same.
        const newest = yield* Effect.option(ask(get("/utils/wordpress/latest"), Version));
        return yield* Effect.forEach(
          ids,
          (id) =>
            Effect.map(ask(get(`${appAt(place, id)}/info`), Info), ({ site_url: url, version }) => ({
              id,
              url,
              title: null,
              version,
              newest: Option.getOrNull(Option.map(newest, Struct.get("version"))),
            })),
          { concurrency: 4 },
        );
      }),
      install: Effect.fn("Enhance.installWordPress")(function* (account, { email, folder, password, username }) {
        const { path } = yield* placeOf(account);
        yield* order(
          post(`${path}/apps`).pipe(
            bodyJsonUnsafe({
              app: "wordpress",
              ...(folder !== "" && { path: folder }),
              adminUsername: username,
              adminPassword: Redacted.value(password),
              adminEmail: email,
            }),
          ),
        );
      }),
      // Whoever was chosen for it in Enhance, or else the first user, who is the one it was installed for.
      signIn: Effect.fn("Enhance.enterWordPress")(function* (account, id) {
        const users = `${appAt(yield* placeOf(account), id)}/users`;
        const chosen = yield* ask(get(`${users}/default`), User).pipe(
          Effect.catchIf(Failure.isRefusal, () =>
            Effect.flatMap(ask(get(users), Users), ({ items }) =>
              Option.match(Array.head(Array.sortWith(items, (user) => user.id, Number.Order)), {
                onNone: () => Failure.refused("Nobody looks after this WordPress."),
                onSome: Effect.succeed,
              }),
            ),
          ),
        );
        return yield* ask(get(`${users}/${chosen.id}/sso`), Schema.URLFromString);
      }),
      update: Effect.fn("Enhance.updateWordPress")(function* (account, id) {
        // Without a version it brings the newest one.
        yield* order(patch(`${appAt(yield* placeOf(account), id)}/version`).pipe(bodyJsonUnsafe({})));
      }),
    },
    ftp: {
      all: Effect.fn("Enhance.ftp")(function* (account) {
        const { path, website } = yield* placeOf(account);
        const { items } = yield* ask(get(`${path}/ftp/users`), FtpUsers);
        return {
          accounts: Array.map(items, ({ account: username, homeDir }) => ({ username, folder: `/${homeDir}` })),
          naming: { before: "", after: `@${website.domain.domain}` },
        };
      }),
      add: Effect.fn("Enhance.addFtp")(function* (account, { folder, name, password }) {
        const { path, website } = yield* placeOf(account);
        const root = website.domain.documentRoot ?? "public_html";
        yield* order(
          post(`${path}/ftp/users`, { urlParams: { createHome: "true" } }).pipe(
            bodyJsonUnsafe({
              account: name,
              password: Redacted.value(password),
              homeDir: folder === "" ? root : `${root}/${folder}`,
            }),
          ),
        );
      }),
      remove: (account, username) => Effect.flatMap(placeOf(account), (place) => order(del(ftpAt(place, username)))),
      setPassword: (account, username, password) =>
        Effect.flatMap(placeOf(account), (place) =>
          order(patch(ftpAt(place, username)).pipe(bodyJsonUnsafe({ password: Redacted.value(password) }))),
        ),
    },
    php: {
      read: Effect.fn("Enhance.php")(function* (account) {
        const { subscription, website } = yield* placeOf(account);
        const { allowedPhpVersions: allowed } = yield* ask(get(subscription), Allowed);
        const { phpVersion: current = "" } = website;
        return {
          current: Array.contains(allowed, current) ? current : null,
          versions: Array.map(allowed, (version) => ({ id: version, name: phpName(version) })),
        };
      }),
      choose: (account, version) =>
        Effect.flatMap(placeOf(account), ({ path }) =>
          order(patch(path).pipe(bodyJsonUnsafe({ phpVersion: version }))),
        ),
    },
  };
};
