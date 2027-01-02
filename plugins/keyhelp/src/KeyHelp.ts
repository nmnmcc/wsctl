/**
 * Users of KeyHelp, through its REST API with an API key. Each service is a client of its own, with its domain as a main
 * domain. KeyHelp keeps all limits in hosting plans, so options choose the plan and nothing more.
 */
import { Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Redacted, Schema, String } from "effect";

import { at, Client, connect, limitOf, megabytesOf, readingOf, Site, sizeOf } from "./Connection.ts";
import { mailOf } from "./Mail.ts";
import { toolsOf } from "./Tools.ts";

const Settings = Schema.Struct({ plan: Setting.Line });

const Plan = Schema.Struct({
  id: Schema.Int,
  name: Schema.String,
  resources: Schema.Struct({
    disk_space: Schema.Finite,
    traffic: Schema.Finite,
    domains: Schema.Finite,
    email_accounts: Schema.Finite,
    databases: Schema.Finite,
  }),
});
const Plans = Schema.Array(Plan);

const Entrance = Schema.Struct({ url: Schema.URLFromString });

/** The languages of which KeyHelp says by what it knows them. */
const spoken = ["en", "de"] as const;
const isSpoken = Schema.is(Schema.Literals(spoken));

const pathOf = ({ username }: Panel.Held) => at`/clients/name/${username}`;

/** Whether a client is that of the service. One of the same name may be someone else's. */
const isOf =
  ({ owner }: Panel.Account) =>
  ({ email }: typeof Client.Type) =>
    email === owner.email;

const accountsOf = Effect.fn("KeyHelp.accounts")(function* (http: Http.Http["Service"], server: Panel.Reached) {
  const { read } = connect(http, server);
  const [clients, sites] = yield* Effect.all(
    [
      read("/clients", Schema.Array(Client)),
      // The oldest comes first.
      read("/domains?subdomains=false&system-domains=false&sort=id&order=asc", Schema.Array(Site)),
    ],
    { concurrency: "unbounded" },
  );
  return Array.map(clients, ({ contact_data, created_at, email, id, is_suspended, username }): Panel.Listed => ({
    id: username,
    username,
    domain: Option.match(
      Array.findFirst(sites, ({ id_user }) => id_user === id),
      { onNone: () => null, onSome: ({ domain }) => Panel.hostIn(domain) },
    ),
    name: Array.join(Array.filter([contact_data.first_name, contact_data.last_name], String.isNonEmpty), " "),
    company: contact_data.company,
    email: Panel.emailIn(email),
    // KeyHelp takes the plan of a client and does not tell it.
    plan: "",
    ip: "",
    suspended: is_suspended,
    since: Panel.dayIn(String.slice(0, 10)(created_at)),
    reseller: null,
    data: {},
  }));
});

export const keyhelp = Panel.make({
  settings: Settings,
  access: ["key"],
  port: 443,
  // A name of a database is this one, a line and 16 letters, and a user of MySQL has 32 at most.
  usernameLength: 15,
  plan: "plan",
  languages: spoken,
  options: ["plan"],
  driver: Effect.map(Http.Http, (http) => ({
    test: (server) => Effect.asVoid(connect(http, server).read("/hosting-plans", Plans)),
    accounts: (server) => accountsOf(http, server),
    packages: (server) =>
      Effect.map(
        connect(http, server).read("/hosting-plans", Plans),
        Array.map(({ name, resources }): Panel.Package => ({
          name,
          limits: {
            disk: megabytesOf(resources.disk_space),
            traffic: megabytesOf(resources.traffic),
            websites: limitOf(resources.domains),
            mailboxes: limitOf(resources.email_accounts),
            databases: limitOf(resources.databases),
          },
        })),
      ),
    open: (server, settings) => {
      const connection = connect(http, server);
      const { add, change, clientOf, find, read, remove, statsOf } = connection;
      /** The number of the plan, by which alone KeyHelp takes it. */
      const planOf = Effect.fn("KeyHelp.planOf")(function* ({ options }: Panel.Account) {
        const wanted = options["plan"] || settings.plan;
        const plans = yield* read("/hosting-plans", Plans);
        return yield* Option.match(
          Array.findFirst(plans, ({ name }) => name === wanted),
          {
            onNone: () => Failure.refused(`KeyHelp has no hosting plan with the name "${wanted}".`),
            onSome: ({ id }) => Effect.succeed(id),
          },
        );
      });
      return {
        create: Effect.fn("KeyHelp.create")(function* (account) {
          const { domain, owner, password, username } = account;
          const plan = yield* planOf(account);
          yield* Panel.once(
            add("/clients", {
              username,
              email: owner.email,
              password: Redacted.value(password),
              id_hosting_plan: plan,
              // The customer hears of it from here.
              send_login_credentials: false,
              create_system_domain: domain === null,
              contact_data: { last_name: owner.name, company: owner.company },
              ...(isSpoken(owner.language) && { language: owner.language }),
            }),
            Effect.map(clientOf(username), isOf(account)),
          );
          const { id } = yield* clientOf(username);
          if (domain !== null) {
            yield* Panel.once(
              add("/domains", { id_user: id, domain, is_email_domain: true }),
              Effect.map(read(at`/domains/name/${domain}`, Site), ({ id_user }) => id_user === id),
            );
          }
          return { username, data: {} };
        }),
        earlier: (account) =>
          Effect.map(
            find(pathOf(account), Client),
            Option.flatMap((client) =>
              isOf(account)(client) ? Option.some({ username: account.username, data: {} }) : Option.none(),
            ),
          ),
        // KeyHelp keeps no reason.
        suspend: (account) => change(pathOf(account), { is_suspended: true }),
        unsuspend: (account) => change(pathOf(account), { is_suspended: false }),
        terminate: (account) => remove(pathOf(account)),
        change: (account) =>
          Effect.flatMap(planOf(account), (plan) => change(pathOf(account), { id_hosting_plan: plan })),
        setPassword: (account) =>
          change(pathOf(account), { password: Redacted.value(account.password), send_login_credentials: false }),
        usage: ({ username }) =>
          Effect.map(statsOf(username), ({ databases, disk_space, domains, email_accounts, traffic }) => ({
            disk: sizeOf(disk_space),
            traffic: sizeOf(traffic),
            websites: readingOf(domains),
            mailboxes: readingOf(email_accounts),
            databases: readingOf(databases),
          })),
        login: ({ username }) => Effect.map(read(at`/login/name/${username}`, Entrance), ({ url }) => url),
        mail: mailOf(connection),
        tools: toolsOf(connection),
      };
    },
  })),
});
