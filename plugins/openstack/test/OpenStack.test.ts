import { assert, layer } from "@effect/vitest";
import { Domain, Http, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, json, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Fiber, Option, Redacted, Ref, Schema, String } from "effect";
import { Base64 } from "effect/encoding";
import { TestClock } from "effect/testing";

import { openstack } from "../src/OpenStack.ts";

const { account: fresh, play, server } = Panels;

const sshKey = Domain.SshKey.make(
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOGSoZ9yfH3ocwFo+pdEe1YkNDDSP9xn9oGQeLhmWQhH jo@example.com",
);

const machineId = "f5dc173b-6804-445a-a6d8-c705dad5b5eb";
const account: Panel.Account = { ...fresh, data: { id: machineId, region: "RegionOne" } };
const tag = `wsctl-service-${fresh.id}`;

const settings = {
  flavor: "m1.small",
  image: "Debian 13",
  network: "public",
  floatingNetwork: "",
  disk: null,
  region: "",
  snapshots: 2,
};

const everything = { outgoing: true, ssh: true, incoming: true };

/** A machine as the reference describes it. */
const machine = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  id: machineId,
  name: "example.com",
  created: "2026-01-30T23:50:00Z",
  status: "ACTIVE",
  "OS-EXT-STS:task_state": null,
  "OS-EXT-STS:vm_state": "active",
  tags: [tag],
  flavor: { original_name: "m1.small", vcpus: 2, ram: 4096, disk: 40, ephemeral: 0, swap: 0, extra_specs: {} },
  image: { id: "70a599e0-31e7-49b7-b260-868f441e862b", links: [] },
  addresses: {
    public: [
      { addr: "2001:db8::7", version: 6, "OS-EXT-IPS:type": "fixed" },
      { addr: "203.0.113.7", version: 4, "OS-EXT-IPS:type": "fixed" },
    ],
  },
  security_groups: [{ name: "wsctl lets through outgoing, ssh, incoming" }],
  "os-extended-volumes:volumes_attached": [],
  ...values,
});

const reading = (values?: Readonly<Record<string, Schema.Json>>) => json({ server: machine(values) });
const missing = json({ itemNotFound: { code: 404, message: "Instance could not be found." } }, 404);
const ordered: Reply = { status: 202, body: "" };

const endpoint = (url: string, region = "RegionOne"): Schema.Json => ({ interface: "public", region_id: region, url });
const catalog = (...more: ReadonlyArray<Schema.Json>): Schema.Json => [
  { type: "compute", endpoints: [endpoint("https://compute.example.net:8774/v2.1/"), ...more] },
  { type: "image", endpoints: [endpoint("https://image.example.net:9292")] },
  {
    type: "network",
    endpoints: [
      { interface: "internal", region_id: "RegionOne", url: "http://10.0.0.5:9696" },
      endpoint("https://network.example.net:9696"),
    ],
  },
  { type: "volumev3", endpoints: [endpoint("https://volume.example.net:8776/v3/6f70656e")] },
];
const entered = (services = catalog()): Reply => ({
  ...json({ token: { expires_at: "2026-01-31T00:50:00Z", catalog: services } }, 201),
  headers: { "x-subject-token": "gAAAAAB-token" },
});

const group = "85cc3048-abc3-43cc-89b3-377341426ac5";
const ofGroup = (name: string) => `GET network /v2.0/security-groups?name=wsctl lets through ${name}`;
const made = `GET compute /v2.1/servers/detail?tags=${tag}`;
const itself = `/v2.1/servers/${machineId}`;
const images = "GET image /v2/images?name=Debian 13&status=active&sort=created_at:desc";
const snapshots = `GET image /v2/images?wsctl-service=${fresh.id}&limit=100`;
const floating = `GET network /v2.0/floatingips?description=${tag}`;
const ports = `GET network /v2.0/ports?device_id=${machineId}`;

const image = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  id: "70a599e0-31e7-49b7-b260-868f441e862b",
  name: "Debian 13",
  status: "active",
  created_at: "2026-01-12T08:00:00Z",
  size: 3_221_225_472,
  ...values,
});

/** One after the other. What is asked more often than that gets the last one again. */
type Answers = Readonly<Record<string, Array.NonEmptyReadonlyArray<Reply>>>;

const usual: Answers = {
  "POST panel /v3/auth/tokens": [entered()],
  [made]: [json({ servers: [] })],
  "GET compute /v2.1/flavors": [
    json({
      flavors: [
        { id: "1", name: "m1.small" },
        { id: "2", name: "m1.large" },
      ],
    }),
  ],
  [images]: [json({ images: [image(), image({ id: "3afb79c1-131a-4c38-a87c-bc4b801d14e6" })] })],
  "GET network /v2.0/networks?name=public": [json({ networks: [{ id: "net-1", name: "public" }] })],
  "GET network /v2.0/networks?name=internet": [json({ networks: [{ id: "net-2", name: "internet" }] })],
  [ofGroup("outgoing, ssh, incoming")]: [json({ security_groups: [{ id: group }] })],
  "POST compute /v2.1/servers": [json({ server: { id: machineId, adminPass: "seekr3t" } }, 202)],
  [`GET compute ${itself}`]: [reading()],
  [floating]: [json({ floatingips: [] })],
  [snapshots]: [json({ images: [] })],
  [ports]: [json({ ports: [{ id: "port-1" }] })],
};

const Body = Schema.fromJsonString(Schema.Json);

const requestOf = ({ method, url }: Received) =>
  `${method} ${Option.getOrElse(Array.head(String.split(".")(url.hostname)), () => "")} ${url.pathname}${String.replaceAll("+", " ")(decodeURIComponent(url.search))}`;

/** A cloud that answers by what it is asked for, and what was ordered from it. */
const open = Effect.fnUntraced(function* (answers: Answers = {}, chosen: Readonly<Record<string, Schema.Json>> = {}) {
  const rest = yield* Ref.make<Answers>({ ...usual, ...answers });
  const { driver, received } = yield* play(openstack, (asked) =>
    Ref.modify(rest, (all): readonly [Reply, Answers] => {
      const request = requestOf(asked);
      const [next, ...others] = all[request] ?? [asked.method === "GET" ? missing : ordered];
      return [next, Array.isReadonlyArrayNonEmpty(others) ? { ...all, [request]: others } : all];
    }),
  );
  return {
    driver,
    received,
    panel: yield* driver.open(server, { ...settings, ...chosen }),
    changes: Effect.flatMap(received, (requests) =>
      Effect.forEach(
        Array.filter(requests, ({ method, url }) => method !== "GET" && url.pathname !== "/v3/auth/tokens"),
        Effect.fnUntraced(function* (asked) {
          const what = requestOf(asked);
          return asked.body === "" ? [what] : [what, yield* Effect.orDie(Schema.decodeEffect(Body)(asked.body))];
        }),
      ),
    ),
  };
});

const act = (action: Readonly<Record<string, Schema.Json>>) => [`POST compute ${itself}/action`, action];

const volumes: Schema.Json = [{ id: "vol-1", delete_on_termination: true }];
const volume = (size: number, status = "in-use") =>
  json({ volume: { id: "vol-1", size, status, bootable: "true", attachments: [] } });

layer(database())("A machine of OpenStack", (it) => {
  it.effect("is made in the network of the product, with the tag of its service, and lets everything through", () =>
    Effect.gen(function* () {
      const { changes, panel, received } = yield* open();
      assert.deepStrictEqual(yield* panel.create(fresh), {
        username: "root",
        data: { id: machineId, region: "RegionOne" },
        ip: "203.0.113.7",
      });
      const [first] = yield* received;
      assert.deepStrictEqual(yield* Schema.decodeEffect(Body)(first?.body ?? ""), {
        auth: {
          identity: {
            methods: ["application_credential"],
            application_credential: { id: server.username, secret: Redacted.value(server.secret) },
          },
        },
      });
      const [order, ...others] = yield* changes;
      assert.deepStrictEqual(others, []);
      const { user_data, ...sent } = (yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          server: Schema.StructWithRest(Schema.Struct({ user_data: Schema.String }), [
            Schema.Record(Schema.String, Schema.Json),
          ]),
        }),
      )(order?.[1])).server;
      assert.deepStrictEqual(sent, {
        name: "example.com",
        flavorRef: "1",
        networks: [{ uuid: "net-1" }],
        security_groups: [{ name: group }],
        tags: [tag],
        imageRef: "70a599e0-31e7-49b7-b260-868f441e862b",
      });
      const script = yield* Effect.fromResult(Base64.decodeString(user_data));
      assert.include(script, "chpasswd -e");
      assert.include(script, "PasswordAuthentication yes");
      assert.notInclude(script, Redacted.value(fresh.password));
      const toCompute = Array.filter(yield* received, ({ url }) => url.hostname === "compute.example.net");
      assert.isTrue(
        Array.every(
          toCompute,
          ({ headers }) =>
            headers["x-auth-token"] === "gAAAAAB-token" && headers["openstack-api-version"] === "compute 2.57",
        ),
      );
    }),
  );

  it.effect("lets root in only with the key if one came along", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open();
      yield* panel.create({ ...fresh, sshKey });
      const [order] = yield* changes;
      const { user_data } = (yield* Schema.decodeUnknownEffect(
        Schema.Struct({ server: Schema.Struct({ user_data: Schema.String }) }),
      )(order?.[1])).server;
      const script = yield* Effect.fromResult(Base64.decodeString(user_data));
      assert.include(script, "authorized_keys");
      assert.notInclude(script, "PasswordAuthentication yes");
    }),
  );

  it.effect("gets a volume of the size that the customer chose, and an address that leads to it", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open(
        {
          [`GET compute ${itself}`]: [
            reading(),
            reading({
              addresses: {
                inside: [
                  { addr: "10.0.0.9", version: 4, "OS-EXT-IPS:type": "fixed" },
                  { addr: "198.51.100.4", version: 4, "OS-EXT-IPS:type": "floating" },
                ],
              },
            }),
          ],
          "POST network /v2.0/floatingips": [json({ floatingip: { id: "fip-1", description: tag } }, 201)],
        },
        { disk: 50, floatingNetwork: "internet" },
      );
      const { ip } = yield* panel.create({ ...fresh, options: { disk: "80" } });
      assert.strictEqual(ip, "198.51.100.4");
      const [order, leading] = yield* changes;
      const { block_device_mapping_v2, imageRef } = (yield* Schema.decodeUnknownEffect(
        Schema.Struct({ server: Schema.Record(Schema.String, Schema.Json) }),
      )(order?.[1])).server;
      assert.isUndefined(imageRef);
      assert.deepStrictEqual(block_device_mapping_v2, [
        {
          boot_index: 0,
          uuid: "70a599e0-31e7-49b7-b260-868f441e862b",
          source_type: "image",
          destination_type: "volume",
          volume_size: 80,
          delete_on_termination: true,
        },
      ]);
      assert.deepStrictEqual(leading, [
        "POST network /v2.0/floatingips",
        { floatingip: { floating_network_id: "net-2", port_id: "port-1", description: tag } },
      ]);
    }),
  );

  it.effect("gets no disk of a size for which the product has no volume", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open();
      assert.include(yield* failureOf(panel.create({ ...fresh, options: { disk: "80" } })), { reason: "Refused" });
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("has a group of its own kind made, which gets its name once it is whole", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open({
        [ofGroup("ssh")]: [json({ security_groups: [] })],
        "POST network /v2.0/security-groups": [
          json(
            {
              security_group: {
                id: group,
                security_group_rules: [
                  { id: "rule-4", direction: "egress" },
                  { id: "rule-6", direction: "egress" },
                ],
              },
            },
            201,
          ),
        ],
        "POST network /v2.0/security-group-rules": [json({ security_group_rule: { id: "rule" } }, 201)],
        [`PUT network /v2.0/security-groups/${group}`]: [json({ security_group: { id: group } })],
        "PUT network /v2.0/ports/port-1": [json({ port: { id: "port-1" } })],
      });
      yield* (yield* Effect.fromNullishOr(panel.letThrough))(account, { outgoing: false, ssh: true, incoming: false });
      const rule = (values: Readonly<Record<string, Schema.Json>>) => [
        "POST network /v2.0/security-group-rules",
        { security_group_rule: { ...values, security_group_id: group } },
      ];
      const ssh = { direction: "ingress", protocol: "tcp", port_range_min: 22, port_range_max: 22 };
      assert.deepStrictEqual(yield* changes, [
        ["POST network /v2.0/security-groups", { security_group: { name: "wsctl makes a group" } }],
        ["DELETE network /v2.0/security-group-rules/rule-4"],
        ["DELETE network /v2.0/security-group-rules/rule-6"],
        rule({ ...ssh, ethertype: "IPv4" }),
        rule({ ...ssh, ethertype: "IPv6" }),
        rule({
          direction: "egress",
          ethertype: "IPv4",
          protocol: "tcp",
          port_range_min: 80,
          port_range_max: 80,
          remote_ip_prefix: "169.254.169.254/32",
        }),
        [`PUT network /v2.0/security-groups/${group}`, { security_group: { name: "wsctl lets through ssh" } }],
        ["PUT network /v2.0/ports/port-1", { port: { security_groups: [group] } }],
      ]);
    }),
  );

  it.effect("keeps the groups that the operator gave it", () =>
    Effect.gen(function* () {
      const groups = [{ name: "wsctl lets through ssh" }, { name: "default" }];
      const { changes, panel } = yield* open({ [`GET compute ${itself}`]: [reading({ security_groups: groups })] });
      const change = (yield* Effect.fromNullishOr(panel.letThrough))(account, everything);
      assert.include(yield* failureOf(change), { reason: "Refused" });
      assert.isNull((yield* (yield* Effect.fromNullishOr(panel.machine))(account)).connections);
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("is waited for until it is there, also if an earlier attempt has made it", () =>
    Effect.gen(function* () {
      const building = { status: "BUILD", "OS-EXT-STS:task_state": "spawning", addresses: {} };
      const { changes, panel } = yield* open({
        [made]: [json({ servers: [machine(building)] })],
        [`GET compute ${itself}`]: [reading(building), reading(building), reading()],
      });
      const creating = yield* Effect.forkChild(panel.create(fresh));
      yield* TestClock.adjust("10 seconds");
      assert.strictEqual((yield* Fiber.join(creating)).ip, "203.0.113.7");
      assert.deepStrictEqual(yield* changes, []);
      assert.deepStrictEqual(
        Option.map(yield* panel.earlier(fresh), ({ data }) => data),
        Option.some({ id: machineId, region: "RegionOne" }),
      );
    }),
  );

  it.effect("is deleted again if it could not be made, and the cloud says why", () =>
    Effect.gen(function* () {
      const broken = { status: "ERROR", fault: { code: 500, message: "No valid host was found." } };
      const { changes, panel } = yield* open({ [`GET compute ${itself}`]: [reading(broken), missing] });
      assert.deepStrictEqual(yield* failureOf(panel.create(fresh)), {
        reason: "Refused",
        detail: "No valid host was found.",
      });
      assert.deepStrictEqual(Array.last(yield* changes), Option.some([`DELETE compute ${itself}`]));
    }),
  );

  it.effect("is not touched without the tag of its service, until it gets that", () =>
    Effect.gen(function* () {
      const tags = ["web", "wsctl-service-fdb1c1f4-8a38-4b2c-9d55-1d1a2a4a3b5c"];
      const { changes, panel } = yield* open({ [`GET compute ${itself}`]: [reading({ tags })] });
      assert.include(yield* failureOf(panel.suspend(account, "")), { reason: "Refused" });
      assert.include(yield* failureOf(panel.terminate(account)), { reason: "Refused" });
      assert.deepStrictEqual(yield* changes, []);
      yield* (yield* Effect.fromNullishOr(panel.adopt))(account);
      assert.deepStrictEqual(yield* changes, [[`PUT compute ${itself}/tags`, { tags: ["web", tag] }]]);
    }),
  );

  it.effect("is turned off while it is suspended", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open({
        [`GET compute ${itself}`]: [
          reading(),
          reading({ status: "SHUTOFF" }),
          reading({ status: "SHUTOFF" }),
          reading(),
        ],
      });
      yield* panel.suspend(account, "");
      yield* panel.unsuspend(account);
      // It runs, so there is nothing to do.
      yield* panel.unsuspend(account);
      assert.deepStrictEqual(yield* changes, [act({ "os-stop": null }), act({ "os-start": null })]);
    }),
  );

  it.effect("is deleted with its address and its snapshots, also if it is gone already", () =>
    Effect.gen(function* () {
      const left: Answers = {
        [floating]: [
          json({
            floatingips: [
              { id: "fip-1", description: tag },
              { id: "fip-2", description: "" },
            ],
          }),
        ],
        [snapshots]: [
          json({ images: [image({ id: "snap-1", "wsctl-service": fresh.id }), image({ id: "not-of-the-service" })] }),
        ],
      };
      const rest = [["DELETE network /v2.0/floatingips/fip-1"], ["DELETE image /v2/images/snap-1"]];
      const there = yield* open({ ...left, [`GET compute ${itself}`]: [reading(), missing] });
      yield* there.panel.terminate(account);
      assert.deepStrictEqual(yield* there.changes, [[`DELETE compute ${itself}`], ...rest]);
      const gone = yield* open({ ...left, [`GET compute ${itself}`]: [missing] });
      yield* gone.panel.terminate(account);
      assert.deepStrictEqual(yield* gone.changes, rest);
    }),
  );

  it.effect("gets another flavor, which stays, and a larger disk", () =>
    Effect.gen(function* () {
      const onVolume = { image: "", "os-extended-volumes:volumes_attached": volumes };
      const large = { original_name: "m1.large", vcpus: 4, ram: 8192, disk: 0 };
      const { changes, panel, received } = yield* open(
        {
          [`GET compute ${itself}`]: [
            reading(onVolume),
            reading({ ...onVolume, flavor: large, status: "VERIFY_RESIZE" }),
            reading({ ...onVolume, flavor: large }),
          ],
          "GET volume /v3/6f70656e/volumes/vol-1": [volume(50), volume(80)],
        },
        { disk: 50 },
      );
      yield* panel.change({ ...account, options: { flavor: "m1.large", disk: "80" } });
      assert.deepStrictEqual(yield* changes, [
        act({ resize: { flavorRef: "2" } }),
        act({ confirmResize: null }),
        ["POST volume /v3/6f70656e/volumes/vol-1/action", { "os-extend": { new_size: 80 } }],
      ]);
      const toVolumes = Array.filter(yield* received, ({ url }) => url.hostname === "volume.example.net");
      assert.isTrue(Array.every(toVolumes, ({ headers }) => headers["openstack-api-version"] === "volume 3.42"));
    }),
  );

  it.effect("keeps a disk that would become smaller, and everything else with it", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open(
        {
          [`GET compute ${itself}`]: [reading({ image: "", "os-extended-volumes:volumes_attached": volumes })],
          "GET volume /v3/6f70656e/volumes/vol-1": [volume(80)],
        },
        { disk: 50 },
      );
      assert.deepStrictEqual(yield* failureOf(panel.change({ ...account, options: { flavor: "m1.large" } })), {
        reason: "Refused",
        detail: "The disk of the machine has 80 GB, and a disk does not become smaller.",
      });
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("tells what it has, and its addresses with that which leads to it", () =>
    Effect.gen(function* () {
      const { panel } = yield* open({
        [`GET compute ${itself}`]: [
          reading(),
          reading({
            addresses: {
              inside: [
                { addr: "10.0.0.9", version: 4, "OS-EXT-IPS:type": "fixed" },
                { addr: "198.51.100.4", version: 4, "OS-EXT-IPS:type": "floating" },
              ],
            },
          }),
        ],
      });
      const machineOf = yield* Effect.fromNullishOr(panel.machine);
      assert.deepStrictEqual(yield* machineOf(account), {
        isRunning: true,
        cores: 2,
        load: null,
        memoryMegabytes: null,
        memoryLimit: 4096,
        diskMegabytes: null,
        diskLimit: 40_960,
        addresses: [
          { address: "203.0.113.7", reverse: null },
          { address: "2001:db8::7", reverse: null },
        ],
        connections: everything,
      });
      assert.deepStrictEqual(
        Array.map((yield* machineOf(account)).addresses, ({ address }) => address),
        ["198.51.100.4", "10.0.0.9"],
      );
    }),
  );

  it.effect("has snapshots to which it goes back, unless its disk is a volume", () =>
    Effect.gen(function* () {
      const kept = [
        image({ id: "snap-1", "wsctl-service": fresh.id }),
        image({ id: "snap-2", status: "queued", size: null, "wsctl-service": fresh.id }),
      ];
      const { changes, panel } = yield* open({ [snapshots]: [json({ images: kept })] });
      const backups = yield* Effect.fromNullishOr(panel.backups);
      const { backups: told } = yield* backups.all(account);
      assert.deepStrictEqual(
        Array.map(told, ({ id, megabytes }) => [id, megabytes]),
        [["snap-1", 3072]],
      );
      const { make, most, remove } = yield* Effect.fromNullishOr(backups.snapshots);
      assert.strictEqual(yield* (yield* Effect.fromNullishOr(most))(account), 2);
      yield* make(account);
      yield* (yield* Effect.fromNullishOr(backups.restoring)).restore(account, "snap-1", ["files"]);
      yield* remove(account, "snap-1");
      assert.deepStrictEqual(yield* changes, [
        act({ createImage: { name: "example.com", metadata: { "wsctl-service": fresh.id } } }),
        act({ rebuild: { imageRef: "snap-1" } }),
        ["DELETE image /v2/images/snap-1"],
      ]);
      assert.isUndefined((yield* open({}, { disk: 50 })).panel.backups);
    }),
  );

  it.effect("is made anew with its volume by the version of the cloud that can do that", () =>
    Effect.gen(function* () {
      const off = { image: "", status: "SHUTOFF" };
      const { changes, panel, received } = yield* open(
        { [`GET compute ${itself}`]: [reading(off), reading(off), reading({ image: "" })] },
        { disk: 50 },
      );
      yield* (yield* Effect.fromNullishOr(panel.act?.reinstall))(account);
      const all = yield* changes;
      assert.strictEqual(all.length, 2);
      assert.deepStrictEqual(all[1], act({ "os-start": null }));
      const rebuilding = Array.findFirst(yield* received, ({ body }) => String.includes("rebuild")(body));
      assert.deepStrictEqual(
        Option.map(rebuilding, ({ headers }) => headers["openstack-api-version"]),
        Option.some("compute 2.93"),
      );
    }),
  );

  it.effect("gets a new password from the program that runs in it, if the cloud can do that", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open();
      yield* (yield* Effect.fromNullishOr(panel.setPassword))(account);
      assert.deepStrictEqual(yield* changes, [
        act({ changePassword: { adminPass: Redacted.value(account.password) } }),
      ]);
      const unable = yield* open({
        [`POST compute ${itself}/action`]: [
          json({ notImplemented: { code: 501, message: "Unable to set password on instance" } }, 501),
        ],
      });
      assert.deepStrictEqual(yield* failureOf((yield* Effect.fromNullishOr(unable.panel.setPassword))(account)), {
        reason: "Refused",
        detail: "Unable to set password on instance",
      });
    }),
  );

  it.effect("shows its screen where the page of the cloud would connect to", () =>
    Effect.gen(function* () {
      const asked = yield* Ref.make(Array.empty<readonly [string, Http.Beginning]>());
      const { panel } = yield* open({
        [`POST compute ${itself}/remote-consoles`]: [
          json({
            remote_console: {
              protocol: "vnc",
              type: "novnc",
              url: "https://panel.example.net:6080/vnc_auto.html?path=%3Ftoken%3Db60bcfc3",
            },
          }),
        ],
      }).pipe(
        Effect.provideService(Http.Sockets, {
          open: (_, { href }, beginning) =>
            Effect.andThen(Ref.update(asked, Array.append([href, beginning] as const)), Effect.never),
        }),
      );
      const { url } = yield* (yield* Effect.fromNullishOr(panel.console))(account);
      assert.strictEqual(url.href, "wss://panel.example.net:6080/?token=b60bcfc3");
      const relay = yield* Effect.fromNullishOr(panel.relay);
      yield* Effect.scoped(Effect.timeoutOption(relay(account, url), 0));
      assert.deepStrictEqual(yield* Ref.get(asked), [[url.href, { headers: {}, protocols: ["binary"] }]]);
    }),
  );
});

layer(database())("A cloud of OpenStack", (it) => {
  const beyond = endpoint("https://compute.example.org/v2.1", "RegionTwo");
  const several: Answers = { "POST panel /v3/auth/tokens": [entered(catalog(beyond))] };

  it.effect("lists the machines of all its regions, with the services whose tags they have", () =>
    Effect.gen(function* () {
      const { driver } = yield* open({
        "POST panel /v3/auth/tokens": [entered(catalog(endpoint("https://second.example.net/v2.1", "RegionTwo")))],
        "GET compute /v2.1/servers/detail": [json({ servers: [machine()] })],
        [`GET compute /v2.1/servers/detail?marker=${machineId}`]: [json({ servers: [] })],
        "GET second /v2.1/servers/detail": [
          json({ servers: [machine({ id: "other", name: "Shop 2", status: "SHUTOFF", tags: [] })] }),
        ],
        "GET second /v2.1/servers/detail?marker=other": [json({ servers: [] })],
      });
      const accounts = yield* Effect.fromNullishOr(driver.accounts);
      assert.deepStrictEqual(
        Array.map(yield* accounts(server), ({ called, data, domain, ip, mark, plan, suspended }) => ({
          called,
          data,
          domain,
          ip,
          mark,
          plan,
          suspended,
        })),
        [
          {
            called: "example.com",
            data: { id: machineId, region: "RegionOne" },
            domain: fresh.domain,
            ip: "203.0.113.7",
            mark: fresh.id,
            plan: "m1.small",
            suspended: false,
          },
          {
            called: "Shop 2",
            data: { id: "other", region: "RegionTwo" },
            domain: null,
            ip: "203.0.113.7",
            mark: null,
            plan: "m1.small",
            suspended: null,
          },
        ],
      );
    }),
  );

  it.effect("wants to know the region if there are several", () =>
    Effect.gen(function* () {
      const { panel } = yield* open(several);
      assert.deepStrictEqual(yield* failureOf(panel.create(fresh)), {
        reason: "Refused",
        detail: "The product does not say in which region. There are: RegionOne, RegionTwo.",
      });
    }),
  );

  it.effect("is also found where one port has all its services", () =>
    Effect.gen(function* () {
      const { panel } = yield* open({
        "POST panel /v3/auth/tokens": [missing],
        "POST panel /identity/v3/auth/tokens": [entered()],
      });
      assert.strictEqual((yield* panel.create(fresh)).username, "root");
    }),
  );

  it.effect("gets its token only back by TLS", () =>
    Effect.gen(function* () {
      const unsafe = [{ type: "compute", endpoints: [endpoint("http://compute.example.net:8774/v2.1")] }];
      const { driver, received } = yield* open({ "POST panel /v3/auth/tokens": [entered(unsafe)] });
      assert.include(yield* failureOf(driver.test(server)), { reason: "Refused" });
      assert.strictEqual((yield* received).length, 1);
    }),
  );

  it.effect("tells in its own words that the credential is wrong", () =>
    Effect.gen(function* () {
      const { driver } = yield* open({
        "POST panel /v3/auth/tokens": [
          json({ error: { code: 401, message: "The request you have made requires authentication." } }, 401),
        ],
      });
      assert.deepStrictEqual(yield* failureOf(driver.test(server)), {
        reason: "Refused",
        detail: "The request you have made requires authentication.",
      });
    }),
  );

  it.effect("needs the ID of a network whose name others have as well", () =>
    Effect.gen(function* () {
      const networks = [
        { id: "net-1", name: "public" },
        { id: "net-9", name: "public" },
      ];
      const { changes, panel } = yield* open({
        "GET network /v2.0/networks?name=public": [json({ networks })],
      });
      assert.include(yield* failureOf(panel.create(fresh)), { reason: "Refused" });
      assert.deepStrictEqual(yield* changes, []);
    }),
  );
});
