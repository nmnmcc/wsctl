/**
 * Containers and virtual machines of Proxmox VE, which it calls guests. The
 * user name of the server is that of an API token, as in `root@pam!billing`.
 *
 * Proxmox gives the ID of a guest that was deleted to the next one. So every
 * guest has a tag with the ID of its service, and nothing is done to one that
 * does not have it.
 *
 * Most changes are tasks that go on after Proxmox has answered. They are
 * waited for, as only their end tells whether something was done.
 *
 * What is stopped at a guest is stopped by the firewall of Proxmox, with rules
 * of wsctl before all others. Such a rule has `wsctl` as its comment.
 */
import { type Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  Clock,
  DateTime,
  Effect,
  Option,
  Order,
  pipe,
  Predicate,
  Record,
  Redacted,
  Result,
  Schedule,
  Schema,
  String,
  Struct,
} from "effect";
import { HttpClientRequest, type UrlParams } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";

import * as Addresses from "./Addresses.ts";

const Whole = Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000_000 }));

/** What is asked for one type of guest alone. What it is made from may be left to an option of the customer. */
const ofContainers = { setting: "guest", is: "lxc", isDemanded: false };
const neededByContainers = { ...ofContainers, isDemanded: true };
const ofMachines = { setting: "guest", is: "qemu", isDemanded: false };

const Count = Setting.Number.check(Schema.isBetween({ minimum: 0, maximum: Addresses.most }));

const Settings = Setting.Struct({
  node: Setting.Line,
  guest: Setting.Choice(["lxc", "qemu"]),
  /** The template volume of containers. */
  template: Setting.when(ofContainers, Setting.OptionalLine),
  /** The ID of the virtual machine to clone. */
  clone: Setting.when(ofMachines, Setting.optional(Whole)),
  cores: Whole,
  memoryMegabytes: Whole,
  /** Virtual machines keep the disk of their template, and its network. */
  diskGigabytes: Setting.when(neededByContainers, Setting.optional(Whole)),
  storage: Setting.Line,
  /** How many snapshots its customer may have. They lie on the storage of the guest. */
  snapshots: Setting.optional(Setting.Number.check(Schema.isBetween({ minimum: 0, maximum: 50 }))),
  /** The storage whose images of discs all customers may insert. */
  discs: Setting.when(ofMachines, Setting.OptionalLine),
  bridge: Setting.when(neededByContainers, Setting.OptionalLine),
  /** How many addresses it has of the ranges of the operator. Without a number, it asks for one in its network. */
  ipv4: Setting.optional(Count),
  ipv6: Setting.optional(Count),
  /** Whether the template of a virtual machine has a drive for cloud-init. */
  cloudInit: Setting.when(ofMachines, Setting.Flag),
  start: Setting.Flag,
});

const Version = Schema.Struct({ version: Schema.NonEmptyString });

/** A number, which is a text at times, depending on the version and the question. */
const Told = Schema.Union([Schema.Int, Schema.FiniteFromString.check(Schema.isInt())]);
const GuestId = Told;

/** The rules of the firewall for a guest, of which the first one that fits counts. */
const Rules = Schema.Array(
  Schema.Struct({
    pos: Told,
    /** Whether it is for what comes in or for what goes out. */
    type: Schema.String,
    action: Schema.String,
    dport: Schema.optionalKey(Schema.String),
    enable: Schema.optionalKey(Told),
    comment: Schema.optionalKey(Schema.String),
  }),
);

/** Whether a firewall is on, be it that of the data center or that of a guest. */
const Firewall = Schema.Struct({ enable: Schema.optionalKey(Told) });

/** The lists of addresses that the firewall of a guest has, and what is in one of them. */
const Lists = Schema.Array(Schema.Struct({ name: Schema.String }));
const Members = Schema.Array(Schema.Struct({ cidr: Schema.String }));

const GuestType = Schema.Literals(["lxc", "qemu"]);
const Tags = Schema.optionalKey(Schema.String);

/** The guests of all nodes. */
const Guests = Schema.Array(
  Schema.Struct({
    node: Schema.String,
    type: GuestType,
    vmid: GuestId,
    name: Schema.optionalKey(Schema.String),
    tags: Tags,
    /** 1 for what guests are only made from. */
    template: Schema.optionalKey(Schema.Finite),
    status: Schema.optionalKey(Schema.String),
    maxcpu: Schema.optionalKey(Schema.Finite),
    /** In bytes. */
    maxmem: Schema.optionalKey(Schema.Finite),
    maxdisk: Schema.optionalKey(Schema.Finite),
  }),
);

/** The guests of one type on one node. */
const Neighbours = Schema.Array(Schema.Struct({ vmid: GuestId, name: Schema.optionalKey(Schema.String), tags: Tags }));

interface Guest {
  readonly node: string;
  readonly type: typeof GuestType.Type;
  readonly vmid: number;
}

const Condition = Schema.Struct({ status: Schema.String });

/** What lets one connection to the screen of a guest, if it comes within seconds. */
const Screen = Schema.Struct({
  port: Told,
  ticket: Schema.RedactedFromValue(Schema.String),
  /** What the screen asks for then. A container takes the ticket for that. */
  password: Schema.optionalKey(Schema.RedactedFromValue(Schema.String)),
});

/** In bytes. */
const Disk = Schema.Struct({ disk: Schema.Finite, maxdisk: Schema.Finite });

/** What was measured of a guest at some time, in seconds, with sizes in bytes. Nothing of it is there while it was off. */
const Measured = Schema.Array(
  Schema.Struct({
    time: Schema.Finite,
    cpu: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    mem: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    netin: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    netout: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    diskread: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
    diskwrite: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  }),
);

/** What a guest does, with sizes in bytes. Of the disk of a virtual machine Proxmox only knows how large it is. */
const Doing = Schema.Struct({
  status: Schema.String,
  /** How much of its processors is in use, of which 1 is all. */
  cpu: Schema.optionalKey(Schema.Finite),
  cpus: Schema.optionalKey(Schema.Finite),
  mem: Schema.optionalKey(Schema.Finite),
  maxmem: Schema.optionalKey(Schema.Finite),
  disk: Schema.optionalKey(Schema.Finite),
  maxdisk: Schema.optionalKey(Schema.Finite),
});

/** What the system of a guest says of a network card. Older versions tell one address of each kind of a container. */
const Card = Schema.Struct({
  "hardware-address": Schema.optionalKey(Schema.String),
  hwaddr: Schema.optionalKey(Schema.String),
  "ip-addresses": Schema.optionalKey(Schema.Array(Schema.Struct({ "ip-address": Schema.optionalKey(Schema.String) }))),
  inet: Schema.optionalKey(Schema.String),
  inet6: Schema.optionalKey(Schema.String),
});

/** Everything that is set of a guest. Its network cards are in `net0` and so on. */
const Configured = Schema.Record(Schema.String, Schema.Unknown);

const Volumes = Schema.Struct({ rootfs: Schema.String });

/** The state of a guest at some time. The list has the state of now as well, which has no time. */
const Snapshots = Schema.Array(
  Schema.Struct({
    name: Schema.String,
    /** In seconds since 1970. */
    snaptime: Schema.optionalKey(Schema.Int),
  }),
);

/** The images on a storage. */
const Images = Schema.Array(Schema.Struct({ volid: Schema.String }));

const TaskId = Schema.String.check(Schema.isStartingWith("UPID:"));
const Tasks = Schema.Array(Schema.Struct({ upid: TaskId }));
const Progress = Schema.Struct({ status: Schema.String, exitstatus: Schema.optionalKey(Schema.String) });

/**
 * An answer in the format that Proxmox has for its own web interface. The one
 * for others may have the reason of a refusal nowhere but in the status line.
 */
const Reply = <A>(data: Schema.Codec<A, unknown>) =>
  Schema.Union([
    Schema.Struct({ success: Schema.Literal(1), data }),
    Schema.Struct({
      success: Schema.Literal(0),
      message: Schema.optionalKey(Schema.String),
      /** What is wrong with each parameter. */
      errors: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    }),
  ]);

type Settings = typeof Settings.Type;

const Choices = Schema.toCodecStringTree(
  Settings.mapFields((fields) => ({
    ...Struct.map(fields, Schema.optionalKey),
    /** So many addresses more than the product has, as an add-on sells them. */
    moreIpv4: Schema.optionalKey(Count),
    moreIpv6: Schema.optionalKey(Count),
  })),
);

/** What the product has of something and what was bought beside it, or nothing if neither says anything. */
const withMore = (count: number | null, more: number | undefined): number | null =>
  more === undefined ? count : (count ?? 0) + more;

/** What the customer chose, and what the product says about the rest. A guest that is several of one has their resources. */
const settingsFor = (
  { options, quantity }: Panel.Account,
  settings: Settings,
): Effect.Effect<Settings, Failure.ModuleError> =>
  Schema.decodeEffect(Choices)(Record.filter(options, String.isNonEmpty)).pipe(
    Effect.catchTag("SchemaError", (error) =>
      Failure.refused(`The options of the service do not fit: ${error.message}`),
    ),
    Effect.map((choices) => ({ ...settings, ...choices })),
    Effect.map(({ cores, diskGigabytes, ipv4, ipv6, memoryMegabytes, moreIpv4, moreIpv6, ...others }) => ({
      ...others,
      ipv4: withMore(ipv4, moreIpv4),
      ipv6: withMore(ipv6, moreIpv6),
      cores: cores * quantity,
      memoryMegabytes: memoryMegabytes * quantity,
      diskGigabytes: diskGigabytes === null ? null : diskGigabytes * quantity,
    })),
  );

const tagPrefix = "wsctl-";
const tagOf = (service: Domain.ServiceId): string => `${tagPrefix}${service}`;
const tagsIn = (tags: string): ReadonlyArray<string> => Array.filter(String.split(/[;, ]/)(tags), String.isNonEmpty);

/** Whether a guest is that of a service. As long as it is being made it has no tag, but the name of the tag. */
const isOf =
  (service: Domain.ServiceId) =>
  ({ name, tags = "" }: { readonly name?: string; readonly tags?: string | undefined }): boolean =>
    name === tagOf(service) || Array.contains(tagsIn(tags), tagOf(service));

/** The service whose tag a guest has, or whose name as long as it is being made. */
const markOf = ({ name = "", tags = "" }: (typeof Guests.Type)[number]): Domain.ServiceId | null =>
  pipe(
    [name, ...tagsIn(tags)],
    Array.findFirst(String.startsWith(tagPrefix)),
    Option.flatMapNullishOr((tag) => Panel.serviceIn(String.slice(tagPrefix.length)(tag))),
    Option.getOrNull,
  );

/** A guest as staff see it beside the services. Its addresses are not told in a list. */
const listedAs = (guest: (typeof Guests.Type)[number]): Panel.Listed => ({
  id: `${guest.vmid}`,
  username: "",
  domain: Panel.hostIn(guest.name ?? ""),
  called: guest.name ?? "",
  name: "",
  company: "",
  email: null,
  plan: Panel.sizeOf({
    cores: guest.maxcpu ?? null,
    memoryMegabytes: megabytesIn(guest.maxmem),
    diskMegabytes: megabytesIn(guest.maxdisk),
  }),
  ip: "",
  // To suspend stops a guest, and so can its customer.
  suspended: guest.status === "running" ? false : null,
  since: null,
  reseller: null,
  data: { vmid: `${guest.vmid}` },
  mark: markOf(guest),
});

const hostNameOf = ({ domain }: Panel.Account, vmid: number): string => domain ?? `vm${vmid}`;

const pathOf = (...parts: ReadonlyArray<number | string>): string =>
  Array.join(
    Array.map(parts, (part) => `/${encodeURIComponent(part)}`),
    "",
  );

const pathTo = ({ node, type, vmid }: Guest, ...parts: ReadonlyArray<string>): string =>
  pathOf("nodes", node, type, vmid, ...parts);

const { bodyUrlParams, delete: del, get, post, put } = HttpClientRequest;

/**
 * What makes a guest. A virtual machine cannot have a tag while it is cloned,
 * so the tag is its name until then. A container is made anew over one that
 * has the ID already if `isAnew`.
 */
const creation = (
  account: Panel.Account,
  { bridge, cores, diskGigabytes, guest, ipv4, memoryMegabytes, node, storage }: Settings,
  source: number | string,
  vmid: number,
  isAnew = false,
): HttpClientRequest.HttpClientRequest =>
  guest === "lxc"
    ? post(pathOf("nodes", node, guest)).pipe(
        bodyUrlParams({
          vmid,
          ostemplate: source,
          hostname: hostNameOf(account, vmid),
          tags: tagOf(account.id),
          password: account.password,
          ...(account.sshKey === null ? {} : { "ssh-public-keys": account.sshKey }),
          cores,
          memory: memoryMegabytes,
          rootfs: `${storage}:${diskGigabytes}`,
          net0: `name=eth0,bridge=${bridge},${Addresses.networkOf(Addresses.seatsFor(account.addresses)[0], ipv4 === null)}`,
          unprivileged: 1,
          ...(isAnew ? { force: 1 } : {}),
        }),
      )
    : post(pathOf("nodes", node, guest, source, "clone")).pipe(
        bodyUrlParams({ newid: vmid, name: tagOf(account.id), full: 1, storage }),
      );

/** A container gets its key as it is made, and a virtual machine from cloud-init. */
const takesKey = ({ cloudInit, guest }: Settings): boolean => guest === "lxc" || cloudInit;

/** Backups, snapshots and the like lock a guest for a while. What they prevent may be possible later. */
const deny = (detail: string): Effect.Effect<never, Failure.ModuleError> =>
  /is locked \(|can't lock file/.test(detail) ? Failure.unreachable(detail) : Failure.refused(detail);

/** A size as Proxmox writes it. */
const sizeOf = (gigabytes: number): string => (gigabytes % 1024 === 0 ? `${gigabytes / 1024}T` : `${gigabytes}G`);

const megabytes = (bytes: number): number => Math.round(bytes / 1024 ** 2);

const megabytesIn = (bytes: number | undefined): number | null => (bytes === undefined ? null : megabytes(bytes));

/**
 * The network cards that Proxmox has given to a guest, by their hardware addresses. Its system may have others of its
 * own, such as those of containers in it, whose addresses lead nobody to it.
 */
const cardsIn = (configured: typeof Configured.Type): ReadonlyArray<string> =>
  Array.flatMap(Record.toEntries(configured), ([name, value]) =>
    /^net\d+$/u.test(name) && Predicate.isString(value)
      ? Array.map(Option.toArray(String.match(/[\da-f]{2}(?::[\da-f]{2}){5}/iu)(value)), ([address]) =>
          String.toUpperCase(address),
        )
      : [],
  );

/** Where a virtual machine can have a disc, in the order in which wsctl looks for a place. */
const places = ["ide2", "ide3", "ide0", "ide1"];

const isDisc = (value: unknown): value is string =>
  Predicate.isString(value) && /(?:^|,)media=cdrom(?:,|$)/u.test(value);

/** The drive for discs, and not that from which cloud-init reads. One that is missing comes where nothing is yet. */
const driveIn = (configured: typeof Configured.Type): Option.Option<string> => {
  const isForDiscs = (name: string) => {
    const { [name]: value } = configured;
    return isDisc(value) && !String.includes("cloudinit")(value);
  };
  return Option.orElse(Array.findFirst(places, isForDiscs), () =>
    Array.findFirst(places, (name) => configured[name] === undefined),
  );
};

/** From what a virtual machine starts, the first one first. Where nobody has said so, that are its disks and then its network. */
const startsFrom = (configured: typeof Configured.Type): ReadonlyArray<string> => {
  const { boot } = configured;
  const order = Predicate.isString(boot) ? String.match(/(?:^|,)order=([^,]*)/u)(boot) : Option.none();
  return Option.match(order, {
    onSome: ([, devices = ""]) => Array.filter(String.split(";")(devices), String.isNonEmpty),
    onNone: () => {
      const devices = Array.sort(Record.keys(configured), Order.String);
      return [
        ...Array.filter(devices, (name) => /^(?:scsi|virtio|sata|ide)\d+$/u.test(name) && !isDisc(configured[name])),
        ...Array.filter(devices, (name) => /^net\d+$/u.test(name)),
      ];
    },
  });
};

const orderOf = (devices: ReadonlyArray<string>): string => `order=${Array.join(devices, ";")}`;

/** By what Proxmox knows wsctl. */
const shownTo = ({ secret, username }: Panel.Reached) => ({
  Authorization: `PVEAPIToken=${username}=${Redacted.value(secret)}`,
});

/** The comment of the rules of wsctl. */
const mark = "wsctl";

/** The rules that stop what is not to get through, in their order. */
const rulesFor = ({ incoming, outgoing, ssh }: Panel.MachineConnections) => [
  ...(ssh === incoming ? [] : [{ type: "in", action: ssh ? "ACCEPT" : "DROP", proto: "tcp", dport: "22" }]),
  ...(incoming ? [] : [{ type: "in", action: "DROP" }]),
  ...(outgoing ? [] : [{ type: "out", action: "DROP" }]),
];

const ofMark = (rules: typeof Rules.Type) => Array.filter(rules, ({ comment = "" }) => String.trim(comment) === mark);

/** What the rules of wsctl let through. */
const passesOf = (rules: typeof Rules.Type): Panel.MachineConnections => {
  /** The first rule that fits counts. One without a port is for all of them. */
  const isStopped = (type: string, port: string | null) =>
    pipe(
      ofMark(rules),
      Array.findFirst(
        (rule) => rule.enable === 1 && rule.type === type && (rule.dport === undefined || rule.dport === port),
      ),
      Option.exists(({ action }) => action === "DROP"),
    );
  return { outgoing: !isStopped("out", null), ssh: !isStopped("in", "22"), incoming: !isStopped("in", null) };
};

const isAll = (passes: Panel.MachineConnections): boolean =>
  Array.every(Panel.MachineConnection.literals, (connection) => passes[connection]);

const all: Panel.MachineConnections = { outgoing: true, ssh: true, incoming: true };

/** The network cards that the firewall does not see, as they have to be so that it does. */
const unseen = (configured: typeof Configured.Type) =>
  Record.filterMap(configured, (value, name) =>
    /^net\d+$/u.test(name) && Predicate.isString(value) && !/(?:^|,)firewall=1(?:,|$)/u.test(value)
      ? Result.succeed(`${String.replace(/,firewall=\d/u, "")(value)},firewall=1`)
      : Result.failVoid,
  );

/**
 * Whether a part of what is set of a guest says how much of everything it has, and which addresses. An address that it had
 * once can be that of somebody else.
 */
const isGiven = (part: string): boolean => /^(?:cores|memory|(?:net|ipconfig)\d+)$/u.test(part);

/** The addresses that others can use, among those that the system of a guest has on some of its cards. */
const addressesOn = (given: ReadonlyArray<string>, cards: ReadonlyArray<typeof Card.Type>) =>
  pipe(
    Array.filter(cards, ({ "hardware-address": address, hwaddr }) =>
      Array.contains(given, String.toUpperCase(address ?? hwaddr ?? "")),
    ),
    Array.flatMap(({ inet, inet6, "ip-addresses": several = [] }) => [
      ...Array.map(several, ({ "ip-address": address }) => address),
      inet,
      inet6,
    ]),
    Array.filterMap((text = "") => NetAddress.ipFromString(String.replace(/\/.*$/u, "")(text))),
    Array.filter((address) => !NetAddress.isLinkLocal(address) && !NetAddress.isLoopback(address)),
    Array.sortWith(NetAddress.width, Order.Number),
    Array.map((address): Panel.MachineAddress => ({ address: NetAddress.formatIp(address), reverse: null })),
    Array.dedupeWith((one, other) => one.address === other.address),
  );

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  const ask = Effect.fn("Proxmox.ask")(function* <A>(
    request: HttpClientRequest.HttpClientRequest,
    data: Schema.Codec<A, unknown>,
  ) {
    const answer = yield* Http.exchange(
      client,
      request.pipe(HttpClientRequest.prependUrl(`${base}/api2/extjs`), HttpClientRequest.setHeaders(shownTo(server))),
    );
    if (answer.status === 401) return yield* Failure.refused("Proxmox does not accept the token.");
    if (!Http.isSuccess(answer)) return yield* Failure.unreachable(`Proxmox answered with status ${answer.status}.`);
    const reply = yield* Http.json(Reply(data))(answer);
    if (reply.success === 1) return reply.data;
    const { errors = {}, message = "" } = reply;
    const details = Array.map(Record.toEntries(errors), ([parameter, error]) => `${parameter}: ${String.trim(error)}`);
    return yield* deny(String.trim(`${String.trim(message)} ${Array.join(details, "; ")}`));
  });

  /** Waits for the end of a task and tells how it ended. */
  const endOf = (node: string, task: string) =>
    ask(get(pathOf("nodes", node, "tasks", task, "status")), Progress).pipe(
      Effect.repeat({ schedule: Schedule.spaced("2 seconds"), until: ({ status }) => status === "stopped" }),
      // The clone of a large disk takes minutes.
      Effect.timeoutOrElse({
        duration: "15 minutes",
        orElse: () => Failure.unreachable(`The task ${task} did not end within 15 minutes.`),
      }),
      Effect.map(({ exitstatus = "" }) => exitstatus),
    );

  /** Has a task done, and waits until it is. */
  const perform = Effect.fn("Proxmox.perform")(function* (node: string, request: HttpClientRequest.HttpClientRequest) {
    const task = yield* ask(request, TaskId);
    const end = yield* endOf(node, task);
    const isDone = end === "OK" || String.startsWith("WARNINGS")(end);
    return isDone ? undefined : yield* deny(end || `The task ${task} failed.`);
  });

  const isRunning = (guest: Guest) =>
    Effect.map(ask(get(pathTo(guest, "status", "current")), Condition), ({ status }) => status !== "stopped");

  const start = Effect.fn("Proxmox.start")(function* (guest: Guest) {
    if (!(yield* isRunning(guest))) yield* perform(guest.node, post(pathTo(guest, "status", "start")));
  });

  /** Turns a guest off, without asking it. */
  const stop = Effect.fn("Proxmox.stop")(function* (guest: Guest) {
    if (yield* isRunning(guest)) yield* perform(guest.node, post(pathTo(guest, "status", "stop")));
  });

  /** Asks the system of a guest to end, as the power button of a computer does, and waits until it has. */
  const shutdown = Effect.fn("Proxmox.shutdown")(function* (guest: Guest) {
    if (yield* isRunning(guest)) yield* perform(guest.node, post(pathTo(guest, "status", "shutdown")));
  });

  /** Ends the system of a guest and starts it again. One that is off is only started. */
  const reboot = Effect.fn("Proxmox.reboot")(function* (guest: Guest) {
    yield* (yield* isRunning(guest)) ? perform(guest.node, post(pathTo(guest, "status", "reboot"))) : start(guest);
  });

  /** Deletes a guest with its disks, and takes it off the lists of what is backed up and replicated. */
  const remove = Effect.fn("Proxmox.remove")(function* (guest: Guest) {
    yield* stop(guest);
    yield* perform(guest.node, del(pathTo(guest), { urlParams: { purge: 1 } }));
  });

  const configure = (guest: Guest, parameters: UrlParams.Input) =>
    ask(put(pathTo(guest, "config")).pipe(bodyUrlParams(parameters)), Schema.Unknown);

  /** Gives a container a disk of another size. Proxmox refuses to make one smaller. */
  const resize = Effect.fn("Proxmox.resize")(function* (guest: Guest, gigabytes: number) {
    const size = sizeOf(gigabytes);
    const { rootfs } = yield* ask(get(pathTo(guest, "config")), Volumes);
    if (Array.contains(String.split(rootfs, ","), `size=${size}`)) return;
    yield* perform(guest.node, put(pathTo(guest, "resize")).pipe(bodyUrlParams({ disk: "rootfs", size })));
  });

  /**
   * What the system of a guest says of its network cards. That of a virtual machine says it only if the agent of QEMU
   * runs there.
   */
  const cardsOf = (guest: Guest) =>
    guest.type === "lxc"
      ? ask(get(pathTo(guest, "interfaces")), Schema.Array(Card))
      : ask(get(pathTo(guest, "agent", "network-get-interfaces")), Schema.Struct({ result: Schema.Array(Card) })).pipe(
          Effect.map(Struct.get("result")),
          Effect.catchIf(Failure.isRefusal, () => Effect.succeed([])),
        );

  /** The snapshots that wsctl has made. Those of the operator are not for customers. */
  const snapshotsOf = (guest: Guest) =>
    Effect.map(ask(get(pathTo(guest, "snapshot")), Snapshots), (found) =>
      Array.filterMap(found, ({ name, snaptime }) =>
        String.startsWith(`${mark}-`)(name) && snaptime !== undefined
          ? Result.succeed({ id: name, madeAt: DateTime.makeUnsafe(snaptime * 1000) })
          : Result.failVoid,
      ),
    );

  const removeSnapshot = Effect.fn("Proxmox.removeSnapshot")(function* (guest: Guest, name: string) {
    yield* perform(guest.node, del(pathTo(guest, "snapshot", name)));
  });

  const configurationOf = (guest: Guest) => ask(get(pathTo(guest, "config")), Configured);

  const rulesOf = (guest: Guest) => ask(get(pathTo(guest, "firewall", "rules")), Rules);

  /** Whether the firewall of a guest is on. */
  const isGuarded = (guest: Guest) =>
    Effect.map(ask(get(pathTo(guest, "firewall", "options")), Firewall), ({ enable }) => enable === 1);

  /** Whether the firewall of the data center is on. Without it, no rule for a guest counts. */
  const isInForce = Effect.map(ask(get("/cluster/firewall/options"), Firewall), ({ enable }) => enable === 1);

  /** Which connections of a guest get through. */
  const connectionsOf = Effect.fn("Proxmox.connectionsOf")(function* (
    guest: Guest,
    configured: typeof Configured.Type,
  ) {
    const passes = passesOf(yield* rulesOf(guest));
    if (isAll(passes)) return passes;
    const counts = Record.isEmptyReadonlyRecord(unseen(configured)) && (yield* isGuarded(guest)) && (yield* isInForce);
    return counts ? passes : all;
  });

  /** Has the firewall of a guest look at what comes and goes, and at what the cards call themselves if that is `known`. */
  const guard = Effect.fn("Proxmox.guard")(function* (guest: Guest, known = false) {
    const isOn = yield* isGuarded(guest);
    yield* ask(
      put(pathTo(guest, "firewall", "options")).pipe(
        bodyUrlParams({
          enable: 1,
          // A guest that gets its address from DHCP would lose it.
          dhcp: 1,
          // What was not stopped before is stopped only by the rules of wsctl.
          ...(isOn ? {} : { policy_in: "ACCEPT", policy_out: "ACCEPT", macfilter: 0 }),
          ...(known ? { macfilter: 1 } : {}),
        }),
      ),
      Schema.Unknown,
    );
  });

  /** Lets a guest send from these addresses of a card, and from no others. */
  const confine = Effect.fn("Proxmox.confine")(function* (
    guest: Guest,
    seat: Addresses.Seat,
    known: ReadonlyArray<string>,
  ) {
    const name = Addresses.filterOf(seat);
    const lists = pathTo(guest, "firewall", "ipset");
    const list = pathTo(guest, "firewall", "ipset", name);
    const isKnown = Array.contains(known, name);
    if (!isKnown) yield* ask(post(lists).pipe(bodyUrlParams({ name })), Schema.Unknown);
    const former = isKnown ? Array.map(yield* ask(get(list), Members), Struct.get("cidr")) : [];
    const wanted = Array.flatMap([seat.ipv4, seat.ipv6], (address) => (address === undefined ? [] : [address.ip]));
    yield* Effect.forEach(
      Array.difference(wanted, former),
      (cidr) => ask(post(list).pipe(bodyUrlParams({ cidr })), Schema.Unknown),
      { discard: true },
    );
    yield* Effect.forEach(
      Array.difference(former, wanted),
      (cidr) => ask(del(pathTo(guest, "firewall", "ipset", name, cidr)), Schema.Unknown),
      { discard: true },
    );
  });

  /**
   * Gives a guest the addresses that the operator has for it, and the cards for them. Where its product counts those of
   * IPv4, it can send from no other address, neither of the internet nor of a network card, so that no customer takes that
   * of another one.
   */
  const seat = Effect.fn("Proxmox.seat")(function* (
    guest: Guest,
    { addresses }: Panel.Account,
    { cloudInit, ipv4, ipv6 }: Settings,
  ) {
    if (ipv4 === null && ipv6 === null) return undefined;
    const configured = yield* configurationOf(guest);
    const { net0: first } = configured;
    if (!Predicate.isString(first)) return yield* Failure.refused("The guest has no network card net0.");
    const seats = Addresses.seatsFor(addresses);
    const isDynamic = ipv4 === null;
    const cardOf = (one: Addresses.Seat) => {
      const former = configured[`net${one.card}`];
      const card = Predicate.isString(former) ? former : undefined;
      if (guest.type === "lxc") return Addresses.containerCard(one, isDynamic, card, first);
      return card ?? Addresses.machineCard(first);
    };
    const cards = Record.fromEntries(Array.map(seats, (one) => [`net${one.card}`, cardOf(one)] as const));
    const spare = Addresses.spareParts(configured, seats);
    if (!isDynamic) {
      const known = Array.map(yield* ask(get(pathTo(guest, "firewall", "ipset")), Lists), Struct.get("name"));
      yield* Effect.forEach(seats, (one) => confine(guest, one, known), { discard: true });
      yield* guard(guest, true);
    }
    return yield* configure(guest, {
      ...cards,
      ...(isDynamic ? {} : unseen(cards)),
      ...(guest.type === "qemu" && cloudInit
        ? Record.fromEntries(
            Array.map(seats, (one) => [`ipconfig${one.card}`, Addresses.networkOf(one, isDynamic)] as const),
          )
        : {}),
      ...(Array.isReadonlyArrayEmpty(spare) ? {} : { delete: Array.join(spare, ",") }),
    });
  });

  const letThrough = Effect.fn("Proxmox.letThrough")(function* (guest: Guest, passes: Panel.MachineConnections) {
    if (!isAll(passes) && !(yield* isInForce)) {
      return yield* Failure.refused(
        "The firewall of the data center is off in Proxmox, so nothing would be stopped. Switch it on there first.",
      );
    }
    const wanted = rulesFor(passes);
    const former = ofMark(yield* rulesOf(guest));
    const rules = pathTo(guest, "firewall", "rules");
    // Proxmox puts a new rule before all others. So the last one comes first, and those of before count until then.
    yield* Effect.forEach(
      Array.reverse(wanted),
      (rule) => ask(post(rules).pipe(bodyUrlParams({ ...rule, enable: 1, comment: mark })), Schema.Unknown),
      { discard: true },
    );
    // Each that is deleted moves those behind it.
    yield* Effect.forEach(
      Array.reverse(former),
      ({ pos }) => ask(del(`${rules}/${pos + wanted.length}`), Schema.Unknown),
      { discard: true },
    );
    if (isAll(passes)) return undefined;
    yield* guard(guest);
    const cards = unseen(yield* configurationOf(guest));
    if (!Record.isEmptyReadonlyRecord(cards)) yield* configure(guest, cards);
    return undefined;
  });

  /** Whether an ID can be given to a guest. */
  const isFree = (vmid: number | string) =>
    ask(get("/cluster/nextid", { urlParams: { vmid } }), GuestId).pipe(
      Effect.as(true),
      Effect.catchIf(Failure.isRefusal, () => Effect.succeed(false)),
    );

  const guests = ask(get("/cluster/resources", { urlParams: { type: "vm" } }), Guests);

  /** The guest that a service is to have, wherever it was moved to, if it still exists, whosever it is. */
  const lookUp = Effect.fn("Proxmox.lookUp")(function* ({ data: { vmid } }: Panel.Held) {
    if (vmid === undefined) return yield* Failure.refused("It is not known which guest the service has.");
    const found = Array.findFirst(yield* guests, (guest) => `${guest.vmid}` === vmid);
    // A guest that the token may not see is not listed, as if it did not exist.
    return Option.isSome(found) || (yield* isFree(vmid))
      ? found
      : yield* Failure.refused(`Proxmox does not list the guest ${vmid}, but does not call its ID free either.`);
  });

  /** The guest of a service, if it still exists. */
  const find = Effect.fn("Proxmox.find")(function* (account: Panel.Held) {
    const found = yield* lookUp(account);
    return Option.isNone(found) || isOf(account.id)(found.value)
      ? found
      : yield* Failure.refused(
          `The guest ${found.value.vmid} does not have the tag ${tagOf(account.id)}. It may belong to someone else.`,
        );
  });

  /** Gives a guest the tag of a service in place of that of another one. The tags of the operator stay. */
  const adopt = Effect.fn("Proxmox.adopt")(function* (account: Panel.Held) {
    const found = yield* lookUp(account);
    if (Option.isNone(found) || isOf(account.id)(found.value)) return;
    const others = Array.filter(tagsIn(found.value.tags ?? ""), (tag) => !String.startsWith(tagPrefix)(tag));
    yield* configure(found.value, { tags: Array.join([...others, tagOf(account.id)], ";") });
  });

  const existing = (account: Panel.Held) =>
    Effect.flatMap(
      find(account),
      Option.match({ onNone: () => Failure.refused("The guest does not exist any more."), onSome: Effect.succeed }),
    );

  /**
   * Looks for a guest that an earlier attempt has made for a service. It has
   * neither its name nor its tag before it is complete, so what is being made
   * at the moment is waited for.
   */
  const findMade = Effect.fn("Proxmox.findMade")(function* (service: Domain.ServiceId, { guest, node }: Settings) {
    const typefilter = guest === "lxc" ? "vzcreate" : "qmclone";
    const tasks = yield* ask(
      get(pathOf("nodes", node, "tasks"), { urlParams: { source: "active", typefilter } }),
      Tasks,
    );
    yield* Effect.forEach(tasks, ({ upid }) => endOf(node, upid), { concurrency: "unbounded", discard: true });
    const neighbours = yield* ask(get(pathOf("nodes", node, guest)), Neighbours);
    return Option.map(Array.findFirst(neighbours, isOf(service)), ({ vmid }) => vmid);
  });

  const make = Effect.fn("Proxmox.make")(function* (account: Panel.Account, wanted: Settings, source: number | string) {
    const vmid = yield* ask(get("/cluster/nextid"), GuestId);
    yield* perform(wanted.node, creation(account, wanted, source, vmid)).pipe(
      // If the ID is taken now, another guest that was made at the same time
      // has got it. The next attempt is given another one.
      Effect.catchIf(Failure.isRefusal, (refusal) =>
        Effect.flatMap(isFree(vmid), (free) => (free ? Effect.fail(refusal) : Failure.unreachable(refusal.detail))),
      ),
    );
    return vmid;
  });

  return {
    adopt,
    ask,
    cardsOf,
    configurationOf,
    configure,
    connectionsOf,
    existing,
    find,
    findMade,
    guests,
    letThrough,
    make,
    perform,
    reboot,
    remove,
    removeSnapshot,
    resize,
    seat,
    shutdown,
    snapshotsOf,
    start,
    stop,
  };
};

/** What the product says the guests are made from, if it says it for this type of guest. */
const sourceOf = (wanted: Settings) => {
  const source = wanted.guest === "lxc" ? wanted.template : wanted.clone;
  // The customer may have chosen a container where the product describes a machine.
  const isDescribed = wanted.guest === "qemu" || (wanted.diskGigabytes !== null && wanted.bridge !== "");
  return source === "" || source === null || !isDescribed
    ? Failure.refused("The product does not say what its guests are made from.")
    : Effect.succeed(source);
};

export const proxmox = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 8006,
  usernameLength: 32,
  options: [
    "node",
    "guest",
    "template",
    "clone",
    "cores",
    "memoryMegabytes",
    "diskGigabytes",
    "storage",
    "snapshots",
    "bridge",
    "ipv4",
    "ipv6",
    "moreIpv4",
    "moreIpv6",
    "cloudInit",
    "start",
  ],
  systems: ["template", "clone"],
  actions: ["start", "shutdown", "reboot", "reinstall"],
  deeds: ["insert-disc", "eject-disc"],
  kept: ["vmid"],
  takesKey,
  driver: Effect.map(Effect.all([Http.Http, Http.Sockets]), ([http, sockets]) => ({
    test: (server) => Effect.asVoid(connect(http, server).ask(get("/version"), Version)),
    accounts: (server) =>
      Effect.map(connect(http, server).guests, (guests) =>
        Array.flatMap(guests, (guest) => (guest.template === 1 ? [] : [listedAs(guest)])),
      ),
    open: (server, settings) => {
      const {
        adopt,
        ask,
        cardsOf,
        configurationOf,
        configure,
        connectionsOf,
        existing,
        find,
        findMade,
        letThrough,
        make,
        perform,
        reboot,
        remove,
        removeSnapshot,
        resize,
        seat,
        shutdown,
        snapshotsOf,
        start,
        stop,
      } = connect(http, server);

      /** Gives a virtual machine what it cannot have while it is cloned, and starts a guest if it is to. */
      const finish = Effect.fn("Proxmox.finish")(function* (account: Panel.Account, wanted: Settings, guest: Guest) {
        if (guest.type === "qemu") {
          yield* configure(guest, {
            name: hostNameOf(account, guest.vmid),
            tags: tagOf(account.id),
            cores: wanted.cores,
            memory: wanted.memoryMegabytes,
            ...(wanted.cloudInit
              ? {
                  ciuser: account.username,
                  cipassword: account.password,
                  // Proxmox wants it encoded, although the whole request is so once more.
                  ...(account.sshKey === null ? {} : { sshkeys: encodeURIComponent(account.sshKey) }),
                  ...(wanted.ipv4 === null && wanted.ipv6 === null ? { ipconfig0: "ip=dhcp" } : {}),
                }
              : {}),
          });
        }
        yield* seat(guest, account, wanted);
        if (wanted.start) yield* start(guest);
      });

      /**
       * Makes a guest anew from what it was made from, with the same ID. What
       * was on its disks is lost. A virtual machine is deleted and cloned again.
       */
      const reinstall = Effect.fn("Proxmox.reinstall")(function* (account: Panel.Account) {
        const guest = yield* existing(account);
        const wanted = { ...(yield* settingsFor(account, settings)), guest: guest.type };
        const source = yield* sourceOf(wanted);
        const passes = yield* connectionsOf(guest, yield* configurationOf(guest));
        yield* stop(guest);
        // They are of the disks that go now.
        yield* Effect.forEach(yield* snapshotsOf(guest), ({ id }) => removeSnapshot(guest, id), { discard: true });
        if (guest.type === "lxc") {
          yield* perform(guest.node, creation(account, { ...wanted, node: guest.node }, source, guest.vmid, true));
        } else {
          yield* perform(guest.node, del(pathTo(guest), { urlParams: { purge: 1 } }));
          yield* perform(wanted.node, creation(account, wanted, source, guest.vmid));
        }
        const anew = { ...guest, node: guest.type === "lxc" ? guest.node : wanted.node };
        // The rules go with a virtual machine that is deleted, and nobody has said that they are not needed any more.
        if (!isAll(passes)) yield* letThrough(anew, passes);
        yield* finish(account, wanted, anew);
      });

      const usage = Effect.fn("Proxmox.usage")(function* (account: Panel.Held) {
        const guest = yield* existing(account);
        const { disk, maxdisk } = yield* ask(get(pathTo(guest, "status", "current")), Disk);
        // Proxmox counts traffic from the last start of the guest, so it is not told.
        return { disk: { used: megabytes(disk), limit: megabytes(maxdisk) } };
      });

      /** Gives a guest the processors, the memory and the disk that the product and the options say. */
      const change = Effect.fn("Proxmox.change")(function* (account: Panel.Account) {
        const wanted = yield* settingsFor(account, settings);
        const { cores, diskGigabytes, memoryMegabytes } = wanted;
        const guest = yield* existing(account);
        yield* configure(guest, { cores, memory: memoryMegabytes });
        yield* seat(guest, account, wanted);
        if (guest.type === "lxc" && diskGigabytes !== null) yield* resize(guest, diskGigabytes);
      });

      /** Whether customers can have a disc inserted. A container has no drive. */
      const hasDiscs = settings.guest === "qemu" && settings.discs !== "";

      return {
        adopt,
        addressCount: (account) => Effect.map(settingsFor(account, settings), Struct.pick(["ipv4", "ipv6"])),
        earlier: Effect.fn("Proxmox.earlier")(function* (account) {
          const made = yield* findMade(account.id, yield* settingsFor(account, settings));
          return Option.map(made, (vmid) => ({ username: account.username, data: { vmid: `${vmid}` } }));
        }),
        create: Effect.fn("Proxmox.create")(function* (account) {
          const wanted = yield* settingsFor(account, settings);
          const { guest: type, node } = wanted;
          if (account.sshKey !== null && !takesKey(wanted)) {
            return yield* Failure.unsupported("Proxmox can give a virtual machine an SSH key only through cloud-init.");
          }
          const source = yield* sourceOf(wanted);
          const made = yield* findMade(account.id, wanted);
          const vmid = Option.isSome(made) ? made.value : yield* make(account, wanted, source);
          const guest = { node, type, vmid };
          yield* finish(account, wanted, guest).pipe(
            Effect.tapError((error) =>
              Failure.isRefusal(error) && Option.isNone(made) ? Effect.ignore(remove(guest)) : Effect.void,
            ),
          );
          return { username: type === "lxc" ? "root" : account.username, data: { vmid: `${vmid}` } };
        }),
        // There is no place for the reason.
        suspend: (account) => Effect.flatMap(existing(account), stop),
        unsuspend: (account) => Effect.flatMap(existing(account), start),
        terminate: (account) =>
          Effect.flatMap(find(account), Option.match({ onNone: () => Effect.void, onSome: remove })),
        change,
        // It counts when cloud-init runs next, which is when the guest starts.
        setPassword: Effect.fn("Proxmox.setPassword")(function* (account) {
          const { cloudInit, guest: type } = yield* settingsFor(account, settings);
          if (type === "lxc" || !cloudInit) {
            return yield* Failure.unsupported("Proxmox can set the password of a guest only through cloud-init.");
          }
          return yield* configure(yield* existing(account), { cipassword: account.password });
        }),
        machine: Effect.fn("Proxmox.machine")(function* (account) {
          const guest = yield* existing(account);
          const doing = yield* ask(get(pathTo(guest, "status", "current")), Doing);
          const isRunning = doing.status !== "stopped";
          const configured = yield* configurationOf(guest);
          return {
            isRunning,
            cores: doing.cpus ?? null,
            load: isRunning ? (doing.cpu ?? null) : null,
            memoryMegabytes: isRunning ? megabytesIn(doing.mem) : null,
            memoryLimit: megabytesIn(doing.maxmem),
            diskMegabytes: guest.type === "lxc" && isRunning ? megabytesIn(doing.disk) : null,
            diskLimit: megabytesIn(doing.maxdisk),
            addresses: isRunning ? addressesOn(cardsIn(configured), yield* cardsOf(guest)) : [],
            connections: yield* connectionsOf(guest, configured),
          };
        }),
        course: Effect.fn("Proxmox.course")(function* (account, span) {
          const guest = yield* existing(account);
          const urlParams = { timeframe: span, cf: "AVERAGE" };
          const told = yield* ask(get(pathTo(guest, "rrddata"), { urlParams }), Measured);
          return Array.map(told, (one) => ({
            at: DateTime.makeUnsafe(one.time * 1000),
            load: one.cpu ?? null,
            memoryMegabytes: megabytesIn(one.mem ?? undefined),
            received: one.netin ?? null,
            sent: one.netout ?? null,
            read: one.diskread ?? null,
            written: one.diskwrite ?? null,
          }));
        }),
        backups: {
          all: Effect.fn("Proxmox.snapshots")(function* (account) {
            const found = yield* snapshotsOf(yield* existing(account));
            return {
              // Proxmox does not tell how large they are.
              backups: Array.map(found, (one) => ({ ...one, parts: ["files" as const], megabytes: null })),
              most: null,
            };
          }),
          snapshots: {
            outlast: false,
            most: (account) => Effect.map(settingsFor(account, settings), ({ snapshots }) => snapshots ?? 0),
            make: Effect.fn("Proxmox.makeSnapshot")(function* (account) {
              const guest = yield* existing(account);
              const now = yield* Clock.currentTimeMillis;
              yield* perform(
                guest.node,
                post(pathTo(guest, "snapshot")).pipe(
                  bodyUrlParams({ snapname: `${mark}-${Math.floor(now / 1000)}`, description: "Made by wsctl" }),
                ),
              );
            }),
            remove: Effect.fn("Proxmox.forgetSnapshot")(function* (account, name) {
              const guest = yield* existing(account);
              const found = yield* snapshotsOf(guest);
              if (Array.some(found, ({ id }) => id === name)) yield* removeSnapshot(guest, name);
            }),
          },
          restoring: {
            always: ["files"],
            passwords: ["files"],
            // The guest gets what was set of it that day as well. So it is told anew what it may have, and what is stopped.
            restore: Effect.fn("Proxmox.restore")(function* (account, name) {
              const guest = yield* existing(account);
              const doing = yield* ask(get(pathTo(guest, "status", "current")), Condition);
              const configured = yield* configurationOf(guest);
              const passes = yield* connectionsOf(guest, configured);
              const given = Record.filter(configured, (_, part) => isGiven(part));
              yield* perform(guest.node, post(pathTo(guest, "snapshot", name, "rollback")));
              const surplus = Array.filter(
                Record.keys(yield* configurationOf(guest)),
                (part) => isGiven(part) && !Record.has(given, part),
              );
              yield* configure(guest, {
                ...given,
                ...(Array.isReadonlyArrayEmpty(surplus) ? {} : { delete: Array.join(surplus, ",") }),
              });
              if (!isAll(passes)) yield* letThrough(guest, passes);
              if (doing.status !== "stopped") yield* start(guest);
            }),
            // To go back is waited for.
            restored: () => Effect.succeed("done"),
          },
        },
        deeds: {
          "insert-disc": hasDiscs
            ? {
                choices: Effect.fn("Proxmox.discs")(function* (account) {
                  const { node } = yield* existing(account);
                  const images = yield* ask(
                    get(pathOf("nodes", node, "storage", settings.discs, "content"), { urlParams: { content: "iso" } }),
                    Images,
                  );
                  return Array.map(images, ({ volid }) => ({ id: volid, name: String.replace(/^.*[/:]/u, "")(volid) }));
                }),
                run: Effect.fn("Proxmox.insertDisc")(function* (account, choice) {
                  const guest = yield* existing(account);
                  const configured = yield* configurationOf(guest);
                  const drive = driveIn(configured);
                  if (Option.isNone(drive))
                    return yield* Failure.refused("The virtual machine has no place for a disc.");
                  const others = Array.filter(startsFrom(configured), (device) => device !== drive.value);
                  yield* configure(guest, {
                    [drive.value]: `${choice},media=cdrom`,
                    boot: orderOf([drive.value, ...others]),
                  });
                  return undefined;
                }),
              }
            : undefined,
          "eject-disc": hasDiscs
            ? {
                run: Effect.fn("Proxmox.ejectDisc")(function* (account) {
                  const guest = yield* existing(account);
                  const configured = yield* configurationOf(guest);
                  const drive = Option.filter(driveIn(configured), (name) => configured[name] !== undefined);
                  if (Option.isNone(drive)) return undefined;
                  const others = Array.filter(startsFrom(configured), (device) => device !== drive.value);
                  yield* configure(guest, { [drive.value]: "none,media=cdrom", boot: orderOf(others) });
                  return undefined;
                }),
              }
            : undefined,
        },
        console: Effect.fn("Proxmox.console")(function* (account) {
          const guest = yield* existing(account);
          const { password, port, ticket } = yield* ask(
            post(pathTo(guest, "vncproxy")).pipe(
              bodyUrlParams({ websocket: 1, ...(guest.type === "qemu" ? { "generate-password": 1 } : {}) }),
            ),
            Screen,
          );
          const url = new URL(
            `/api2/json${pathTo(guest, "vncwebsocket")}`,
            String.replace(/^https/u, "wss")(Panel.endpoint(http, server).base),
          );
          url.searchParams.set("port", `${port}`);
          url.searchParams.set("vncticket", Redacted.value(ticket));
          return { url, password: password ?? ticket };
        }),
        // The ticket counts only for whoever shows the token as well.
        relay: (_, url) => sockets.open(server, url, { headers: shownTo(server), protocols: ["binary"] }),
        letThrough: (account, passes) => Effect.flatMap(existing(account), (guest) => letThrough(guest, passes)),
        // Proxmox does not know how much of its disk a virtual machine uses.
        ...(settings.guest === "lxc" ? { usage } : {}),
        act: {
          start: (account) => Effect.flatMap(existing(account), start),
          shutdown: (account) => Effect.flatMap(existing(account), shutdown),
          reboot: (account) => Effect.flatMap(existing(account), reboot),
          reinstall,
        },
      };
    },
  })),
});
