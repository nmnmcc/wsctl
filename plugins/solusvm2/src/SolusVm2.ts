/**
 * Virtual servers of SolusVM 2, through its API with the token of a user who
 * may manage all servers. Machines are made in a project of that user, which
 * the product names, so customers have no user in SolusVM.
 *
 * Every machine has the ID of its service in its description, which it gets
 * as it is made. So a machine that an earlier attempt made is found in the
 * project, and nothing is done to one that does not have it.
 *
 * SolusVM documents its failures by their status alone, and does its work in
 * tasks after it has answered. They are not waited for, as the states of a
 * task are not documented.
 *
 * SolusVM chooses a new password of root itself, which wsctl keeps as the
 * password of the service.
 *
 * There is no way to the screen of a machine here: SolusVM documents a call for
 * that, and not where a browser would connect to then. So nobody is offered to
 * start from a disc either, as what is on one is installed on the screen.
 */
import { Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  Clock,
  DateTime,
  Effect,
  Option,
  Order,
  pipe,
  Record,
  Redacted,
  Result,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { HttpClientRequest } from "effect/http";

const Whole = Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000_000 }));

const Settings = Schema.Struct({
  /** The project of the operator's user in which machines are made. */
  projectId: Whole,
  planId: Whole,
  locationId: Whole,
  /** The image of the operating system. */
  osId: Whole,
  /** How many snapshots its customer may have. The plan has to allow them as well. */
  snapshots: Setting.optional(Setting.Number.check(Schema.isBetween({ minimum: 0, maximum: 50 }))),
});

/** What tells machines apart, which is all that a list or a new machine needs to have. */
const Named = Schema.Struct({
  id: Schema.Int,
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

/** An address of a machine, with the names to which it leads back. */
const Address = Schema.Struct({
  id: Schema.Int,
  ip: Schema.String,
  is_reverse_dns_enabled: Schema.optionalKey(Schema.Boolean),
  reverse_dns: Schema.optionalKey(
    Schema.NullOr(Schema.Array(Schema.Struct({ id: Schema.Int, ip: Schema.String, domain: Schema.String }))),
  ),
});
type Address = typeof Address.Type;

/** A machine as SolusVM describes it. What it uses may be missing while it is being made. */
const Machine = Schema.Struct({
  ...Named.fields,
  real_status: Schema.String,
  is_suspended: Schema.Boolean,
  /** Whether SolusVM does something with it that is not over yet. */
  is_processing: Schema.Boolean,
  plan: Schema.Struct({ id: Schema.Int }),
  ips: Schema.optionalKey(Schema.Array(Address)),
  /** The disk in gibibytes, and the memory in bytes. */
  specifications: Schema.optionalKey(Schema.Struct({ disk: Schema.Finite, ram: Schema.Finite, vcpu: Schema.Finite })),
  /** In bytes. */
  usage: Schema.optionalKey(
    Schema.Struct({
      network: Schema.Struct({ incoming: Schema.Finite, outgoing: Schema.Finite }),
      disk: Schema.Struct({ actual_size: Schema.Finite }),
    }),
  ),
});
type Machine = typeof Machine.Type;

const One = Schema.Struct({ data: Machine });
const Reset = Schema.Struct({ data: Schema.Struct({ password: Schema.RedactedFromValue(Schema.String) }) });
const Made = Schema.Struct({ data: Named });
const Several = Schema.Struct({ data: Schema.Array(Named) });
/** Machines as staff see them beside the services, and how many pages of them there are. */
const Listing = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      ...Named.fields,
      name: Schema.String,
      is_suspended: Schema.Boolean,
      plan: Schema.optionalKey(Schema.NullOr(Schema.Struct({ name: Schema.optionalKey(Schema.String) }))),
      ips: Schema.optionalKey(Schema.Array(Address)),
      created_at: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
  meta: Schema.Struct({ last_page: Schema.Int }),
});
const Snapshots = Schema.Struct({ data: Schema.Array(Schema.Struct({ id: Schema.Int, name: Schema.String })) });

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

const markOf = (service: Domain.ServiceId): string => `wsctl-${service}`;

/** A mark in a description, in which whoever made the machine may have written something as well. */
const marks = /wsctl-(?<service>[\da-f-]{36})/u;

const markedIn = (description: string | null | undefined): Domain.ServiceId | null =>
  pipe(
    String.match(marks)(description ?? ""),
    Option.flatMapNullishOr(({ groups }) => Panel.serviceIn(groups?.["service"] ?? "")),
    Option.getOrNull,
  );

/** Whether a machine has the mark of a service. */
const isOf =
  (service: Domain.ServiceId) =>
  ({ description }: typeof Named.Type): boolean =>
    markedIn(description) === service;

/**
 * What the name of a snapshot of wsctl says of when it was made, in seconds. SolusVM does not document how it writes
 * that. Those of the operator have other names, and are not for customers.
 */
const SnapshotName = Schema.TemplateLiteralParser(["wsctl-", Schema.FiniteFromString.check(Schema.isInt())]);

/** The name of an address itself, beside those that SolusVM may have for others of its network. */
const nameOf = ({ ip, reverse_dns: names }: Address) => Array.findFirst(names ?? [], (one) => one.ip === ip);

const megabytes = (bytes: number): number => Math.round(bytes / 1024 ** 2);

const { bodyJsonUnsafe, delete: del, get, patch, post } = HttpClientRequest;

/** A request of a gentle stop or restart, which the system of the machine is asked to do. */
const gently = bodyJsonUnsafe({ force: false });

const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Sends a request, and gives back an answer of success or of something that is not there. */
  const send = Effect.fn("SolusVm2.send")(function* (request: HttpClientRequest.HttpClientRequest) {
    const answer: Http.Answer = yield* Http.exchange(
      client,
      request.pipe(
        HttpClientRequest.prependUrl(`${base}/api/v1`),
        HttpClientRequest.bearerToken(server.secret),
        HttpClientRequest.acceptJson,
      ),
    );
    if (Http.isSuccess(answer) || answer.status === 404) return answer;
    if (answer.status === 401) return yield* Failure.refused("SolusVM does not accept the token.");
    if (answer.status === 403) return yield* Failure.refused("The token may not do this.");
    if (answer.status === 429 || answer.status >= 500) {
      return yield* Failure.unreachable(`SolusVM answered with status ${answer.status}.`);
    }
    return yield* Failure.refused(`SolusVM refused the request with status ${answer.status}.`);
  });

  const ask = <A>(request: HttpClientRequest.HttpClientRequest, data: Schema.Codec<A, unknown>) =>
    Effect.flatMap(send(request), (answer) =>
      answer.status === 404 ? Failure.refused("SolusVM does not know what was asked for.") : Http.json(data)(answer),
    );

  /** The machine that a service is to have, if it still exists, whosever it is. */
  const lookUp = Effect.fn("SolusVm2.lookUp")(function* ({ data }: Panel.Held) {
    const { id } = yield* Schema.decodeUnknownEffect(Kept)(data).pipe(
      Effect.catchTag("SchemaError", () => Failure.refused("It is not known which machine the service has.")),
    );
    const answer = yield* send(get(`/servers/${id}`));
    return answer.status === 404 ? Option.none<Machine>() : Option.some((yield* Http.json(One)(answer)).data);
  });

  /** The machine of a service, if it still exists. */
  const find = Effect.fn("SolusVm2.find")(function* (account: Panel.Held) {
    const found = yield* lookUp(account);
    return Option.isNone(found) || isOf(account.id)(found.value)
      ? found
      : yield* Failure.refused(
          `The machine ${found.value.id} does not have ${markOf(account.id)} in its description. It may belong to someone else.`,
        );
  });

  /** Gives a machine the mark of a service in place of that of another one. What else is in its description stays. */
  const adopt = Effect.fn("SolusVm2.adopt")(function* (account: Panel.Held) {
    const found = yield* lookUp(account);
    if (Option.isNone(found)) return;
    const { description, id } = found.value;
    const written = String.trim(String.replace(marks, "")(description ?? ""));
    yield* order(
      patch(`/servers/${id}`).pipe(bodyJsonUnsafe({ description: String.trim(`${written} ${markOf(account.id)}`) })),
    );
  });

  /** All machines that the token may see. */
  const machines = Stream.paginate(1, (page) =>
    Effect.map(
      ask(get("/servers", { urlParams: { page } }), Listing),
      ({ data, meta }) => [data, page < meta.last_page ? Option.some(page + 1) : Option.none()] as const,
    ),
  ).pipe(Stream.runCollect);

  const existing = (account: Panel.Held) =>
    Effect.flatMap(
      find(account),
      Option.match({ onNone: () => Failure.refused("The machine does not exist any more."), onSome: Effect.succeed }),
    );

  /** The machine that an earlier attempt has made for a service. */
  const findMade = (service: Domain.ServiceId, { projectId }: Settings) =>
    Effect.map(ask(get(`/projects/${projectId}/servers`), Several), ({ data }) => Array.findFirst(data, isOf(service)));

  /** Asks SolusVM to do something, which it confirms with a task or with what it did. */
  const order = (request: HttpClientRequest.HttpClientRequest) => Effect.asVoid(ask(request, Schema.Unknown));

  const snapshotsOf = Effect.fn("SolusVm2.snapshotsOf")(function* ({ id: machine }: Machine) {
    const { data } = yield* ask(get(`/servers/${machine}/snapshots`), Snapshots);
    return Array.filterMap(data, ({ id, name }) =>
      Result.fromOption(Schema.decodeUnknownOption(SnapshotName)(name), () => null).pipe(
        Result.map(([, seconds]) => ({ id: `${id}`, madeAt: DateTime.makeUnsafe(seconds * 1000) })),
      ),
    );
  });

  /** One snapshot of a machine. Whoever names one of another machine finds none. */
  const snapshotOf = (machine: Machine, wanted: string) =>
    Effect.map(
      snapshotsOf(machine),
      Array.findFirst(({ id }) => id === wanted),
    );

  return { adopt, ask, existing, find, findMade, machines, order, send, snapshotOf, snapshotsOf };
};

/** A machine as staff see it beside the services. Customers have no user there, so its owner is none of them. */
const listedAs = (machine: (typeof Listing.Type)["data"][number]): Panel.Listed => ({
  id: `${machine.id}`,
  username: "",
  domain: Panel.hostIn(machine.name),
  called: machine.name,
  name: "",
  company: "",
  email: null,
  plan: machine.plan?.name ?? "",
  ip: Option.getOrElse(
    Option.map(
      Array.findFirst(machine.ips ?? [], ({ ip }) => !String.includes(":")(ip)),
      Struct.get("ip"),
    ),
    () => "",
  ),
  suspended: machine.is_suspended,
  since: Panel.dayIn(String.slice(0, 10)(machine.created_at ?? "")),
  reseller: null,
  data: { id: `${machine.id}` },
  mark: markedIn(machine.description),
});

const isRunning = ({ real_status }: Machine): boolean => real_status === "started";

const on = ({ id }: Machine, action: string) => post(`/servers/${id}/${action}`);

export const solusvm2 = Panel.make({
  settings: Settings,
  access: ["key"],
  port: 443,
  // Customers have no user there.
  usernameLength: 32,
  options: ["planId", "locationId", "osId", "snapshots"],
  systems: ["osId"],
  actions: ["start", "shutdown", "reboot", "reinstall"],
  deeds: ["rescue", "disk"],
  kept: ["id"],
  driver: Effect.map(Http.Http, (http) => ({
    test: (server) => Effect.asVoid(connect(http, server).send(get("/auth"))),
    accounts: (server) => Effect.map(connect(http, server).machines, Array.map(listedAs)),
    open: (server, settings) => {
      const { adopt, ask, existing, find, findMade, order, send, snapshotOf, snapshotsOf } = connect(http, server);

      /** Has a machine start from something else, and does so at once. One that is broken may not do what it is asked. */
      const startFrom = (source: "disk" | "rescue") => ({
        run: Effect.fn("SolusVm2.startFrom")(function* (account: Panel.Held) {
          const machine = yield* existing(account);
          yield* order(patch(`/servers/${machine.id}`).pipe(bodyJsonUnsafe({ boot_mode: source })));
          yield* order(
            isRunning(machine) ? on(machine, "restart").pipe(bodyJsonUnsafe({ force: true })) : on(machine, "start"),
          );
        }),
      });

      return {
        adopt,
        earlier: Effect.fn("SolusVm2.earlier")(function* (account) {
          const made = yield* findMade(account.id, yield* settingsFor(account, settings));
          return Option.map(made, ({ id }) => ({ username: "root", data: { id: `${id}` } }));
        }),
        create: Effect.fn("SolusVm2.create")(function* (account) {
          const wanted = yield* settingsFor(account, settings);
          const made = yield* findMade(account.id, wanted);
          const id = Option.isSome(made)
            ? made.value.id
            : (yield* ask(
                post("/servers").pipe(
                  bodyJsonUnsafe({
                    name: account.domain ?? account.username,
                    description: markOf(account.id),
                    password: Redacted.value(account.password),
                    project: wanted.projectId,
                    plan: wanted.planId,
                    location: wanted.locationId,
                    os: wanted.osId,
                  }),
                ),
                Made,
              )).data.id;
          return { username: "root", data: { id: `${id}` } };
        }),
        // There is no place for the reason.
        suspend: Effect.fn("SolusVm2.suspend")(function* (account) {
          const machine = yield* existing(account);
          if (!machine.is_suspended) yield* order(on(machine, "suspend"));
        }),
        unsuspend: Effect.fn("SolusVm2.unsuspend")(function* (account) {
          const machine = yield* existing(account);
          if (machine.is_suspended) yield* order(on(machine, "resume"));
        }),
        terminate: (account) =>
          Effect.flatMap(
            find(account),
            Option.match({
              onNone: () => Effect.void,
              onSome: (machine) =>
                Panel.once(order(del(`/servers/${machine.id}`)), Effect.map(find(account), Option.isNone)),
            }),
          ),
        // The disk grows with the plan. SolusVM refuses to make it smaller.
        change: Effect.fn("SolusVm2.change")(function* (account) {
          const { planId } = yield* settingsFor(account, settings);
          const machine = yield* existing(account);
          if (machine.plan.id === planId) return;
          yield* order(on(machine, "resize").pipe(bodyJsonUnsafe({ plan_id: planId, preserve_disk: false })));
        }),
        newPassword: Effect.fn("SolusVm2.newPassword")(function* (account) {
          const machine = yield* existing(account);
          const { data } = yield* ask(
            on(machine, "reset_password").pipe(bodyJsonUnsafe({ send_password_to_current_user: false })),
            Reset,
          );
          return data.password;
        }),
        usage: Effect.fn("SolusVm2.usage")(function* (account) {
          const { specifications, usage } = yield* existing(account);
          if (specifications === undefined || usage === undefined) {
            return yield* Failure.unreachable("SolusVM does not tell yet what the machine uses.");
          }
          return {
            disk: { used: megabytes(usage.disk.actual_size), limit: specifications.disk * 1024 },
            // SolusVM does not document the units of its limits.
            traffic: { used: megabytes(usage.network.incoming + usage.network.outgoing), limit: null },
          };
        }),
        machine: Effect.fn("SolusVm2.machine")(function* (account) {
          const machine = yield* existing(account);
          const { ips = [], specifications, usage } = machine;
          return {
            isRunning: isRunning(machine),
            cores: specifications?.vcpu ?? null,
            // SolusVM does not document what its number for the processors means, and tells nothing of the memory.
            load: null,
            memoryMegabytes: null,
            memoryLimit: specifications === undefined ? null : megabytes(specifications.ram),
            diskMegabytes: usage === undefined ? null : megabytes(usage.disk.actual_size),
            diskLimit: specifications === undefined ? null : specifications.disk * 1024,
            addresses: Array.map(
              Array.sortWith(ips, ({ ip }) => String.includes(":")(ip), Order.Boolean),
              (one) => ({
                address: one.ip,
                reverse: Option.getOrNull(
                  Option.flatMap(nameOf(one), ({ domain }) => Schema.decodeOption(Domain.HostName)(domain)),
                ),
              }),
            ),
            connections: null,
          };
        }),
        nameAddress: Effect.fn("SolusVm2.nameAddress")(function* (account, address, name) {
          const { ips = [] } = yield* existing(account);
          const one = yield* Effect.fromOption(Array.findFirst(ips, ({ ip }) => ip === address)).pipe(
            Effect.catch(() => Failure.refused(`${address} is none of the addresses of the machine.`)),
          );
          if (one.is_reverse_dns_enabled === false)
            return yield* Failure.refused(`Names for ${address} are not switched on in SolusVM.`);
          const path = Option.map(nameOf(one), ({ id }) => `/reverse_dns/${id}`);
          if (name === null) return yield* Option.isSome(path) ? Effect.asVoid(send(del(path.value))) : Effect.void;
          const named = { ip: address, domain: name };
          return yield* order(
            Option.isSome(path)
              ? patch(path.value).pipe(bodyJsonUnsafe(named))
              : post("/reverse_dns").pipe(bodyJsonUnsafe({ ...named, ip_id: one.id })),
          );
        }),
        backups: {
          all: (account) =>
            Effect.map(Effect.flatMap(existing(account), snapshotsOf), (found) => ({
              // SolusVM does not document in what it tells how large they are.
              backups: Array.map(found, (one) => ({ ...one, parts: ["files" as const], megabytes: null })),
              most: null,
            })),
          snapshots: {
            // SolusVM does not say whether they are still there, so nobody may count on that.
            outlast: false,
            most: (account) => Effect.map(settingsFor(account, settings), ({ snapshots }) => snapshots ?? 0),
            make: Effect.fn("SolusVm2.makeSnapshot")(function* (account) {
              const { id } = yield* existing(account);
              const now = yield* Clock.currentTimeMillis;
              const name = `wsctl-${Math.floor(now / 1000)}`;
              yield* order(post(`/servers/${id}/snapshots`).pipe(bodyJsonUnsafe({ name })));
            }),
            remove: Effect.fn("SolusVm2.removeSnapshot")(function* (account, id) {
              const found = yield* snapshotOf(yield* existing(account), id);
              if (Option.isSome(found)) yield* send(del(`/snapshots/${id}`));
            }),
          },
          restoring: {
            always: ["files"],
            passwords: ["files"],
            restore: Effect.fn("SolusVm2.restore")(function* (account, id) {
              const found = yield* snapshotOf(yield* existing(account), id);
              if (Option.isNone(found)) return yield* Failure.refused("The snapshot does not exist any more.");
              return yield* order(post(`/snapshots/${id}/revert`));
            }),
            restored: (account) =>
              Effect.map(existing(account), ({ is_processing: isBusy }) => (isBusy ? "running" : "done")),
          },
        },
        deeds: {
          /** A system for repairs, in which the password of root counts as well. It stays so until the machine starts from its disk. */
          rescue: startFrom("rescue"),
          disk: startFrom("disk"),
        },
        act: {
          start: Effect.fn("SolusVm2.start")(function* (account) {
            const machine = yield* existing(account);
            if (!isRunning(machine)) yield* order(on(machine, "start"));
          }),
          shutdown: Effect.fn("SolusVm2.shutdown")(function* (account) {
            const machine = yield* existing(account);
            if (isRunning(machine)) yield* order(on(machine, "stop").pipe(gently));
          }),
          reboot: Effect.fn("SolusVm2.reboot")(function* (account) {
            const machine = yield* existing(account);
            yield* order(isRunning(machine) ? on(machine, "restart").pipe(gently) : on(machine, "start"));
          }),
          /** Installs the system anew. What was on the disk is lost. SolusVM takes no password for it. */
          reinstall: Effect.fn("SolusVm2.reinstall")(function* (account) {
            const { osId } = yield* settingsFor(account, settings);
            const machine = yield* existing(account);
            yield* order(on(machine, "reinstall").pipe(bodyJsonUnsafe({ os: osId })));
          }),
        },
      };
    },
  })),
});
