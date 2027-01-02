/**
 * Clients of ISPConfig, through its remote API. Each service is a client of its own with its website and its mail domain. Its
 * limits are those of a client template, so options choose the template and nothing more.
 */
import { type Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Number, Option, Record, Redacted, Schema, SchemaGetter, String, Struct } from "effect";

import { Client, connect, Figure, limitOf, megabytes, type Session, Websites } from "./Connection.ts";
import { mailOf } from "./Mail.ts";
import { toolsOf } from "./Tools.ts";
import { zoneOf } from "./Zone.ts";

const Settings = Schema.Struct({ template: Setting.Line });

const Template = Schema.Struct({
  template_id: Figure,
  template_name: Schema.String,
  /** `m` for the one that a client has, `a` for those that add to it. */
  template_type: Schema.String,
  limit_web_domain: Figure,
  limit_web_quota: Figure,
  limit_traffic_quota: Figure,
  limit_mailbox: Figure,
  limit_database: Figure,
});

/** What the monitor of the server has counted. It tells nothing where no quotas are kept. */
const Spaces = Schema.Array(Schema.Struct({ used_raw: Schema.optionalKey(Schema.Unknown) }));

const Transferred = Schema.Struct({ this_month: Figure });

/** The traffic by the domain, in bytes. PHP writes one without any domain as a list. */
const Traffic = Schema.Union([
  Schema.Record(Schema.String, Transferred).pipe(
    Schema.decodeTo(Schema.Array(Schema.toType(Transferred)), {
      decode: SchemaGetter.transform(Record.values),
      encode: SchemaGetter.forbiddenEncoding,
    }),
  ),
  Schema.Array(Transferred),
]);

const Things = Schema.Array(Schema.Unknown);

/** What ISPConfig calls the languages that it speaks. */
const languages: Readonly<Partial<Record<Domain.Language, string>>> = {
  en: "en",
  de: "de",
  fr: "fr",
  ja: "ja",
  "pt-BR": "br",
};
const spoken = Struct.keys(languages);

/** In which order a website gets one of the ways to run PHP, as far as the client may have it. */
const ways = ["php-fpm", "fast-cgi"];

const amount = Schema.decodeUnknownOption(Figure);

/** How much is used of something, if every part of it has been counted. */
const spaceIn = (spaces: typeof Spaces.Type): Option.Option<number> =>
  Option.map(
    Option.all(Array.map(spaces, ({ used_raw }) => (used_raw === "" ? Option.none() : amount(used_raw)))),
    (all) => Number.sumAll(all),
  );

const templatesOf = ({ ask }: Session) =>
  Effect.map(
    ask("client_templates_get_all", {}, Schema.Array(Template)),
    Array.filter(({ template_type }) => template_type === "m"),
  );

const templateNamed = Effect.fn("ISPConfig.templateNamed")(function* (session: Session, wanted: string) {
  const found = Array.findFirst(yield* templatesOf(session), ({ template_name }) => template_name === wanted);
  return Option.isSome(found)
    ? found.value
    : yield* Failure.refused(`ISPConfig has no client template with the name "${wanted}".`);
});

/** Whether a client is that of the service. One of the same name may be someone else's. */
const isOf =
  ({ owner }: Panel.Account) =>
  ({ email }: Client) =>
    email === owner.email;

/** The website of a new client, which has all the space that the client may use. */
const addWebsite = Effect.fn("ISPConfig.addWebsite")(function* (session: Session, client: Client, domain: string) {
  const allowed = String.split(client.web_php_options, ",");
  yield* Panel.once(
    session.order("sites_web_domain_add", {
      client_id: client.client_id,
      params: {
        server_id: client.default_webserver,
        ip_address: "*",
        domain,
        type: "vhost",
        parent_domain_id: 0,
        vhost_type: "name",
        hd_quota: client.limit_web_quota,
        traffic_quota: client.limit_traffic_quota,
        cgi: "n",
        ssi: "n",
        suexec: "y",
        errordocs: 1,
        subdomain: "www",
        php: Option.getOrElse(
          Array.findFirst(ways, (way) => Array.contains(allowed, way)),
          () => "no",
        ),
        server_php_id: 0,
        php_fpm_use_socket: "y",
        pm: "ondemand",
        pm_max_children: 10,
        pm_start_servers: 2,
        pm_min_spare_servers: 1,
        pm_max_spare_servers: 5,
        pm_process_idle_timeout: 10,
        pm_max_requests: 0,
        ssl: "n",
        ssl_letsencrypt: "n",
        allow_override: "All",
        backup_interval: "none",
        backup_copies: 1,
        active: "y",
        http_port: 80,
        https_port: 443,
      },
    }),
    Effect.map(session.websitesOf(client, { domain }), Array.isReadonlyArrayNonEmpty),
  );
});

const Owned = Schema.Array(Schema.Struct({ sys_groupid: Figure }));

const addMailDomain = Effect.fn("ISPConfig.addMailDomain")(function* (
  { ask, groupOf, order }: Session,
  client: Client,
  domain: string,
) {
  yield* Panel.once(
    order("mail_domain_add", {
      client_id: client.client_id,
      params: { server_id: client.default_mailserver, domain, active: "y" },
    }),
    Effect.zipWith(groupOf(client), ask("mail_domain_get_by_domain", { domain }, Owned), (group, all) =>
      Array.some(all, ({ sys_groupid }) => sys_groupid === group),
    ),
  );
});

/** A zone by the template that ISPConfig has for everybody, where the name servers of the panel are known. */
const addZone = Effect.fn("ISPConfig.addZone")(function* (
  { ask, find, groupOf, order }: Session,
  client: Client,
  { ip, nameservers: [first, second] }: Panel.Reached,
  domain: string,
) {
  if (ip === "" || first === undefined || second === undefined) return;
  yield* Panel.once(
    order("dns_templatezone_add", {
      client_id: client.client_id,
      template_id: 1,
      domain,
      ip,
      ns1: first,
      ns2: second,
      email: `hostmaster@${domain}`,
    }),
    Effect.gen(function* () {
      const id = yield* find("dns_zone_get_id", { origin: domain }, Figure);
      if (Option.isNone(id)) return false;
      const { sys_groupid } = yield* ask(
        "dns_zone_get",
        { primary_id: id.value },
        Schema.Struct({ sys_groupid: Figure }),
      );
      return sys_groupid === (yield* groupOf(client));
    }),
  );
});

/** ISPConfig has one group for each client, and calls it on the web server by the number of the client. */
const clientIn = (group: string): Option.Option<number> =>
  Option.flatMap(String.match(/^client(\d+)$/)(group), ([, id = ""]) => amount(id));

const accountsOf = Effect.fn("ISPConfig.accounts")(function* ({ ask, ...session }: Session) {
  const clients = yield* ask("client_get", { client_id: -1 }, Schema.Array(Client));
  const websites = yield* ask("sites_web_domain_get", { primary_id: { type: "vhost" } }, Websites);
  const templates = yield* templatesOf({ ask, ...session });
  // Resellers and their clients are the business of the resellers.
  return Array.map(
    Array.filter(clients, ({ limit_client, parent_client_id }) => limit_client === 0 && parent_client_id === 0),
    (client): Panel.Listed => ({
      id: client.username,
      username: client.username,
      domain: Option.match(
        Array.findFirst(websites, ({ system_group }) => Option.contains(clientIn(system_group), client.client_id)),
        { onNone: () => null, onSome: ({ domain }) => Panel.hostIn(domain) },
      ),
      name: Array.join(Array.filter([client.contact_firstname, client.contact_name], String.isNonEmpty), " "),
      company: client.company_name,
      email: Panel.emailIn(client.email),
      plan: Option.match(
        Array.findFirst(templates, ({ template_id }) => template_id === client.template_master),
        { onNone: () => "", onSome: Struct.get("template_name") },
      ),
      ip: "",
      suspended: client.locked === "y",
      since: null,
      reseller: null,
      data: {},
    }),
  );
});

export const ispconfig = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 8080,
  // A name of a database is this one, a line and 16 letters, and a user of MySQL has 32 at most.
  usernameLength: 15,
  plan: "template",
  languages: spoken,
  options: ["template"],
  driver: Effect.map(Http.Http, (http) => ({
    test: (server) => connect(http, server)((session) => Effect.asVoid(templatesOf(session))),
    accounts: (server) => connect(http, server)(accountsOf),
    packages: (server) =>
      connect(
        http,
        server,
      )((session) =>
        Effect.map(
          templatesOf(session),
          Array.map((template): Panel.Package => ({
            name: template.template_name,
            limits: {
              disk: limitOf(template.limit_web_quota),
              traffic: limitOf(template.limit_traffic_quota),
              websites: limitOf(template.limit_web_domain),
              mailboxes: limitOf(template.limit_mailbox),
              databases: limitOf(template.limit_database),
            },
          })),
        ),
      ),
    open: (server, settings) => {
      const within = connect(http, server);
      const templateOf = (session: Session, { options }: Panel.Account) =>
        templateNamed(session, options["template"] || settings.template);
      const lock = (locked: "n" | "y") => (account: Panel.Account) =>
        within(({ clientOf, order }) =>
          Effect.flatMap(clientOf(account.username), ({ client_id }) =>
            order("client_update", { client_id, reseller_id: 0, params: { locked } }),
          ),
        );
      return {
        create: (account) =>
          within(
            Effect.fnUntraced(function* (session) {
              const { domain, owner, password, username } = account;
              const { template_id } = yield* templateOf(session, account);
              yield* Panel.once(
                session.order("client_add", {
                  reseller_id: 0,
                  params: {
                    company_name: owner.company,
                    contact_name: owner.name,
                    username,
                    password: Redacted.value(password),
                    language: languages[owner.language] ?? "en",
                    usertheme: "default",
                    country: owner.country ?? "",
                    email: owner.email,
                    template_master: template_id,
                  },
                }),
                Effect.map(session.clientNamed(username), Option.exists(isOf(account))),
              );
              if (domain !== null) {
                const client = yield* session.clientOf(username);
                yield* addWebsite(session, client, domain);
                if (client.limit_maildomain !== 0) yield* addMailDomain(session, client, domain);
                if (client.limit_dns_zone !== 0) yield* addZone(session, client, server, domain);
              }
              return { username, data: {} };
            }),
          ),
        earlier: (account) =>
          within(({ clientNamed }) =>
            Effect.map(
              clientNamed(account.username),
              Option.flatMap((client) =>
                isOf(account)(client) ? Option.some({ username: account.username, data: {} }) : Option.none(),
              ),
            ),
          ),
        // ISPConfig keeps no reason. It closes the websites and the mail of a client who is locked.
        suspend: lock("y"),
        unsuspend: lock("n"),
        terminate: ({ username }) =>
          within(({ clientNamed, order }) =>
            Effect.flatMap(
              clientNamed(username),
              Option.match({
                onNone: () => Effect.void,
                onSome: ({ client_id }) => order("client_delete_everything", { client_id }),
              }),
            ),
          ),
        change: (account) =>
          within(
            Effect.fnUntraced(function* (session) {
              const { template_id } = yield* templateOf(session, account);
              const { client_id } = yield* session.clientOf(account.username);
              yield* session.order("client_update", {
                client_id,
                reseller_id: 0,
                params: { template_master: template_id },
              });
              const client = yield* session.clientOf(account.username);
              const [website, ...others] = yield* session.websitesOf(client);
              // Several websites share the space as their owner has divided it.
              if (website === undefined || Array.isReadonlyArrayNonEmpty(others)) return;
              yield* session.order("sites_web_domain_update", {
                client_id: 0,
                primary_id: website.domain_id,
                params: { hd_quota: client.limit_web_quota, traffic_quota: client.limit_traffic_quota },
              });
            }),
          ),
        setPassword: ({ password, username }) =>
          within(({ clientOf, order }) =>
            Effect.flatMap(clientOf(username), ({ client_id }) =>
              order("client_change_password", { client_id, new_password: Redacted.value(password) }),
            ),
          ),
        usage: ({ username }) =>
          within(
            Effect.fnUntraced(function* ({ ask, clientOf, websitesOf }) {
              const client = yield* clientOf(username);
              const { client_id } = client;
              const websites = yield* websitesOf(client);
              const space = spaceIn(yield* ask("quota_get_by_user", { client_id }, Spaces));
              const traffic = yield* ask("trafficquota_get_by_user", { client_id }, Traffic);
              const mailboxes = yield* ask("mail_user_get_all_by_client", { client_id }, Things);
              const databases = yield* ask("sites_database_get_all_by_user", { client_id }, Things);
              return {
                ...(Option.isSome(space) && {
                  disk: { used: megabytes(space.value), limit: limitOf(client.limit_web_quota) },
                }),
                traffic: {
                  used: megabytes(Number.sumAll(Array.map(traffic, ({ this_month }) => this_month))),
                  limit: limitOf(client.limit_traffic_quota),
                },
                websites: { used: websites.length, limit: limitOf(client.limit_web_domain) },
                mailboxes: { used: mailboxes.length, limit: limitOf(client.limit_mailbox) },
                databases: { used: databases.length, limit: limitOf(client.limit_database) },
              };
            }),
          ),
        mail: mailOf(within),
        tools: toolsOf(within),
        zone: zoneOf(within),
      };
    },
  })),
});
