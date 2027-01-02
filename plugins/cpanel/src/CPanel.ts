/**
 * cPanel accounts, through version 1 of the API of WHM. Parameters are sent in
 * the body, so that no password is part of an address. An answer tells in
 * `metadata` whether WHM did what it was asked to, and if not, why.
 */
import { Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  DateTime,
  Effect,
  Function,
  Number,
  Option,
  pipe,
  Predicate,
  Record,
  Redacted,
  Result,
  Schema,
  SchemaGetter,
  SchemaTransformation,
  String,
  Struct,
  SchemaIssue,
} from "effect";
import { HttpClientRequest, type UrlParams } from "effect/http";

import { certificatesOf } from "./Certificates.ts";
import { telling } from "./Reading.ts";
import { toolsOf } from "./Tools.ts";
import { zoneOf } from "./Zone.ts";

const Whole = Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000_000 }));

/**
 * The locales that cPanel brings along of the languages here. It has one for Portuguese too, but does not say what that is
 * called. A server can have more, which only the server knows.
 */
const locales: Readonly<Partial<Record<Domain.Language, string>>> = { en: "en", de: "de", ja: "ja" };
const spoken = Struct.keys(locales);

/** WHM limits the disk and the traffic of a reseller only together. */
const resourcesTogether = Schema.makeFilter(
  ({
    reseller,
    resellerDiskGigabytes: disk,
    resellerTrafficGigabytes: traffic,
  }: {
    readonly reseller: boolean;
    readonly resellerDiskGigabytes: number | null;
    readonly resellerTrafficGigabytes: number | null;
  }) =>
    !reseller ||
    (disk === null) === (traffic === null) || {
      path: [disk === null ? "resellerDiskGigabytes" : "resellerTrafficGigabytes"],
      issue: new SchemaIssue.MissingKey(undefined),
    },
  { expected: "limits of both disk and traffic", problem: { _tag: "Missing" } },
);

const ofResellers = { setting: "reseller", is: true, isDemanded: false };

const Settings = Setting.Struct({
  package: Setting.Line,
  dedicatedIp: Setting.Flag,
  reseller: Setting.Flag,
  /** What a reseller may have in all, its own accounts with those of its customers. Without a number, no limit. */
  resellerAccounts: Setting.when(ofResellers, Setting.optional(Whole)),
  resellerDiskGigabytes: Setting.when(ofResellers, Setting.optional(Whole)),
  resellerTrafficGigabytes: Setting.when(ofResellers, Setting.optional(Whole)),
  /** Whether a reseller may give its customers more disk and traffic than it has. */
  oversell: Setting.when(ofResellers, Setting.Flag),
  /** Whether the zone of the domain stays in its DNS when the account is deleted. */
  keepDns: Setting.Flag,
}).check(resourcesTogether);

const Outcome = Schema.Struct({ metadata: Schema.Struct({ result: Schema.Int, reason: Schema.String }) });

const Version = Schema.Struct({ data: Schema.Struct({ version: Schema.NonEmptyString }) });

const Accounts = Schema.Struct({
  data: Schema.Struct({
    acct: Schema.Array(
      Schema.Struct({
        user: Schema.String,
        domain: Schema.String,
        email: Schema.String,
        ip: Schema.String,
        suspended: Schema.Literals([0, 1]),
      }),
    ),
  }),
});

/** All accounts, with what wsctl compares of them. */
const Listing = Schema.Struct({
  data: Schema.Struct({
    acct: Schema.Array(
      Schema.Struct({
        user: Schema.String,
        domain: Schema.String,
        email: Schema.String,
        plan: Schema.String,
        ip: Schema.String,
        suspended: Schema.Literals([0, 1]),
        /** In seconds since 1970. */
        unix_startdate: Schema.Int,
        /** Who has it: root, a reseller, or the account itself. */
        owner: Schema.String,
        /** Such as 6144M. */
        diskused: Schema.optionalKey(Schema.String),
      }),
    ),
  }),
});

/** A limit of a package. WHM writes it as a number or as a text, and sometimes leaves out one that is none. */
const Most = Schema.Union([
  Schema.Literal("unlimited"),
  Schema.Null,
  Schema.Int,
  Schema.FiniteFromString.check(Schema.isInt()),
]);
type Most = typeof Most.Type;

const Nameservers = Schema.Struct({ data: Schema.Struct({ nameservers: Schema.Array(Schema.String) }) });

const Packages = Schema.Struct({
  data: Schema.Struct({
    pkg: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        QUOTA: Schema.optional(Most),
        BWLIMIT: Schema.optional(Most),
        MAXADDON: Schema.optional(Most),
        MAXPOP: Schema.optional(Most),
        MAXSQL: Schema.optional(Most),
      }),
    ),
  }),
});

const countOf = (most: Most | undefined) => (most === "unlimited" ? null : most);

/** Nothing is as much as one wants where WHM counts megabytes. */
const sizeOf = (most: Most | undefined) => (most === 0 ? null : countOf(most));

const megabytes = { "": 1, K: 1 / 1024, M: 1, G: 1024, T: 1024 * 1024 };

/** Whole megabytes, written as `150M`, `1.5G` or `150`. */
const Size = Schema.TemplateLiteralParser([
  Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  Schema.Literals(["", "K", "M", "G", "T"]),
]).pipe(
  Schema.decodeTo(
    Schema.Int,
    SchemaTransformation.transform({
      decode: ([number, unit]) => Math.round(number * megabytes[unit]),
      encode: (size) => [size, "M"] as const,
    }),
  ),
);

/** One size that cannot be read keeps nobody from the list. */
const sizeIn = Schema.decodeUnknownOption(Size);

const Summary = Schema.Struct({
  data: Schema.Struct({
    acct: Schema.Tuple([
      Schema.Struct({ diskused: Size, disklimit: Schema.Union([Schema.Literal("unlimited"), Size]) }),
    ]),
  }),
});

const megabytesOf = (gigabytes: number | null) => (gigabytes === null ? undefined : gigabytes * 1024);

/** The applications of cPanel that a session can lead to directly. */
const applications: Readonly<Record<Exclude<Panel.Shortcut, "webmail">, string>> = {
  mail: "Email_Accounts",
  files: "FileManager_Home",
  databases: "Database_MySQL",
  backups: "Backups_Home",
  domains: "Domains_AddonDomains",
};

/** Whether a function of cPanel's own API did what it was asked to through WHM, and if not, why. */
const Uapi = Schema.Struct({
  data: Schema.Struct({
    uapi: Schema.Struct({ status: Schema.Literals([0, 1]), errors: Schema.NullOr(Schema.Array(Schema.String)) }),
  }),
});

/** What a function of its older interface came to. Its error stands beside, or in what it did. */
const Older = Schema.Struct({
  cpanelresult: Schema.Union([
    Schema.Struct({ error: Schema.String }),
    Schema.Struct({
      data: Schema.Array(
        Schema.Struct({ status: Schema.optionalKey(Schema.Finite), statusmsg: Schema.optionalKey(Schema.String) }),
      ),
    }),
  ]),
});

/**
 * The mailboxes of an account, in bytes. A quota of nothing is none. The main
 * account of cPanel is among them, by its name and without an address.
 */
const Pops = telling(
  Schema.Array(
    Schema.Struct({
      email: Schema.String,
      used: Schema.Finite,
      quota: Schema.Finite,
      suspended_login: Schema.Literals([0, 1]),
      suspended_incoming: Schema.Literals([0, 1]),
    }).pipe(Schema.encodeKeys({ used: "_diskused", quota: "_diskquota" })),
  ),
);

/** From where to where mail is forwarded. The target can also be a program, or a failure with its text. */
const Forwarders = telling(Schema.Array(Schema.Struct({ dest: Schema.String, forward: Schema.String })));

/** The redirects of all domains of an account, some of which people have written themselves. */
const Redirects = telling(
  Schema.Array(
    Schema.Struct({
      domain: Schema.String,
      sourceurl: Schema.String,
      targeturl: Schema.String,
      type: Schema.String,
      wildcard: Schema.Literals([0, 1]),
    }),
  ),
);

/** What each domain does with the rest: `:fail:` with a text, `:blackhole:`, an address, or the name of the account. */
const DefaultAddresses = telling(Schema.Array(Schema.Struct({ domain: Schema.String, defaultaddress: Schema.String })));

const unmatchedIn = (value: string): Panel.Unmatched | null => {
  // cPanel tells what has blanks in quotes.
  const told = String.replaceAll(/^"|"$/g, "")(value);
  if (String.startsWith(":fail:")(told)) return { _tag: "Refused" };
  if (String.startsWith(":blackhole:")(told)) return { _tag: "Discarded" };
  return String.includes("@")(told) && !/[\s|:"]/.test(told) ? { _tag: "Kept", mailbox: told } : null;
};

/** What stands before the last @ of an address, and what behind it. */
const partsOf = (address: string) => ({
  email: String.replace(/@[^@]*$/, "")(address),
  domain: String.replace(/^.*@/, "")(address),
});

/** How far the clock of a server may be behind, in milliseconds. */
const behind = 120_000;

const Session = Schema.Struct({
  data: Schema.Struct({
    url: Schema.URLFromString.check(
      Schema.makeFilter(({ protocol }) => protocol === "https:" || protocol === "http:", { expected: "a web address" }),
    ),
  }),
});

/** The days of which there are backups on the server, by account. WHM writes some of them with a time, which is none. */
const Sets = Schema.Struct({
  data: Schema.Struct({
    backup_set: Schema.Array(Schema.Struct({ user: Schema.String, backup_date: Schema.Array(Schema.String) })),
  }),
});
const dayOf = (text: string) => Panel.dayIn(String.slice(0, 10)(text));

/** How the server makes backups. A list of days is written like `0,2,4,6`, where 0 is Sunday. */
const Days = Schema.String.pipe(
  Schema.decodeTo(Schema.Array(Schema.Int), {
    decode: SchemaGetter.transform((text: string) =>
      Array.map(Array.filter(String.split(",")(text), String.isNonEmpty), (day) => globalThis.Number(day)),
    ),
    encode: SchemaGetter.transform((days: ReadonlyArray<number>) =>
      Array.join(Array.map(days, globalThis.String), ","),
    ),
  }),
);
/** A number, which WHM writes with or without quotes. */
const Count = Schema.Union([Schema.Int, Schema.FiniteFromString]);
const Flag = Schema.Union([Schema.Boolean, Count]);
const isOn = (flag: typeof Flag.Type): boolean => flag === true || flag === 1;

const BackupConfig = Schema.Struct({
  data: Schema.Struct({
    backup_config: Schema.Struct({
      backupenable: Flag,
      backup_daily_enable: Flag,
      backupdays: Days,
      backup_daily_retention: Count,
      backup_weekly_enable: Flag,
      backup_weekly_day: Days,
      backup_weekly_retention: Count,
      backup_monthly_enable: Flag,
      backup_monthly_dates: Days,
      backup_monthly_retention: Count,
    }),
  }),
});

/** What an account uses, in bytes. */
const Bytes = Schema.optional(Schema.NullOr(Count));
const Extras = telling(
  Schema.Array(
    Schema.Struct({
      homedir: Schema.Struct({ contained_usage: Count }),
      mailaccounts: Bytes,
      mailarchives: Bytes,
      mysql: Bytes,
      pgsql: Bytes,
    }),
  ),
);
const Folders = telling(
  Schema.Array(
    Schema.Struct({ contents: Schema.Array(Schema.Struct({ name: Schema.String, contained_usage: Count })) }),
  ),
);
const Databases = telling(Schema.Array(Schema.Struct({ database: Schema.String, disk_usage: Count })));

/** What an account uses of each thing that its package can limit. Extensions of cPanel add things that count otherwise. */
const Resources = telling(
  Schema.Array(Schema.Struct({ id: Schema.String, usage: Schema.Unknown, maximum: Schema.Unknown })),
);
const countIn = Schema.decodeUnknownOption(Count);
const mostIn = Schema.decodeUnknownOption(Schema.NullOr(Count));

/** An account that goes back to a day. What a script on the server has brought back names neither. */
const Waiting = Schema.Struct({ user: Schema.optional(Schema.String), restore_point: Schema.optional(Schema.String) });
const isTask =
  (username: string, day: string) =>
  ({ restore_point, user }: typeof Waiting.Type) =>
    user === username && restore_point !== undefined && dayOf(restore_point) === day;
const Queue = Schema.Struct({
  data: Schema.Struct({
    pending: Schema.Array(Waiting),
    active: Schema.Array(Waiting),
  }),
});
/** WHM writes when it was finished in seconds since 1970. */
const Finished = Schema.Struct({
  data: Schema.Struct({
    restore_job: Schema.Array(
      Schema.Struct({
        restore_job: Waiting,
        status_info: Schema.Struct({
          finished: Schema.FiniteFromString,
          /** 1 if it was done, 2 if so with warnings, and 0 if it failed. */
          result: Schema.Int,
        }),
      }),
    ),
  }),
});

/**
 * The name of the SSH key with which a server gets into the one that has an account. The operator makes it in WHM, as
 * wsctl has no way into the shell of a server and wants none.
 */
const accessKey = "wsctl";

/** Of keys only their names are asked for: WHM would send the private ones along. */
const Keys = Schema.Struct({
  data: Schema.Struct({
    keys: Schema.Array(Schema.Struct({ file: Schema.String, private: Schema.Literals([0, 1]) })),
  }),
});

/** Free space in kilobytes, by the directory at which a disk is mounted. */
const Disks = Schema.Struct({
  data: Schema.Struct({ partition: Schema.Array(Schema.Struct({ mount: Schema.String, available: Schema.Finite })) }),
});

/** An account stands on the disk for homes, or on the only one if there is none for them. */
const freeIn = (disks: (typeof Disks.Type)["data"]["partition"]): number | null =>
  Option.getOrNull(
    Option.map(
      Option.orElse(
        Array.findFirst(disks, ({ mount }) => mount === "/home"),
        () => Array.findFirst(disks, ({ mount }) => mount === "/"),
      ),
      ({ available }) => Math.floor(available / 1024),
    ),
  );

const TransferSession = Schema.Struct({
  data: Schema.Struct({ transfer_session_id: Schema.NonEmptyString }),
});
const TransferState = Schema.Struct({ data: Schema.Struct({ state_name: Schema.String }) });
/** Whether nothing more happens in a session. */
const isSettled = (state: string) => Array.contains(["COMPLETED", "FAILED", "ABORTED"], state);
const TransferLog = Schema.Struct({ data: Schema.Struct({ log: Schema.String }) });

/** A line of the log of a transfer that says how it went with an account. The others say other things. */
const TransferLine = Schema.fromJsonString(
  Schema.Struct({
    contents: Schema.Struct({
      action: Schema.Literals(["success-item", "failed-item"]),
      queue: Schema.Literals(["TRANSFER", "RESTORE"]),
      item: Schema.String,
      msg: Schema.Struct({ failure: Schema.optional(Schema.NullOr(Schema.String)) }),
    }),
  }),
);

/** What `modifyacct` calls the limits that are not sizes. */
const counted = {
  domains: "MAXADDON",
  subdomains: "MAXSUB",
  parkedDomains: "MAXPARK",
  mailboxes: "MAXPOP",
  mailingLists: "MAXLST",
  databases: "MAXSQL",
  ftpAccounts: "MAXFTP",
  cgi: "HASCGI",
  shell: "HASSHELL",
} as const;

/** A limit as WHM writes it. */
const said = (value: number | boolean | null): string =>
  value === null ? "unlimited" : typeof value === "boolean" ? (value ? "1" : "0") : `${value}`;

/** Which of the features of cPanel are switched on or off for one account, whatever its package says. */
const Features = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Literals([0, 1])));

const featureKey = "feature.";

/** The options that are about a feature: one that is empty or zero was not chosen. */
const featuresIn = ({ options }: Panel.Account) =>
  Record.fromEntries(
    Array.flatMap(Record.toEntries(options), ([key, value]) =>
      String.startsWith(featureKey)(key)
        ? [[String.slice(featureKey.length)(key), value === "" || value === "0" ? 0 : 1] as const]
        : [],
    ),
  );
/** The beginning of the names of the links of wsctl, which tells them from those of other programs. */
const ours = "billing_";

const Links = Schema.Struct({ data: Schema.Struct({ links: Schema.Array(Schema.Struct({ app: Schema.String })) }) });

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Asks for a function of WHM, and reads what every answer of its interface tells. */
  const asked = <S extends Schema.Constraint>(
    name: string,
    version: UrlParams.Input,
    parameters: UrlParams.Input,
    outcome: S,
  ) =>
    Http.exchange(
      client,
      HttpClientRequest.post(`${base}/json-api/${name}`, { urlParams: version }).pipe(
        HttpClientRequest.setHeader("Authorization", `whm ${server.username}:${Redacted.value(server.secret)}`),
        HttpClientRequest.bodyUrlParams(parameters),
      ),
    ).pipe(
      Effect.flatMap((answer) =>
        Http.json(outcome)(answer).pipe(
          Effect.catchIf(
            () => answer.status === 401 || answer.status === 403,
            () => Failure.refused("WHM does not accept the user or the token."),
          ),
          Effect.map((read) => ({ answer, read })),
        ),
      ),
    );

  const run = Effect.fn("CPanel.run")(function* (name: string, parameters: UrlParams.Input) {
    const { answer, read } = yield* asked(name, { "api.version": 1 }, parameters, Outcome);
    const { metadata } = read;
    return metadata.result === 1 ? answer : yield* Failure.refused(metadata.reason);
  });

  const ask = <S extends Schema.Constraint>(name: string, parameters: UrlParams.Input, schema: S) =>
    Effect.flatMap(run(name, parameters), Http.json(schema));

  /** Has cPanel itself do something in an account, as its user: mostly with the mail. */
  const change = Effect.fn("CPanel.change")(function* (
    username: string,
    name: string,
    parameters: Readonly<Record<string, string | number | undefined>>,
    module: "DiskUsage" | "DNS" | "Email" | "Ftp" | "LangPHP" | "Mime" | "Mysql" | "ResourceUsage" | "SSL" = "Email",
  ) {
    const answer = yield* run("uapi_cpanel", {
      "cpanel.user": username,
      "cpanel.module": module,
      "cpanel.function": name,
      ...parameters,
    });
    const { uapi } = (yield* Http.json(Uapi)(answer)).data;
    return uapi.status === 1 ? answer : yield* Failure.refused(Array.join(uapi.errors ?? [], " "));
  });

  /** Has cron do something in an account. Only the older interface of cPanel can. */
  const cron = Effect.fn("CPanel.cron")(function* (
    username: string,
    name: string,
    parameters: Readonly<Record<string, string | number>>,
  ) {
    const { answer, read } = yield* asked(
      "cpanel",
      {},
      {
        cpanel_jsonapi_user: username,
        cpanel_jsonapi_apiversion: 2,
        cpanel_jsonapi_module: "Cron",
        cpanel_jsonapi_func: name,
        ...parameters,
      },
      Older,
    );
    const { cpanelresult: result } = read;
    if ("error" in result) return yield* Failure.refused(result.error);
    const failed = Array.findFirst(result.data, ({ status }) => status === 0);
    return Option.isSome(failed) ? yield* Failure.refused(failed.value.statusmsg ?? "") : answer;
  });

  /** What cPanel tells of an account, if it does. Older versions do not know everything, and a package can lack any feature. */
  const toldBy = <S extends Schema.Constraint>(
    username: string,
    name: string,
    module: "DiskUsage" | "Mysql" | "ResourceUsage",
    schema: S,
    values: Readonly<Record<string, string>> = {},
  ) =>
    change(username, name, values, module).pipe(
      Effect.flatMap(Http.json(schema)),
      Effect.asSome,
      Effect.catchIf(Failure.isRefusal, () => Effect.succeedNone),
    );

  /** An account as WHM knows it, if it does. */
  const find = (username: string) =>
    ask(
      "listaccts",
      { searchtype: "user", searchmethod: "exact", search: username, want: "user,domain,email,ip,suspended" },
      Accounts,
    ).pipe(Effect.map(({ data }) => Array.findFirst(data.acct, ({ user }) => user === username)));

  /** The account of a service, if it was made. One of the same name may be someone else's. */
  const earlier = ({ domain, owner, username }: Panel.Account) =>
    Effect.map(
      find(username),
      Option.flatMap((found) =>
        found.domain === domain && found.email === owner.email ? Option.some({ username, data: {} }) : Option.none(),
      ),
    );

  /** Gives an account the limits that its options set instead of those of its package. */
  const limit = Effect.fn("CPanel.limit")(function* (username: string, { disk, traffic, ...others }: Panel.Limits) {
    if (disk !== undefined) yield* run("editquota", { user: username, quota: said(disk) });
    if (traffic !== undefined) yield* run("limitbw", { user: username, bwlimit: said(traffic) });
    const changes = Array.flatMap(Struct.keys(counted), (name) => {
      const value = others[name];
      return value === undefined ? [] : [[counted[name], said(value)] as const];
    });
    if (Array.isReadonlyArrayNonEmpty(changes)) {
      yield* run("modifyacct", { user: username, ...Record.fromEntries(changes) });
    }
  });

  /** Whether an account waits to go back to a day, or does so now. */
  const isWaiting = (username: string, day: string) =>
    Effect.map(ask("restore_queue_state", {}, Queue), ({ data }) =>
      Array.some([...data.active, ...data.pending], isTask(username, day)),
    );

  return { run, ask, change, cron, earlier, find, isWaiting, limit, toldBy };
};

export const cpanel = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 2087,
  // Names may be longer, but their first eight characters must be unique on
  // a server, as the names of databases begin with them.
  usernameLength: 8,
  reservedPrefixes: ["test"],
  plan: "package",
  hasOwnAddress: Struct.get("dedicatedIp"),
  languages: spoken,
  options: [
    "package",
    "disk",
    "traffic",
    "domains",
    "subdomains",
    "parkedDomains",
    "mailboxes",
    "mailingLists",
    "databases",
    "ftpAccounts",
    "cgi",
    "shell",
  ],
  shortcuts: ["mail", "webmail", "files", "databases", "backups", "domains"],
  driver: Effect.map(Http.Http, (http) => ({
    test: (server) => Effect.asVoid(connect(http, server).ask("version", {}, Version)),
    signIn: (server) =>
      Effect.map(
        connect(http, server).ask("create_user_session", { user: server.username, service: "whostmgrd" }, Session),
        ({ data }) => data.url,
      ),
    accounts: (server) =>
      connect(http, server)
        .ask("listaccts", { want: Array.join(Struct.keys(Listing.fields.data.fields.acct.value.fields), ",") }, Listing)
        .pipe(
          Effect.map(({ data }) =>
            Array.map(data.acct, ({ diskused, domain, email, ip, owner, plan, suspended, unix_startdate, user }) => ({
              id: user,
              username: user,
              domain: Panel.hostIn(domain),
              name: "",
              company: "",
              email: Panel.emailIn(email),
              plan,
              ip,
              suspended: suspended === 1,
              since: Domain.Days.ofInstant(DateTime.makeZonedUnsafe(unix_startdate * 1000, { timeZone: "UTC" })),
              ...Option.match(sizeIn(diskused), { onNone: () => ({}), onSome: (usedMegabytes) => ({ usedMegabytes }) }),
              reseller: Array.contains(["root", server.username, user], owner) ? null : owner,
              data: {},
            })),
          ),
        ),
    nameservers: (server) =>
      Effect.map(connect(http, server).ask("get_nameserver_config", {}, Nameservers), ({ data }) =>
        // Fields that were left blank in WHM are among them.
        Array.getSomes(Array.map(data.nameservers, (name) => Schema.decodeOption(Domain.HostName)(name))),
      ),
    packages: (server) =>
      Effect.map(connect(http, server).ask("listpkgs", {}, Packages), ({ data }) =>
        Array.map(data.pkg, ({ BWLIMIT, MAXADDON, MAXPOP, MAXSQL, name, QUOTA }): Panel.Package => {
          const added = countOf(MAXADDON);
          return {
            name,
            limits: {
              disk: sizeOf(QUOTA),
              traffic: sizeOf(BWLIMIT),
              // WHM counts only those beside the main domain of an account.
              websites: Predicate.isNumber(added) ? added + 1 : added,
              mailboxes: countOf(MAXPOP),
              databases: countOf(MAXSQL),
            },
          };
        }),
      ),
    open: (server, settings) => {
      const { ask, change, cron, earlier, find, isWaiting, limit, run, toldBy } = connect(http, server);
      /** The account of a service at this server. One of the same name with another domain is somebody else's. */
      const own = ({ domain, username }: Panel.Held) =>
        Effect.map(
          find(username),
          Option.filter((found) => found.domain === domain),
        );
      const packageOf = ({ options }: Panel.Account): string => options["package"] || settings.package;
      const oversold = settings.oversell ? 1 : 0;
      // What a reseller may have in all, set again at every change as the product may have new limits.
      const limitReseller = (user: string) =>
        settings.reseller
          ? run("setresellerlimits", {
              user,
              enable_account_limit: settings.resellerAccounts === null ? 0 : 1,
              account_limit: settings.resellerAccounts ?? undefined,
              enable_resource_limits: settings.resellerDiskGigabytes === null ? 0 : 1,
              diskspace_limit: megabytesOf(settings.resellerDiskGigabytes),
              bandwidth_limit: megabytesOf(settings.resellerTrafficGigabytes),
              enable_overselling: oversold,
              enable_overselling_diskspace: oversold,
              enable_overselling_bandwidth: oversold,
            })
          : Effect.void;
      const setFeatures = Effect.fn("CPanel.setFeatures")(function* (account: Panel.Account) {
        const features = featuresIn(account);
        if (Record.isEmptyRecord(features)) return;
        yield* run("add_override_features_for_user", {
          user: account.username,
          features: yield* Effect.orDie(Schema.encodeEffect(Features)(features)),
        });
      });
      return {
        create: Effect.fn("CPanel.create")(function* (account) {
          const { domain, owner, password, username } = account;
          if (Predicate.isNull(domain)) return yield* Failure.refused("An account of cPanel needs a domain.");
          const limited = yield* Panel.limitsOf(account.options);
          const request = run("createacct", {
            username,
            domain,
            password,
            plan: packageOf(account),
            contactemail: owner.email,
            // Left out, the server decides.
            language: locales[owner.language],
            // Left out, the package decides.
            ip: settings.dedicatedIp ? "y" : undefined,
            reseller: settings.reseller ? 1 : undefined,
          });
          yield* Panel.once(request, Effect.map(earlier(account), Option.isSome));
          yield* limit(username, limited);
          yield* limitReseller(username);
          yield* setFeatures(account);
          return { username, data: {} };
        }),
        earlier,
        suspend: ({ username }, reason) =>
          Panel.once(
            run("suspendacct", { user: username, reason }),
            Effect.map(
              find(username),
              Option.exists(({ suspended }) => suspended === 1),
            ),
          ),
        unsuspend: ({ username }) =>
          Panel.once(
            run("unsuspendacct", { user: username }),
            Effect.map(
              find(username),
              Option.exists(({ suspended }) => suspended === 0),
            ),
          ),
        terminate: ({ username }) =>
          Panel.once(
            run("removeacct", { username, keepdns: settings.keepDns ? 1 : 0 }),
            Effect.map(find(username), Option.isNone),
          ),
        // The package brings its own limits, and the options then set theirs.
        change: Effect.fn("CPanel.change")(function* (account) {
          const limited = yield* Panel.limitsOf(account.options);
          yield* run("changepackage", { user: account.username, pkg: packageOf(account) });
          yield* limit(account.username, limited);
          yield* limitReseller(account.username);
          yield* setFeatures(account);
        }),
        setPassword: ({ password, username }) => Effect.asVoid(run("passwd", { user: username, password })),
        mail: {
          mailboxes: ({ username }) =>
            change(username, "list_pops_with_disk", {}).pipe(
              Effect.flatMap(Http.json(Pops)),
              Effect.map(({ data: { uapi } }) =>
                Array.filterMap(uapi.data, (pop) =>
                  String.includes("@")(pop.email)
                    ? Result.succeed({
                        address: pop.email,
                        usedMegabytes: pop.used / 2 ** 20,
                        quotaMegabytes: pop.quota === 0 ? null : pop.quota / 2 ** 20,
                        suspended: pop.suspended_login === 1 || pop.suspended_incoming === 1,
                      })
                    : Result.failVoid,
                ),
              ),
            ),
          forwards: ({ domain, username }) =>
            change(username, "list_forwarders", { domain }).pipe(
              Effect.flatMap(Http.json(Forwarders)),
              Effect.map(({ data: { uapi } }) =>
                Array.getSomes(
                  Array.map(uapi.data, ({ dest, forward }) =>
                    Schema.decodeOption(Panel.SiteForward)({ mailbox: partsOf(dest).email, target: forward }),
                  ),
                ),
              ),
            ),
          unmatched: ({ domain, username }) =>
            change(username, "list_default_address", { user: username }).pipe(
              Effect.flatMap(Http.json(DefaultAddresses)),
              Effect.map(({ data: { uapi } }) =>
                Option.match(
                  Array.findFirst(uapi.data, (one) => one.domain === domain),
                  { onNone: () => null, onSome: ({ defaultaddress }) => unmatchedIn(defaultaddress) },
                ),
              ),
            ),
          addMailbox: ({ domain, username }, { name, password, quotaMegabytes }) =>
            Effect.asVoid(
              change(username, "add_pop", {
                email: name,
                domain,
                password: Redacted.value(password),
                quota: quotaMegabytes ?? undefined,
              }),
            ),
          editMailbox: Effect.fn("CPanel.editMailbox")(function* ({ username }, address, { password, quotaMegabytes }) {
            const its = partsOf(address);
            yield* change(username, "edit_pop_quota", { ...its, quota: quotaMegabytes ?? 0 });
            if (password !== null) {
              yield* change(username, "passwd_pop", { ...its, password: Redacted.value(password) });
            }
          }),
          removeMailbox: ({ username }, address) => Effect.asVoid(change(username, "delete_pop", partsOf(address))),
          changeForwards: Effect.fn("CPanel.changeForwards")(function* ({ domain, username }, { added, removed }) {
            yield* Effect.forEach(
              added,
              ({ mailbox, target }) =>
                change(username, "add_forwarder", {
                  domain,
                  email: mailbox,
                  fwdopt: "fwd",
                  fwdemail: target,
                }),
              { discard: true },
            );
            yield* Effect.forEach(
              removed,
              ({ mailbox, target }) =>
                change(username, "delete_forwarder", { address: `${mailbox}@${domain}`, forwarder: target }),
              { discard: true },
            );
          }),
          fates: ["Refused", "Discarded", "Kept"],
          setUnmatched: ({ domain, username }, unmatched) =>
            Effect.asVoid(
              change(username, "set_default_address", {
                domain,
                ...Panel.Unmatched.match(unmatched, {
                  Refused: () => ({ fwdopt: "fail", failmsgs: "No such person at this address" }),
                  Discarded: () => ({ fwdopt: "blackhole" }),
                  Kept: ({ mailbox }) => ({ fwdopt: "fwd", fwdemail: mailbox }),
                }),
              }),
            ),
        },
        certificates: certificatesOf((username, name, parameters) => change(username, name, parameters, "SSL")),
        zone: zoneOf((username, name, parameters) => change(username, name, parameters, "DNS")),
        redirects: {
          all: ({ domain, username }) =>
            change(username, "list_redirects", {}, "Mime").pipe(
              Effect.flatMap(Http.json(Redirects)),
              Effect.map(({ data: { uapi } }) =>
                Array.getSomes(
                  Array.map(
                    Array.filter(uapi.data, (one) => one.domain === domain),
                    ({ sourceurl, targeturl, type, wildcard }) =>
                      Schema.decodeOption(Panel.SiteRedirect)({
                        path: sourceurl,
                        url: targeturl,
                        isPermanent: type === "permanent",
                        withRest: wildcard === 1,
                      }),
                  ),
                ),
              ),
            ),
          canBeAlone: true,
          add: ({ domain, username }, { isPermanent, withRest, path, url }) =>
            Effect.asVoid(
              change(
                username,
                "add_redirect",
                {
                  domain,
                  src: path,
                  redirect: url.href,
                  type: isPermanent ? "permanent" : "temp",
                  redirect_wildcard: withRest ? 1 : 0,
                  // With and without www.
                  redirect_www: 0,
                },
                "Mime",
              ),
            ),
          remove: ({ domain, username }, { path }) =>
            Effect.asVoid(change(username, "delete_redirect", { domain, src: path }, "Mime")),
        },
        usage: ({ username }) =>
          Effect.map(
            Effect.all([
              ask("accountsummary", { user: username }, Summary),
              toldBy(username, "get_usages", "ResourceUsage", Resources),
            ]),
            ([{ data }, resources]) => {
              const [{ disklimit, diskused }] = data.acct;
              const readingOf = (id: string, inUnits: (count: number) => number = Function.identity) =>
                pipe(
                  Option.flatMap(resources, (found) => Array.findFirst(found.data.uapi.data, (one) => one.id === id)),
                  Option.flatMap(({ maximum, usage }) => Option.all({ used: countIn(usage), limit: mostIn(maximum) })),
                  Option.map(({ limit: most, used }) => ({
                    used: inUnits(used),
                    limit: most === null ? null : inUnits(most),
                  })),
                  Option.getOrUndefined,
                );
              return {
                disk: { used: diskused, limit: disklimit === "unlimited" ? null : disklimit },
                traffic: readingOf("bandwidth", (bytes) => Math.round(bytes / 2 ** 20)),
                // The first one is the domain of the account.
                websites: readingOf("addon_domains", Number.increment),
                mailboxes: readingOf("email_accounts"),
                databases: readingOf("mysql_databases"),
              };
            },
          ),
        tools: toolsOf(change, cron),
        space: ({ username }) =>
          Effect.map(
            Effect.all(
              [
                toldBy(username, "fetchdiskusagewithextras", "DiskUsage", Extras),
                toldBy(username, "fetchdiskusage", "DiskUsage", Folders, { path: "public_html" }),
                toldBy(username, "list_databases", "Mysql", Databases),
              ],
              { concurrency: "unbounded" },
            ),
            ([extras, folders, databases]): Panel.SpaceUse => {
              const [all] = Option.getOrUndefined(extras)?.data.uapi.data ?? [];
              const mail = all === undefined ? null : (all.mailaccounts ?? 0) + (all.mailarchives ?? 0);
              return {
                // The mail lies among the files of the account.
                files: all === undefined || mail === null ? null : (all.homedir.contained_usage - mail) / 2 ** 20,
                mail: mail === null ? null : mail / 2 ** 20,
                databases: all === undefined ? null : ((all.mysql ?? 0) + (all.pgsql ?? 0)) / 2 ** 20,
                eachDatabase: Option.getOrNull(
                  Option.map(databases, ({ data: { uapi } }) =>
                    Array.map(uapi.data, ({ database, disk_usage }) => ({
                      name: database,
                      megabytes: disk_usage / 2 ** 20,
                    })),
                  ),
                ),
                folders: Option.getOrNull(
                  Option.map(folders, ({ data: { uapi } }) =>
                    Array.map(uapi.data[0]?.contents ?? [], ({ contained_usage, name }) => ({
                      path: `/${name}`,
                      megabytes: contained_usage / 2 ** 20,
                      files: null,
                      changedAt: null,
                    })),
                  ),
                ),
              };
            },
          ),
        // Only the server makes them, on the days that the operator has set up in WHM.
        backups: {
          all: ({ username }) =>
            Effect.map(ask("backup_set_list", {}, Sets), ({ data }) => {
              const dates = Array.flatMap(data.backup_set, (set) => (set.user === username ? set.backup_date : []));
              return {
                backups: Array.map(
                  Array.filter(Array.map(dates, dayOf), Predicate.isNotNull),
                  (day): Panel.SiteBackup => ({
                    id: day,
                    madeAt: day,
                    parts: ["files", "databases", "mail"],
                    megabytes: null,
                  }),
                ),
                most: null,
              };
            }),
          // It is the same for the whole server, whose token has to be that of root for this as for a restoration.
          schedule: () =>
            Effect.map(ask("backup_config_get", {}, BackupConfig), ({ data: { backup_config: how } }) =>
              isOn(how.backupenable)
                ? [
                    ...(isOn(how.backup_daily_enable)
                      ? [{ _tag: "Daily" as const, weekdays: how.backupdays, kept: how.backup_daily_retention }]
                      : []),
                    ...(isOn(how.backup_weekly_enable)
                      ? [
                          {
                            _tag: "Weekly" as const,
                            weekdays: how.backup_weekly_day,
                            kept: how.backup_weekly_retention,
                          },
                        ]
                      : []),
                    ...(isOn(how.backup_monthly_enable)
                      ? [
                          {
                            _tag: "Monthly" as const,
                            dates: how.backup_monthly_dates,
                            kept: how.backup_monthly_retention,
                          },
                        ]
                      : []),
                  ]
                : [],
            ),
          restoring: {
            // The mail of an account is among its files.
            always: ["files", "mail"],
            // It restores the account itself, and not only what is in it.
            passwords: ["files", "databases", "mail"],
            restore: Effect.fn("CPanel.restore")(function* ({ username }, day, parts) {
              // What is asked for again after an answer was lost is not put into the queue twice.
              if (!(yield* isWaiting(username, day))) {
                yield* run("restore_queue_add_task", {
                  user: username,
                  restore_point: day,
                  mysql: Array.contains(parts, "databases") ? 1 : 0,
                  mail_config: 1,
                  subdomains: 1,
                  give_ip: settings.dedicatedIp ? 1 : 0,
                });
              }
              yield* run("restore_queue_activate", {});
            }),
            restored: Effect.fn("CPanel.restored")(function* ({ username }, day, since) {
              if (yield* isWaiting(username, day)) return "running";
              const { data: finished } = yield* ask("restore_queue_list_completed", {}, Finished);
              return Option.match(
                Array.findFirst(
                  finished.restore_job,
                  ({ restore_job, status_info }) =>
                    isTask(username, day)(restore_job) &&
                    status_info.finished * 1000 >= DateTime.toEpochMillis(since) - behind,
                ),
                {
                  onNone: () => "running",
                  onSome: ({ status_info }) => (status_info.result === 0 ? "failed" : "done"),
                },
              );
            }),
          },
        },
        // The accounts that a reseller has made would stay behind.
        ...(!settings.reseller && {
          relocation: {
            arrival: Effect.fn("CPanel.arrival")(function* (account, used) {
              const name = packageOf(account);
              const { username } = account;
              const { data: packages } = yield* ask("listpkgs", {}, Packages);
              const { data: disks } = yield* ask("getdiskusage", {}, Disks);
              const { data: keys } = yield* ask(
                "listsshkeys",
                { files: accessKey, private: 1, private_texts: 0, public_texts: 0 },
                Keys,
              );
              const isFree = yield* run("verify_new_username_for_restore", { user: username }).pipe(
                Effect.as(true),
                Effect.catchIf(Failure.isRefusal, () => Effect.succeed(false)),
              );
              const free = freeIn(disks.partition);
              // WHM packs the account before it unpacks it.
              const needed = used === null ? null : Math.ceil(used) * 2;
              return [
                { _tag: "Plan", name, isMet: Array.some(packages.pkg, (each) => each.name === name) },
                { _tag: "Space", needed, free, isMet: needed !== null && free !== null && free >= needed },
                { _tag: "Username", name: username, isMet: isFree },
                {
                  _tag: "Key",
                  name: accessKey,
                  isMet: Array.some(keys.keys, ({ file, private: isPrivate }) => file === accessKey && isPrivate === 1),
                },
              ];
            }),
            prepare: Effect.fn("CPanel.prepare")(function* ({ domain, username }, { hostname, sshPort }) {
              const { data } = yield* ask(
                "create_remote_root_transfer_session",
                {
                  host: hostname,
                  port: sshPort,
                  user: "root",
                  sshkey_name: accessKey,
                  comm_transport: "ssh",
                  unencrypted: 0,
                  compressed: 1,
                  low_priority: 1,
                  transfer_threads: 1,
                  restore_threads: 1,
                  // What customers have put into their accounts does not get around the checks of WHM.
                  unrestricted_restore: 0,
                  copy_reseller_privs: 0,
                  enable_custom_pkgacct: 0,
                  use_backups: 0,
                },
                TransferSession,
              );
              const session = data.transfer_session_id;
              yield* run("enqueue_transfer_item", {
                transfer_session_id: session,
                module: "AccountRemoteRoot",
                user: username,
                localuser: username,
                detected_remote_user: username,
                domain: domain ?? undefined,
                ip: settings.dedicatedIp ? 1 : 0,
                replaceip: "all",
                reseller: 0,
                skipres: 1,
                // Nothing is overwritten that the server has already.
                force: 0,
                overwrite_with_delete: 0,
                overwrite_sameowner_dbs: 0,
                overwrite_sameowner_dbusers: 0,
                skipaccount: 0,
                skipacctdb: 0,
                skipbwdata: 0,
                skiphomedir: 0,
                shared_mysql_server: 0,
                // With it the old server sends visitors and mail on, and copies the mailboxes once more at the end.
                live_transfer: 1,
                xferpoint: 1,
              });
              return session;
            }),
            fetch: Effect.fn("CPanel.fetch")(function* (session) {
              const { data } = yield* ask(
                "get_transfer_session_state",
                { transfer_session_id: session },
                TransferState,
              );
              if (Array.contains(["PENDING", "PAUSED"], data.state_name)) {
                yield* run("start_transfer_session", { transfer_session_id: session });
              }
            }),
            stop: Effect.fn("CPanel.stop")(function* (session) {
              const { data } = yield* ask(
                "get_transfer_session_state",
                { transfer_session_id: session },
                TransferState,
              );
              if (!isSettled(data.state_name)) yield* run("abort_transfer_session", { transfer_session_id: session });
            }),
            fetched: Effect.fn("CPanel.fetched")(function* ({ username }, session) {
              const { data } = yield* ask(
                "get_transfer_session_state",
                { transfer_session_id: session },
                TransferState,
              );
              const state = data.state_name;
              if (!isSettled(state)) return { _tag: "Running" };
              const { data: told } = yield* ask(
                "fetch_transfer_session_log",
                { transfer_session_id: session, logfile: "master.log" },
                TransferLog,
              );
              const lines = pipe(
                Array.map(String.split(told.log, "\n"), (line) => Schema.decodeOption(TransferLine)(line)),
                Array.getSomes,
                Array.map(({ contents }) => contents),
                Array.filter(({ item }) => item === username),
              );
              const failure = Array.findFirst(lines, ({ action }) => action === "failed-item");
              if (Option.isSome(failure)) return { _tag: "Failed", reason: failure.value.msg.failure ?? state };
              // A session is completed too that has restored nothing.
              const isRestored = Array.some(
                lines,
                ({ action, queue }) => action === "success-item" && queue === "RESTORE",
              );
              return state === "COMPLETED" && isRestored ? { _tag: "Done" } : { _tag: "Failed", reason: state };
            }),
            presence: (account) =>
              Effect.map(
                own(account),
                Option.match({
                  onNone: (): Panel.Presence => ({ state: "none", ip: "" }),
                  onSome: ({ ip, suspended }) => ({ state: suspended === 1 ? "suspended" : "running", ip }),
                }),
              ),
            leave: ({ domain, username }) =>
              Effect.flatMap(
                find(username),
                Option.match({
                  onNone: () => Effect.void,
                  onSome: (found) =>
                    found.domain !== domain
                      ? Failure.refused("Another account has this name at the server.")
                      : found.suspended === 0
                        ? Failure.refused("The account at the server is not suspended.")
                        : Panel.once(
                            run("removeacct", { username, keepdns: 1 }),
                            Effect.map(find(username), Option.isNone),
                          ),
                }),
              ),
          } satisfies Panel.PanelRelocation,
        }),
        links: Effect.fn("CPanel.links")(function* ({ id, username }, links) {
          const { data } = yield* ask("list_integration_links", { user: username }, Links);
          const wanted = Array.map(links, ({ name }) => `${ours}${name}`);
          const stale = Array.filter(
            Array.map(data.links, ({ app }) => app),
            (app) => String.startsWith(ours)(app) && !Array.contains(wanted, app),
          );
          yield* Effect.forEach(stale, (app) => run("remove_integration_link", { user: username, app }), {
            discard: true,
          });
          // Made again, a link takes the place of the one before, with its new name and token.
          yield* Effect.forEach(
            links,
            ({ entrance, kind, label, name, page, token }, index) =>
              run("create_integration_link", {
                user: username,
                app: `${ours}${name}`,
                implements: kind,
                label,
                order: index + 1,
                url: page.href,
                autologin_token_url: entrance.href,
                token: Redacted.value(token),
                subscriber_unique_id: id,
              }),
            { discard: true },
          );
        }),
        login: ({ username }, to) =>
          Effect.map(
            ask(
              "create_user_session",
              to === "webmail"
                ? { user: username, service: "webmaild" }
                : { user: username, service: "cpaneld", ...(to === null ? {} : { app: applications[to] }) },
              Session,
            ),
            ({ data }) => data.url,
          ),
      };
    },
  })),
});
