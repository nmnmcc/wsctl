/**
 * Subscriptions of Enhance, through the API of its control panel with an
 * access token of the main organization, whose ID is the user name. A status
 * says how a request ended; the API explains no refusal further.
 *
 * Each customer is an organization of its own, owned by a login with the
 * customer's address: Enhance lets a customer sign in once for all their
 * services. It is the one of the services that they have already, or has their
 * address if that is known to be theirs. Each service is a subscription to a
 * plan of the main organization, named by the ID of the service, with a
 * website for its domain.
 */
import { type Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  DateTime,
  Duration,
  Effect,
  Function,
  Number,
  Option,
  Predicate,
  Redacted,
  Result,
  Schema,
  String,
  Struct,
} from "effect";
import { HttpClientRequest } from "effect/http";

import { toolsOf } from "./Tools.ts";

const Settings = Schema.Struct({ plan: Setting.Line });

/** As many as the API gives at once. */
const pageSize = 100;

const Org = Schema.Struct({
  id: Schema.String,
  parentId: Schema.optional(Schema.String),
  name: Schema.String,
  status: Schema.String,
  suspendedBy: Schema.optional(Schema.String),
  owner: Schema.optional(Schema.String),
  ownerEmail: Schema.optional(Schema.String),
  /** The member who owns it. */
  ownerId: Schema.optional(Schema.String),
  ownerLoginId: Schema.optional(Schema.String),
  createdAt: Schema.String,
});
type Org = typeof Org.Type;

const Login = Schema.Struct({ id: Schema.String, email: Schema.String });

/** A resource without a total has no limit. Sizes are in bytes. */
const Plan = Schema.Struct({
  id: Schema.Int,
  name: Schema.String,
  resources: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.String, total: Schema.optional(Schema.Int) }))),
});

const Subscription = Schema.Struct({
  id: Schema.Int,
  planName: Schema.String,
  status: Schema.String,
  suspendedBy: Schema.optional(Schema.String),
  friendlyName: Schema.String,
});

/** One subscription by itself, which is still told once it is deleted. */
const Subscribed = Schema.Struct({
  status: Schema.String,
  planId: Schema.Int,
  suspendedBy: Schema.optional(Schema.String),
});

/** What a subscription uses of all that its plan names. */
const Using = Schema.Struct({
  resources: Schema.Array(
    Schema.Struct({ name: Schema.String, usage: Schema.Int, total: Schema.optional(Schema.Int) }),
  ),
});

const Website = Schema.Struct({
  id: Schema.String,
  /** Its own domain, and the folder from its home on that is shown there. */
  domain: Schema.Struct({ domain: Schema.String, documentRoot: Schema.optional(Schema.String) }),
  phpVersion: Schema.optional(Schema.String),
  subscriptionId: Schema.optional(Schema.Int),
  serverIps: Schema.optional(Schema.Array(Schema.Struct({ ip: Schema.String, isPrimary: Schema.Boolean }))),
});
type Website = typeof Website.Type;

/** What became of one part of a backup: `started`, `successful` or `failed`. A part that is not in it has nothing. */
const Status = Schema.optional(Schema.String);
const statuses = { homeDirStatus: Status, mysqlDbsStatus: Status, emailsStatus: Status };
type Statuses = Schema.Schema.Type<Schema.Struct<typeof statuses>>;

/** The parts of a backup that are whole. Enhance keeps those in its list that came to nothing as well. */
const wholeIn = ({ emailsStatus, homeDirStatus, mysqlDbsStatus }: Statuses): ReadonlyArray<Panel.BackupPart> => [
  ...(homeDirStatus === "successful" ? (["files"] as const) : []),
  ...(mysqlDbsStatus === "successful" ? (["databases"] as const) : []),
  ...(emailsStatus === "successful" ? (["mail"] as const) : []),
];

/** The SSH keys of a website. */
const Keys = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      createdAt: Schema.DateTimeUtcFromString,
      value: Schema.String,
      name: Schema.optionalKey(Schema.String),
    }),
  ),
});

const Backups = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.Int,
      startedAt: Schema.DateTimeUtcFromString,
      finishedAt: Schema.optional(Schema.String),
      /** All of it and what its parts take, in bytes. */
      size: Schema.optional(Schema.Finite),
      filesSize: Schema.optional(Schema.Finite),
      mysqlDbsSize: Schema.optional(Schema.Finite),
      emailsSize: Schema.optional(Schema.Finite),
      ...statuses,
    }),
  ),
});
/** The databases of a website, with what each takes in bytes. */
const Databases = Schema.Struct({
  items: Schema.Array(Schema.Struct({ name: Schema.String, size: Schema.optional(Schema.Finite) })),
});
const Mailboxes = Schema.Struct({ emails: Schema.optional(Schema.Array(Schema.String)) });
const Restored = Schema.Struct({
  startedAt: Schema.DateTimeUtcFromString,
  finishedAt: Schema.optional(Schema.String),
  ...statuses,
});
/** What goes on there now: a `backup` or a `restore`. */
const Going = Schema.Struct({ action: Schema.String });

const megabytesOf = (bytes: number): number => bytes / 1024 / 1024;
const sizeOf = (bytes: number): number => Math.round(megabytesOf(bytes));

/** How far the clock of Enhance may be behind. */
const behind = Duration.minutes(2);

const Made = Schema.Struct({ id: Schema.String });
const Numbered = Schema.Struct({ id: Schema.Int });

/** Where the owner is signed in once. */
const Link = Schema.URLFromString.check(
  Schema.makeFilter(({ protocol }) => protocol === "https:" || protocol === "http:", { expected: "a web address" }),
);

/** The statuses that the API describes, in its words. */
const meanings: Readonly<Record<number, string>> = {
  400: "Invalid input",
  401: "Invalid session",
  403: "Insufficient privileges",
  404: "Not found",
  409: "Already exists",
};

const locales: Readonly<Record<Domain.Language, string>> = {
  en: "en",
  de: "de",
  fr: "fr",
  ja: "ja",
  "pt-BR": "pt-BR",
  "zh-Hans": "zh-CN",
  "zh-Hant": "zh-TW",
};
const spoken = Struct.keys(locales);

const failureOf = ({ status }: Http.Answer): Effect.Effect<never, Failure.ModuleError> => {
  const meaning = meanings[status];
  return meaning === undefined
    ? Failure.unreachable(`Enhance answered with status ${status}.`)
    : Failure.refused(`Enhance answered with status ${status}: ${meaning}.`);
};

const isActive = ({ status }: { readonly status: string }): boolean => status === "active";

const isOf = (email: string) => (other: string | undefined) =>
  other !== undefined && String.toLowerCase(other) === String.toLowerCase(email);

/** What a service keeps of its subscription. */
const placeOf = ({
  data,
}: Panel.Held): Effect.Effect<{ readonly orgId: string; readonly subscription: string }, Failure.ModuleError> => {
  const { orgId, subscriptionId } = data;
  return orgId === undefined || subscriptionId === undefined
    ? Failure.refused("The service does not know its subscription in Enhance.")
    : Effect.succeed({ orgId, subscription: subscriptionId });
};

const createdAs = ({ owner }: Panel.Account, orgId: string, subscription: number | string) => ({
  username: owner.email,
  data: { orgId, subscriptionId: `${subscription}` },
});

const { bodyJsonUnsafe, delete: del, get, patch, post, put } = HttpClientRequest;

/** A path of the API, with the IDs in it as they are. */
const at = (texts: TemplateStringsArray, ...ids: ReadonlyArray<string | number>): string =>
  Array.join(
    Array.map(texts, (text, index) => {
      const id = ids[index];
      return id === undefined ? text : `${text}${encodeURIComponent(id)}`;
    }),
    "",
  );

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);
  const main = server.username;

  const signed = (request: HttpClientRequest.HttpClientRequest) =>
    request.pipe(HttpClientRequest.prependUrl(`${base}/api`), HttpClientRequest.bearerToken(server.secret));

  /** Sends a request, and gives back an answer of success, or with a status that the caller expects. */
  const send = Effect.fn("Enhance.send")(function* (
    request: HttpClientRequest.HttpClientRequest,
    expected: ReadonlyArray<number> = [],
  ) {
    const answer = yield* Http.exchange(client, HttpClientRequest.acceptJson(signed(request)));
    return Http.isSuccess(answer) || Array.contains(expected, answer.status) ? answer : yield* failureOf(answer);
  });

  /** What a file has in it that Enhance hands out. */
  const open = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.flatMap(Http.opened(client, signed(request)), (opened) =>
      Result.isSuccess(opened)
        ? Effect.succeed(opened.success)
        : Failure.refused(`Enhance handed out no archive (status ${opened.failure.status}).`),
    );

  const ask = <A>(request: HttpClientRequest.HttpClientRequest, data: Schema.Codec<A, unknown>) =>
    Effect.flatMap(send(request), Http.json(data));

  const order = (request: HttpClientRequest.HttpClientRequest) => Effect.asVoid(send(request));

  /** Everything that a list holds, page by page. */
  const all = <A>(path: string, item: Schema.Codec<A, unknown>, urlParams: Readonly<Record<string, string>> = {}) => {
    const Page = Schema.Struct({ items: Schema.Array(item), total: Schema.Int });
    const from = (read: ReadonlyArray<A>): Effect.Effect<ReadonlyArray<A>, Failure.ModuleError> =>
      Effect.flatMap(
        ask(get(path, { urlParams: { ...urlParams, offset: `${read.length}`, limit: `${pageSize}` } }), Page),
        ({ items, total }) => {
          const now = [...read, ...items];
          return Array.isReadonlyArrayEmpty(items) || now.length >= total ? Effect.succeed(now) : from(now);
        },
      );
    return from([]);
  };

  const org = (id: string) => ask(get(at`/orgs/${id}`), Org);

  return { all, ask, main, open, order, org, send };
};

type Connection = ReturnType<typeof connect>;

/**
 * Makes the owner of a new organization: a login with the address of the
 * customer, who may have one already. A login opens all organizations that it
 * is in, so it has to be the customer's, and `Panel.personFor` makes an
 * organization only for an address that is.
 */
const ownerOf = Effect.fn("Enhance.ownerOf")(function* (
  { all, ask, main, order, send }: Connection,
  orgId: string,
  owner: Panel.Owner,
  password: Redacted.Redacted,
) {
  const made = yield* send(
    post("/logins", { urlParams: { orgId } }).pipe(
      bodyJsonUnsafe({ email: owner.email, password: Redacted.value(password), name: owner.name }),
    ),
    [409],
  );
  const loginId =
    made.status === 409
      ? yield* Effect.flatMap(all(at`/v2/orgs/${main}/customers/logins`, Login), (logins) =>
          Option.match(
            Array.findFirst(logins, ({ email }) => isOf(owner.email)(email)),
            {
              onNone: () => Failure.refused("Enhance has a login with this address, but not among the customers."),
              onSome: ({ id }) => Effect.succeed(id),
            },
          ),
        )
      : (yield* Http.json(Made)(made)).id;
  const { id: memberId } = yield* ask(
    post(at`/orgs/${orgId}/members`).pipe(bodyJsonUnsafe({ loginId, roles: ["Owner"] })),
    Made,
  );
  yield* order(put(at`/orgs/${orgId}/owner`).pipe(bodyJsonUnsafe({ memberId })));
  return yield* order(patch(at`/orgs/${orgId}`).pipe(bodyJsonUnsafe({ locale: locales[owner.language] })));
});

/** Makes an organization for a customer. */
const addCustomer = Effect.fn("Enhance.addCustomer")(function* (
  connection: Connection,
  { owner, password }: Panel.Account,
) {
  const { ask, main, order } = connection;
  const { id } = yield* ask(
    post(at`/orgs/${main}/customers`).pipe(bodyJsonUnsafe({ name: owner.company || owner.name })),
    Made,
  );
  // An organization without its owner would not be found again.
  yield* ownerOf(connection, id, owner, password).pipe(
    Effect.tapError(() => Effect.ignore(order(del(at`/orgs/${id}`, { urlParams: { force: "true" } })))),
  );
  return id;
});

/** The organization of a customer, which is made with the first service. */
const customerOf = Effect.fn("Enhance.customerOf")(function* (connection: Connection, account: Panel.Account) {
  const { all, main } = connection;
  const customers = Array.filter(yield* all(at`/orgs/${main}/customers`, Org), isActive);
  const idOf = (wanted: (customer: Org) => boolean) =>
    Effect.succeed(Option.map(Array.findFirst(customers, wanted), ({ id }) => id));
  return yield* Panel.personFor(account, {
    named: idOf(({ ownerEmail }) => isOf(account.owner.email)(ownerEmail)),
    known: (orgId) => idOf(({ id }) => id === orgId),
    name: Function.identity,
    add: addCustomer(connection, account),
  });
});

const listedOf = (
  customer: Org,
  { id, planName, suspendedBy }: typeof Subscription.Type,
  website: Option.Option<Website>,
  names: ReadonlyMap<string, string>,
): Panel.Listed => ({
  id: `${id}`,
  username: customer.ownerEmail ?? "",
  domain: Option.match(website, { onNone: () => null, onSome: ({ domain }) => Panel.hostIn(domain.domain) }),
  name: customer.owner ?? customer.name,
  company: "",
  email: Panel.emailIn(customer.ownerEmail ?? ""),
  plan: planName,
  ip: Option.match(
    Option.flatMap(website, ({ serverIps = [] }) => Array.findFirst(serverIps, ({ isPrimary }) => isPrimary)),
    { onNone: () => "", onSome: ({ ip }) => ip },
  ),
  suspended: suspendedBy !== undefined || customer.suspendedBy !== undefined,
  since: Panel.dayIn(String.slice(0, 10)(customer.createdAt)),
  // The main organization is no customer, so that its own customers have no reseller.
  reseller: customer.parentId === undefined ? null : (names.get(customer.parentId) ?? null),
  data: { orgId: customer.id, subscriptionId: `${id}` },
});

const accountsOf = Effect.fn("Enhance.accounts")(function* (http: Http.Http["Service"], server: Panel.Reached) {
  const { all, main } = connect(http, server);
  const customers = Array.filter(yield* all(at`/orgs/${main}/customers`, Org, { recursive: "true" }), isActive);
  const websites = yield* all(at`/orgs/${main}/websites`, Website, {
    recursion: "infinite",
    kind: "normal",
    showDeleted: "false",
  });
  const names = new Map(Array.map(customers, ({ id, name }) => [id, name] as const));
  const subscribed = yield* Effect.forEach(
    customers,
    (customer) =>
      Effect.map(all(at`/orgs/${customer.id}/subscriptions`, Subscription), (subscriptions) =>
        Array.map(Array.filter(subscriptions, isActive), (subscription) =>
          listedOf(
            customer,
            subscription,
            Array.findFirst(websites, ({ subscriptionId }) => subscriptionId === subscription.id),
            names,
          ),
        ),
      ),
    { concurrency: 5 },
  );
  return Array.flatten(subscribed);
});

const packageOf = ({ name, resources = [] }: typeof Plan.Type): Panel.Package => {
  const totalOf = (resource: string) =>
    Option.getOrUndefined(
      Option.map(
        Array.findFirst(resources, (one) => one.name === resource),
        ({ total = null }) => total,
      ),
    );
  const mostOf = (resource: string) => {
    const total = totalOf(resource);
    return Predicate.isNumber(total) ? sizeOf(total) : total;
  };
  return {
    name,
    limits: {
      disk: mostOf("diskspace"),
      traffic: mostOf("transfer"),
      websites: totalOf("websites"),
      mailboxes: totalOf("mailboxes"),
      databases: totalOf("mysqlDbs"),
    },
  };
};

export const enhance = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 443,
  usernameLength: 16,
  oneUser: true,
  plan: "plan",
  languages: spoken,
  options: ["plan"],
  driver: Effect.map(Http.Http, (http) => ({
    test: (server) => Effect.asVoid(connect(http, server).org(server.username)),
    accounts: (server) => accountsOf(http, server),
    packages: (server) =>
      Effect.map(connect(http, server).all(at`/orgs/${server.username}/plans`, Plan), Array.map(packageOf)),
    open: (server, settings) => {
      const connection = connect(http, server);
      const { all, ask, main, open, order, org, send } = connection;

      const planIdOf = Effect.fn("Enhance.planIdOf")(function* ({ options }: Panel.Account) {
        const name = options["plan"] || settings.plan;
        const found = Array.findFirst(yield* all(at`/orgs/${main}/plans`, Plan), (plan) => plan.name === name);
        return Option.isSome(found) ? found.value.id : yield* Failure.refused(`Enhance has no plan named ${name}.`);
      });

      const subscribe = (orgId: string, subscription: string, changes: object) =>
        order(patch(at`/orgs/${orgId}/subscriptions/${subscription}`).pipe(bodyJsonUnsafe(changes)));

      /** The website that a service is about, and where the API has it. */
      const websiteOf = Effect.fn("Enhance.websiteOf")(function* (account: Panel.Held) {
        const { orgId, subscription } = yield* placeOf(account);
        const own = Array.filter(
          yield* all(at`/orgs/${orgId}/websites`, Website),
          ({ subscriptionId }) => `${subscriptionId}` === subscription,
        );
        // A plan can allow more websites than the one that the service is about.
        const website = Option.orElse(
          Array.findFirst(own, ({ domain }) => domain.domain === account.domain),
          () => Array.head(own),
        );
        if (Option.isNone(website)) return yield* Failure.refused("The subscription has no website in Enhance.");
        return {
          path: at`/orgs/${orgId}/websites/${website.value.id}`,
          subscription: at`/orgs/${orgId}/subscriptions/${subscription}`,
          website: website.value,
        };
      });

      /** Where the API has the backups of the website of a service, and what goes on there. */
      const backupsOf = Effect.fn("Enhance.backupsOf")(function* (account: Panel.Held) {
        const {
          path,
          website: { id },
        } = yield* websiteOf(account);
        return {
          path: `${path}/backups`,
          keys: `${path}/ssh/keys`,
          status: `${path}/status/backup`,
          packed: at`/websites/${id}/backup/download`,
          databases: `${path}/mysql-dbs`,
        };
      });

      /**
       * Enhance answers only once all is done, which can take longer than wsctl waits. So whatever goes on there after
       * that is what was asked for.
       */
      const begin = (request: HttpClientRequest.HttpClientRequest, status: string, action: string) =>
        order(request).pipe(
          Effect.catchIf(
            ({ reason }) => reason === "Unreachable",
            (trouble) =>
              Effect.flatMap(send(get(status), [404]), (answer) =>
                Effect.flatMap(
                  answer.status === 404 ? Effect.succeedNone : Effect.option(Http.json(Going)(answer)),
                  (now) =>
                    Option.exists(now, (going) => going.action === action) ? Effect.void : Effect.fail(trouble),
                ),
              ),
          ),
        );

      /** All websites of a subscription, those among them where changes are tried out as well. */
      const websitesOf = (orgId: string, subscription: string) =>
        Effect.map(
          Effect.forEach(["normal", "staging"], (kind) =>
            all(at`/orgs/${orgId}/websites`, Website, { kind, showDeleted: "false" }),
          ),
          (kinds) => Array.filter(Array.flatten(kinds), ({ subscriptionId }) => `${subscriptionId}` === subscription),
        );

      /** The subscription that an earlier attempt made for a service in an organization. */
      const madeIn = (orgId: string, { id }: Panel.Held) =>
        Effect.map(
          all(at`/orgs/${orgId}/subscriptions`, Subscription),
          Array.findFirst((subscription) => isActive(subscription) && subscription.friendlyName === id),
        );

      /** Subscribes an organization to a plan for a service, unless an earlier attempt has. */
      const subscribed = Effect.fn("Enhance.subscribed")(function* (
        orgId: string,
        account: Panel.Held,
        planId: number,
      ) {
        const made = yield* madeIn(orgId, account);
        if (Option.isSome(made)) return made.value.id;
        const request = post(at`/orgs/${main}/customers/${orgId}/subscriptions`);
        return (yield* ask(request.pipe(bodyJsonUnsafe({ planId, friendlyName: account.id })), Numbered)).id;
      });

      /** The owner of the organization of a service. */
      const ownedBy = Effect.fn("Enhance.ownedBy")(function* (account: Panel.Held) {
        const { orgId } = yield* placeOf(account);
        const { ownerId, ownerLoginId } = yield* org(orgId);
        return ownerId === undefined || ownerLoginId === undefined
          ? yield* Failure.refused("The organization of the service has no owner in Enhance.")
          : { orgId, member: ownerId, login: ownerLoginId };
      });

      return {
        earlier: Effect.fn("Enhance.earlier")(function* (account) {
          const customers = Array.filter(yield* all(at`/orgs/${main}/customers`, Org), isActive);
          const theirs = Array.filter(
            customers,
            ({ id, ownerEmail }) => isOf(account.owner.email)(ownerEmail) || Array.contains(account.users, id),
          );
          const made = yield* Effect.forEach(theirs, ({ id }) =>
            Effect.map(
              madeIn(id, account),
              Option.map((subscription) => ({ ...createdAs(account, id, subscription.id), isUserKnown: true })),
            ),
          );
          return Option.firstSomeOf(made);
        }),
        create: Effect.fn("Enhance.create")(function* (account) {
          const planId = yield* planIdOf(account);
          const { isUserKnown, person: orgId } = yield* customerOf(connection, account);
          const subscriptionId = yield* subscribed(orgId, account, planId);
          const { domain } = account;
          if (domain !== null) {
            yield* Panel.once(
              ask(post(at`/orgs/${orgId}/websites`).pipe(bodyJsonUnsafe({ domain, subscriptionId })), Made),
              Effect.map(
                all(at`/orgs/${orgId}/websites`, Website, { subscriptionId: `${subscriptionId}` }),
                Array.some((website) => website.domain.domain === domain),
              ),
            );
          }
          return { ...createdAs(account, orgId, subscriptionId), isUserKnown };
        }),
        // Its websites go to a subscription of the new organization, with their mail and their databases.
        handOver: Effect.fn("Enhance.handOver")(function* (account) {
          const { orgId: before, subscription } = yield* placeOf(account);
          const { isUserKnown, person: orgId } = yield* customerOf(connection, account);
          if (orgId === before) return { ...createdAs(account, orgId, subscription), isUserKnown };
          const old = at`/orgs/${before}/subscriptions/${subscription}`;
          const answer = yield* send(get(old), [404]);
          const left = answer.status === 404 ? undefined : yield* Http.json(Subscribed)(answer);
          if (left === undefined || !isActive(left)) {
            // An earlier attempt has come this far, and its answer got lost.
            const made = yield* madeIn(orgId, account);
            return Option.isSome(made)
              ? { ...createdAs(account, orgId, made.value.id), isUserKnown }
              : yield* Failure.refused("The subscription of the service does not exist any more in Enhance.");
          }
          const subscriptionId = yield* subscribed(orgId, account, left.planId);
          yield* Effect.forEach(
            yield* websitesOf(before, subscription),
            ({ id }) =>
              order(patch(at`/orgs/${before}/websites/${id}`).pipe(bodyJsonUnsafe({ orgId, subscriptionId }))),
            { discard: true },
          );
          if (left.suspendedBy !== undefined) yield* subscribe(orgId, `${subscriptionId}`, { isSuspended: true });
          // A subscription takes what is still in it along when it is deleted.
          if (Array.isReadonlyArrayNonEmpty(yield* websitesOf(before, subscription)))
            return yield* Failure.refused("Enhance has left a website with the organization that it was to leave.");
          // Without force, Enhance only marks it as deleted.
          yield* send(del(old), [404]);
          return { ...createdAs(account, orgId, subscriptionId), isUserKnown };
        }),
        // Enhance keeps no reason.
        suspend: Effect.fn("Enhance.suspend")(function* (account) {
          const { orgId, subscription } = yield* placeOf(account);
          yield* subscribe(orgId, subscription, { isSuspended: true });
        }),
        unsuspend: Effect.fn("Enhance.unsuspend")(function* (account) {
          const { orgId, subscription } = yield* placeOf(account);
          yield* subscribe(orgId, subscription, { isSuspended: false });
        }),
        // The organization stays with its owner, who may have other services.
        terminate: Effect.fn("Enhance.terminate")(function* (account) {
          const { orgId, subscription } = yield* placeOf(account);
          yield* send(del(at`/orgs/${orgId}/subscriptions/${subscription}`, { urlParams: { force: "true" } }), [404]);
        }),
        change: Effect.fn("Enhance.change")(function* (account) {
          const { orgId, subscription } = yield* placeOf(account);
          yield* subscribe(orgId, subscription, { planId: yield* planIdOf(account) });
        }),
        // The password is that of the owner, for all services of the customer.
        setPassword: Effect.fn("Enhance.setPassword")(function* (account) {
          const { login } = yield* ownedBy(account);
          yield* order(
            put(at`/v2/logins/${login}/password`).pipe(
              bodyJsonUnsafe({ newPassword: Redacted.value(account.password) }),
            ),
          );
        }),
        // It lists only the keys that were added through it, and says nothing of whether the website has SSH.
        keys: {
          all: Effect.fn("Enhance.keys")(function* (account) {
            const { keys } = yield* backupsOf(account);
            const { items } = yield* ask(get(keys), Keys);
            return Array.map(items, ({ createdAt, id, name = "", value }) => ({
              id,
              name,
              addedAt: createdAt,
              said: { key: value },
            }));
          }),
          add: Effect.fn("Enhance.addKey")(function* (account, { key, name }) {
            const { keys } = yield* backupsOf(account);
            yield* order(post(keys).pipe(bodyJsonUnsafe({ value: key, name })));
          }),
          remove: Effect.fn("Enhance.removeKey")(function* (account, id) {
            const { keys } = yield* backupsOf(account);
            yield* send(del(`${keys}/${encodeURIComponent(id)}`), [404]);
          }),
        },
        usage: Effect.fn("Enhance.usage")(function* (account) {
          const { orgId, subscription } = yield* placeOf(account);
          const path = at`/orgs/${orgId}/subscriptions/${subscription}`;
          const [{ resources }, traffic] = yield* Effect.all(
            [
              ask(get(path), Using),
              // Without that it can be what was so half a day ago, and a month would end without its last hours.
              ask(get(`${path}/bandwidth`, { urlParams: { refreshCache: "true" } }), Schema.Int),
            ],
            { concurrency: "unbounded" },
          );
          const of = (name: string) => Option.getOrUndefined(Array.findFirst(resources, (one) => one.name === name));
          const mostOf = (total: number | undefined) => (total === undefined ? null : sizeOf(total));
          const countOf = (name: string) => {
            const found = of(name);
            return found && { used: found.usage, limit: found.total ?? null };
          };
          const disk = of("diskspace");
          return {
            disk: disk && { used: sizeOf(disk.usage), limit: mostOf(disk.total) },
            traffic: { used: sizeOf(traffic), limit: mostOf(of("transfer")?.total) },
            websites: countOf("websites"),
            mailboxes: countOf("mailboxes"),
            databases: countOf("mysqlDbs"),
          };
        }),
        tools: toolsOf({ ask, order }, websiteOf),
        // It tells only the databases by themselves, and all else in one number.
        space: Effect.fn("Enhance.space")(function* (account) {
          const { databases: path } = yield* backupsOf(account);
          const { items } = yield* ask(get(path), Databases);
          const eachDatabase = Array.map(items, ({ name, size = 0 }) => ({ name, megabytes: megabytesOf(size) }));
          return {
            files: null,
            mail: null,
            databases: Number.sumAll(Array.map(eachDatabase, Struct.get("megabytes"))),
            eachDatabase,
            folders: null,
          };
        }),
        backups: {
          all: Effect.fn("Enhance.backups")(function* (account) {
            const { path } = yield* backupsOf(account);
            const { items } = yield* ask(get(path), Backups);
            return {
              backups: Array.flatMap(items, ({ finishedAt, id, size, startedAt, ...item }) => {
                const parts = wholeIn(item);
                const { emailsSize, filesSize, mysqlDbsSize } = item;
                return finishedAt === undefined || Array.isReadonlyArrayEmpty(parts)
                  ? []
                  : [
                      {
                        id: `${id}`,
                        madeAt: startedAt,
                        parts,
                        megabytes: size === undefined ? null : megabytesOf(size),
                        partMegabytes: {
                          ...(filesSize !== undefined && { files: megabytesOf(filesSize) }),
                          ...(mysqlDbsSize !== undefined && { databases: megabytesOf(mysqlDbsSize) }),
                          ...(emailsSize !== undefined && { mail: megabytesOf(emailsSize) }),
                        },
                      } satisfies Panel.SiteBackup,
                    ];
              }),
              most: null,
            };
          }),
          make: Effect.fn("Enhance.makeBackup")(function* (account) {
            const { path, status } = yield* backupsOf(account);
            yield* begin(
              post(path, { urlParams: { includeEmails: "true" } }).pipe(bodyJsonUnsafe({})),
              status,
              "backup",
            );
          }),
          // It streams the website as it is now, and gives out none of the backups that it keeps.
          pack: Effect.fn("Enhance.pack")(function* (account, content) {
            const { packed } = yield* backupsOf(account);
            const kind = { website: "website", mail: "email" }[content];
            return {
              name: `${account.domain ?? account.username}-${kind}.tar.gz`,
              content: yield* open(get(packed, { urlParams: { backupDownloadKind: kind } })),
            };
          }),
          restoring: {
            always: [],
            // The description of its API does not say that any comes back.
            passwords: [],
            restore: Effect.fn("Enhance.restore")(function* (account, id, parts) {
              const { path, status } = yield* backupsOf(account);
              const one = `${path}/${encodeURIComponent(id)}`;
              const { emails = [] } = Array.contains(parts, "mail") ? yield* ask(get(one), Mailboxes) : {};
              const chosen = {
                restoreFiles: Array.contains(parts, "files"),
                restoreEmails: emails,
                // Without a word about them all databases come back, and with an empty list none.
                ...(!Array.contains(parts, "databases") && { restoreDatabases: [], restorePostgresqlDatabases: [] }),
              };
              yield* begin(put(one).pipe(bodyJsonUnsafe(chosen)), status, "restore");
            }),
            restored: Effect.fn("Enhance.restored")(function* (account, id, since) {
              const { path } = yield* backupsOf(account);
              const answer = yield* send(get(`${path}/${encodeURIComponent(id)}/restore_status`), [404]);
              if (answer.status === 404) return "running";
              const { finishedAt, startedAt, ...item } = yield* Http.json(Restored)(answer);
              if (
                finishedAt === undefined ||
                DateTime.isLessThan(startedAt, DateTime.subtractDuration(since, behind))
              ) {
                return "running";
              }
              return Array.contains([item.homeDirStatus, item.mysqlDbsStatus, item.emailsStatus], "failed")
                ? "failed"
                : "done";
            }),
          },
        },
        login: Effect.fn("Enhance.login")(function* (account) {
          const { member, orgId } = yield* ownedBy(account);
          return yield* ask(get(at`/orgs/${orgId}/members/${member}/sso`), Link);
        }),
      };
    },
  })),
});
