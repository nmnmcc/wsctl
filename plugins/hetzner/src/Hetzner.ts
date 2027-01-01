/**
 * Servers of Hetzner Cloud, which wsctl calls machines. A token belongs to one
 * project of the operator, where all machines are; customers have no access to
 * Hetzner. The server of wsctl is the API itself, at `api.hetzner.cloud`.
 *
 * Every machine has a label with the ID of its service, which it gets as it is
 * made. So a machine that an earlier attempt made is found, and nothing is
 * done to one that does not have it.
 *
 * Hetzner does what it is asked in actions that end after it has answered.
 * They are waited for, as only their end tells whether something was done.
 *
 * Hetzner chooses a new password of root itself, which wsctl keeps as the
 * password of the service. It can do so only while the machine runs.
 *
 * What a machine uses is its traffic in the current billing period of Hetzner.
 * Hetzner does not tell how full the memory and the disk are, and the traffic
 * that it includes is a matter between Hetzner and the operator, not a limit
 * of the service.
 *
 * What is stopped at a machine is stopped by firewalls of Hetzner, one for each
 * mix of what gets through. Every machine for which that is so has the same one,
 * so there are never more than seven.
 */
import { type Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  Context,
  DateTime,
  Effect,
  Function,
  HashMap,
  Option,
  Predicate,
  Record,
  Result,
  Schedule,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import type { Digest, SecureRandom } from "effect/crypto";
import { HttpClientRequest } from "effect/http";

import { hash } from "./ShadowPasswords.ts";

const Settings = Schema.Struct({
  serverType: Setting.Line,
  image: Setting.Line,
  location: Setting.Line,
  /** How many snapshots its customer may have. Hetzner bills the operator for each. */
  snapshots: Setting.optional(Setting.Number.check(Schema.isBetween({ minimum: 0, maximum: 50 }))),
});

/** The label that has the ID of the service of a machine. */
const mark = "wsctl-service";

/** The label of the firewalls that wsctl makes. It says which connections one lets through. */
const gate = "wsctl-lets-through";

const Action = Schema.Struct({
  id: Schema.Int,
  status: Schema.Literals(["running", "success", "error"]),
  error: Schema.NullOr(Schema.Struct({ message: Schema.String })),
});
type Action = typeof Action.Type;

const Acted = Schema.Struct({ action: Action });
const AllActed = Schema.Struct({ actions: Schema.Array(Action) });

const Firewall = Schema.Struct({ id: Schema.Int, labels: Schema.Record(Schema.String, Schema.String) });
type Firewall = typeof Firewall.Type;
const Firewalls = Schema.Struct({ firewalls: Schema.Array(Firewall) });
const NewFirewall = Schema.Struct({ firewall: Firewall });

/** An address with the name to which it leads back. */
const Pointer = Schema.Struct({ ip: Schema.String, dns_ptr: Schema.String });

const Machine = Schema.Struct({
  id: Schema.Int,
  status: Schema.String,
  labels: Schema.Record(Schema.String, Schema.String),
  /** Its memory and its disk are in gigabytes. */
  server_type: Schema.Struct({
    id: Schema.Int,
    name: Schema.String,
    cores: Schema.Int,
    memory: Schema.Finite,
    disk: Schema.Finite,
    architecture: Schema.String,
  }),
  public_net: Schema.Struct({
    ipv4: Schema.NullOr(Pointer),
    /** A network of the machine, and the addresses in it that lead back to a name. */
    ipv6: Schema.NullOr(Schema.Struct({ ip: Schema.String, dns_ptr: Schema.NullOr(Schema.Array(Pointer)) })),
    /** Those of the operator too. */
    firewalls: Schema.optionalKey(Schema.Array(Schema.Struct({ id: Schema.Int }))),
  }),
  /** In bytes, in the current billing period. Nothing while Hetzner has not counted yet. */
  outgoing_traffic: Schema.NullOr(Schema.Finite),
  ingoing_traffic: Schema.NullOr(Schema.Finite),
});
type Machine = typeof Machine.Type;

const One = Schema.Struct({ server: Machine });
const Several = Schema.Struct({ servers: Schema.Array(Machine) });
/** Machines as staff see them beside the services, and whether there are more. */
const Listing = Schema.Struct({
  servers: Schema.Array(Schema.Struct({ ...Machine.fields, name: Schema.String, created: Schema.String })),
  meta: Schema.Struct({ pagination: Schema.Struct({ next_page: Schema.NullOr(Schema.Int) }) }),
});
/** What was measured, each with the moment and what it was then, the latest last. */
const Metrics = Schema.Struct({
  metrics: Schema.Struct({
    time_series: Schema.Record(
      Schema.String,
      Schema.Struct({ values: Schema.Array(Schema.Tuple([Schema.Finite, Schema.String])) }),
    ),
  }),
});

/** How many hours each span has. */
const hours: Readonly<Record<Panel.CourseSpan, number>> = { hour: 1, day: 24, week: 7 * 24, month: 30 * 24 };

/** A copy of the disk of a machine, in gigabytes, once it is there. */
const Image = Schema.Struct({
  id: Schema.Int,
  status: Schema.String,
  created: Schema.DateTimeUtcFromString,
  image_size: Schema.NullOr(Schema.Finite),
});
const Images = Schema.Struct({ images: Schema.Array(Image) });

/** Where a browser gets to the screen of a machine within a minute, and with which password. */
const Console = Schema.Struct({
  wss_url: Schema.URLFromString,
  password: Schema.RedactedFromValue(Schema.String),
  action: Action,
});

/** The image of a disc, of Hetzner or of the project of the operator. */
const Iso = Schema.Struct({
  id: Schema.Int,
  name: Schema.NullOr(Schema.String),
  description: Schema.String,
  /** Nothing for those of the operator, which are for any. */
  architecture: Schema.NullOr(Schema.String),
});
const Isos = Schema.Struct({
  isos: Schema.Array(Iso),
  meta: Schema.Struct({ pagination: Schema.Struct({ next_page: Schema.NullOr(Schema.Int) }) }),
});

/** The system for repairs, into which the machine starts once, and its password of root. */
const Rescue = Schema.Struct({ root_password: Schema.RedactedFromValue(Schema.String), action: Action });

/** A new password of root, which counts once the action has succeeded. */
const Reset = Schema.Struct({ root_password: Schema.RedactedFromValue(Schema.String), action: Action });

/** A new machine, with what makes it and then starts it. */
const Made = Schema.Struct({ server: Machine, action: Action, next_actions: Schema.Array(Action) });

const Mistake = Schema.Struct({ error: Schema.Struct({ code: Schema.String, message: Schema.String }) });

/** What may be over when the same is asked again. */
const passing = ["conflict", "locked", "maintenance", "rate_limit_exceeded"];

/** What wsctl keeps of a machine. */
const Kept = Schema.Struct({ id: Schema.FiniteFromString.check(Schema.isInt()) });

type Settings = typeof Settings.Type;

const Choices = Schema.toCodecStringTree(Settings.mapFields(Struct.map(Schema.optionalKey)));

/** What the customer chose, and what the product says about the rest. */
const settingsFor = ({ options }: Panel.Account, settings: Settings): Effect.Effect<Settings, Failure.ModuleError> =>
  Schema.decodeEffect(Choices)(Record.filter(options, String.isNonEmpty)).pipe(
    Effect.catchTag("SchemaError", (error) =>
      Failure.refused(`The options of the service do not fit: ${error.message}`),
    ),
    Effect.map((choices) => ({ ...settings, ...choices })),
  );

const Command = Schema.fromJsonString(Schema.Array(Schema.String));

/** Runs a script of the shell with an argument, which the shell does not read as a part of it. */
const running = (script: string, argument: string) =>
  Schema.encodeEffect(Command)(["sh", "-c", script, "wsctl", argument]);

/**
 * Hetzner takes no root password, and keys only by the names that they have
 * in its project. So cloud-init sets both as the system starts for the first
 * time. Hetzner keeps what cloud-init is told, and tells it to every program
 * on the machine that asks. So this has only a hash of the password.
 */
const userDataFor = ({ password, sshKey }: Pick<Panel.Account, "password" | "sshKey">) =>
  Effect.gen(function* () {
    const commands = [
      yield* running(`printf 'root:%s\\n' "$1" | chpasswd -e`, yield* hash(password)),
      ...(sshKey === null
        ? []
        : [yield* running(`mkdir -p -m 700 /root/.ssh && printf '%s\\n' "$1" >> /root/.ssh/authorized_keys`, sshKey)]),
    ];
    return `#cloud-config\nruncmd:\n${Array.join(
      Array.map(commands, (command) => `- ${command}\n`),
      "",
    )}`;
  }).pipe(Effect.orDie);

/** Whether a machine is of a type, which the product may name by its name or by its ID. */
const isOfType = ({ server_type: { id, name } }: Machine, type: string): boolean => name === type || `${id}` === type;

const createdAs = ({ id, public_net: { ipv4 } }: Machine) => ({
  username: "root",
  data: { id: `${id}` },
  ...(ipv4 !== null && { ip: ipv4.ip }),
});

const addressOf = ({ dns_ptr, ip }: typeof Pointer.Type): Panel.MachineAddress => ({
  address: ip,
  reverse: Panel.hostIn(dns_ptr),
});

/** The network of IPv6 stands for itself, as nobody but the system of the machine knows which addresses of it are used. */
const addressesOf = ({ public_net: { ipv4, ipv6 } }: Machine): ReadonlyArray<Panel.MachineAddress> => [
  ...(ipv4 === null ? [] : [addressOf(ipv4)]),
  ...(ipv6 === null ? [] : [{ address: ipv6.ip, reverse: null }, ...Array.map(ipv6.dns_ptr ?? [], addressOf)]),
];

const connections = Panel.MachineConnection.literals;

/** What gets through, as the label of a firewall says it. */
const saidOf = (passes: Panel.MachineConnections): string =>
  Array.join(
    Array.filter(connections, (connection) => passes[connection]),
    ".",
  ) || "nothing";

/** Which connections of a machine get through. What one of several firewalls lets through gets through. */
const passesOf = (firewalls: ReadonlyArray<Firewall>): Panel.MachineConnections => {
  const passes = (connection: Panel.MachineConnection) =>
    Array.isReadonlyArrayEmpty(firewalls) ||
    Array.some(firewalls, ({ labels }) => Array.contains(String.split(labels[gate] ?? "", "."), connection));
  return { outgoing: passes("outgoing"), ssh: passes("ssh"), incoming: passes("incoming") };
};

const everybody = ["0.0.0.0/0", "::/0"];
const from = (protocol: string, port?: string) => ({
  direction: "in",
  protocol,
  source_ips: everybody,
  ...(port !== undefined && { port }),
});

/** A firewall has only rules that let something through. What comes in and fits none is stopped. */
const rulesFor = ({ incoming, outgoing, ssh }: Panel.MachineConnections) => [
  ...(ssh ? [from("tcp", "22")] : []),
  ...(incoming
    ? [from("tcp", "1-21"), from("tcp", "23-65535"), from("udp", "1-65535"), from("icmp"), from("esp"), from("gre")]
    : []),
  // What goes out is stopped only once a rule says what may. This address is for examples, and nobody has it.
  ...(outgoing ? [] : [{ direction: "out", protocol: "tcp", port: "9", destination_ips: ["192.0.2.1/32"] }]),
];

const { bodyJsonUnsafe, delete: del, get, post, put } = HttpClientRequest;

const on = ({ id }: Machine, action: string) => post(`/servers/${id}/actions/${action}`);

/** What was measured, if it is a number. */
const numberIn = Schema.decodeOption(Schema.FiniteFromString);

/** Which part of all its processors a machine has used. Hetzner counts 100 for each. */
const partOf = ({ server_type: { cores } }: Machine, used: number) => Math.min(used / 100 / cores, 1);

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Sends a request, and gives back an answer of success or of something that is not there. */
  const send = Effect.fn("Hetzner.send")(function* (request: HttpClientRequest.HttpClientRequest) {
    const answer = yield* Http.exchange(
      client,
      request.pipe(
        HttpClientRequest.prependUrl(`${base}/v1`),
        HttpClientRequest.bearerToken(server.secret),
        HttpClientRequest.acceptJson,
      ),
    );
    if (Http.isSuccess(answer) || answer.status === 404) return answer;
    const { code, message } = Option.match(yield* Effect.option(Http.json(Mistake)(answer)), {
      onNone: () => ({ code: "", message: `Hetzner answered with status ${answer.status}.` }),
      onSome: ({ error }) => error,
    });
    return yield* answer.status >= 500 || Array.contains(passing, code)
      ? Failure.unreachable(message)
      : Failure.refused(message);
  });

  const ask = <A>(request: HttpClientRequest.HttpClientRequest, data: Schema.Codec<A, unknown>) =>
    Effect.flatMap(send(request), (answer) =>
      answer.status === 404 ? Failure.refused("Hetzner does not know what was asked for.") : Http.json(data)(answer),
    );

  /** Waits for the end of an action, and fails if it did not succeed. */
  const settle = (action: Action) =>
    (action.status === "running"
      ? ask(get(`/actions/${action.id}`), Acted).pipe(
          Effect.map(Struct.get("action")),
          Effect.repeat({ schedule: Schedule.spaced("2 seconds"), until: ({ status }) => status !== "running" }),
          // A machine with a large disk takes minutes to be copied or made anew.
          Effect.timeoutOrElse({
            duration: "15 minutes",
            orElse: () => Failure.unreachable(`The action ${action.id} did not end within 15 minutes.`),
          }),
        )
      : Effect.succeed(action)
    ).pipe(
      Effect.flatMap(({ error, status }) =>
        status === "success" ? Effect.void : Failure.refused(error?.message ?? `The action ${action.id} failed.`),
      ),
    );

  /** Has Hetzner do something, and waits until it is done. */
  const perform = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.flatMap(ask(request, Acted), ({ action }) => settle(action));

  /** The machine that a service is to have, if it still exists, whosever it is. */
  const lookUp = Effect.fn("Hetzner.lookUp")(function* ({ data }: Panel.Held) {
    const { id } = yield* Schema.decodeUnknownEffect(Kept)(data).pipe(
      Effect.catchTag("SchemaError", () => Failure.refused("It is not known which machine the service has.")),
    );
    const answer = yield* send(get(`/servers/${id}`));
    return answer.status === 404 ? Option.none<Machine>() : Option.some((yield* Http.json(One)(answer)).server);
  });

  /** The machine of a service, if it still exists. */
  const find = Effect.fn("Hetzner.find")(function* (account: Panel.Held) {
    const found = yield* lookUp(account);
    return Option.isNone(found) || found.value.labels[mark] === account.id
      ? found
      : yield* Failure.refused(
          `The machine ${found.value.id} does not have the label ${mark}=${account.id}. It may belong to someone else.`,
        );
  });

  /** Gives a machine the label of a service. Hetzner takes all labels at once, so the others are repeated. */
  const adopt = Effect.fn("Hetzner.adopt")(function* (account: Panel.Held) {
    const found = yield* lookUp(account);
    if (Option.isNone(found)) return;
    const { id, labels } = found.value;
    yield* ask(put(`/servers/${id}`).pipe(bodyJsonUnsafe({ labels: { ...labels, [mark]: account.id } })), One);
  });

  const existing = (account: Panel.Held) =>
    Effect.flatMap(
      find(account),
      Option.match({ onNone: () => Failure.refused("The machine does not exist any more."), onSome: Effect.succeed }),
    );

  /** The snapshots that were made of the machine of a service, also those that are not there yet. */
  const snapshotsOf = (service: Domain.ServiceId) =>
    Effect.map(
      ask(
        get("/images", { urlParams: { type: "snapshot", label_selector: `${mark}==${service}`, per_page: 50 } }),
        Images,
      ),
      Struct.get("images"),
    );

  /** Deletes a snapshot. One that is not there any more is deleted. */
  const forget = (id: number | string) => Effect.asVoid(send(del(`/images/${id}`)));

  /** The machine that an earlier attempt has made for a service. */
  const findMade = (service: Domain.ServiceId) =>
    Effect.map(ask(get("/servers", { urlParams: { label_selector: `${mark}==${service}` } }), Several), ({ servers }) =>
      Array.head(servers),
    );

  /** Asks the system of a machine to end, and waits until it is off. */
  const shutDown = Effect.fn("Hetzner.shutDown")(function* (machine: Machine) {
    if (machine.status === "off") return;
    // The action ends when the machine has been asked, not when it is off.
    yield* perform(on(machine, "shutdown"));
    yield* ask(get(`/servers/${machine.id}`), One).pipe(
      Effect.repeat({ schedule: Schedule.spaced("2 seconds"), until: ({ server: { status } }) => status === "off" }),
      Effect.timeoutOrElse({
        duration: "5 minutes",
        orElse: () => Failure.unreachable("The machine did not shut down within 5 minutes."),
      }),
    );
  });

  /** What was measured of a machine until now, by the names that Hetzner has for that. */
  const measured = Effect.fn("Hetzner.measured")(function* (
    { id }: Machine,
    type: string,
    since: Parameters<typeof DateTime.subtract>[1],
  ) {
    const end = yield* DateTime.now;
    const start = DateTime.formatIso(DateTime.subtract(end, since));
    const urlParams = { type, start, end: DateTime.formatIso(end) };
    const { metrics } = yield* ask(get(`/servers/${id}/metrics`, { urlParams }), Metrics);
    return metrics.time_series;
  });

  /** How much of its processors a machine has used in the last minutes. */
  const loadOf = Effect.fn("Hetzner.loadOf")(function* (machine: Machine) {
    const { cpu } = yield* measured(machine, "cpu", { minutes: 5 });
    return Array.last(cpu?.values ?? []).pipe(
      Option.flatMap(([, used]) => numberIn(used)),
      Option.map((used) => partOf(machine, used)),
      Option.getOrNull,
    );
  });

  /** What was measured in a span, by the moment. Hetzner measures everything at the same moments. */
  const courseOf = Effect.fn("Hetzner.courseOf")(function* (machine: Machine, span: Panel.CourseSpan) {
    const series = yield* measured(machine, "cpu,disk,network", { hours: hours[span] });
    const told = Record.map(series, ({ values }) => HashMap.fromIterable(values));
    const at = (seconds: number, name: string) =>
      Option.fromUndefinedOr(told[name]).pipe(Option.flatMap(HashMap.get(seconds)), Option.flatMap(numberIn));
    const moments = Array.dedupe(
      Array.flatMap(Record.values(series), ({ values }) => Array.map(values, ([seconds]) => seconds)),
    );
    return Array.map(moments, (seconds): Panel.MachineMoment => ({
      at: DateTime.makeUnsafe(seconds * 1000),
      load: Option.getOrNull(Option.map(at(seconds, "cpu"), (used) => partOf(machine, used))),
      memoryMegabytes: null,
      received: Option.getOrNull(at(seconds, "network.0.bandwidth.in")),
      sent: Option.getOrNull(at(seconds, "network.0.bandwidth.out")),
      read: Option.getOrNull(at(seconds, "disk.0.bandwidth.read")),
      written: Option.getOrNull(at(seconds, "disk.0.bandwidth.write")),
    }));
  });

  /** The firewalls of wsctl that a machine has. */
  const firewallsOf = Effect.fn("Hetzner.firewallsOf")(function* ({ public_net: { firewalls = [] } }: Machine) {
    if (Array.isReadonlyArrayEmpty(firewalls)) return [];
    const known = yield* ask(get("/firewalls", { urlParams: { label_selector: gate } }), Firewalls);
    return Array.filter(known.firewalls, ({ id }) => Array.some(firewalls, (one) => one.id === id));
  });

  /** The firewall that lets this through, which is made for the first machine that needs it. */
  const firewallFor = Effect.fn("Hetzner.firewallFor")(function* (passes: Panel.MachineConnections) {
    const said = saidOf(passes);
    const known = Effect.map(
      ask(get("/firewalls", { urlParams: { label_selector: `${gate}==${said}` } }), Firewalls),
      ({ firewalls }) => Array.head(firewalls),
    );
    const found = yield* known;
    if (Option.isSome(found)) return found.value;
    const body = { name: `wsctl lets through ${said}`, labels: { [gate]: said }, rules: rulesFor(passes) };
    return yield* ask(post("/firewalls").pipe(bodyJsonUnsafe(body)), NewFirewall).pipe(
      Effect.map(Struct.get("firewall")),
      // Somebody has made it for another machine meanwhile.
      Effect.catchIf(Failure.isRefusal, (refusal) =>
        Effect.flatMap(known, Option.match({ onNone: () => Effect.fail(refusal), onSome: Effect.succeed })),
      ),
    );
  });

  /** Puts machines behind a firewall, or takes them away from it. */
  const change = (id: number, action: string, body: Schema.Json) =>
    Effect.flatMap(
      ask(post(`/firewalls/${id}/actions/${action}`).pipe(bodyJsonUnsafe(body)), AllActed),
      ({ actions }) => Effect.forEach(actions, settle, { discard: true }),
    );

  const letThrough = Effect.fn("Hetzner.letThrough")(function* (machine: Machine, passes: Panel.MachineConnections) {
    const said = saidOf(passes);
    const isOpen = Array.every(connections, (connection) => passes[connection]);
    const present = yield* firewallsOf(machine);
    const isWanted = ({ labels }: Firewall) => !isOpen && labels[gate] === said;
    if (!isOpen && (machine.public_net.firewalls ?? []).length > present.length) {
      return yield* Failure.refused(
        "The machine has another firewall at Hetzner, and what that lets through gets through. Take it off there first.",
      );
    }
    const resource = { type: "server", server: { id: machine.id } };
    if (!isOpen && !Array.some(present, isWanted)) {
      const { id } = yield* firewallFor(passes);
      yield* change(id, "apply_to_resources", { apply_to: [resource] });
    }
    // Without the former one for a moment, everything would get through.
    yield* Effect.forEach(
      Array.filter(present, Predicate.not(isWanted)),
      ({ id }) => change(id, "remove_from_resources", { remove_from: [resource] }),
      { discard: true },
    );
    return undefined;
  });

  /** All machines of the project. */
  const machines = Stream.paginate(1, (page) =>
    Effect.map(
      ask(get("/servers", { urlParams: { page, per_page: 50 } }), Listing),
      ({ meta, servers }) => [servers, Option.fromNullOr(meta.pagination.next_page)] as const,
    ),
  ).pipe(Stream.runCollect);

  /** All images of discs that machines of the project can have. */
  const discs = Stream.paginate(1, (page) =>
    Effect.map(
      ask(get("/isos", { urlParams: { page, per_page: 50 } }), Isos),
      ({ isos, meta }) => [isos, Option.fromNullOr(meta.pagination.next_page)] as const,
    ),
  ).pipe(Stream.runCollect);

  return {
    adopt,
    ask,
    discs,
    courseOf,
    existing,
    find,
    findMade,
    firewallsOf,
    forget,
    letThrough,
    loadOf,
    machines,
    perform,
    settle,
    shutDown,
    snapshotsOf,
  };
};

/** A machine as staff see it beside the services. */
const listedAs = (machine: (typeof Listing.Type)["servers"][number]): Panel.Listed => ({
  id: `${machine.id}`,
  username: "",
  domain: Panel.hostIn(machine.name),
  called: machine.name,
  name: "",
  company: "",
  email: null,
  plan: machine.server_type.name,
  ip: machine.public_net.ipv4?.ip ?? "",
  // To suspend turns a machine off, and so can its customer.
  suspended: machine.status === "running" ? false : null,
  since: Panel.dayIn(String.slice(0, 10)(machine.created)),
  reseller: null,
  data: { id: `${machine.id}` },
  mark: Panel.serviceIn(machine.labels[mark] ?? ""),
});

type Services = Digest.Digest | Http.Http | SecureRandom.SecureRandom;

export const hetzner = Panel.make({
  settings: Settings,
  access: ["key"],
  port: 443,
  // Customers have no user there.
  usernameLength: 32,
  options: ["serverType", "image", "location", "snapshots"],
  systems: ["image"],
  actions: ["start", "shutdown", "reboot", "reinstall"],
  deeds: ["rescue", "insert-disc", "eject-disc"],
  kept: ["id"],
  consoleHosts: ["console.hetzner.cloud"],
  takesKey: Function.constTrue,
  driver: Effect.map(Effect.context<Services>(), (services) => ({
    test: (server) =>
      Effect.asVoid(
        connect(Context.get(services, Http.Http), server).ask(get("/servers", { urlParams: { per_page: 1 } }), Several),
      ),
    accounts: (server) => Effect.map(connect(Context.get(services, Http.Http), server).machines, Array.map(listedAs)),
    open: (server, settings) => {
      const {
        adopt,
        ask,
        discs,
        courseOf,
        existing,
        find,
        findMade,
        firewallsOf,
        forget,
        letThrough,
        loadOf,
        perform,
        settle,
        shutDown,
        snapshotsOf,
      } = connect(Context.get(services, Http.Http), server);

      const earlier = ({ id }: Panel.Account) => Effect.map(findMade(id), Option.map(createdAs));

      const start = Effect.fn("Hetzner.start")(function* (account: Panel.Account) {
        const machine = yield* existing(account);
        if (machine.status !== "running") yield* perform(on(machine, "poweron"));
      });

      return {
        adopt,
        earlier,
        create: Effect.fn("Hetzner.create")(function* (account) {
          const { image, location, serverType } = yield* settingsFor(account, settings);
          const made = yield* earlier(account);
          if (Option.isSome(made)) return made.value;
          const {
            action,
            next_actions,
            server: machine,
          } = yield* ask(
            post("/servers").pipe(
              bodyJsonUnsafe({
                name: account.domain ?? account.username,
                server_type: serverType,
                image,
                location,
                user_data: yield* userDataFor(account),
                labels: { [mark]: account.id },
              }),
            ),
            Made,
          );
          // The machine is made, and then started.
          yield* Effect.forEach([action, ...next_actions], settle, { discard: true });
          return createdAs(machine);
        }, Effect.provideContext(services)),
        // There is nothing in between. To suspend turns the machine off, hard.
        suspend: Effect.fn("Hetzner.suspend")(function* (account) {
          const machine = yield* existing(account);
          if (machine.status !== "off") yield* perform(on(machine, "poweroff"));
        }),
        unsuspend: start,
        terminate: (account) =>
          Effect.flatMap(
            find(account),
            Option.match({
              onNone: () => Effect.void,
              onSome: (machine) =>
                Panel.once(perform(del(`/servers/${machine.id}`)), Effect.map(find(account), Option.isNone)),
            }),
          ).pipe(
            // Hetzner keeps the snapshots of a machine that is deleted, and bills them.
            Effect.andThen(snapshotsOf(account.id)),
            Effect.flatMap(Effect.forEach(({ id }) => forget(id), { discard: true })),
          ),
        // The disk grows with the type, after which Hetzner refuses a type with a smaller disk.
        change: Effect.fn("Hetzner.change")(function* (account) {
          const { serverType } = yield* settingsFor(account, settings);
          const machine = yield* existing(account);
          if (isOfType(machine, serverType)) return;
          yield* shutDown(machine);
          yield* perform(
            on(machine, "change_type").pipe(bodyJsonUnsafe({ server_type: serverType, upgrade_disk: true })),
          );
        }),
        usage: Effect.fn("Hetzner.usage")(function* (account) {
          const { ingoing_traffic, outgoing_traffic } = yield* existing(account);
          if (ingoing_traffic === null || outgoing_traffic === null) {
            return yield* Failure.unreachable("Hetzner does not tell yet what the machine uses.");
          }
          return { traffic: { used: Math.round((ingoing_traffic + outgoing_traffic) / 1024 ** 2), limit: null } };
        }),
        machine: Effect.fn("Hetzner.machine")(function* (account) {
          const machine = yield* existing(account);
          const { cores, disk, memory } = machine.server_type;
          const isRunning = machine.status === "running";
          return {
            isRunning,
            cores,
            load: isRunning ? yield* loadOf(machine) : null,
            memoryMegabytes: null,
            memoryLimit: memory * 1024,
            diskMegabytes: null,
            diskLimit: disk * 1024,
            addresses: addressesOf(machine),
            connections: passesOf(yield* firewallsOf(machine)),
          };
        }),
        course: (account, span) => Effect.flatMap(existing(account), (machine) => courseOf(machine, span)),
        letThrough: (account, passes) => Effect.flatMap(existing(account), (machine) => letThrough(machine, passes)),
        newPassword: Effect.fn("Hetzner.newPassword")(function* (account) {
          const machine = yield* existing(account);
          if (machine.status !== "running")
            return yield* Failure.refused("Hetzner makes a new password only while the machine runs.");
          const { action, root_password } = yield* ask(on(machine, "reset_password"), Reset);
          yield* settle(action);
          return root_password;
        }),
        console: Effect.fn("Hetzner.console")(function* (account) {
          const machine = yield* existing(account);
          const { action, password, wss_url: url } = yield* ask(on(machine, "request_console"), Console);
          yield* settle(action);
          return { url, password };
        }),
        backups: {
          all: Effect.fn("Hetzner.snapshots")(function* ({ id }) {
            const images = Array.filter(yield* snapshotsOf(id), ({ status }) => status === "available");
            return {
              backups: Array.map(images, (image) => ({
                id: `${image.id}`,
                madeAt: image.created,
                parts: ["files" as const],
                megabytes: image.image_size === null ? null : Math.round(image.image_size * 1024),
              })),
              most: null,
            };
          }),
          snapshots: {
            outlast: true,
            most: (account) => Effect.map(settingsFor(account, settings), ({ snapshots }) => snapshots ?? 0),
            // The machine runs on meanwhile, and the snapshot is there once Hetzner says that it is available.
            make: Effect.fn("Hetzner.makeSnapshot")(function* (account) {
              const machine = yield* existing(account);
              yield* ask(
                on(machine, "create_image").pipe(
                  bodyJsonUnsafe({
                    type: "snapshot",
                    description: account.domain ?? account.username,
                    labels: { [mark]: account.id },
                  }),
                ),
                Acted,
              );
            }),
            remove: (_, id) => forget(id),
          },
          restoring: {
            always: ["files"],
            passwords: ["files"],
            restore: Effect.fn("Hetzner.restore")(function* (account, id) {
              const machine = yield* existing(account);
              yield* perform(on(machine, "rebuild").pipe(bodyJsonUnsafe({ image: id })));
            }),
            // To go back is waited for.
            restored: () => Effect.succeed("done"),
          },
        },
        nameAddress: Effect.fn("Hetzner.nameAddress")(function* (account, address, name) {
          const machine = yield* existing(account);
          yield* perform(on(machine, "change_dns_ptr").pipe(bodyJsonUnsafe({ ip: address, dns_ptr: name })));
        }),
        deeds: {
          /** The system for repairs has the disks of the machine, which starts as usual again after that. */
          rescue: {
            run: Effect.fn("Hetzner.rescue")(function* (account) {
              const machine = yield* existing(account);
              const { action, root_password } = yield* ask(
                on(machine, "enable_rescue").pipe(bodyJsonUnsafe({ type: "linux64" })),
                Rescue,
              );
              yield* settle(action);
              yield* perform(on(machine, machine.status === "running" ? "reset" : "poweron"));
              return root_password;
            }),
          },
          "insert-disc": {
            choices: Effect.fn("Hetzner.discs")(function* (account) {
              const { server_type: type } = yield* existing(account);
              return Array.filterMap(yield* discs, ({ architecture, description, id, name }) =>
                architecture === null || architecture === type.architecture
                  ? Result.succeed({ id: `${id}`, name: description || (name ?? `${id}`) })
                  : Result.failVoid,
              );
            }),
            run: Effect.fn("Hetzner.insertDisc")(function* (account, choice) {
              const machine = yield* existing(account);
              yield* perform(on(machine, "attach_iso").pipe(bodyJsonUnsafe({ iso: choice })));
            }),
          },
          "eject-disc": {
            run: Effect.fn("Hetzner.ejectDisc")(function* (account) {
              yield* perform(on(yield* existing(account), "detach_iso"));
            }),
          },
        },
        act: {
          start,
          shutdown: Effect.fn("Hetzner.shutdown")(function* (account) {
            const machine = yield* existing(account);
            if (machine.status === "running") yield* perform(on(machine, "shutdown"));
          }),
          reboot: Effect.fn("Hetzner.reboot")(function* (account) {
            const machine = yield* existing(account);
            yield* perform(on(machine, machine.status === "running" ? "reboot" : "poweron"));
          }),
          /** Installs the image anew, with the password of the service. What was on the disk is lost. */
          reinstall: Effect.fn("Hetzner.reinstall")(function* (account) {
            const { image } = yield* settingsFor(account, settings);
            const machine = yield* existing(account);
            yield* perform(
              on(machine, "rebuild").pipe(bodyJsonUnsafe({ image, user_data: yield* userDataFor(account) })),
            );
          }, Effect.provideContext(services)),
        },
      };
    },
  })),
});
