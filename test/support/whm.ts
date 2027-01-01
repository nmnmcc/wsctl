/**
 * Two servers of cPanel as wsctl meets them: the API of WHM, with a certificate that they signed themselves. They keep
 * their accounts and mailboxes as long as they run. The other one has none at first, and can get those of the first.
 */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- WHM speaks TLS, which Effect does not serve.
import { createServer } from "node:https";

import { NodeHttpServer } from "@effect/platform-node";
import { Array, Context, DateTime, Effect, HashMap, Layer, Option, Ref, String, Struct } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse, UrlParams } from "effect/http";

import { refused } from "#server/modules/ModuleError";

import { selfSigned } from "./tls.ts";

/** Where an address of a website leads on to, as cPanel lists it. */
interface Redirect {
  readonly domain: string;
  readonly sourceurl: string;
  readonly targeturl: string;
  readonly type: string;
  readonly wildcard: number;
}

interface Kept {
  readonly domain: string;
  readonly email: string;
  readonly suspended: boolean;
  readonly mailboxes: ReadonlyArray<string>;
  readonly forwards: ReadonlyArray<{ readonly dest: string; readonly forward: string }>;
  readonly redirects: ReadonlyArray<Redirect>;
  /** What becomes of mail to other addresses, in cPanel's own words. */
  readonly unmatched: string;
  /** The day that the account went back to last, and when that was, in seconds since 1970. */
  readonly restored: { readonly day: string; readonly finished: number } | null;
}

/** What cPanel makes with an account. */
const fresh = { mailboxes: [], forwards: [], redirects: [], unmatched: '":fail: No Such User Here"', restored: null };

/** The accounts that somebody has made there by hand. */
const byHand: HashMap.HashMap<string, Kept> = HashMap.make([
  "toechter",
  {
    ...fresh,
    domain: "toechter.example",
    email: "lena@example.com",
    suspended: false,
    mailboxes: ["info@toechter.example"],
  },
]);

const listed = (user: string, { domain, email, suspended }: Kept) => ({
  user,
  domain,
  email,
  plan: "starter",
  ip: "203.0.113.10",
  suspended: suspended ? 1 : 0,
  unix_startdate: 1_700_000_000,
  owner: "root",
});

/** The packages that the operator has set up there, as WHM writes them. */
const packages = [
  { name: "starter", QUOTA: "10240", BWLIMIT: "102400", MAXADDON: "0", MAXPOP: "10", MAXSQL: "5" },
  { name: "business", QUOTA: "51200", BWLIMIT: "unlimited", MAXADDON: "4", MAXPOP: "50", MAXSQL: "20" },
  { name: "agency", QUOTA: "unlimited", BWLIMIT: "unlimited", MAXADDON: "unlimited", MAXPOP: "unlimited", MAXSQL: 0 },
  { name: "shop", QUOTA: "51200", BWLIMIT: "unlimited", MAXADDON: "0", MAXPOP: "50", MAXSQL: "20" },
  { name: "trial", QUOTA: "1024", BWLIMIT: "10240", MAXADDON: "0", MAXPOP: "1", MAXSQL: "1" },
  { name: "vps-s", QUOTA: "20480", BWLIMIT: "unlimited", MAXADDON: "0", MAXPOP: "0", MAXSQL: "0" },
];

/** One that is deleted there right after wsctl has asked which there are. */
const deleted = { name: "summer", QUOTA: "2048", BWLIMIT: "20480", MAXADDON: "0", MAXPOP: "2", MAXSQL: "1" };

/** What a function of cPanel's own API answers through WHM. */
const uapi = (data: unknown) => ({ uapi: { status: 1, errors: null, data } });

/** What cron answers through the older one, which WHM hands on as it is. The last line tells the number of the next. */
const lines = {
  cpanelresult: {
    event: { result: 1 },
    data: [
      {
        count: 1,
        linekey: "nightly",
        command: "/usr/bin/php /home/toechter/public_html/cron.php",
        minute: "0",
        hour: "3",
        day: "*",
        month: "*",
        weekday: "*",
      },
      { count: 2 },
    ],
  },
};

type Accounts = Ref.Ref<HashMap.HashMap<string, Kept>>;

/** An account that one server gets from the other. */
interface Transfer {
  readonly user: string;
  readonly isDone: boolean;
}

/** What each function of WHM does, and the data that it answers with. All others only say that they did it. */
const answering = (
  accounts: Accounts,
  theirs: Accounts,
  transfers: Ref.Ref<HashMap.HashMap<string, Transfer>>,
  url: string,
) => {
  const change = (user: string, how: (kept: Kept) => Kept) => Ref.update(accounts, HashMap.modify(user, how));
  const note = (session: string, transfer: Transfer) => Ref.update(transfers, HashMap.set(session, transfer));
  /** What cPanel's own API does with the mail and the website of an account. */
  const within = Effect.fnUntraced(function* (owner: string, name: string, said: (key: string) => string) {
    const kept = Option.getOrElse(HashMap.get(yield* Ref.get(accounts), owner), () => fresh);
    const address = `${said("email")}@${said("domain")}`;
    switch (name) {
      case "list_pops_with_disk":
        return uapi(
          Array.map(kept.mailboxes, (email) => ({
            email,
            _diskused: 40 * 2 ** 20,
            _diskquota: 2 ** 30,
            suspended_login: 0,
            suspended_incoming: 0,
          })),
        );
      case "list_forwarders":
        return uapi(kept.forwards);
      case "list_default_address":
        return uapi("domain" in kept ? [{ domain: kept.domain, defaultaddress: kept.unmatched }] : []);
      case "add_pop":
        yield* change(owner, (now) => ({ ...now, mailboxes: [...now.mailboxes, address] }));
        return uapi(null);
      case "delete_pop":
        yield* change(owner, (now) => ({ ...now, mailboxes: Array.filter(now.mailboxes, (one) => one !== address) }));
        return uapi(null);
      case "add_forwarder":
        yield* change(owner, (now) => ({
          ...now,
          forwards: [...now.forwards, { dest: address, forward: said("fwdemail") }],
        }));
        return uapi(null);
      case "delete_forwarder":
        yield* change(owner, (now) => ({
          ...now,
          forwards: Array.filter(
            now.forwards,
            ({ dest, forward }) => dest !== said("address") || forward !== said("forwarder"),
          ),
        }));
        return uapi(null);
      case "set_default_address": {
        const unmatched = { fail: `":fail: ${said("failmsgs")}"`, blackhole: ":blackhole:" };
        const way = said("fwdopt");
        yield* change(owner, (now) => ({
          ...now,
          unmatched: way === "fail" || way === "blackhole" ? unmatched[way] : said("fwdemail"),
        }));
        return uapi(null);
      }
      case "get_usages":
        return uapi([
          { id: "bandwidth", usage: 3 * 2 ** 30, maximum: 100 * 2 ** 30, formatter: "format_bytes" },
          { id: "addon_domains", usage: 0, maximum: 0, formatter: null },
          { id: "email_accounts", usage: Array.length(kept.mailboxes), maximum: 10, formatter: null },
          { id: "mysql_databases", usage: 2, maximum: 5, formatter: null },
        ]);
      case "fetchdiskusagewithextras":
        return uapi([
          {
            homedir: { contained_usage: 1840 * 2 ** 20 },
            mailaccounts: Array.length(kept.mailboxes) * 40 * 2 ** 20,
            mailarchives: null,
            mysql: 208 * 2 ** 20,
            pgsql: null,
          },
        ]);
      case "fetchdiskusage":
        return uapi([
          {
            contents: [
              { name: "shop", contained_usage: 1240 * 2 ** 20 },
              { name: "images", contained_usage: 320 * 2 ** 20 },
            ],
          },
        ]);
      case "list_databases":
        return uapi([
          { database: `${owner}_shop`, disk_usage: 190 * 2 ** 20, users: [`${owner}_shop`] },
          { database: `${owner}_blog`, disk_usage: 18 * 2 ** 20, users: [] },
        ]);
      case "get_restrictions":
        return uapi({ prefix: `${owner}_` });
      case "locate_server":
        return uapi({ is_remote: 0, remote_host: null });
      case "list_ftp_with_disk":
        return uapi(
          "domain" in kept ? [{ accttype: "sub", login: `photos@${kept.domain}`, reldir: "public_html/images" }] : [],
        );
      case "php_get_installed_versions":
        return uapi({ versions: ["ea-php83", "ea-php84"] });
      case "php_get_vhost_versions":
        return uapi("domain" in kept ? [{ vhost: kept.domain, version: "ea-php84" }] : []);
      case "list_redirects":
        return uapi(kept.redirects);
      case "add_redirect":
        yield* change(owner, (now) => ({
          ...now,
          redirects: [
            ...now.redirects,
            {
              domain: said("domain"),
              sourceurl: said("src"),
              targeturl: said("redirect"),
              type: said("type") === "permanent" ? "permanent" : "temporary",
              wildcard: said("redirect_wildcard") === "1" ? 1 : 0,
            },
          ],
        }));
        return uapi(null);
      case "delete_redirect":
        yield* change(owner, (now) => ({
          ...now,
          redirects: Array.filter(now.redirects, ({ sourceurl }) => sourceurl !== said("src")),
        }));
        return uapi(null);
      default:
        return uapi(null);
    }
  });
  return Effect.fnUntraced(function* (name: string, said: (key: string) => string) {
    const user = said("user") || said("username");
    const known = HashMap.get(yield* Ref.get(accounts), user);
    const session = said("transfer_session_id");
    const transfer = HashMap.get(yield* Ref.get(transfers), session);
    const now = yield* DateTime.now;
    switch (name) {
      case "version":
        return { version: "11.130.0" };
      case "create_user_session":
        return { url: `${url}/cpsess/${said("service")}/${user}` };
      case "listaccts": {
        const all = Array.map(HashMap.toEntries(yield* Ref.get(accounts)), ([each, kept]) => listed(each, kept));
        const search = said("search");
        return { acct: Array.filter(all, (each) => search === "" || each.user === search) };
      }
      case "get_nameserver_config":
        return { nameservers: ["ns1.example.net", "ns2.example.net"] };
      case "listpkgs":
        return { pkg: [...packages, deleted] };
      case "createacct": {
        if (Option.isSome(known)) return yield* refused(`This system already has an account named “${user}”.`);
        if (!Array.some(packages, (each) => each.name === said("plan"))) {
          return yield* refused(`The package “${said("plan")}” does not exist.`);
        }
        const kept: Kept = { ...fresh, domain: said("domain"), email: said("contactemail"), suspended: false };
        return yield* Effect.as(Ref.update(accounts, HashMap.set(user, kept)), {});
      }
      case "removeacct":
        return yield* Effect.as(Ref.update(accounts, HashMap.remove(user)), {});
      case "suspendacct":
        return yield* Effect.as(
          change(user, (kept) => ({ ...kept, suspended: true })),
          {},
        );
      case "unsuspendacct":
        return yield* Effect.as(
          change(user, (kept) => ({ ...kept, suspended: false })),
          {},
        );
      case "accountsummary":
        return { acct: Option.isSome(known) ? [{ diskused: "412M", disklimit: "10240M" }] : [] };
      // It makes a backup of each account every night, and keeps five of them.
      case "backup_set_list": {
        const days = Array.makeBy(5, (index) => DateTime.formatIsoDateUtc(DateTime.subtract(now, { days: 5 - index })));
        return {
          backup_set: Array.map(Array.fromIterable(HashMap.keys(yield* Ref.get(accounts))), (each) => ({
            user: each,
            backup_date: days,
          })),
        };
      }
      // Going back to one takes it no time.
      case "restore_queue_add_task": {
        const restored = { day: said("restore_point"), finished: Math.ceil(DateTime.toEpochMillis(now) / 1000) };
        return yield* Effect.as(
          change(user, (kept) => ({ ...kept, restored })),
          {},
        );
      }
      case "restore_queue_state":
        return { active: [], completed: [], is_active: 0, pending: [] };
      case "restore_queue_list_completed":
        return {
          restore_job: Array.flatMap(HashMap.toEntries(yield* Ref.get(accounts)), ([each, { restored }]) =>
            restored === null
              ? []
              : [
                  {
                    restore_job: { user: each, restore_point: `${restored.day}T00:00:00.000Z` },
                    status_info: { finished: `${restored.finished}`, result: 1 },
                  },
                ],
          ),
        };
      case "list_integration_links":
        return { links: [] };
      case "getdiskusage":
        return { partition: [{ mount: "/", available: 40 * 2 ** 20 }] };
      case "listsshkeys":
        return { keys: [{ file: "wsctl", private: 1 }] };
      case "verify_new_username_for_restore":
        return Option.isSome(known) ? yield* refused(`There is an account named “${user}” already.`) : {};
      case "create_remote_root_transfer_session": {
        const id = `transfer ${HashMap.size(yield* Ref.get(transfers)) + 1}`;
        yield* note(id, { user: "", isDone: false });
        return { transfer_session_id: id };
      }
      case "enqueue_transfer_item":
        return yield* Effect.as(note(session, { user, isDone: false }), {});
      // Getting one takes it no time either.
      case "start_transfer_session": {
        const { user: moved } = yield* Effect.orDie(Effect.fromOption(transfer));
        const kept = yield* Effect.orDie(Effect.fromOption(HashMap.get(yield* Ref.get(theirs), moved)));
        const left: Kept = { ...kept, suspended: true };
        yield* Ref.update(accounts, HashMap.set(moved, kept));
        yield* Ref.update(theirs, HashMap.set(moved, left));
        return yield* Effect.as(note(session, { user: moved, isDone: true }), {});
      }
      case "get_transfer_session_state":
        return { state_name: Option.exists(transfer, ({ isDone }) => isDone) ? "COMPLETED" : "PENDING" };
      case "fetch_transfer_session_log": {
        const item = Option.match(transfer, { onNone: () => "", onSome: Struct.get("user") });
        return { log: `{"contents":{"action":"success-item","queue":"RESTORE","item":"${item}","msg":{}}}\n` };
      }
      case "uapi_cpanel":
        return yield* within(said("cpanel.user"), said("cpanel.function"), said);
      default:
        return {};
    }
  });
};

const hostname = "127.0.0.1";

/** Has one of them listen, at a port of its own. */
const listening = Effect.fnUntraced(function* (
  accounts: Accounts,
  theirs: Accounts,
  transfers: Ref.Ref<HashMap.HashMap<string, Transfer>>,
) {
  const server = yield* NodeHttpServer.make(() => createServer(selfSigned("localhost")), { port: 0, host: hostname });
  const { address } = server;
  if (!("port" in address)) return yield* Effect.die("It listens on no port.");
  const answer = answering(accounts, theirs, transfers, `https://${hostname}:${address.port}`);
  yield* HttpServer.serveEffect(
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      // Whoever is signed in sees a page.
      if (request.method === "GET") return HttpServerResponse.html("<!doctype html><title>cPanel</title>cPanel");
      if (String.endsWith("/json-api/cpanel")(request.url)) return HttpServerResponse.jsonUnsafe(lines);
      const parameters = yield* request.urlParamsBody;
      const [path] = String.split("?")(request.url);
      const answered = yield* answer(String.replace("/json-api/", "")(path), (key) =>
        Option.getOrElse(UrlParams.getFirst(parameters, key), () => ""),
      ).pipe(
        Effect.match({
          onSuccess: (data) => ({ metadata: { result: 1, reason: "OK" }, data }),
          onFailure: ({ detail }) => ({ metadata: { result: 0, reason: detail } }),
        }),
      );
      return HttpServerResponse.jsonUnsafe(answered);
    }),
  ).pipe(Effect.provideService(HttpServer.HttpServer, server));
  return address.port;
});

/** Where the first one answers, and at which port of the same machine the other one does. */
export class Whm extends Context.Service<
  Whm,
  { readonly hostname: string; readonly port: number; readonly otherPort: number }
>()("wsctl/test/Whm") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const accounts = yield* Ref.make(byHand);
      const others = yield* Ref.make(HashMap.empty<string, Kept>());
      const transfers = yield* Ref.make(HashMap.empty<string, Transfer>());
      const port = yield* listening(accounts, others, transfers);
      return { hostname, port, otherPort: yield* listening(others, accounts, transfers) };
    }),
  ).pipe(Layer.provide(NodeHttpServer.layerHttpServices));
}
