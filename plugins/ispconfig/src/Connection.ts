/**
 * The remote API of ISPConfig in its form with JSON. A remote user logs in, asks within the session that it gets, and logs
 * out. He has the rights of the administrator for all that he may do, so that no limit of a client holds him, and whoever
 * asks for a customer looks at the limits himself.
 */
import { Failure, Http, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Predicate, Redacted, Schema, String } from "effect";
import { HttpClientRequest } from "effect/http";

/** A number, which the database behind ISPConfig mostly tells as a text. */
export const Figure = Schema.Union([Schema.Finite, Schema.FiniteFromString]);

const Answer = Schema.Struct({
  code: Schema.String,
  message: Schema.optionalKey(Schema.Unknown),
  response: Schema.optionalKey(Schema.Unknown),
});

/** With what ISPConfig says that there is nobody and nothing of the name. */
const absent = ["no_client_found", "no_domain_found"];

/** With what it lets nobody in for some minutes. */
const passing = ["login_failure_limit", "session_failure_limit"];

/** A client, whose limits are those of the template that it has. -1 is no limit. */
export const Client = Schema.Struct({
  client_id: Figure,
  username: Schema.String,
  email: Schema.String,
  company_name: Schema.String,
  contact_name: Schema.String,
  contact_firstname: Schema.String,
  locked: Schema.String,
  parent_client_id: Figure,
  template_master: Figure,
  default_mailserver: Figure,
  default_webserver: Figure,
  default_dbserver: Figure,
  web_php_options: Schema.String,
  limit_client: Figure,
  limit_web_domain: Figure,
  limit_web_quota: Figure,
  limit_traffic_quota: Figure,
  limit_maildomain: Figure,
  limit_mailbox: Figure,
  limit_mailquota: Figure,
  limit_mailforward: Figure,
  limit_mailcatchall: Figure,
  limit_dns_zone: Figure,
  limit_database: Figure,
  limit_database_user: Figure,
  limit_database_quota: Figure,
  limit_ftp_user: Figure,
  limit_cron: Figure,
  limit_cron_type: Schema.String,
  limit_cron_frequency: Figure,
});
export type Client = typeof Client.Type;

const Website = Schema.Struct({
  domain_id: Figure,
  sys_groupid: Figure,
  server_id: Figure,
  domain: Schema.String,
  document_root: Schema.String,
  system_user: Schema.String,
  system_group: Schema.String,
  php: Schema.String,
  server_php_id: Figure,
});

export const Websites = Schema.Array(Website);

const Login = Schema.Struct({ client_id: Figure });

type Parameters = Readonly<Record<string, unknown>>;

/** What can be asked within a session. */
const sessionOf = (
  send: (command: string, parameters: Parameters) => Effect.Effect<Option.Option<unknown>, Failure.ModuleError>,
  session_id: string,
) => {
  const call = (command: string, parameters: Parameters) => send(command, { session_id, ...parameters });

  /** What is there, if there is anything of the name. */
  const find = <A>(command: string, parameters: Parameters, data: Schema.Codec<A, unknown>) =>
    Effect.flatMap(
      call(command, parameters),
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (response) =>
          Schema.decodeUnknownEffect(data)(response).pipe(
            Effect.asSome,
            Effect.catchTag("SchemaError", () => Failure.undocumented),
          ),
      }),
    );

  const ask = <A>(command: string, parameters: Parameters, data: Schema.Codec<A, unknown>) =>
    Effect.flatMap(
      find(command, parameters, data),
      Option.match({
        onNone: () => Failure.refused("ISPConfig does not know what was asked for."),
        onSome: Effect.succeed,
      }),
    );

  const order = (command: string, parameters: Parameters) => Effect.asVoid(call(command, parameters));

  /** The client with a username, if it is one. The administrator has a username as well. */
  const clientNamed = Effect.fn("ISPConfig.clientNamed")(function* (username: string) {
    const login = Option.filter(
      yield* find("client_get_by_username", { username }, Login),
      ({ client_id }) => client_id > 0,
    );
    return Option.isNone(login)
      ? Option.none<Client>()
      : Option.some(yield* ask("client_get", { client_id: login.value.client_id }, Client));
  });

  const clientOf = (username: string) =>
    Effect.flatMap(
      clientNamed(username),
      Option.match({ onNone: () => Failure.refused("The client does not exist any more."), onSome: Effect.succeed }),
    );

  /** By what ISPConfig notes whose something is. */
  const groupOf = ({ client_id }: Client) => ask("client_get_groupid", { client_id }, Figure);

  /** The websites of a client. */
  const websitesOf = Effect.fn("ISPConfig.websitesOf")(function* (client: Client, filter: Parameters = {}) {
    const group = yield* groupOf(client);
    const all = yield* ask("sites_web_domain_get", { primary_id: { type: "vhost", ...filter } }, Websites);
    return Array.filter(all, ({ sys_groupid }) => sys_groupid === group);
  });

  /** The client of a service with its website. One of the same name that is somebody else's is none of it. */
  const placeOf = Effect.fn("ISPConfig.placeOf")(function* ({ domain, username }: Panel.Mailed) {
    const client = yield* clientOf(username);
    const website = Array.head(yield* websitesOf(client, { domain }));
    return Option.isSome(website)
      ? { client, website: website.value }
      : yield* Failure.refused("The client has no website with the domain of the service.");
  });

  return { ask, clientNamed, clientOf, find, groupOf, order, placeOf, websitesOf };
};
export type Session = ReturnType<typeof sessionOf>;

export type Within = <A>(
  use: (session: Session) => Effect.Effect<A, Failure.ModuleError>,
) => Effect.Effect<A, Failure.ModuleError>;

/** Opens a session for as long as something is done in it. */
export const connect = (http: Http.Http["Service"], server: Panel.Reached): Within => {
  const { base, client } = Panel.endpoint(http, server);

  /** What ISPConfig answers, if it knows whom or what it is asked about. */
  const send = Effect.fn("ISPConfig.send")(function* (command: string, parameters: Parameters) {
    const answer: Http.Answer = yield* Http.exchange(
      client,
      HttpClientRequest.post(`${base}/remote/json.php?${command}`).pipe(
        HttpClientRequest.bodyJsonUnsafe(parameters),
        HttpClientRequest.acceptJson,
      ),
    );
    if (!Http.isSuccess(answer)) {
      const detail = `ISPConfig answered with status ${answer.status}.`;
      return yield* answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
    }
    const { code, message, response } = yield* Http.json(Answer)(answer);
    if (code === "ok") return Option.some(response);
    if (Array.contains(absent, code)) return Option.none<unknown>();
    const detail =
      Predicate.isString(message) && String.isNonEmpty(message) ? message : `ISPConfig answered with ${code}.`;
    return yield* Array.contains(passing, code) ? Failure.unreachable(detail) : Failure.refused(detail);
  });

  const login = send("login", { username: server.username, password: Redacted.value(server.secret) }).pipe(
    Effect.map(Option.filter(Predicate.isString)),
    Effect.flatMap(Option.match({ onNone: () => Failure.undocumented, onSome: Effect.succeed })),
  );

  return (use) =>
    Effect.acquireUseRelease(
      login,
      (id) => use(sessionOf(send, id)),
      (id) => Effect.ignore(send("logout", { session_id: id })),
    );
};

/** -1 is no limit. */
export const limitOf = (most: number): number | null => (most === -1 ? null : most);

export const megabytes = (bytes: number): number => bytes / 1024 ** 2;

/** Fails where a limit of the client has no room for one more. */
export const requireRoom = (most: number, now: number) =>
  most === -1 || now < most ? Effect.void : Failure.refused("The client template does not allow more of these.");
