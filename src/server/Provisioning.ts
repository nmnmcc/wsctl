/**
 * What is done to the account of a service at its panel.
 *
 * Each action has three steps. A transaction decides whether it is to be done
 * and writes down whatever a repeated attempt must find again, such as the
 * name of the account. Then the panel is asked. When it has confirmed, a
 * second transaction records what that means. So the records never claim what
 * the panel did not do, and an action that broke off can be done again.
 */
import { eq } from "drizzle-orm";
import {
  Array,
  DateTime,
  Effect,
  Function,
  HashSet,
  Number,
  Option,
  Order,
  pipe,
  Predicate,
  Record,
  Redacted,
  Result,
  Schema,
  String,
  Struct,
} from "effect";

import { doneAs, HandAction, type ServiceAction } from "#domain/Activity";
import { NotFound } from "#domain/Errors";
import type { CustomerId, InvoiceId, IpAssignmentId, ServerId, ServiceId } from "#domain/Ids";
import { LoggedValue } from "#domain/Logged";
import type { ReverseName } from "#domain/Machines";
import type {
  AllowedAction,
  DeedDone,
  DeedOrder,
  MachineAction,
  MachineConnection,
  ModuleName,
  PanelName,
  Shortcut,
} from "#domain/Modules";
import {
  type Filling,
  isFull,
  type Room,
  type ServerAccess,
  type ServerConnection,
  type ServerTrial,
  type ServerTrouble,
  takenOf,
} from "#domain/Servers";
import {
  type ByHandInput,
  deletionOn,
  type PanelAbilities,
  type PanelStanding,
  PanelWork,
  type PasswordChange,
  type SetupInput,
  type StaffSuspension,
} from "#domain/Services";
import { SiteTool } from "#domain/SiteTools";
import { inOrder, type SpaceRead } from "#domain/Space";
import { Suspension } from "#domain/Suspension";
import type { HostName } from "#domain/Text";
import {
  isLiveService,
  isOpenService,
  isRunningService,
  LiveServiceStatus,
  type ServiceStatus,
} from "#domain/Vocabulary";
import type { Messages } from "#localization/Messages";

import { Actor, asCustomer, byStaff, columns } from "./Actor.ts";
import * as CustomFields from "./CustomFields.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Search from "./database/Search.ts";
import * as Endings from "./Endings.ts";
import * as HandWork from "./HandWork.ts";
import * as IpRanges from "./IpRanges.ts";
import { mailCustomer, provision } from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import { invoiceOf, reference as referenceOf, refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { isConfirmed, isReached, proof } from "./Logins.ts";
import * as Metering from "./Metering.ts";
import { type Concern, logged, panelInUse } from "./Modules.ts";
import { untrusted } from "./modules/Http.ts";
import { isRefusal, type ModuleError, unsupported } from "./modules/ModuleError.ts";
import type * as Panel from "./modules/Panel.ts";
import { ports, Probe } from "./modules/Probe.ts";
import {
  Account,
  asked,
  audit,
  auditAccount,
  inquiry,
  known,
  ofAccount,
  Office,
  officeWording,
  operation,
  withAccount,
} from "./Operation.ts";
import * as OwnNameservers from "./OwnNameservers.ts";
import * as PanelChoices from "./PanelChoices.ts";
import * as PanelLinks from "./PanelLinks.ts";
import * as PanelPackages from "./PanelPackages.ts";
import * as PanelUsers from "./PanelUsers.ts";
import * as PasswordLinks from "./PasswordLinks.ts";
import * as PlannedChanges from "./PlannedChanges.ts";
import * as Registry from "./plugins/Registry.ts";
import * as Reach from "./Reach.ts";
import * as RelocationRecords from "./RelocationRecords.ts";
import { isOfOwnNetwork } from "./security/Reach.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";
import * as Servers from "./Servers.ts";
import * as Services from "./Services.ts";
import { hasOneUser, holdsAccount, ofSameUser, otherHolder } from "./SharedAccounts.ts";
import { termsOf } from "./Terms.ts";
import * as Unreached from "./Unreached.ts";

/** A service and whose it is. One that belongs to someone else is not found. */
export interface Subject {
  readonly customerId: CustomerId;
  readonly id: ServiceId;
}

type Server = typeof tables.servers.$inferSelect;

/** What a driver learns of a server. */
const serverOf = Effect.fnUntraced(function* ({ secret, ...server }: Server) {
  const vault = yield* Vault;
  return {
    ...Struct.pick(server, ["hostname", "ip", "port", "verified", "fingerprint", "username", "nameservers"]),
    secret: yield* vault.open("server", secret),
  } satisfies Panel.Server;
});

/** An add-on that is about to be switched on or off at the account of its service. */
interface Switched {
  readonly id: ServiceId;
  readonly isOn: boolean;
}

/** What the running add-ons of a service set at its account. Of several for one setting, their numbers are added up. */
const featuresOf = Effect.fnUntraced(function* (service: Services.Service, switched: Switched | undefined) {
  const { read } = yield* Database;
  const addons = yield* read.query.services.findMany({
    columns: { id: true, quantity: true, status: true },
    where: { parentId: service.id },
    with: { product: { columns: { feature: true } } },
    orderBy: { id: "asc" },
  });
  const running = Array.flatMap(addons, ({ id, product, quantity, status }) =>
    (id === switched?.id ? switched.isOn : isRunningService(status)) && Predicate.isNotNullish(product?.feature)
      ? [{ ...product.feature, quantity }]
      : [],
  );
  return Record.map(
    Array.groupBy(running, ({ key }) => key),
    (same) => Array.lastNonEmpty(same).value || `${Number.sumAll(Array.map(same, Struct.get("quantity")))}`,
  );
});

/** Every setting that something could change that can be had with a product, as it is if the customer has nothing of it. */
const unchosenOf = Effect.fnUntraced(function* ({ productId }: Services.Service) {
  const { read } = yield* Database;
  if (Predicate.isNull(productId)) return {};
  const { addons, optionGroups } = yield* known(
    read.query.products.findFirst({
      columns: {},
      where: { id: productId },
      with: {
        addons: { columns: { feature: true } },
        optionGroups: { columns: {}, with: { options: { columns: { moduleKey: true }, where: { kind: "toggle" } } } },
      },
    }),
  );
  const keys = [
    ...Array.map(Array.flatMap(optionGroups, Struct.get("options")), Struct.get("moduleKey")),
    ...Array.map(addons, ({ feature }) => feature?.key ?? ""),
  ];
  return Record.fromEntries(Array.map(Array.filter(keys, String.isNonEmpty), (key) => [key, ""] as const));
});

/** Which account a service has at its panel. */
export const heldOf = ({ domain, id, moduleData, username }: Services.Service): Panel.Held => ({
  id,
  domain,
  username,
  data: moduleData,
});

/**
 * A panel as far as whoever acts may use it. Where a customer is one user, whoever gets into that user or chooses its
 * password gets to all that is theirs. So whoever gets to one website only does neither there, and nobody does as long as
 * that is the user of another customer.
 */
const openPanel = Effect.fnUntraced(function* (
  module: string,
  server: Server,
  settings: Schema.Json,
  awaitsUser: boolean,
) {
  const { driver, nature } = yield* Registry.panelOf(module);
  const all: Panel.Panel = yield* driver.open(yield* serverOf(server), settings);
  const isKept = awaitsUser || (nature.oneUser && Predicate.isNotNull(yield* Reach.OnlyWebsite));
  const panel: Panel.Panel = isKept ? Struct.omit(all, ["login", "newPassword", "setPassword"]) : all;
  return panel;
});

/**
 * A service with its panel. A service without a module or a server is at no
 * panel: there is nothing to do for it, or staff do it.
 */
export const panelOf = Effect.fnUntraced(function* <
  S extends Pick<Services.Service, "awaitsUser" | "productId" | "serverId">,
>(service: S) {
  const { read } = yield* Database;
  const product = yield* Services.productOf(service);
  const { module, moduleSettings } = product ?? { module: null, moduleSettings: {} };
  const server = Predicate.isNull(service.serverId)
    ? undefined
    : yield* read.query.servers.findFirst({ where: { id: service.serverId } });
  const place =
    server === undefined || Predicate.isNull(module)
      ? undefined
      : {
          module,
          serverId: server.id,
          panel: yield* openPanel(module, server, moduleSettings, service.awaitsUser),
        };
  return { service, place, byHand: Services.isWorkOfStaff(product) };
});

/**
 * The panel of a service, for whoever wants to know what it can do and asks nothing of it. There is none as long as it
 * cannot be opened, such as after the secret of its server was lost, so that all else about the service is still there.
 */
export const panelNow = (service: Parameters<typeof panelOf>[0]) =>
  panelOf(service).pipe(
    Effect.map(({ place }) => place),
    Effect.catchTag(["ModuleError", "Refused"], () => Effect.undefined),
  );

/** What the options of a service and its add-ons set, each by the name that the product gives it. */
export const settingsOf = Effect.fnUntraced(function* (service: Services.Service, switched?: Switched) {
  const product = (yield* Services.productOf(service)) ?? null;
  return {
    ...(yield* unchosenOf(service)),
    ...(yield* PanelChoices.options(service, product)),
    ...(yield* featuresOf(service, switched)),
  };
});

/** The account of a service as its panel has to make it. */
export const accountOf = Effect.fnUntraced(function* (service: Services.Service, switched?: Switched) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const owner = (yield* read.query.users.findFirst({ ...proof, where: { id: customer.ownerId } })) ?? null;
  return {
    ...heldOf(service),
    owner: {
      ...Struct.pick(customer, ["name", "company", "email"]),
      language: service.language ?? customer.language,
      isConfirmed: isConfirmed(customer.email, owner),
      isProven: isReached(customer.email, owner),
      country: customer.address?.country ?? null,
    },
    password: Option.getOrElse(yield* Services.keptPassword(service), () => Redacted.make("")),
    sshKey: service.sshKey,
    quantity: service.quantity,
    options: yield* settingsOf(service, switched),
    addresses: yield* IpRanges.of(service.id),
    users: Predicate.isNull(service.serverId) ? [] : yield* PanelUsers.of(service.serverId, customer.id),
    claim: Predicate.isNull(service.serverId)
      ? () => Effect.succeed(true)
      : yield* PanelUsers.claimFor(service.serverId, customer.id),
    fields: yield* CustomFields.secretsOf(service),
  } satisfies Panel.Account;
});

const noAddresses: ReadonlyArray<IpAssignmentId> = [];

/** A service with its panel and with all that this has to know to do something. */
const placeOf = Effect.fnUntraced(function* (service: Services.Service, switched?: Switched) {
  return { ...(yield* panelOf(service)), account: yield* accountOf(service, switched), surplus: noAddresses };
});

/** The same for what makes or changes its account, with the addresses that it is to have from then on. */
const fittedOf = Effect.fnUntraced(function* (service: Services.Service, switched?: Switched) {
  const found = yield* placeOf(service, switched);
  const { account, place } = found;
  const count = yield* place?.panel.addressCount?.(account) ?? Effect.undefined;
  if (place === undefined || count === undefined) return found;
  const { addresses, surplus } = yield* IpRanges.supply(service.id, place.serverId, count);
  return { ...found, account: { ...account, addresses }, surplus };
});

interface Action<A, E1, R1, E2, R2> {
  readonly name: ServiceAction;
  /** Whether the customer has what the service is for afterwards. Without it, that does not change. */
  readonly leaves?: "off" | "on";
  /** What the service is asked for as, if that is not what it is yet. It has to be recorded with the answer. */
  readonly becomes?: (service: Services.Service) => Services.Service;
  /** Refuses what the state of the service does not allow, and prepares the rest. */
  readonly begin: (service: Services.Service) => Effect.Effect<unknown, E1, R1>;
  readonly ask: (
    panel: Panel.Panel,
    account: Panel.Account,
    service: Services.Service,
  ) => Effect.Effect<A, ModuleError>;
  /** What counts as the answer if the service is at no panel. */
  readonly otherwise: A;
  /** Records the answer. The service may have changed since the action began. */
  readonly record: (service: Services.Service, answer: A) => Effect.Effect<unknown, E2, R2>;
}

/** The service whose account an add-on changes, if that is how the add-on is set up. */
const holderOf = Effect.fnUntraced(function* (service: Services.Service) {
  if (Predicate.isNull(service.parentId)) return undefined;
  const product = yield* Services.productOf(service);
  return Predicate.isNotNullish(product?.feature) ? yield* Services.serviceFrom(service.parentId) : undefined;
});

/** Whether an account is made or changed by an action, so that it gets the addresses that it is to have. */
const getsAddresses = (action: ServiceAction): boolean => action === "create" || action === "change";

/** What the panel is asked for a service: about its own account, or to change the one that it adds something to. */
const errandOf = Effect.fnUntraced(function* <A>(
  id: ServiceId,
  {
    name,
    leaves,
    becomes = Function.identity,
    ask,
    otherwise,
  }: Pick<Action<A, never, never, never, never>, "ask" | "becomes" | "leaves" | "name" | "otherwise">,
) {
  const service = becomes(yield* Services.serviceFrom(id));
  const holder = yield* holderOf(service);
  if (holder === undefined) {
    const { account, byHand, place, surplus } = yield* (getsAddresses(name) ? fittedOf : placeOf)(service);
    // Nobody has anything to do for a service that was never set up, unless this sets it up.
    const isAnything = name === "create" || isLiveService(service.status);
    return {
      account,
      surplus,
      place,
      action: name,
      ask: (panel: Panel.Panel) => ask(panel, account, service),
      byHand: byHand && isAnything ? service : undefined,
    };
  }
  const isOn = leaves === undefined ? isRunningService(service.status) : leaves === "on";
  // An account that is not there yet is created with what its running add-ons set.
  const isThere = isLiveService(holder.status);
  const { account, byHand, place, surplus } = yield* (isThere ? fittedOf : placeOf)(holder, { id, isOn });
  return {
    account,
    surplus,
    place: isThere ? place : undefined,
    action: "change" as const,
    ask: (panel: Panel.Panel) => Effect.as(panel.change(account), otherwise),
    byHand: byHand && isThere ? holder : undefined,
  };
});

const isHandAction = Schema.is(HandAction);

/** A call for a service, as the log says what it is about. */
export const about = (customerId: CustomerId, id: ServiceId, serverId: ServerId): Concern => ({
  customerId,
  matters: [
    { _tag: "Service", id },
    { _tag: "Server", id: serverId },
  ],
});

const carryOut = <A, E1, R1, E2, R2>({ customerId, id }: Subject, action: Action<A, E1, R1, E2, R2>) =>
  Effect.gen(function* () {
    const { begin, name, otherwise, record } = action;
    const errand = yield* operation(
      withAccount(customerId)(
        Effect.gen(function* () {
          const service = yield* Services.serviceOf(id);
          yield* RelocationRecords.requireAtRest([id, ...Array.fromNullishOr(service.parentId)]);
          yield* begin(service);
          return yield* errandOf(id, action);
        }),
      ),
    );
    const { account, place, surplus } = errand;
    const answer =
      place === undefined
        ? otherwise
        : yield* errand
            .ask(place.panel)
            .pipe(
              logged(
                place.module,
                errand.action,
                `${account.username} (${account.domain ?? id})`,
                about(customerId, id, place.serverId),
              ),
            );
    // Another customer may have taken it over in the meantime.
    yield* operation(
      Services.withOwnerOf(id)(
        Effect.gen(function* () {
          const service = yield* Services.serviceFrom(id);
          yield* record(service, answer);
          // Its machine does without them now.
          yield* IpRanges.takeBack(account.id, surplus);
          if (errand.byHand !== undefined && isHandAction(errand.action)) {
            yield* HandWork.ask(errand.byHand, errand.action);
          }
          yield* auditAccount({ _tag: doneAs[name], ...(yield* Services.reference(service)) });
        }),
      ),
    );
    return answer;
  });

/** Has the panel mark an account that it did not make for its service, if that was not done yet. */
const marked = Effect.fnUntraced(function* ({ customerId, id }: Subject) {
  const { place, service } = yield* inquiry(
    ofAccount(customerId)(Effect.flatMap(Services.serviceOf(id), (found) => panelOf(found))),
  );
  if (!service.awaitsMark) return;
  if (place?.panel.adopt !== undefined) {
    yield* place.panel
      .adopt(heldOf(service))
      .pipe(logged(place.module, "adopt", service.domain ?? id, about(customerId, id, place.serverId)));
  }
  yield* operation(Services.withOwnerOf(id)(Services.update(id, { awaitsMark: false })));
});

/**
 * Lets one at a time do something at the panel of a service. Whoever looks first at what is there, to count it or to put it
 * back, would else do so beside another one, and a panel counts for nobody who comes with the rights of the operator.
 */
export const singly = ({ id }: Pick<Subject, "id">) => exclusively(`service:${id}`);

/** Has the panel mark the account of a service that was taken over. */
export const markAccount = (subject: Subject) =>
  marked(subject).pipe(singly(subject), Effect.withSpan("Provisioning.markAccount"));

/** Does something to a service while nothing else is done to the account that it is about. */
const perform = <A, E1, R1, E2, R2>(subject: Subject, action: Action<A, E1, R1, E2, R2>) =>
  Effect.gen(function* () {
    const { holder, service } = yield* inquiry(
      ofAccount(subject.customerId)(
        Effect.gen(function* () {
          const found = yield* Services.serviceOf(subject.id);
          return { service: found, holder: yield* holderOf(found) };
        }),
      ),
    );
    const { awaitsMark, customerId, id } = holder ?? service;
    // The panel does nothing to an account without its mark.
    const marking = awaitsMark ? marked({ customerId, id }) : Effect.void;
    const acting = Effect.andThen(marking, carryOut(subject, action));
    return yield* holder === undefined ? acting : singly(holder)(acting);
  }).pipe(singly(subject), Effect.withSpan(`Provisioning.${action.name}`));

/**
 * A name for an account: what can be recognized of the domain, and a few
 * random characters, so that it meets no other account of the panel.
 */
export const usernameFor = Effect.fnUntraced(function* (
  { reservedPrefixes, usernameLength }: Panel.Nature,
  domain: string | null,
) {
  const plain = pipe(
    domain ?? "",
    String.replace(/^www\.(?=.*\.)/, ""),
    String.replace(/\..*/, ""),
    String.replaceAll(/^[^a-z]+|[^a-z0-9]/g, ""),
  );
  const { settings } = yield* Office;
  const isReserved = (name: string) =>
    String.isEmpty(name) || Array.some(reservedPrefixes, (prefix) => String.startsWith(prefix)(name));
  if (settings.accountNames === "random") {
    // It begins with a letter, as names of a domain do.
    const length = Math.min(8, usernameLength);
    const name = (yield* Tokens.text(1, Tokens.letters)) + (yield* Tokens.text(length - 1, Tokens.lettersAndDigits));
    return isReserved(name) ? String.slice(0, length)(`u${name}`) : name;
  }
  const suffix = yield* Tokens.text(4, Tokens.lettersAndDigits);
  return String.slice(0, usernameLength - suffix.length)(isReserved(plain) ? `u${plain}` : plain) + suffix;
});

/** Puts the servers with room in the order in which they take new services. */
const fillers: Readonly<
  Record<
    Filling,
    (
      roomy: ReadonlyArray<Candidate>,
      all: ReadonlyArray<Candidate>,
      latest: ServerId | undefined,
    ) => ReadonlyArray<Candidate>
  >
> = {
  emptiest: (roomy, all) => {
    const fewest = Order.mapInput(Order.Number, (candidate: Candidate) => takenOf(candidate));
    const isLimited = Array.every(all, ({ maxAccounts }) => Predicate.isNotNull(maxAccounts));
    const emptiest = Order.mapInput(Order.Number, (candidate: Candidate) =>
      Predicate.isNull(candidate.maxAccounts) ? 0 : takenOf(candidate) / Math.max(1, candidate.maxAccounts),
    );
    return Array.sort(roomy, isLimited ? Order.combine(emptiest, fewest) : fewest);
  },
  inTurn: (roomy, all, latest) => {
    const after = Array.findFirstIndex(all, ({ id }) => id === latest).pipe(Option.getOrElse(() => -1));
    const isLater = (candidate: Candidate) => all.indexOf(candidate) > after;
    return [...Array.filter(roomy, isLater), ...Array.filter(roomy, (candidate) => !isLater(candidate))];
  },
};

interface Candidate extends Room {
  readonly id: ServerId;
  readonly name: string;
  /** Whether its panel did not answer when it was last asked. */
  readonly isSilent: boolean;
}

/**
 * The preferred server if it has room, or else the one of the product's group that is next by the rule of the group. Those
 * whose panel does not answer come after all others: as long as there is no other, the work waits for one of them.
 */
export const nextServer = Effect.fn("Provisioning.nextServer")(function* (
  module: PanelName,
  group: string,
  preferred: ServerId | null,
) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { serverGroups } = tables;
  const found = yield* read.query.servers.findMany({
    where: { RAW: (server) => Search.given(Servers.isOpen(module, group, server)) },
    columns: { id: true, name: true, maxAccounts: true, maxStorage: true },
    extras: { accounts: ({ id }) => PanelPackages.accountsAt(read, id) },
    with: { ...PanelPackages.room, answers: { columns: { isAnswering: true }, where: { check: "panel" } } },
    orderBy: { createdAt: "asc", id: "asc" },
  });
  const candidates = Array.map(found, ({ answers, comparison, ...server }): Candidate => ({
    ...server,
    others: PanelPackages.othersIn(comparison),
    // What was known of a server before it was no longer watched says nothing of it now.
    isSilent: settings.watchServers && Array.some(answers, ({ isAnswering }) => isAnswering === false),
  }));
  const roomy = Array.filter(candidates, (candidate) => !isFull(candidate));
  const [answering, silent] = Array.partition(roomy, (candidate) =>
    candidate.isSilent ? Result.fail(candidate) : Result.succeed(candidate),
  );
  const [rule] = yield* read.select().from(serverGroups).where(eq(serverGroups.name, group));
  const nextOf = (some: ReadonlyArray<Candidate>) =>
    Option.orElse(
      Array.findFirst(some, ({ id }) => id === preferred),
      () => Array.head(fillers[rule?.filling ?? "emptiest"](some, candidates, rule?.latestServerId ?? undefined)),
    );
  return Option.orElse(nextOf(answering), () => nextOf(silent));
});

/** Takes the server that is next. Whoever wants one of the same servers meanwhile waits, so that none gets too many. */
const takeServer = Effect.fnUntraced(function* (module: PanelName, group: string, preferred: ServerId | null) {
  const writer = yield* Writer;
  const { serverGroups, servers } = tables;
  yield* writer
    .select({ id: servers.id })
    .from(servers)
    .where(Servers.isOpen(module, group))
    .orderBy(servers.id)
    .for("update");
  yield* writer
    .select({ name: serverGroups.name })
    .from(serverGroups)
    .where(eq(serverGroups.name, group))
    .for("update");
  const next = yield* nextServer(module, group, preferred);
  if (Option.isNone(next)) return yield* refuse("server_full");
  const { id } = next.value;
  if (id !== preferred) {
    yield* writer.update(serverGroups).set({ latestServerId: id }).where(eq(serverGroups.name, group));
  }
  return id;
});

/** Decides where the account will be and how it is signed in to. A repeated attempt finds the same. */
const assign = Effect.fnUntraced(function* (service: Services.Service) {
  const vault = yield* Vault;
  const product = yield* Services.productOf(service);
  if (product === undefined || Predicate.isNull(product.module)) return;
  const { nature } = yield* panelInUse(product.module);
  // An add-on is best at the server of the service that it is for.
  const preferred = Predicate.isNull(service.parentId)
    ? null
    : (yield* Services.serviceFrom(service.parentId)).serverId;
  yield* Services.update(service.id, {
    serverId: service.serverId ?? (yield* takeServer(product.module, product.serverGroup, preferred)),
    username: service.username === "" ? yield* usernameFor(nature, service.domain) : service.username,
    ...(Option.isNone(yield* Services.keptPassword(service)) && {
      password: yield* vault.seal("service", yield* madePassword),
    }),
  });
});

const allow = (isAllowed: boolean) => (isAllowed ? Effect.void : refuse("service_not_in_state"));

const allowFor = (action: ServiceAction) => (service: Services.Service) => allow(Services.isPossible(action, service));

/** Keeps how the panel calls the account of a service, and by what it finds it again. */
const holds = Effect.fnUntraced(function* (service: Services.Service, created: Panel.Created) {
  const { data, ip = "", isUserKnown = false, password, username } = created;
  const [other] = isUserKnown ? yield* ofSameUser({ ...service, username }) : [];
  yield* Services.update(service.id, {
    username,
    // One user has one password. If no other service tells it, an earlier attempt has made that user with this one.
    ...(other !== undefined && { password: other.password }),
    ...(password !== undefined && { password: yield* Vault.use((vault) => vault.seal("service", password)) }),
    // What staff have entered stays. Customers read it, and learn nothing of the network of the operator.
    ip: service.ip === "" && !isOfOwnNetwork(ip) ? ip : service.ip,
    moduleData: { ...service.moduleData, ...data },
  });
});

/** Records that a service has its account now, and tells the customer how to use it if that is wanted. */
const begins = Effect.fnUntraced(function* (
  service: Services.Service,
  created: Panel.Created | undefined,
  isWelcomed: boolean,
) {
  const { settings, today } = yield* Office;
  if (created !== undefined) yield* holds(service, created);
  const product = yield* Services.productOf(service);
  yield* Services.update(service.id, {
    status: Services.runningStatus(service),
    // The days that it lasts are counted from when the customer can use it.
    ...(service.endsOn === null ? yield* Services.lasting(today, product?.termDays ?? null) : {}),
  });
  yield* Metering.fromZero(service.id);
  yield* OwnNameservers.follow({ hostingId: service.id });
  if (Array.isReadonlyArrayNonEmpty(settings.panelLinks)) yield* provision(service.id, "links");
  yield* provision(service.id, "paidUntil");
  if (!isWelcomed) return;
  // Of a certificate there is nothing to tell but that its names are wanted, unless the operator tells it in other words.
  const isWanting = Predicate.isNotNullish(product?.certificate) && product.welcomeTemplateId === null;
  const _tag = isWanting ? "CertificateWanted" : "ServiceWelcome";
  yield* mailCustomer(service.customerId, { _tag, serviceId: service.id });
  yield* PasswordLinks.sendFirst(service);
});

interface Creation {
  readonly isWelcomed: boolean;
  /** What staff have corrected since it was tried the last time. */
  readonly corrected?: Services.Values;
}

/** Creates the account of a service that waits for it. */
export const create = (subject: Subject, { corrected, isWelcomed }: Creation) =>
  perform(subject, {
    name: "create",
    leaves: "on",
    begin: (service) =>
      Effect.gen(function* () {
        yield* allowFor("create")(service);
        if (corrected !== undefined) yield* Services.revise(service, corrected);
        yield* assign(yield* Services.serviceFrom(service.id));
      }),
    ask: (panel, account) => panel.create(account),
    otherwise: undefined,
    // The order may have been withdrawn while the panel was at work.
    record: (service, created) =>
      service.status === "pending" ? begins(service, created, isWelcomed) : provision(service.id, "terminateWithdrawn"),
  });

/** Whether the customer is told of it, if nobody says otherwise. */
const isToBeWelcomed = ({ customerId, id }: Subject) =>
  Effect.map(inquiry(ofAccount(customerId)(Services.serviceOf(id))), ({ isWelcomed }) => isWelcomed);

const createAsOrdered = (subject: Subject) =>
  Effect.flatMap(isToBeWelcomed(subject), (isWelcomed) => create(subject, { isWelcomed }));

/**
 * Has a service set up that waits for it. What nothing sets up but the staff goes on waiting: they are asked for it, once,
 * and say on its page when it is done.
 */
export const setUp = Effect.fn("Provisioning.setUp")(function* (subject: Subject) {
  const isLeft = yield* operation(
    withAccount(subject.customerId)(
      Effect.gen(function* () {
        const service = yield* Services.serviceOf(subject.id);
        yield* allowFor("create")(service);
        if (!(yield* Services.isByHand(service.id))) return false;
        if (service.leftToStaffAt !== null) return true;
        yield* Services.update(service.id, { leftToStaffAt: (yield* Office).now });
        yield* HandWork.ask(service, "create");
        return true;
      }),
    ),
  );
  if (!isLeft) yield* createAsOrdered(subject);
});

/** Tries once more to set up a service, with what staff have corrected. */
export const createAgain = Effect.fn("Provisioning.createAgain")(function* (
  subject: Subject,
  { isMailed, password, ...corrected }: SetupInput,
) {
  const isWelcomed = isMailed ?? (yield* isToBeWelcomed(subject));
  const vault = yield* Vault;
  const sealed = password === undefined ? {} : { password: yield* vault.seal("service", password) };
  yield* create(subject, { isWelcomed, corrected: { ...corrected, ...sealed } });
});

/** What the record of a service says once staff have told what they did by hand. */
const byHand = Effect.fnUntraced(function* (service: Services.Service, input: ByHandInput) {
  const { domain, nextDue, note, username } = input;
  if (nextDue !== undefined && service.nextDue === null) return yield* refuse("service_not_in_state");
  return {
    username: username === "" ? service.username : username,
    domain,
    notes: Array.join(
      Array.filter([service.notes, note], (part) => part !== ""),
      "\n",
    ),
    ...(nextDue === undefined ? {} : Services.dueOn(nextDue)),
  } satisfies Services.Values;
});

/**
 * Takes a service that waits as set up, because staff have made its account at the panel themselves. What the panel
 * knows to be the account of this service is kept with it, as its machines are found by that alone.
 */
export const createdByHand = Effect.fn("Provisioning.createdByHand")(
  function* (subject: Subject, input: ByHandInput) {
    const { customerId, id } = subject;
    const { account, place } = yield* inquiry(
      ofAccount(customerId)(
        Effect.gen(function* () {
          const service = yield* Services.serviceOf(id);
          yield* allowFor("create")(service);
          return yield* placeOf({ ...service, ...(yield* byHand(service, input)) });
        }),
      ),
    );
    const found =
      place === undefined
        ? Option.none()
        : yield* place.panel
            .earlier(account)
            .pipe(logged(place.module, "find", account.username, about(customerId, id, place.serverId)));
    yield* operation(
      withAccount(customerId)(
        Effect.gen(function* () {
          const service = yield* Services.serviceOf(id);
          yield* allowFor("create")(service);
          yield* Services.revise(service, yield* byHand(service, input));
          yield* begins(yield* Services.serviceFrom(id), Option.getOrUndefined(found), input.isMailed);
          yield* auditAccount({ _tag: doneAs.create, ...(yield* Services.reference(service)) });
        }),
      ),
    );
  },
  (effect, subject) => singly(subject)(effect),
);

/**
 * Whether the customer was billed for something that the service has, has not
 * paid, and is not to be spared. Of its time that is what has begun. What is
 * on an invoice that is on hold does not count, for whatever reason that is.
 */
const isOwedFor = Effect.fnUntraced(function* (service: Services.Service) {
  const { today } = yield* Office;
  const { customer } = yield* Account;
  const { id, overdueExempt, spareUntil } = service;
  const isSpared = overdueExempt || (Predicate.isNotNull(spareUntil) && today <= spareUntil);
  if (isSpared || (yield* termsOf(customer)).overdueExempt) return false;
  return Array.some(yield* Services.unpaidLines(id), (line) => {
    const since = Services.lateSince(service, line);
    const hasBegun = Predicate.isNull(line.periodStart) || line.periodStart < today;
    return Predicate.isNotNull(since) && since < today && hasBegun && Predicate.isNull(line.hold);
  });
});

/** Whether a service is to be suspended: for itself, or for an add-on that it does not run without. */
const isOverdue = Effect.fnUntraced(function* (service: Services.Service) {
  const { read } = yield* Database;
  const needed = yield* read.query.services.findMany({
    where: { parentId: service.id, status: { in: [...LiveServiceStatus.literals] }, product: { suspendsParent: true } },
  });
  return Array.some(yield* Effect.forEach([service, ...needed], isOwedFor), Boolean);
});

/** What becomes of the add-ons of a service when something is done to it. */
const withAddons = Effect.fnUntraced(function* (
  { id }: Services.Service,
  work: "suspendWithParent" | "unsuspendWithParent",
) {
  yield* Effect.forEach(yield* Services.addonsOf(id), (addon) => provision(addon.id, work), { discard: true });
});

/** Whether the service that an add-on is for is in a state. */
const isParent = Effect.fnUntraced(function* (
  { parentId }: Services.Service,
  fits: (status: ServiceStatus) => boolean,
) {
  return Predicate.isNotNull(parentId) && fits((yield* Services.serviceFrom(parentId)).status);
});

/** What staff decide beside the reason. What is suspended for anything else has none of it. */
type Terms = Pick<StaffSuspension, "isBilled" | "isMailed" | "remark" | "resumesOn">;
const usual: Terms = { isBilled: true, isMailed: true, remark: "", resumesOn: null };

const requireTerms = Effect.fnUntraced(function* (service: Services.Service, { isBilled, resumesOn }: Terms) {
  const { today } = yield* Office;
  if (resumesOn !== null && resumesOn <= today) return yield* refuse("resumption_too_early");
  return isBilled ? undefined : yield* Services.requirePaidOnce(service);
});

const maySuspend = Effect.fnUntraced(function* (service: Services.Service, { _tag: why }: Suspension) {
  if (why === "Overdue") {
    return (
      isRunningService(service.status) &&
      (yield* isOverdue(service)) &&
      !(yield* Unreached.isSpared(service.customerId))
    );
  }
  if (why === "Staff") return Services.isPossible("suspend", service);
  if (why === "Limit") return isRunningService(service.status) && (yield* Metering.isStopped(service.id));
  // What changes the account of its service stops with that. What is owed for is suspended for that.
  return (
    isRunningService(service.status) &&
    (yield* isParent(service, (status) => status === "suspended")) &&
    (yield* holderOf(service)) === undefined &&
    !(yield* isOwedFor(service))
  );
});

export const suspend = (subject: Subject, suspension: Suspension, terms = usual) =>
  Effect.gen(function* () {
    const { isBilled, isMailed, remark, resumesOn } = terms;
    const { messages } = yield* inquiry(officeWording);
    yield* perform(subject, {
      name: "suspend",
      leaves: "off",
      begin: (service) =>
        requireTerms(service, terms).pipe(Effect.andThen(maySuspend(service, suspension)), Effect.flatMap(allow)),
      ask: (panel, account) => panel.suspend(account, Suspension.match(suspension, messages.suspension)),
      otherwise: undefined,
      record: (service) =>
        Effect.gen(function* () {
          const { today } = yield* Office;
          // What has no time to pay for has none that could stand still.
          const isPaused = !isBilled && Predicate.isNotNull(service.nextDue);
          if (isPaused && Predicate.isNull(service.billingPausedOn)) yield* Services.pause(service);
          yield* Services.update(service.id, {
            status: "suspended",
            suspension,
            suspensionRemark: remark,
            resumesOn,
            billingPausedOn: isPaused ? (service.billingPausedOn ?? today) : null,
          });
          // The payment may have arrived while the panel was at work.
          if (suspension._tag === "Overdue" && !(yield* isOverdue(service))) {
            return yield* provision(service.id, "unsuspendPaid");
          }
          // The month may be over, or the limit another.
          if (suspension._tag === "Limit" && !(yield* Metering.isStopped(service.id))) {
            return yield* provision(service.id, "unsuspendLimit");
          }
          if (suspension._tag === "WithParent") {
            // So may its service run again.
            return (yield* isParent(service, isRunningService))
              ? yield* provision(service.id, "unsuspendWithParent")
              : undefined;
          }
          yield* withAddons(service, "suspendWithParent");
          return isMailed
            ? yield* mailCustomer(service.customerId, {
                _tag: suspension._tag === "Overdue" ? "SuspendedUnpaid" : "ServiceSuspended",
                serviceId: service.id,
              })
            : undefined;
        }),
    });
  });

/** Has the services suspended that an invoice of the account is for and that are late, before that happens by itself. */
export const suspendFor = Effect.fn("Provisioning.suspendFor")(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const invoice = yield* invoiceOf(id);
  const isBilled = { lines: { invoiceId: id } } as const;
  const billed = yield* read.query.services.findMany({
    where: { OR: [isBilled, { addons: { ...isBilled, product: { suspendsParent: true } } }] },
  });
  const late = yield* Effect.filter(billed, (service) => maySuspend(service, { _tag: "Overdue" }));
  if (Array.isReadonlyArrayEmpty(late)) return yield* refuse("services_not_late");
  yield* Effect.forEach(late, (service) => provision(service.id, "suspendOverdue"), { discard: true });
  return yield* auditAccount({ _tag: "SuspensionOrdered", ...referenceOf(invoice) });
});

/**
 * Which suspensions are lifted: whatever it is for, or only one for a debt, for a limit, that staff wanted until a day,
 * or that came with another.
 */
type Lifted = "any" | "limit" | "onDay" | "paid" | "withParent";

const mayUnsuspend = Effect.fnUntraced(function* (service: Services.Service, which: Lifted) {
  if (which === "any") return Services.isPossible("unsuspend", service);
  if (which === "limit") return service.suspension?._tag === "Limit" && !(yield* Metering.isStopped(service.id));
  if (which === "onDay") return service.resumesOn !== null && service.resumesOn <= (yield* Office).today;
  if (which === "paid") return Services.isSuspendedOverdue(service) && !(yield* isOverdue(service));
  return service.suspension?._tag === "WithParent" && (yield* isParent(service, isRunningService));
});

/** Lifts a suspension if what it was for is over. Staff lift any, and have a service go on whose account is still kept. */
export const unsuspend = (subject: Subject, which: Lifted) =>
  perform(subject, {
    name: "unsuspend",
    leaves: "on",
    begin: (service) => Effect.flatMap(mayUnsuspend(service, which), allow),
    ask: (panel, account) => panel.unsuspend(account),
    otherwise: undefined,
    record: (service) =>
      Effect.gen(function* () {
        // One that has ended goes on, as its account was still there. What it was billed for before does not come back.
        yield* Services.update(service.id, { status: Services.runningStatus(service) });
        if (which === "withParent") return;
        yield* withAddons(service, "unsuspendWithParent");
        yield* mailCustomer(service.customerId, { _tag: "ServiceUnsuspended", serviceId: service.id });
      }),
  });

/**
 * What somebody goes to a panel for. A change would be lost while another server gets the account, so that it is refused
 * then. Everybody can look, and sign in there.
 */
export type Errand = "change" | "look";

/** A service in one of some states with its panel. */
const placed = (fits: (status: ServiceStatus) => boolean) =>
  Effect.fnUntraced(function* ({ customerId, id }: Subject, errand: Errand) {
    const { place, service } = yield* inquiry(
      ofAccount(customerId)(
        Effect.gen(function* () {
          const found = yield* Services.serviceOf(id);
          if (errand === "change") yield* RelocationRecords.requireAtRest([id]);
          return yield* panelOf(found);
        }),
      ),
    );
    if (!fits(service.status)) return yield* refuse("service_not_active");
    return place === undefined ? yield* refuse("module_unavailable") : { service, ...place };
  });

/** A running service with its panel, for what only makes sense at one. */
export const running = placed(isRunningService);
export const live = placed(isLiveService);

/**
 * Whether whoever acts gets to the machine of a service in this state. While it is suspended, only staff do: they look at
 * it, and can make it anew.
 */
export const getsTo = (status: ServiceStatus) =>
  Effect.map(Actor, (actor) => (byStaff(actor) ? isLiveService : isRunningService)(status));

/** A service with its panel, for what is kept for it there. While it is suspended that can be looked at, and not changed. */
export const atPanel = (subject: Subject, errand: Errand) =>
  errand === "look" ? live(subject, errand) : running(subject, errand);

/** Why the account of a service is deleted. */
type End = "asked" | "kept" | "onDay" | "overdue" | "requested" | "withParent" | "withdrawn";

/** Whether the day has come for which the end of the service was asked for. */
const isEndRequested = Effect.fnUntraced(function* ({ id }: Services.Service) {
  const { today } = yield* Office;
  const request = yield* Endings.openOf(id);
  return request !== undefined && request.endsOn <= today;
});

/** Whether the day has come on which a service ends by itself. */
const isOver = ({ endsOn }: Services.Service) =>
  Office.use(({ today }) => Effect.succeed(Predicate.isNotNull(endsOn) && endsOn <= today));

/** Whether a service was withdrawn, by itself or with its order. */
const isWithdrawn = Effect.fnUntraced(function* ({ orderId, status }: Services.Service) {
  const { read } = yield* Database;
  if (status === "cancelled" || status === "fraud") return true;
  if (Predicate.isNull(orderId) || !isLiveService(status)) return false;
  const order = yield* known(read.query.orders.findFirst({ where: { id: orderId }, columns: { status: true } }));
  return order.status === "cancelled" || order.status === "fraud";
});

const mayEnd = Effect.fnUntraced(function* (service: Services.Service, why: End) {
  if (why === "overdue") {
    return (
      Services.isSuspendedOverdue(service) &&
      (yield* isOwedFor(service)) &&
      !(yield* Unreached.isSpared(service.customerId))
    );
  }
  if (why === "withParent") return yield* isParent(service, (status) => !isOpenService(status));
  if (why === "onDay") return isLiveService(service.status) && (yield* isOver(service));
  if (why === "kept") return service.keptUntil !== null && service.keptUntil <= (yield* Office).today;
  if (why === "requested") return isLiveService(service.status) && (yield* isEndRequested(service));
  if (why === "withdrawn") return yield* isWithdrawn(service);
  return Services.isPossible("terminate", service);
});

/**
 * Deletes what attempts to set up a service that never ran have left at its
 * panel. Staff may have chosen the name of somebody else's account, so only
 * what the panel knows to be of this service is deleted.
 */
export const clear = (panel: Panel.Panel, account: Panel.Account) =>
  Effect.flatMap(
    panel.earlier(account),
    Option.match({
      onNone: () => Effect.void,
      onSome: ({ data, username }) => panel.terminate({ ...account, username, data: { ...account.data, ...data } }),
    }),
  );

/**
 * Asks what a service uses and keeps that. As every service is asked, the log
 * of calls would hide all others under it.
 */
export const measure = Effect.fn("Provisioning.measure")(function* (subject: Subject) {
  const { panel, service } = yield* live(subject, "look");
  if (panel.usage === undefined) return yield* refuse("module_unavailable");
  const usage = yield* panel.usage(heldOf(service));
  return yield* operation(Services.withOwnerOf(subject.id)(Metering.record(subject.id, usage)));
});

/**
 * Asks a last time what a service has used that costs something. Its account
 * may be gone already, but a panel that is not there now is asked again later.
 */
const measureLast = (subject: Subject) =>
  Effect.gen(function* () {
    if (yield* inquiry(Metering.isCounted(subject.id))) yield* measure(subject);
  }).pipe(
    Effect.catchTag(["NotFound", "Refused"], () => Effect.void),
    Effect.catchIf(
      ({ reason }) => reason !== "Unreachable",
      () => Effect.void,
    ),
  );

/** Which ends leave what is in a website for some days. Whoever does not pay had time before, and staff can delete at once. */
const keeps: Readonly<Record<End, boolean>> = {
  asked: false,
  kept: false,
  onDay: true,
  overdue: false,
  requested: true,
  withParent: false,
  withdrawn: false,
};

/** The day until which the account of a service stays at its panel that ends now, if it is deleted then. */
const keptUntil = Effect.fnUntraced(function* (service: Services.Service, why: End) {
  const { settings, today } = yield* Office;
  if (!keeps[why] || !isLiveService(service.status)) return null;
  const product = (yield* Services.productOf(service)) ?? null;
  const { keptFor = null } = (yield* Endings.openOf(service.id)) ?? {};
  const day = deletionOn({ ...service, product }, today, keptFor ?? settings.keepEndedFor);
  return day > today ? day : null;
});

/** Runs what ends a service while no other one ends that stands for the same account, as the last of them deletes it. */
const alone = Effect.fnUntraced(function* <A, E, R>({ customerId, id }: Subject, ending: Effect.Effect<A, E, R>) {
  const { serverId, username } = yield* inquiry(ofAccount(customerId)(Services.serviceOf(id)));
  return yield* serverId === null || username === "" ? ending : exclusively(`account:${serverId}:${username}`)(ending);
});

const end = (subject: Subject, why: End) =>
  Effect.gen(function* () {
    const { messages } = yield* inquiry(officeWording);
    const { isShared, until } = yield* inquiry(
      ofAccount(subject.customerId)(
        Effect.gen(function* () {
          const service = yield* Services.serviceOf(subject.id);
          const other = yield* otherHolder(service);
          return { isShared: other !== undefined, until: other === undefined ? yield* keptUntil(service, why) : null };
        }),
      ),
    );
    yield* perform(subject, {
      name: "terminate",
      leaves: "off",
      begin: (service) => Effect.flatMap(mayEnd(service, why), allow),
      ask: (panel, account, service) => {
        if (until !== null)
          return Effect.as(panel.suspend(account, messages.vocabulary.serviceStatus.terminated), until);
        // Only the record of this one ends. The account goes on for the other.
        if (isShared) return Effect.succeed(null);
        return Effect.as(holdsAccount(service) ? panel.terminate(account) : clear(panel, account), null);
      },
      otherwise: null,
      record: (service, kept) =>
        Effect.gen(function* () {
          if (!isOpenService(service.status)) {
            // What was kept of it is gone now.
            if (service.keptUntil !== null) yield* Services.update(service.id, { keptUntil: null });
            yield* IpRanges.release(service.id);
            return;
          }
          const request = yield* Endings.openOf(service.id);
          if (request?.isRefunded) yield* Endings.refund(service, request);
          yield* Services.ended(service, kept);
          const isMailed = request?.isMailed ?? true;
          // An add-on that ends with its service has nothing to say of its own.
          if (isMailed && isLiveService(service.status) && why !== "withParent") {
            yield* mailCustomer(service.customerId, { _tag: "ServiceEnded", serviceId: service.id });
          }
        }),
    });
  });

/**
 * Deletes the account of a service with everything in it, or stops it for some days before that. One for which another
 * service stands as well stays.
 */
export const terminate = (subject: Subject, why: End) =>
  Effect.andThen(measureLast(subject), alone(subject, end(subject, why)));

/** Gives the account the limits of the plan and the options that the service has now. */
export const change = (subject: Subject) =>
  perform(subject, {
    name: "change",
    begin: allowFor("change"),
    ask: (panel, account) => panel.change(account),
    otherwise: undefined,
    record: () => Effect.void,
  });

/** Why a service is suspended, as its panel may show it. */
const reasonIn = ({ suspension }: Messages, why: Suspension | null) =>
  why === null ? "" : Suspension.match(why, suspension);

/** Has the panel stop an account or let it run, as its service is here. Nothing changes at the service. */
export const alignStatus = ({ customerId, id }: Subject) =>
  Effect.gen(function* () {
    const { messages } = yield* inquiry(officeWording);
    const { status, suspension } = yield* inquiry(ofAccount(customerId)(Services.serviceOf(id)));
    yield* perform(
      { customerId, id },
      {
        name: status === "suspended" ? "suspend" : "unsuspend",
        begin: (service) => allow(isLiveService(status) && service.status === status),
        ask: (panel, account) =>
          status === "suspended" ? panel.suspend(account, reasonIn(messages, suspension)) : panel.unsuspend(account),
        otherwise: undefined,
        record: () => Effect.void,
      },
    );
  });

/** A password as the operator wants them for accounts at panels. */
const madePassword = Office.use(({ settings }) =>
  Tokens.panelPassword(settings.panelPasswordLength, settings.panelPasswordSigns),
);

/**
 * Gives the account of a service the password that whoever asks has chosen, or else a new one, which the panel chooses
 * where it does that itself. It is kept as the password of the service. Answers with it.
 */
export const setPassword = Effect.fn("Provisioning.setPassword")(function* (
  subject: Subject,
  { isMailed, password: chosen }: PasswordChange,
) {
  const { panel } = yield* running(subject, "change");
  const { newPassword: make, setPassword: give } = panel;
  const next =
    chosen === null && make !== undefined
      ? make
      : give === undefined
        ? yield* refuse("module_unavailable")
        : yield* Effect.map(
            chosen === null ? inquiry(madePassword) : Effect.succeed(chosen),
            (password) => (account: Panel.Account) => Effect.as(give({ ...account, password }), password),
          );
  const given = yield* perform(subject, {
    name: "password",
    begin: allowFor("password"),
    ask: (_, account) => Effect.asSome(next(account)),
    otherwise: Option.none<Redacted.Redacted>(),
    record: (service, answer) =>
      Effect.gen(function* () {
        if (Option.isNone(answer)) return;
        const sealed = yield* Vault.use((vault) => vault.seal("service", answer.value));
        yield* Effect.forEach(
          [service, ...(yield* ofSameUser(service))],
          ({ id }) => Services.update(id, { password: sealed }),
          { discard: true },
        );
        if (isMailed) yield* PasswordLinks.send(service);
      }),
  });
  return Option.isSome(given) ? given.value : yield* refuse("module_unavailable");
});

/** Whether the account of a service has to stay with the user of its customer, as its panel gives it to nobody else. */
export const staysWithUser = Effect.fn("Provisioning.staysWithUser")(function* (service: Services.Service) {
  if (!holdsAccount(service) || !(yield* hasOneUser(service))) return false;
  return (yield* panelNow(service))?.panel.handOver === undefined;
});

/**
 * Has the account of a service that another customer takes over go to the user of that one, where a customer is one user.
 * The name and the password that the service had are those of its customer until now, so it gets new ones at once, with
 * which the user is made if there is none yet. Without an account nothing of that user stays with it.
 */
export const leaveUser = Effect.fn("Provisioning.leaveUser")(function* (service: Services.Service) {
  const product = yield* Services.productOf(service);
  if (Predicate.isNullish(product?.module) || !(yield* hasOneUser(service))) return;
  if (!holdsAccount(service)) {
    yield* Services.update(service.id, { username: "", password: null, moduleData: {} });
    return;
  }
  const { nature } = yield* panelInUse(product.module);
  const vault = yield* Vault;
  yield* Services.update(service.id, {
    awaitsUser: true,
    username: yield* usernameFor(nature, service.domain),
    password: yield* vault.seal("service", yield* madePassword),
  });
  yield* provision(service.id, "changeUser");
});

/** Has the panel give the account of a service to the user of whoever has the service now. */
export const changeUser = Effect.fn("Provisioning.changeUser")(function* (subject: Subject) {
  const { customerId, id } = subject;
  const service = yield* inquiry(ofAccount(customerId)(Services.serviceOf(id)));
  // It may have been deleted in the meantime.
  if (!Services.isPossible("changeUser", service)) return;
  yield* perform(subject, {
    name: "changeUser",
    begin: allowFor("changeUser"),
    ask: ({ handOver }, account, { password }) =>
      handOver === undefined
        ? unsupported("The panel gives accounts to no other user.")
        : Effect.map(handOver(account), (created) => ({ created, password })),
    otherwise: undefined,
    record: (found, given) =>
      Effect.gen(function* () {
        if (found.customerId === customerId) {
          // If it went on and came back while the panel was at work, that has made the user with the password from before.
          yield* Services.update(id, { awaitsUser: false, ...(given !== undefined && { password: given.password }) });
          if (given !== undefined) yield* holds(found, given.created);
          return;
        }
        // Another customer has got the service in the meantime, and learns nothing of this one.
        if (given !== undefined) {
          yield* Services.update(id, { moduleData: { ...found.moduleData, ...given.created.data } });
        }
        yield* provision(id, "changeUser");
      }),
  });
});

/** Puts the links to pages here that the operator chose into the panel of a service, or takes them away. */
export const links = Effect.fn("Provisioning.links")(function* ({ customerId, id }: Subject) {
  const { account, made, place, service } = yield* inquiry(
    ofAccount(customerId)(
      Effect.gen(function* () {
        const { settings } = yield* Office;
        const situation = yield* placeOf(yield* Services.serviceOf(id));
        return { ...situation, made: yield* PanelLinks.make(settings, situation.account.owner.language, id) };
      }),
    ),
  );
  // A panel that has no links, and an account that is gone, need none.
  if (place?.panel.links === undefined || !isLiveService(service.status)) return;
  yield* place.panel
    .links(
      account,
      Array.map(made, ({ link }) => link),
    )
    .pipe(logged(place.module, "links", account.username, about(service.customerId, id, place.serverId)));
  yield* operation(PanelLinks.keep(id, made));
});

/** Tells a panel that wants to know it until when the account of a service is paid for. */
export const tellPaidUntil = Effect.fn("Provisioning.tellPaidUntil")(function* ({ customerId, id }: Subject) {
  const { account, place, service } = yield* inquiry(
    ofAccount(customerId)(Effect.flatMap(Services.serviceOf(id), (found) => placeOf(found))),
  );
  if (place?.panel.paidUntil === undefined || !isLiveService(service.status)) return;
  yield* place.panel
    .paidUntil(account, Services.paidUntil(service))
    .pipe(logged(place.module, "paid", account.username, about(service.customerId, id, place.serverId)));
});

/** What can be another one once a machine is made anew. */
export type Anew = Pick<Services.Service, "choices" | "sshKey">;

/** Whether whoever acts may do this to a machine. Staff may do all that its panel can, customers what the operator allows. */
export const mayDo = Effect.fnUntraced(function* (action: AllowedAction) {
  const actor = yield* Actor;
  const { settings } = yield* inquiry(Office.use(Effect.succeed));
  return !asCustomer(actor) || Array.contains(settings.customerActions, action);
});

const none: PanelAbilities = {
  login: false,
  passes: false,
  mail: false,
  redirects: false,
  backups: false,
  shortcuts: [],
  usage: false,
  keys: false,
  tools: [],
  space: false,
  machine: false,
  course: false,
  naming: false,
  console: false,
  password: null,
  actions: [],
  deeds: [],
};

/** What the panel of a service does on request that others do not know, as far as whoever acts may have it done. */
const deedsOf = Effect.fnUntraced(function* ({
  module,
  panel,
}: {
  readonly module: PanelName;
  readonly panel: Panel.Panel;
}) {
  const { nature } = yield* Registry.panelOf(module);
  const possible = Array.flatMap(nature.deeds, (deed) => {
    const done = panel.deeds?.[deed.name];
    return done === undefined
      ? []
      : [{ ...deed, choice: done.choices === undefined ? null : (deed.choice ?? deed.label), done }];
  });
  return yield* Effect.filter(possible, ({ name }) => mayDo(`${module}:${name}`));
});

/**
 * Whether whoever acts is told the password that is kept of a service. Where a customer is one user it opens all that is
 * theirs, so whoever gets to one website only is not. Nobody is as long as the user is that of another customer.
 */
export const tellsPassword = Effect.fn("Provisioning.tellsPassword")(function* (service: Services.Service) {
  if (Predicate.isNull(service.password) || service.awaitsUser || !isRunningService(service.status)) return false;
  return Predicate.isNull(yield* Reach.OnlyWebsite) || !(yield* hasOneUser(service));
});

/** The password of a service, for its customer. */
export const password = Effect.fn("Provisioning.password")(function* (id: ServiceId) {
  const service = yield* Services.serviceOf(id);
  return (yield* tellsPassword(service)) ? yield* Services.password(id) : yield* new NotFound();
});

/**
 * What can be done with the panel of a service, by whoever asks. Of one that is suspended, what is kept there for it can be
 * looked at, and staff see what its machine does. Of one that is not there, there is nothing.
 */
export const abilitiesOf = Effect.fn("Provisioning.abilitiesOf")(function* (service: Services.Service) {
  if (!isLiveService(service.status)) return none;
  const place = yield* panelNow(service);
  if (place === undefined) return none;
  const { module, panel } = place;
  const kept = {
    backups: panel.backups !== undefined,
    mail: panel.mail !== undefined && Predicate.isNotNull(service.domain),
    space: panel.space !== undefined,
    usage: panel.usage !== undefined,
  };
  if (!(yield* getsTo(service.status))) return { ...none, ...kept };
  const atMachine = {
    machine: panel.machine !== undefined,
    course: panel.course !== undefined,
    actions: yield* Effect.filter(Struct.keys(panel.act ?? {}), mayDo),
  };
  if (!isRunningService(service.status)) return { ...none, ...kept, ...atMachine };
  const { nature } = yield* Registry.panelOf(module);
  return {
    ...kept,
    ...atMachine,
    login: panel.login !== undefined,
    passes:
      panel.login !== undefined &&
      !nature.oneUser &&
      Predicate.isNotNull(service.domain) &&
      // Whoever is let into the panel would get into the whole account by a link there.
      !(panel.links !== undefined && (yield* PanelLinks.letIn(service.customerId))),
    redirects: panel.redirects !== undefined && Predicate.isNotNull(service.domain),
    shortcuts: panel.login === undefined ? [] : nature.shortcuts,
    keys: panel.keys !== undefined,
    tools:
      panel.tools === undefined || service.domain === null
        ? []
        : Array.filter(SiteTool.literals, (tool) => panel.tools?.[tool] !== undefined),
    naming: panel.nameAddress !== undefined,
    console: panel.console !== undefined,
    password: panel.newPassword !== undefined ? "panel" : panel.setPassword === undefined ? null : "reader",
    deeds: Array.map(yield* deedsOf(place), Struct.omit(["done"])),
  } satisfies PanelAbilities;
});

/** The same for staff, with why wsctl cannot ask the panel, if a rule of its own is in the way. */
export const abilities = ({ customerId, id }: Subject) =>
  inquiry(
    ofAccount(customerId)(
      Effect.gen(function* () {
        const service = yield* Services.serviceOf(id);
        const obstacle = yield* panelOf(service).pipe(
          Effect.as(null),
          Effect.catchTags({
            Refused: ({ rule }) => Effect.succeed(rule),
            ModuleError: () => Effect.succeed(null),
          }),
        );
        return { ...(yield* abilitiesOf(service)), obstacle } satisfies PanelStanding;
      }),
    ),
  );

/** Which of some services have a panel that someone can be signed in to. Those of one plan at one server are alike. */
export const openTo = Effect.fn("Provisioning.openTo")(function* (
  services: ReadonlyArray<Pick<Services.Service, "awaitsUser" | "id" | "productId" | "serverId" | "status">>,
) {
  const alike = Array.groupBy(
    Array.filter(services, ({ awaitsUser, status }) => !awaitsUser && isRunningService(status)),
    ({ productId, serverId }): string => `${productId} ${serverId}`,
  );
  const opened = yield* Effect.forEach(Record.values(alike), (group) =>
    Effect.map(panelNow(group[0]), (place) => (place?.panel.login === undefined ? [] : group)),
  );
  return HashSet.fromIterable(Array.map(Array.flatten(opened), Struct.get("id")));
});

/** Has the machine of a service that is suspended be off, whatever somebody has begun to do to it. */
const keepOff = ({ customerId, id }: Subject) =>
  operation(
    withAccount(customerId)(
      Effect.flatMap(Services.serviceOf(id), ({ status }) =>
        status === "suspended" ? provision(id, "alignStatus") : Effect.void,
      ),
    ),
  );

/**
 * Does to a machine what its module offers, such as restarting it. One that is suspended is off again once it was made
 * anew, as that starts it.
 */
export const act = Effect.fn("Provisioning.act")(function* (
  subject: Subject,
  action: MachineAction,
  /** With what it is made anew, if not with what it has. */
  anew: (service: Services.Service) => Anew = Function.identity,
) {
  const { panel } = yield* live(subject, "change");
  const run = panel.act?.[action];
  if (run === undefined) return yield* refuse("module_unavailable");
  const { messages } = yield* inquiry(officeWording);
  return yield* perform(subject, {
    name: action,
    begin: (service) =>
      Effect.gen(function* () {
        if (!(yield* getsTo(service.status))) return yield* refuse("service_not_active");
        yield* allowFor(action)(service);
        return (yield* mayDo(action)) ? undefined : yield* refuse("action_not_offered");
      }),
    becomes: (service) => ({ ...service, ...anew(service) }),
    ask: ({ suspend: stop }, account, { status, suspension }) =>
      status === "suspended"
        ? Effect.andThen(run(account), stop(account, reasonIn(messages, suspension)))
        : run(account),
    otherwise: undefined,
    record: (service) =>
      Effect.gen(function* () {
        const { choices, sshKey } = anew(service);
        yield* Services.update(service.id, { choices, sshKey });
        yield* PlannedChanges.follow(service.id, service.choices, choices);
      }),
  }).pipe(Effect.tapErrorTag("ModuleError", () => keepOff(subject)));
});

/** A deed of the panel of a service that runs, for whoever may have it done. */
const deedOf = Effect.fnUntraced(function* (subject: Subject, name: ModuleName, errand: Errand) {
  const at = yield* running(subject, errand);
  const deed = Array.findFirst(yield* deedsOf(at), (one) => one.name === name);
  return { ...at, deed: Option.isNone(deed) ? yield* refuse("action_not_offered") : deed.value };
});

/** What can be chosen for a deed of a panel now. */
export const deedChoices = Effect.fn("Provisioning.deedChoices")(function* (subject: Subject, name: ModuleName) {
  const { deed, module, serverId, service } = yield* deedOf(subject, name, "look");
  if (deed.done.choices === undefined) return [];
  return yield* deed.done
    .choices(heldOf(service))
    .pipe(logged(module, name, service.username, about(subject.customerId, subject.id, serverId)));
});

const deeds: Limits.Limit = { limit: 30, window: "1 hour" };

/** Has the panel of a service do what only it knows, and tells once what comes of it. */
export const doDeed = Effect.fn("Provisioning.doDeed")(
  function* (subject: Subject, name: ModuleName, { choice }: DeedOrder) {
    const { deed, module, serverId, service } = yield* deedOf(subject, name, "change");
    yield* Limits.allow(["deed", subject.id], deeds);
    const held = heldOf(service);
    const { choices, run } = deed.done;
    // Whatever else the panel would take is nothing that was offered, such as the image of somebody else.
    if (choices === undefined ? choice !== null : !Array.some(yield* choices(held), ({ id }) => id === choice)) {
      return yield* new NotFound();
    }
    const secret = yield* run(held, choice).pipe(
      logged(module, name, service.username, about(subject.customerId, subject.id, serverId)),
    );
    yield* operation(
      withAccount(subject.customerId)(
        Effect.flatMap(Services.reference(service), (reference) =>
          auditAccount({ _tag: "DeedDone", ...reference, deed: LoggedValue.cases.Name.make({ name: deed.label }) }),
        ),
      ),
    );
    return { secret: secret ?? null } satisfies DeedDone;
  },
  (effect, subject) => singly(subject)(effect),
);

/** A link that signs someone in to the panel of a service. Whoever asks for it notes for whom. */
export const admit = Effect.fn("Provisioning.admit")(function* (subject: Subject, to: Shortcut | null) {
  const { module, panel, serverId, service } = yield* running(subject, "look");
  const { nature } = yield* Registry.panelOf(module);
  if (panel.login === undefined || (to !== null && !Array.contains(nature.shortcuts, to))) {
    return yield* refuse("module_unavailable");
  }
  const url = yield* panel
    .login(heldOf(service), to, columns(yield* Actor).ip)
    .pipe(logged(module, "login", service.username, about(subject.customerId, subject.id, serverId)));
  return { url, service };
});

/** Signs whoever has a service in to its panel. */
export const login = Effect.fn("Provisioning.login")(function* (subject: Subject, to: Shortcut | null) {
  const { service, url } = yield* admit(subject, to);
  yield* operation(
    withAccount(subject.customerId)(
      Effect.flatMap(Services.reference(service), (reference) => auditAccount({ _tag: doneAs.login, ...reference })),
    ),
  );
  return url;
});

/** Has an address of a machine lead back to a name. */
export const nameAddress = Effect.fn("Provisioning.nameAddress")(function* (
  subject: Subject,
  { address, name }: ReverseName,
) {
  const { module, panel, serverId, service } = yield* running(subject, "change");
  if (panel.nameAddress === undefined) return yield* refuse("module_unavailable");
  yield* panel
    .nameAddress(heldOf(service), address, name)
    .pipe(logged(module, "nameAddress", service.username, about(subject.customerId, subject.id, serverId)));
  return yield* operation(
    withAccount(subject.customerId)(
      Effect.flatMap(Services.reference(service), (reference) =>
        auditAccount({ _tag: "AddressNamed", ...reference, address, name }),
      ),
    ),
  );
});

/** Lets the connections of one kind of a machine through, or stops them. The others stay as they are. */
export const letThrough = Effect.fn("Provisioning.letThrough")(
  function* (subject: Subject, connection: MachineConnection, isOpen: boolean) {
    const { module, panel, serverId, service } = yield* live(subject, "change");
    if (panel.letThrough === undefined || panel.machine === undefined) return yield* refuse("module_unavailable");
    const held = heldOf(service);
    const { connections } = yield* panel.machine(held);
    if (connections === null) return yield* refuse("module_unavailable");
    yield* panel
      .letThrough(held, { ...connections, [connection]: isOpen })
      .pipe(logged(module, "letThrough", service.username, about(subject.customerId, subject.id, serverId)));
    return yield* operation(
      withAccount(subject.customerId)(
        Effect.flatMap(Services.reference(service), (reference) =>
          auditAccount({ _tag: "ConnectionsSwitched", ...reference, connection, isOpen }),
        ),
      ),
    );
  },
  // Two at once would each put back what the other one switched, and one while the machine is made anew would be lost.
  (effect, subject) => singly(subject)(effect),
);

/** What a service uses at this moment, for somebody who looks at it. A suspended one takes up its space too. */
export const usage = Effect.fn("Provisioning.usage")(function* (subject: Subject) {
  const { module, panel, serverId, service } = yield* live(subject, "look");
  if (panel.usage === undefined) return yield* refuse("module_unavailable");
  return yield* panel
    .usage(heldOf(service))
    .pipe(logged(module, "usage", service.username, about(subject.customerId, subject.id, serverId)));
});

/** So often a panel adds up what takes the space of a service, which is work for its server. */
const sums: Limits.Limit = { limit: 30, window: "1 hour" };

/** What takes the space of a service at this moment, for somebody who looks at it. */
export const space = Effect.fn("Provisioning.space")(function* (subject: Subject) {
  const { module, panel, serverId, service } = yield* atPanel(subject, "look");
  if (panel.space === undefined) return yield* refuse("module_unavailable");
  yield* Limits.allow(["space", subject.id], sums);
  const told = yield* panel
    .space(heldOf(service))
    .pipe(logged(module, "space", service.username, about(subject.customerId, subject.id, serverId)));
  return { readAt: yield* DateTime.now, ...inOrder(told) } satisfies SpaceRead;
});

/** A server with its driver, and whether it has let wsctl in before. */
export const reach = Effect.fnUntraced(function* (id: ServerId) {
  const { read } = yield* Database;
  const server = yield* inquiry(asked(read.query.servers.findFirst({ where: { id } })));
  const { driver } = yield* Registry.panelOf(server.module);
  return { driver, isLetIn: server.isLetIn, module: server.module, server: yield* serverOf(server) };
});

/** Signs whoever asks in to the panel of a server, as the user of wsctl there. */
export const enter = Effect.fn("Provisioning.enter")(function* (id: ServerId) {
  const { driver, server } = yield* reach(id);
  if (driver.signIn === undefined) return yield* refuse("module_unavailable");
  const { module, name } = yield* inquiry(
    Database.use(({ read }) => known(read.query.servers.findFirst({ where: { id } }))),
  );
  const url = yield* driver
    .signIn(server, columns(yield* Actor).ip)
    .pipe(logged(module, "login", name, { customerId: null, matters: [{ _tag: "Server", id }] }));
  yield* operation(audit({ _tag: "ServerEntered", name, serverId: id }));
  return url;
});

/** Whether a server can be reached and lets wsctl in. */
export const connection = Effect.fn("Provisioning.connection")(function* (id: ServerId) {
  const { driver, isLetIn, server } = yield* reach(id);
  const trouble = yield* Effect.match(driver.test(server), { onSuccess: () => null, onFailure: troubleOf });
  if (trouble === null && !isLetIn) yield* operation(Servers.keepLetIn(id));
  return { trouble } satisfies ServerConnection;
});

/** What answers at a server besides its panel. Nobody waits longer for that than for a server that is there. */
const besides = (hostname: HostName) =>
  Effect.flatMap(Probe, (probe) =>
    Effect.filter(
      Struct.keys(ports),
      (check) =>
        probe
          .isAnswering(hostname, ports[check])
          .pipe(Effect.timeoutOrElse({ duration: "5 seconds", orElse: () => Effect.succeed(false) })),
      { concurrency: "unbounded" },
    ),
  );

/**
 * How far wsctl comes with a server that is not added yet. Nobody signs in to a server whose certificate is neither
 * valid nor trusted, as it would learn the secret.
 */
export const tryOut = Effect.fn("Provisioning.tryOut")(function* ({ module, ...access }: ServerAccess) {
  const { driver, nature } = yield* panelInUse(module);
  yield* Servers.admits(nature, access.username);
  const { fingerprint = null, hostname, port, verified } = access;
  const tried = port ?? nature.port;
  const [found, answering] = yield* Effect.all(
    [Probe.use((probe) => probe.knock(hostname, tried)), besides(hostname)],
    { concurrency: "unbounded" },
  );
  const { certificate } = found;
  const came: ServerTrial = { ...found, port: tried, nameservers: [], answering };
  if (certificate === null) return came;
  const isTrusted = verified ? certificate.problem === null : certificate.fingerprint === fingerprint;
  if (!isTrusted) {
    return {
      ...came,
      trouble: { step: "certificate", detail: certificate.problem ?? untrusted },
    } satisfies ServerTrial;
  }
  const server = { ...access, fingerprint, ip: "", nameservers: [] };
  return yield* driver.test(server).pipe(
    Effect.andThen(
      // Staff can write them down themselves, so that a panel that does not tell them is none that does not work.
      driver.nameservers === undefined
        ? Effect.succeed([])
        : Effect.orElseSucceed(driver.nameservers(server), Array.empty<HostName>),
    ),
    Effect.match({
      onSuccess: (nameservers): ServerTrial => ({ ...came, nameservers }),
      onFailure: ({ detail }): ServerTrial => ({ ...came, trouble: { step: "enter", detail } }),
    }),
  );
});

/** What staff are told of a server that did not do what wsctl asked. */
export const troubleOf = (failure: ModuleError): ServerTrouble => ({
  reason: isRefusal(failure) ? "Refused" : "Unreachable",
  detail: failure.detail,
  certificate: failure.certificate ?? null,
});

/** Whether the panel of a server lists its accounts. */
export const listsAccounts = (id: ServerId) => Effect.map(reach(id), ({ driver }) => driver.accounts !== undefined);

/** All accounts that a server has, whoever made them. */
export const accounts = Effect.fn("Provisioning.accounts")(function* (id: ServerId) {
  const { driver, server } = yield* reach(id);
  return driver.accounts === undefined ? yield* refuse("module_unavailable") : yield* driver.accounts(server);
});

/** The packages that a server has for its accounts. */
export const packages = Effect.fn("Provisioning.packages")(function* (id: ServerId) {
  const { driver, server } = yield* reach(id);
  return driver.packages === undefined ? yield* refuse("module_unavailable") : yield* driver.packages(server);
});

/** The package of each account that a server has. A panel may tell its packages without telling who has them. */
export const packagesInUse = (id: ServerId) =>
  accounts(id).pipe(
    Effect.map((all) => Option.some(Array.map(all, ({ plan }) => plan))),
    Effect.catchTag(["ModuleError", "Refused"], () => Effect.succeedNone),
  );

/** Has done at the panel what staff ask for. */
export const work = (subject: Subject, wanted: PanelWork) =>
  Effect.asVoid(
    PanelWork.match(wanted, {
      Create: () => createAsOrdered(subject),
      Suspend: ({ note, ...terms }) => suspend(subject, { _tag: "Staff", note }, terms),
      Unsuspend: () => unsuspend(subject, "any"),
      Terminate: () => terminate(subject, "asked"),
      Change: () => change(subject),
    }),
  );
