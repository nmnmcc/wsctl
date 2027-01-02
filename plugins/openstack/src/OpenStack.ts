/**
 * Machines in a cloud of OpenStack, or in one that speaks as it does, such as Virtuozzo Hybrid Infrastructure. All are in one
 * project of the operator, to which the application credential belongs; customers have no access to the cloud.
 *
 * Every machine has a tag with the ID of its service, which it gets as it is made. So a machine that an earlier attempt made
 * is found, and nothing is done to one that does not have it. Its snapshots have the ID as a property, and its address from
 * the floating ones has it as its description, as both stay when a machine is deleted.
 *
 * The cloud answers before it has done what it is asked. What a machine is at tells when that is over.
 *
 * A machine has either the disk of its flavor or a volume of a size that the product names. The image of a machine with a
 * volume is a mere note of a snapshot elsewhere, so such a machine has no snapshots here.
 */
import { type Domain, Failure, Http, Panel, Setting } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  Context,
  Effect,
  Function,
  Option,
  Order,
  Predicate,
  Record,
  Redacted,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import type { Digest, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

import { type Cloud, connect, lasting } from "./Cloud.ts";
import { groupFor, letThrough, passesOf, portsOf } from "./Groups.ts";

const Settings = Schema.Struct({
  /** Each of these is named by its name or by its ID. */
  flavor: Setting.Line,
  image: Setting.Line,
  network: Setting.Line,
  /** The network of whose addresses a machine gets one, if its own network has none that the internet knows. */
  floatingNetwork: Setting.OptionalLine,
  /** In gigabytes. Without it, a machine has the disk of its flavor. */
  disk: Setting.optional(Setting.Number.check(Schema.isBetween({ minimum: 1, maximum: 65_536 }))),
  region: Setting.OptionalLine,
  /** How many snapshots its customer may have. */
  snapshots: Setting.optional(Setting.Number.check(Schema.isBetween({ minimum: 0, maximum: 50 }))),
});
type Settings = typeof Settings.Type;

/** The beginning of the tag that has the ID of the service of a machine. */
const tagged = "wsctl-service-";

/** The property of a snapshot that has it. */
const mark = "wsctl-service";

const markOf = (service: Domain.ServiceId) => `${tagged}${service}`;

const Address = Schema.Struct({
  addr: Schema.String,
  version: Schema.Int,
  "OS-EXT-IPS:type": Schema.optionalKey(Schema.String),
});

const Machine = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  created: Schema.String,
  status: Schema.String,
  /** What is being done with it, if anything is. */
  "OS-EXT-STS:task_state": Schema.NullOr(Schema.String),
  fault: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
  tags: Schema.Array(Schema.String),
  /** Its memory is in megabytes, and its disk in gigabytes. */
  flavor: Schema.Struct({
    original_name: Schema.String,
    vcpus: Schema.Int,
    ram: Schema.Finite,
    disk: Schema.Finite,
  }),
  /** Nothing for a machine with a volume. */
  image: Schema.Union([Schema.Literal(""), Schema.Struct({ id: Schema.String })]),
  /** By the names of its networks. */
  addresses: Schema.Record(Schema.String, Schema.Array(Address)),
  security_groups: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String }))),
  "os-extended-volumes:volumes_attached": Schema.Array(Schema.Struct({ id: Schema.String })),
});
type Machine = typeof Machine.Type;

const One = Schema.Struct({ server: Machine });
const Several = Schema.Struct({ servers: Schema.Array(Machine) });
const Made = Schema.Struct({ server: Schema.Struct({ id: Schema.String }) });

const Named = Schema.Struct({ id: Schema.String, name: Schema.NullOr(Schema.String) });
const Flavors = Schema.Struct({ flavors: Schema.Array(Named) });
const Networks = Schema.Struct({
  networks: Schema.Array(Schema.Struct({ ...Named.fields, port_security_enabled: Schema.optionalKey(Schema.Boolean) })),
});

const Image = Schema.Struct({
  ...Named.fields,
  status: Schema.String,
  created_at: Schema.DateTimeUtcFromString,
  /** In bytes, once it is there. */
  size: Schema.NullOr(Schema.Finite),
  [mark]: Schema.optionalKey(Schema.String),
});
const Images = Schema.Struct({ images: Schema.Array(Image) });

/** An address that leads to one of a machine, which the internet does not know. */
const Floating = Schema.Struct({ id: Schema.String, description: Schema.optionalKey(Schema.NullOr(Schema.String)) });
const Floatings = Schema.Struct({ floatingips: Schema.Array(Floating) });
const NewFloating = Schema.Struct({ floatingip: Floating });

/** A disk that a machine has for itself, with its size in gigabytes. */
const Volume = Schema.Struct({
  volume: Schema.Struct({
    id: Schema.String,
    size: Schema.Finite,
    status: Schema.String,
    bootable: Schema.String,
  }),
});

/** Where the cloud has a page with the screen of a machine. */
const Screen = Schema.Struct({ remote_console: Schema.Struct({ url: Schema.URLFromString }) });

/** What wsctl keeps of a machine. */
const Id = Schema.String.check(Schema.isUUID());
const Kept = Schema.Struct({ id: Id, region: Schema.String });

const Choices = Schema.toCodecStringTree(Settings.mapFields(Struct.map(Schema.optionalKey)));

/** What the customer chose, and what the product says about the rest. */
const settingsFor = Effect.fnUntraced(function* ({ options }: Panel.Account, settings: Settings) {
  const choices = yield* Schema.decodeEffect(Choices)(Record.filter(options, String.isNonEmpty)).pipe(
    Effect.catchTag("SchemaError", (error) =>
      Failure.refused(`The options of the service do not fit: ${error.message}`),
    ),
  );
  return (choices.disk ?? null) !== null && settings.disk === null
    ? yield* Failure.refused("The product has no size of the disk that an option could change.")
    : { ...settings, ...choices };
});

const isId = Schema.is(Id);

const { bodyJsonUnsafe, delete: del, get, post, put } = HttpClientRequest;

const on = (id: string, action: Schema.JsonObject) => post(`/servers/${id}/action`).pipe(bodyJsonUnsafe(action));

/** While a machine is at one of these, more is to come. */
const working = ["BUILD", "REBUILD", "RESIZE", "REBOOT", "HARD_REBOOT"];

const isIdle = (machine: Machine | null): boolean =>
  machine === null || (machine["OS-EXT-STS:task_state"] === null && !Array.contains(working, machine.status));

/** Those that the internet knows go first: a machine may have another address that only leads to it. */
const addressesOf = ({ addresses }: Machine): ReadonlyArray<Panel.MachineAddress> =>
  Array.map(
    Array.sortWith(
      Array.flatten(Record.values(addresses)),
      (one) => (one.version === 4 ? (one["OS-EXT-IPS:type"] === "floating" ? 0 : 1) : 2),
      Order.Number,
    ),
    ({ addr }) => ({ address: addr, reverse: null }),
  );

/** What cloud-init has to change in an image in which root gets in from afar only with a key, or not at all. */
const letPasswordsIn = `mkdir -p /etc/ssh/sshd_config.d && printf 'PermitRootLogin yes\\nPasswordAuthentication yes\\n' > /etc/ssh/sshd_config.d/00-wsctl.conf && { systemctl restart sshd || systemctl restart ssh; }`;

const firstBoot = (account: Panel.Account) =>
  Effect.map(Panel.firstBoot(account, account.sshKey === null ? [letPasswordsIn] : []), Base64.encode);

/** The one of these that a product means. */
const meant = <A extends typeof Named.Type>(all: ReadonlyArray<A>, wanted: string, what: string) => {
  const fitting = Array.filter(all, ({ id, name }) => id === wanted || name === wanted);
  const [first] = fitting;
  return first === undefined || fitting.length > 1
    ? Failure.refused(
        first === undefined
          ? `The cloud has no ${what} "${wanted}".`
          : `The cloud has more than one ${what} "${wanted}". The product has to name its ID.`,
      )
    : Effect.succeed(first);
};

/** A machine as staff see it beside the services. */
const listedAs = (region: string, machine: Machine): Panel.Listed => ({
  id: machine.id,
  username: "",
  domain: Panel.hostIn(machine.name),
  called: machine.name,
  name: "",
  company: "",
  email: null,
  plan: machine.flavor.original_name,
  ip: Option.match(Array.head(addressesOf(machine)), { onNone: () => "", onSome: ({ address }) => address }),
  // To suspend turns a machine off, and so can its customer.
  suspended: machine.status === "ACTIVE" ? false : null,
  since: Panel.dayIn(String.slice(0, 10)(machine.created)),
  reseller: null,
  data: { id: machine.id, region },
  mark: Option.match(Array.findFirst(machine.tags, String.startsWith(tagged)), {
    onNone: () => null,
    onSome: (tag) => Panel.serviceIn(String.slice(tagged.length)(tag)),
  }),
});

/** What is done with machines in one region. */
const within = (cloud: Cloud) => {
  const { ask, reach, region } = cloud;

  const perform = (request: HttpClientRequest.HttpClientRequest) =>
    Effect.flatMap(reach("compute", request), ({ status }) =>
      status === 404 ? Failure.refused("The cloud does not know what was asked for.") : Effect.void,
    );

  /** A machine, whosever it is, or nothing if it does not exist any more. */
  const read = Effect.fnUntraced(function* (id: string) {
    const answer = yield* reach("compute", get(`/servers/${id}`));
    if (answer.status === 404) return null;
    const { server } = yield* Http.json(One)(answer);
    return Array.contains(["DELETED", "SOFT_DELETED"], server.status) ? null : server;
  });

  /** Waits until nothing is being done with a machine, and fails if that did not end well. */
  const settled = Effect.fn("OpenStack.settled")(function* (id: string) {
    const machine = yield* lasting(read(id), isIdle);
    if (machine === null) return yield* Failure.refused("The machine does not exist any more.");
    return machine.status === "ERROR"
      ? yield* Failure.refused(machine.fault?.message ?? "The cloud says that the machine has an error.")
      : machine;
  });

  /** Deletes a machine, and waits until it is gone. One that is gone is deleted. */
  const remove = (id: string) =>
    Effect.asVoid(Effect.andThen(reach("compute", del(`/servers/${id}`)), lasting(read(id), Predicate.isNull)));

  /** Has the cloud do something with a machine, and waits until it is done. */
  const act = (id: string, action: Schema.JsonObject) => Effect.andThen(perform(on(id, action)), settled(id));

  /** The machine that an earlier attempt has made for a service. */
  const findMade = (service: Domain.ServiceId) =>
    Effect.map(
      ask("compute", get("/servers/detail", { urlParams: { tags: markOf(service) } }), Several),
      ({ servers }) => Array.findFirst(servers, ({ tags }) => Array.contains(tags, markOf(service))),
    );

  /** The address that leads to a machine, if wsctl had one made. */
  const floatingOf = (service: Domain.ServiceId) =>
    Effect.map(
      ask("network", get("/floatingips", { urlParams: { description: markOf(service) } }), Floatings),
      ({ floatingips }) => Array.filter(floatingips, ({ description }) => description === markOf(service)),
    );

  const networkOf = Effect.fnUntraced(function* (wanted: string) {
    const urlParams = isId(wanted) ? { id: wanted } : { name: wanted };
    return yield* meant((yield* ask("network", get("/networks", { urlParams }), Networks)).networks, wanted, "network");
  });

  /** The snapshots that were made of the machine of a service, also those that are not there yet. */
  const snapshotsOf = (service: Domain.ServiceId) =>
    Effect.map(ask("image", get("/images", { urlParams: { [mark]: service, limit: 100 } }), Images), ({ images }) =>
      Array.filter(images, (image) => image[mark] === service),
    );

  /** All machines of the project in the region. The cloud tells so many at once as it likes, until there are no more. */
  const all = Stream.paginate("", (marker) =>
    Effect.map(
      ask("compute", get("/servers/detail", { urlParams: marker === "" ? {} : { marker } }), Several),
      ({ servers }) => [servers, Option.map(Array.last(servers), Struct.get("id"))] as const,
    ),
  ).pipe(
    Stream.map((machine) => listedAs(region, machine)),
    Stream.runCollect,
  );

  return {
    act,
    all,
    findMade,
    floatingOf,
    perform,
    read,
    region,
    remove,
    settled,
    snapshotsOf,
    flavorOf: Effect.fnUntraced(function* (wanted: string) {
      const { flavors } = yield* ask("compute", get("/flavors"), Flavors);
      return yield* meant(flavors, wanted, "flavor");
    }),
    /** An image that is made anew keeps its name at many clouds, so the newest one is meant. */
    imageOf: Effect.fnUntraced(function* (wanted: string) {
      const urlParams = {
        ...(isId(wanted) ? { id: `in:${wanted}` } : { name: wanted }),
        status: "active",
        sort: "created_at:desc",
      };
      const { images } = yield* ask("image", get("/images", { urlParams }), Images);
      return yield* Option.match(
        Array.findFirst(images, ({ id, name }) => id === wanted || name === wanted),
        { onNone: () => Failure.refused(`The cloud has no image "${wanted}".`), onSome: Effect.succeed },
      );
    }),
    networkOf,
    /** Has an address lead to a machine, unless one does. */
    float: Effect.fn("OpenStack.float")(function* (service: Domain.ServiceId, machine: string, from: string) {
      if (Array.isReadonlyArrayNonEmpty(yield* floatingOf(service))) return yield* Effect.void;
      const { id } = yield* networkOf(from);
      const [port] = yield* portsOf(cloud, machine);
      if (port === undefined) return yield* Failure.refused("The machine is in no network.");
      const floatingip = { floating_network_id: id, port_id: port.id, description: markOf(service) };
      return yield* Effect.asVoid(
        ask("network", post("/floatingips").pipe(bodyJsonUnsafe({ floatingip })), NewFloating),
      );
    }),
    /** Gives away again the address that led to a machine. */
    sink: (service: Domain.ServiceId) =>
      Effect.flatMap(
        floatingOf(service),
        Effect.forEach(({ id }) => reach("network", del(`/floatingips/${id}`)), { discard: true }),
      ),
    /** Deletes a snapshot. One that is not there any more is deleted. */
    forget: (id: string) => Effect.asVoid(reach("image", del(`/images/${id}`))),
    /** The volume with which a machine begins, if it has one. */
    volumeOf: (machine: Machine) =>
      Effect.map(
        Effect.forEach(machine["os-extended-volumes:volumes_attached"], ({ id }) =>
          Effect.map(ask("volume", get(`/volumes/${id}`), Volume), Struct.get("volume")),
        ),
        Array.findFirst(({ bootable }) => bootable === "true"),
      ),
    grow: Effect.fn("OpenStack.grow")(function* (volume: string, size: number) {
      const request = post(`/volumes/${volume}/action`).pipe(bodyJsonUnsafe({ "os-extend": { new_size: size } }));
      const answer = yield* reach("volume", request);
      if (answer.status === 404) return yield* Failure.refused("The disk of the machine does not exist any more.");
      const { volume: grown } = yield* lasting(
        ask("volume", get(`/volumes/${volume}`), Volume),
        (one) => one.volume.status !== "extending",
      );
      return grown.size < size
        ? yield* Failure.refused(`The cloud did not enlarge the disk, whose status is ${grown.status}.`)
        : undefined;
    }),
    /** After a machine got another flavor, the cloud waits to hear whether it is to stay. */
    confirm: Effect.fn("OpenStack.confirm")(function* (machine: Machine) {
      if (machine.status !== "VERIFY_RESIZE") return machine;
      yield* perform(on(machine.id, { confirmResize: null }));
      yield* lasting(read(machine.id), (now) => now?.status !== "VERIFY_RESIZE");
      return yield* settled(machine.id);
    }),
    /** Makes a machine anew. One with a volume needs a later version, without which it would keep what it has. */
    rebuild: Effect.fn("OpenStack.rebuild")(function* ({ id, image }: Machine, rebuild: Schema.JsonObject) {
      const answer = yield* reach("compute", on(id, { rebuild }), image === "" ? "compute 2.93" : undefined);
      if (answer.status === 404) return yield* Failure.refused("The cloud does not know what was asked for.");
      const machine = yield* settled(id);
      if (machine.status === "SHUTOFF") yield* act(id, { "os-start": null });
      return undefined;
    }),
    /** Gives a machine the tag of a service in place of that of another one. The cloud takes all tags at once. */
    tag: ({ id, tags }: Machine, service: Domain.ServiceId) => {
      const others = Array.filter(tags, Predicate.not(String.startsWith(tagged)));
      return perform(put(`/servers/${id}/tags`).pipe(bodyJsonUnsafe({ tags: [...others, markOf(service)] })));
    },
    screen: (id: string) =>
      Effect.map(
        ask(
          "compute",
          post(`/servers/${id}/remote-consoles`).pipe(
            bodyJsonUnsafe({ remote_console: { protocol: "vnc", type: "novnc" } }),
          ),
          Screen,
        ),
        ({ remote_console }) => remote_console.url,
      ),
  };
};

const createdAs = (region: string, machine: Machine): Panel.Created => {
  const [first] = addressesOf(machine);
  return { username: "root", data: { id: machine.id, region }, ...(first !== undefined && { ip: first.address }) };
};

const create = Effect.fn("OpenStack.create")(function* (cloud: Cloud, account: Panel.Account, settings: Settings) {
  const { findMade, flavorOf, float, imageOf, networkOf, region, remove, settled } = within(cloud);
  const made = yield* findMade(account.id);
  const build = Effect.gen(function* () {
    const flavor = yield* flavorOf(settings.flavor);
    const image = yield* imageOf(settings.image);
    const network = yield* networkOf(settings.network);
    const everything = { outgoing: true, ssh: true, incoming: true };
    const server = {
      name: account.domain ?? account.username,
      flavorRef: flavor.id,
      networks: [{ uuid: network.id }],
      // A network may do without groups, and then lets everything through.
      ...(network.port_security_enabled !== false && {
        security_groups: [{ name: yield* groupFor(cloud, everything) }],
      }),
      user_data: yield* firstBoot(account),
      tags: [markOf(account.id)],
      ...(settings.disk === null
        ? { imageRef: image.id }
        : {
            block_device_mapping_v2: [
              {
                boot_index: 0,
                uuid: image.id,
                source_type: "image",
                destination_type: "volume",
                volume_size: settings.disk,
                delete_on_termination: true,
              },
            ],
          }),
    };
    return (yield* cloud.ask("compute", post("/servers").pipe(bodyJsonUnsafe({ server })), Made)).server.id;
  });
  const id = Option.isSome(made) ? made.value.id : yield* build;
  yield* settled(id).pipe(
    // What could not be made is in the way of the next attempt.
    Effect.tapError((failure) => (Failure.isRefusal(failure) ? remove(id) : Effect.void)),
  );
  if (settings.floatingNetwork !== "") yield* float(account.id, id, settings.floatingNetwork);
  return createdAs(region, yield* settled(id));
});

type Services = Digest.Digest | Http.Http | SecureRandom.SecureRandom;

export const openstack = Panel.make({
  settings: Settings,
  access: ["user"],
  port: 5000,
  // Customers have no user there.
  usernameLength: 32,
  options: ["flavor", "image", "disk", "region", "snapshots"],
  systems: ["image"],
  actions: ["start", "shutdown", "reboot", "reinstall"],
  kept: ["id", "region"],
  takesKey: Function.constTrue,
  driver: Effect.map(Effect.all([Effect.context<Services>(), Http.Sockets]), ([services, sockets]) => {
    const connected = (server: Panel.Reached) => connect(Context.get(services, Http.Http), server);
    return {
      test: (server) =>
        Effect.flatMap(
          connected(server).clouds,
          Effect.forEach(({ ask }) => ask("compute", get("/servers", { urlParams: { limit: 1 } }), Schema.Unknown), {
            discard: true,
          }),
        ),
      accounts: (server) =>
        Effect.flatMap(
          connected(server).clouds,
          Effect.fnUntraced(function* (clouds) {
            return Array.flatten(yield* Effect.forEach(clouds, (cloud) => within(cloud).all));
          }),
        ),
      open: (server, settings) => {
        const { cloudIn } = connected(server);

        /** The machine that a service is to have, whosever it is, with the region in which it is, whatever its product says now. */
        const lookUp = Effect.fn("OpenStack.lookUp")(function* ({ data }: Panel.Held) {
          const { id, region } = yield* Schema.decodeUnknownEffect(Kept)(data).pipe(
            Effect.catchTag("SchemaError", () => Failure.refused("It is not known which machine the service has.")),
          );
          const cloud = yield* cloudIn(region);
          const inside = within(cloud);
          return { cloud, inside, machine: yield* inside.read(id) };
        });

        const find = Effect.fn("OpenStack.find")(function* (account: Panel.Held) {
          const found = yield* lookUp(account);
          return found.machine === null || Array.contains(found.machine.tags, markOf(account.id))
            ? found
            : yield* Failure.refused(
                `The machine ${found.machine.id} does not have the tag ${markOf(account.id)}. It may belong to someone else.`,
              );
        });

        const existing = Effect.fnUntraced(function* (account: Panel.Held) {
          const { machine, ...found } = yield* find(account);
          return machine === null
            ? yield* Failure.refused("The machine does not exist any more.")
            : { ...found, machine };
        });

        /** Has the cloud do something with the machine of a service, unless it is that way already. */
        const acting = (name: string, action: Schema.JsonObject, isSo: (status: string) => boolean = () => false) =>
          Effect.fn(`OpenStack.${name}`)(function* (account: Panel.Account) {
            const { inside, machine } = yield* existing(account);
            if (!isSo(machine.status)) yield* inside.act(machine.id, action);
          });
        const start = acting("start", { "os-start": null }, (status) => status === "ACTIVE");
        const stop = acting("stop", { "os-stop": null }, (status) => status === "SHUTOFF");

        const backups: Panel.PanelBackups = {
          all: Effect.fn("OpenStack.snapshots")(function* (account) {
            const { inside } = yield* existing(account);
            const images = Array.filter(yield* inside.snapshotsOf(account.id), ({ status }) => status === "active");
            return {
              backups: Array.map(images, (image) => ({
                id: image.id,
                madeAt: image.created_at,
                parts: ["files" as const],
                megabytes: image.size === null ? null : Math.round(image.size / 1024 ** 2),
              })),
              most: null,
            };
          }),
          snapshots: {
            outlast: true,
            most: (account) => Effect.map(settingsFor(account, settings), ({ snapshots }) => snapshots ?? 0),
            // The machine runs on meanwhile, and the snapshot is there once the cloud says that it is active.
            make: Effect.fn("OpenStack.makeSnapshot")(function* (account) {
              const { inside, machine } = yield* existing(account);
              yield* machine.image === ""
                ? Failure.refused("The machine has a volume, of which wsctl makes no snapshots.")
                : inside.perform(
                    on(machine.id, { createImage: { name: machine.name, metadata: { [mark]: account.id } } }),
                  );
            }),
            remove: Effect.fn("OpenStack.removeSnapshot")(function* (account, id) {
              const { inside } = yield* existing(account);
              yield* inside.forget(id);
            }),
          },
          restoring: {
            always: ["files"],
            passwords: ["files"],
            restore: Effect.fn("OpenStack.restore")(function* (account, id) {
              const { inside, machine } = yield* existing(account);
              yield* inside.rebuild(machine, { imageRef: id });
            }),
            // To go back is waited for.
            restored: () => Effect.succeed("done"),
          },
        };

        return {
          earlier: Effect.fn("OpenStack.earlier")(function* (account) {
            const { region } = yield* settingsFor(account, settings);
            const cloud = yield* cloudIn(region);
            return Option.map(yield* within(cloud).findMade(account.id), (machine) => createdAs(cloud.region, machine));
          }),
          adopt: Effect.fn("OpenStack.adopt")(function* (account) {
            const { inside, machine } = yield* lookUp(account);
            if (machine !== null) yield* inside.tag(machine, account.id);
          }),
          create: Effect.fn("OpenStack.create")(function* (account) {
            const wanted = yield* settingsFor(account, settings);
            return yield* create(yield* cloudIn(wanted.region), account, wanted);
          }, Effect.provideContext(services)),
          // There is nothing in between. To suspend turns the machine off.
          suspend: stop,
          unsuspend: start,
          terminate: Effect.fn("OpenStack.terminate")(function* (account) {
            const { inside, machine } = yield* find(account);
            if (machine !== null) yield* inside.remove(machine.id);
            yield* inside.sink(account.id);
            const snapshots = yield* inside.snapshotsOf(account.id);
            yield* Effect.forEach(snapshots, ({ id }) => inside.forget(id), { discard: true });
          }),
          change: Effect.fn("OpenStack.change")(function* (account) {
            const wanted = yield* settingsFor(account, settings);
            const { inside, machine } = yield* existing(account);
            const { disk } = wanted;
            const volume = disk === null ? null : Option.getOrNull(yield* inside.volumeOf(machine));
            if (disk !== null && volume === null) {
              return yield* Failure.refused(
                "The machine has the disk of its flavor, and only a new one gets a volume.",
              );
            }
            if (disk !== null && volume !== null && volume.size > disk) {
              return yield* Failure.refused(
                `The disk of the machine has ${volume.size} GB, and a disk does not become smaller.`,
              );
            }
            const flavor = yield* inside.flavorOf(wanted.flavor);
            // An earlier attempt may have got this far.
            const now = yield* inside.confirm(machine);
            if (now.flavor.original_name !== flavor.name) {
              yield* inside.confirm(yield* inside.act(now.id, { resize: { flavorRef: flavor.id } }));
            }
            if (disk !== null && volume !== null && volume.size < disk) yield* inside.grow(volume.id, disk);
            return undefined;
          }),
          setPassword: Effect.fn("OpenStack.setPassword")(function* (account) {
            const { inside, machine } = yield* existing(account);
            yield* inside.act(machine.id, { changePassword: { adminPass: Redacted.value(account.password) } });
          }),
          machine: Effect.fn("OpenStack.machine")(function* (account) {
            const { inside, machine } = yield* existing(account);
            const { disk, ram, vcpus } = machine.flavor;
            const volume = machine.image === "" ? yield* inside.volumeOf(machine) : Option.none();
            return {
              isRunning: machine.status === "ACTIVE",
              cores: vcpus,
              load: null,
              memoryMegabytes: null,
              memoryLimit: ram,
              diskMegabytes: null,
              diskLimit: Option.match(volume, { onNone: () => disk, onSome: ({ size }) => size }) * 1024,
              addresses: addressesOf(machine),
              connections: passesOf(machine.security_groups),
            };
          }),
          letThrough: Effect.fn("OpenStack.letThroughTo")(function* (account, passes) {
            const { cloud, machine } = yield* existing(account);
            yield* letThrough(cloud, machine, passes);
          }),
          ...(settings.disk === null && { backups }),
          console: Effect.fn("OpenStack.console")(function* (account) {
            const { inside, machine } = yield* existing(account);
            const page = yield* inside.screen(machine.id);
            // The page has the address at which it connects itself as a part of its own.
            const path = page.searchParams.get("path");
            if (path === null) return yield* Failure.undocumented;
            return {
              url: new URL(String.replace(/^(?!\/)/u, "/")(path), `wss://${page.host}`),
              // Nobody is asked for one there, as only the address lets in.
              password: Redacted.make(""),
            };
          }),
          // The cloud lets in no page but its own.
          relay: (_, url) => sockets.open(server, url, { headers: {}, protocols: ["binary"] }),
          act: {
            start,
            shutdown: stop,
            reboot: acting("reboot", { reboot: { type: "SOFT" } }),
            reinstall: Effect.fn("OpenStack.reinstall")(function* (account) {
              const wanted = yield* settingsFor(account, settings);
              const { inside, machine } = yield* existing(account);
              const { id } = yield* inside.imageOf(wanted.image);
              yield* inside.rebuild(machine, { imageRef: id, user_data: yield* firstBoot(account) });
            }, Effect.provideContext(services)),
          },
        };
      },
    };
  }),
});
