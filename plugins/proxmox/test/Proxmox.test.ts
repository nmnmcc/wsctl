import { assert, layer } from "@effect/vitest";
import { Domain, Http, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Received, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Fiber, Option, Record, Redacted, Ref, Schema, String, Struct } from "effect";
import { Socket } from "effect/socket";
import { TestClock } from "effect/testing";

import { proxmox } from "../src/Proxmox.ts";

const { account: shop, givePassword, play, server: other } = Panels;

const server: Panel.Server = { ...other, username: "root@pam!billing", secret: Redacted.make("0b6c-secret") };

const tag = `wsctl-${shop.id}`;
const fresh: Panel.Account = { ...shop, username: "jo" };
const account: Panel.Account = { ...fresh, data: { vmid: "101" } };

const sshKey = Domain.SshKey.make(
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOGSoZ9yfH3ocwFo+pdEe1YkNDDSP9xn9oGQeLhmWQhH jo@example.com",
);

const container = {
  node: "pve1",
  guest: "lxc",
  template: "local:vztmpl/debian-12.tar.zst",
  clone: null,
  cores: 2,
  memoryMegabytes: 2048,
  diskGigabytes: 20,
  storage: "local-zfs",
  bridge: "vmbr1",
  cloudInit: false,
  start: true,
} as const;

const machine = { ...container, guest: "qemu", template: "", clone: 9000, cores: 4, storage: "ceph", cloudInit: true };

interface Turn {
  /** The method and the path of a request. */
  readonly request: string;
  readonly parameters: Readonly<Record<string, string>>;
  readonly reply: Reply;
}

const turn = (request: string, reply: Reply, parameters: Turn["parameters"] = {}): Turn => ({
  request,
  parameters,
  reply,
});

const yes = (data = "null"): Reply => ({ body: `{"success":1,"data":${data}}` });
const no = (message: string, errors = "{}"): Reply => ({
  body: `{"success":0,"status":500,"message":"${message}\\n","errors":${errors},"data":null}`,
});

const heardIn = ({ body, method, url }: Received): Omit<Turn, "reply"> => ({
  request: `${method} ${decodeURIComponent(String.replace("/api2/extjs", "")(url.pathname))}`,
  parameters: Record.fromEntries(
    method === "GET" || method === "DELETE" ? url.searchParams : new URLSearchParams(body),
  ),
});

/** Proxmox as it speaks in a conversation, which is an answer to each request in turn. */
const converse = Effect.fnUntraced(function* (conversation: ReadonlyArray<Turn>, settings: Schema.Json = container) {
  const replies = conversation[Symbol.iterator]();
  const { driver, received } = yield* play(proxmox, () => replies.next().value?.reply ?? { status: 404, body: "" });
  return {
    driver,
    hypervisor: yield* driver.open(server, settings),
    received,
    /** That everything was asked, and nothing else. */
    assertHeard: Effect.map(received, (requests) =>
      assert.deepStrictEqual(Array.map(requests, heardIn), Array.map(conversation, Struct.omit(["reply"]))),
    ),
  };
});

const task = (kind: string, id = 101) => `UPID:pve1:000A1B2C:0123ABCD:65000000:${kind}:${id}:root@pam!billing:`;
const ending = (kind: string, reply = yes('{"status":"stopped","exitstatus":"OK"}'), id = 101) =>
  turn(`GET /nodes/pve1/tasks/${task(kind, id)}/status`, reply);

const listing = (guest: string) => turn("GET /cluster/resources", yes(`[${guest}]`), { type: "vm" });
const guestIn = (node: string, type: string, tags = tag) =>
  `{"id":"${type}/101","vmid":101,"node":"${node}","type":"${type}","status":"running","tags":"${tags}"}`;

/** The rules of the firewall for a guest, the first that counts at first. */
const rulesOf = (guest: string, ...rules: ReadonlyArray<string>) =>
  turn(
    `GET ${guest}/firewall/rules`,
    yes(`[${Array.join(Array.map(rules, String.replace("{", '{"enable":1,')), ",")}]`),
  );
const open: Panel.MachineConnections = { outgoing: true, ssh: true, incoming: true };

const stateOf = (guest: string, status: string) =>
  turn(`GET ${guest}/status/current`, yes(`{"status":"${status}","vmid":101}`));

/** The beginning of every creation. */
const lookup = (type: "lxc" | "qemu", neighbours = "[]") => [
  turn("GET /nodes/pve1/tasks", yes("[]"), { source: "active", typefilter: type === "lxc" ? "vzcreate" : "qmclone" }),
  turn(`GET /nodes/pve1/${type}`, yes(neighbours)),
];

const nextId = (reply: Reply = yes('"101"')) => turn("GET /cluster/nextid", reply);
const isFree = (reply: Reply = yes('"101"')) => turn("GET /cluster/nextid", reply, { vmid: "101" });

const createContainer = (reply: Reply, parameters: Turn["parameters"] = {}) =>
  turn("POST /nodes/pve1/lxc", reply, {
    vmid: "101",
    ostemplate: "local:vztmpl/debian-12.tar.zst",
    hostname: "example.com",
    tags: tag,
    password: "s3cret&=x",
    cores: "2",
    memory: "2048",
    rootfs: "local-zfs:20",
    net0: "name=eth0,bridge=vmbr1,ip=dhcp",
    unprivileged: "1",
    ...parameters,
  });

const clone = (reply: Reply) =>
  turn("POST /nodes/pve1/qemu/9000/clone", reply, { newid: "101", name: tag, full: "1", storage: "ceph" });

const configureMachine = (reply: Reply, parameters: Turn["parameters"] = {}) =>
  turn("PUT /nodes/pve1/qemu/101/config", reply, {
    name: "example.com",
    tags: tag,
    cores: "4",
    memory: "2048",
    ciuser: "jo",
    cipassword: "s3cret&=x",
    ipconfig0: "ip=dhcp",
    ...parameters,
  });

const startOf = (guest: string, kind: string) => [
  stateOf(guest, "stopped"),
  turn(`POST ${guest}/status/start`, yes(`"${task(kind)}"`)),
  ending(kind),
];

/** A connection on which nobody says anything. */
const silent = Socket.make({
  reader: Effect.succeed({ pull: Effect.never, upgrade: () => Effect.void }),
  writer: Effect.succeed({ write: () => Effect.void, writeAll: () => Effect.void }),
});

/** Waits, in real time, until there were as many requests. */
const until = (received: Effect.Effect<ReadonlyArray<Received>>, count: number) =>
  TestClock.withLive(
    Effect.repeat(Effect.andThen(Effect.sleep("1 millis"), received), { until: ({ length }) => length >= count }),
  );

layer(database())("Proxmox", (it) => {
  it.effect("lets wsctl in with a token, at the usual port of a server with a valid certificate", () =>
    Effect.gen(function* () {
      const { driver, received } = yield* converse([turn("GET /version", yes('{"version":"8.3.0","release":"8.3"}'))]);
      yield* driver.test(server);
      const [request] = yield* received;
      assert.strictEqual(request?.method, "GET");
      assert.strictEqual(request?.url.href, "https://panel.example.net:8006/api2/extjs/version");
      assert.strictEqual(request?.headers["authorization"], "PVEAPIToken=root@pam!billing=0b6c-secret");
      assert.isTrue(request?.isVerified);
    }),
  );

  it.effect("is found at another port, with any certificate", () =>
    Effect.gen(function* () {
      const { driver, received } = yield* converse([turn("GET /version", yes('{"version":"8.3.0"}'))]);
      yield* driver.test({ ...server, port: 443, verified: false });
      const [request] = yield* received;
      assert.strictEqual(request?.url.host, "panel.example.net");
      assert.isFalse(request?.isVerified);
    }),
  );

  it.effect.each([
    [{ status: 401, body: "" }, "Refused", "Proxmox does not accept the token."],
    [{ status: 595, body: "no route to host" }, "Unreachable", "Proxmox answered with status 595."],
    [
      yes('{"version":""}'),
      "Unreachable",
      "The API did not answer as it is documented to. Check whether the version of the system is one that wsctl supports.",
    ],
    [
      { headers: { "content-type": "text/html" }, body: "<html></html>" },
      "Unreachable",
      "Expected JSON from an API and got text/html with status 200. Check the host name and the port, and what answers there.",
    ],
    [no("Permission check failed (/, Sys.Audit)"), "Refused", "Permission check failed (/, Sys.Audit)"],
  ] as const)("says with %j that it is not ready", ([reply, reason, detail]) =>
    Effect.gen(function* () {
      const { driver } = yield* converse([turn("GET /version", reply)]);
      assert.deepStrictEqual(yield* failureOf(driver.test(server)), { reason, detail });
    }),
  );
});

layer(database())("A container", (it) => {
  it("needs a disk and a bridge, which a virtual machine has from its template", () => {
    const isRight = Schema.is(proxmox.settings);
    const product = {
      node: "pve1",
      template: "",
      clone: null,
      cores: 2,
      memoryMegabytes: 2048,
      diskGigabytes: null,
      storage: "local",
      snapshots: null,
      discs: "",
      bridge: "",
      ipv4: null,
      ipv6: null,
      cloudInit: false,
      start: true,
    };
    assert.isTrue(isRight({ ...product, guest: "qemu" }));
    assert.isFalse(isRight({ ...product, guest: "lxc" }));
    assert.isTrue(isRight({ ...product, guest: "lxc", diskGigabytes: 8, bridge: "vmbr0" }));
  });

  it.effect("is created and started", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        ...lookup("lxc"),
        nextId(),
        createContainer(yes(`"${task("vzcreate")}"`)),
        ending("vzcreate"),
        ...startOf("/nodes/pve1/lxc/101", "vzstart"),
      ]);
      assert.deepStrictEqual(yield* hypervisor.create(fresh), { username: "root", data: { vmid: "101" } });
      yield* assertHeard;
    }),
  );

  it.effect("has what the customer chose", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("lxc"),
          nextId(yes("101")),
          createContainer(yes(`"${task("vzcreate")}"`), {
            ostemplate: "local:vztmpl/alpine.tar.xz",
            hostname: "vm101",
            memory: "4096",
            rootfs: "local-zfs:40",
          }),
          ending("vzcreate", yes('{"status":"stopped","exitstatus":"WARNINGS: 1"}')),
        ],
        { ...container, start: false },
      );
      yield* hypervisor.create({
        ...fresh,
        domain: null,
        options: {
          memoryMegabytes: "4096",
          diskGigabytes: "40",
          template: "local:vztmpl/alpine.tar.xz",
          cores: "",
          backups: "weekly",
        },
      });
      yield* assertHeard;
    }),
  );

  it.effect("gets the key of whoever ordered it beside the password", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("lxc"),
          nextId(),
          createContainer(yes(`"${task("vzcreate")}"`), { "ssh-public-keys": sshKey }),
          ending("vzcreate"),
        ],
        { ...container, start: false },
      );
      yield* hypervisor.create({ ...fresh, sshKey });
      yield* assertHeard;
    }),
  );

  it.effect("is found if it was created already and the answer got lost", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        turn("GET /nodes/pve1/tasks", yes(`[{"upid":"${task("vzcreate")}","status":"RUNNING"}]`), {
          source: "active",
          typefilter: "vzcreate",
        }),
        ending("vzcreate"),
        turn("GET /nodes/pve1/lxc", yes(`[{"vmid":"100","name":"a"},{"vmid":"101","name":"b","tags":"shop;${tag}"}]`)),
        stateOf("/nodes/pve1/lxc/101", "running"),
      ]);
      assert.deepStrictEqual(yield* hypervisor.create(fresh), { username: "root", data: { vmid: "101" } });
      yield* assertHeard;
    }),
  );

  it.effect("is not created if Proxmox refuses, which says why", () =>
    Effect.gen(function* () {
      const reply = no(
        "Parameter verification failed.",
        `{"cores":"too many\\n","rootfs":"storage 'local-zfs' does not exist\\n"}`,
      );
      const { assertHeard, hypervisor } = yield* converse([
        ...lookup("lxc"),
        nextId(),
        createContainer(reply),
        isFree(),
      ]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Refused",
        detail: "Parameter verification failed. cores: too many; rootfs: storage 'local-zfs' does not exist",
      });
      yield* assertHeard;
    }),
  );

  it.effect("is created later if another guest got the same ID at the same time", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        ...lookup("lxc"),
        nextId(),
        createContainer(no("unable to create CT 101 - CT 101 already exists")),
        isFree(no("Parameter verification failed.", '{"vmid":"guest ID 101 is already in use"}')),
      ]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Unreachable",
        detail: "unable to create CT 101 - CT 101 already exists",
      });
      yield* assertHeard;
    }),
  );

  it.effect("does not stay if it cannot be started", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        ...lookup("lxc"),
        nextId(),
        createContainer(yes(`"${task("vzcreate")}"`)),
        ending("vzcreate"),
        stateOf("/nodes/pve1/lxc/101", "stopped"),
        turn("POST /nodes/pve1/lxc/101/status/start", yes(`"${task("vzstart")}"`)),
        ending("vzstart", yes('{"status":"stopped","exitstatus":"startup for container \'101\' failed"}')),
        stateOf("/nodes/pve1/lxc/101", "stopped"),
        turn("DELETE /nodes/pve1/lxc/101", yes(`"${task("vzdestroy")}"`), { purge: "1" }),
        ending("vzdestroy"),
      ]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Refused",
        detail: "startup for container '101' failed",
      });
      yield* assertHeard;
    }),
  );

  it.effect("is suspended by turning it off, on the node where it is now", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        stateOf("/nodes/pve1/lxc/101", "running"),
        turn("POST /nodes/pve1/lxc/101/status/stop", yes(`"${task("vzstop")}"`)),
        ending("vzstop"),
        listing(guestIn("pve2", "lxc")),
        stateOf("/nodes/pve2/lxc/101", "stopped"),
      ]);
      yield* hypervisor.suspend(account, "overdue");
      yield* hypervisor.suspend(account, "overdue");
      yield* assertHeard;
    }),
  );

  it.effect("is suspended later if a backup is being made", () =>
    Effect.gen(function* () {
      const { hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        stateOf("/nodes/pve1/lxc/101", "running"),
        turn("POST /nodes/pve1/lxc/101/status/stop", no("CT is locked (backup)")),
      ]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.suspend(account, "overdue")), {
        reason: "Unreachable",
        detail: "CT is locked (backup)",
      });
    }),
  );

  it.effect("is turned off and deleted with everything that refers to it", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        stateOf("/nodes/pve1/lxc/101", "running"),
        turn("POST /nodes/pve1/lxc/101/status/stop", yes(`"${task("vzstop")}"`)),
        ending("vzstop"),
        turn("DELETE /nodes/pve1/lxc/101", yes(`"${task("vzdestroy")}"`), { purge: "1" }),
        ending("vzdestroy"),
      ]);
      yield* hypervisor.terminate(account);
      yield* assertHeard;
    }),
  );

  it.effect("is deleted if it does not exist any more", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        turn("GET /cluster/resources", yes("[]"), { type: "vm" }),
        isFree(),
      ]);
      yield* hypervisor.terminate(account);
      yield* assertHeard;
    }),
  );

  it.effect("is not called deleted if the token may not see it", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        turn("GET /cluster/resources", yes("[]"), { type: "vm" }),
        isFree(no("Parameter verification failed.", '{"vmid":"guest ID 101 is already in use"}')),
      ]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.terminate(account)), {
        reason: "Refused",
        detail: "Proxmox does not list the guest 101, but does not call its ID free either.",
      });
      yield* assertHeard;
    }),
  );

  it.effect.each(["", "wsctl-019b3a5e-0000-7000-8000-000000000002"])(
    "is left alone if it has the ID of the service, but the tag %j",
    (tags) =>
      Effect.gen(function* () {
        const { assertHeard, hypervisor } = yield* converse([listing(guestIn("pve1", "lxc", tags))]);
        assert.deepStrictEqual(yield* failureOf(hypervisor.terminate(account)), {
          reason: "Refused",
          detail: `The guest 101 does not have the tag ${tag}. It may belong to someone else.`,
        });
        yield* assertHeard;
      }),
  );

  it.effect("tells what it did before, and nothing of when it was off", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn(
          "GET /nodes/pve1/lxc/101/rrddata",
          yes(
            `[{"time":1735689600,"cpu":0.25,"maxcpu":2,"mem":1048576,"netin":10.5,"netout":20,"diskread":0,"diskwrite":4},{"time":1735689660}]`,
          ),
          { timeframe: "week", cf: "AVERAGE" },
        ),
      ]);
      const moments = yield* (yield* Effect.fromNullishOr(hypervisor.course))(account, "week");
      assert.deepStrictEqual(moments, [
        {
          at: DateTime.makeUnsafe("2025-01-01T00:00:00Z"),
          load: 0.25,
          memoryMegabytes: 1,
          received: 10.5,
          sent: 20,
          read: 0,
          written: 4,
        },
        {
          at: DateTime.makeUnsafe("2025-01-01T00:01:00Z"),
          load: null,
          memoryMegabytes: null,
          received: null,
          sent: null,
          read: null,
          written: null,
        },
      ]);
      yield* assertHeard;
    }),
  );

  it.effect("shows its screen to whoever has its password, through wsctl, which alone has the token for it", () =>
    Effect.gen(function* () {
      const asked = yield* Ref.make(Array.empty<readonly [string, Http.Beginning]>());
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "qemu")),
          turn(
            "POST /nodes/pve1/qemu/101/vncproxy",
            yes(`{"port":"5900","ticket":"PVEVNC:65::a+b/c==","password":"Zk3!x~9Q","user":"root@pam!billing"}`),
            { websocket: "1", "generate-password": "1" },
          ),
        ],
        machine,
      ).pipe(
        Effect.provideService(Http.Sockets, {
          open: (_, { href }, beginning) =>
            Effect.as(Ref.update(asked, Array.append([href, beginning] as const)), silent),
        }),
      );
      const { password, url } = yield* (yield* Effect.fromNullishOr(hypervisor.console))(account);
      assert.strictEqual(
        url.href,
        "wss://panel.example.net:8006/api2/json/nodes/pve1/qemu/101/vncwebsocket?port=5900&vncticket=PVEVNC%3A65%3A%3Aa%2Bb%2Fc%3D%3D",
      );
      assert.strictEqual(Redacted.value(password), "Zk3!x~9Q");
      yield* assertHeard;
      yield* Effect.scoped((yield* Effect.fromNullishOr(hypervisor.relay))(account, url));
      assert.deepStrictEqual(yield* Ref.get(asked), [
        [url.href, { headers: { Authorization: "PVEAPIToken=root@pam!billing=0b6c-secret" }, protocols: ["binary"] }],
      ]);
    }),
  );

  it.effect("shows the screen of a container to whoever has its ticket, as that has no password", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn("POST /nodes/pve1/lxc/101/vncproxy", yes(`{"port":5901,"ticket":"PVEVNC:65::abc"}`), { websocket: "1" }),
      ]);
      const { password, url } = yield* (yield* Effect.fromNullishOr(hypervisor.console))(account);
      assert.strictEqual(Redacted.value(password), "PVEVNC:65::abc");
      assert.strictEqual(url.pathname, "/api2/json/nodes/pve1/lxc/101/vncwebsocket");
      yield* assertHeard;
    }),
  );

  it.effect("must exist to be changed", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        turn("GET /cluster/resources", yes("[]"), { type: "vm" }),
        isFree(),
      ]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.unsuspend(fresh)), {
        reason: "Refused",
        detail: "It is not known which guest the service has.",
      });
      assert.deepStrictEqual(yield* failureOf(hypervisor.unsuspend(account)), {
        reason: "Refused",
        detail: "The guest does not exist any more.",
      });
      yield* assertHeard;
    }),
  );

  it.effect("gets more of everything", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn("PUT /nodes/pve1/lxc/101/config", yes(), { cores: "8", memory: "2048" }),
        turn("GET /nodes/pve1/lxc/101/config", yes('{"rootfs":"local-zfs:subvol-101-disk-0,size=20G"}')),
        turn("PUT /nodes/pve1/lxc/101/resize", yes(`"${task("resize")}"`), { disk: "rootfs", size: "1T" }),
        ending("resize"),
      ]);
      yield* hypervisor.change({ ...account, options: { cores: "8", diskGigabytes: "1024" } });
      yield* assertHeard;
    }),
  );

  it.effect("keeps a disk that has the right size", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn("PUT /nodes/pve1/lxc/101/config", yes(), { cores: "2", memory: "2048" }),
        turn("GET /nodes/pve1/lxc/101/config", yes('{"rootfs":"local-zfs:subvol-101-disk-0,size=20G"}')),
      ]);
      yield* hypervisor.change(account);
      yield* assertHeard;
    }),
  );

  it.effect.each([{ memoryMegabytes: "-1" }, { cores: "two" }, { guest: "docker" }])(
    "is not changed if the customer could choose %j",
    (options) =>
      Effect.gen(function* () {
        const { assertHeard, hypervisor } = yield* converse([]);
        const { detail, reason } = yield* failureOf(hypervisor.change({ ...account, options }));
        assert.strictEqual(reason, "Refused");
        assert.match(detail, /^The options of the service do not fit: /);
        yield* assertHeard;
      }),
  );

  it.effect("does not get a password from outside", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([]);
      assert.strictEqual((yield* failureOf(givePassword(hypervisor, account))).reason, "Unsupported");
      yield* assertHeard;
    }),
  );

  it.effect("tells how full its disk is", () =>
    Effect.gen(function* () {
      const { hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn(
          "GET /nodes/pve1/lxc/101/status/current",
          yes('{"status":"running","disk":1073741824,"maxdisk":21474836480,"netin":12345}'),
        ),
      ]);
      assert.deepStrictEqual(yield* hypervisor.usage?.(account) ?? Effect.void, {
        disk: { used: 1024, limit: 20_480 },
      });
    }),
  );

  it.effect("tells what it does, with its addresses on the network cards that Proxmox gave it", () =>
    Effect.gen(function* () {
      const guest = "/nodes/pve1/lxc/101";
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn(
          `GET ${guest}/status/current`,
          yes(
            '{"status":"running","cpu":0.034,"cpus":2,"mem":429916160,"maxmem":2147483648,"disk":1073741824,"maxdisk":21474836480}',
          ),
        ),
        turn(
          `GET ${guest}/config`,
          yes('{"cores":2,"net0":"name=eth0,bridge=vmbr1,hwaddr=BC:24:11:0A:0B:0C,ip=dhcp,type=veth"}'),
        ),
        turn(
          `GET ${guest}/interfaces`,
          yes(
            Array.join(
              [
                '[{"name":"lo","hwaddr":"00:00:00:00:00:00","inet":"127.0.0.1/8","inet6":"::1/128"}',
                '{"name":"eth0","hwaddr":"bc:24:11:0a:0b:0c","inet":"203.0.113.24/24","inet6":"fe80::be24:11ff:fe0a:b0c/64","ip-addresses":[{"ip-address":"2001:db8::24","ip-address-type":"inet6","prefix":64},{"ip-address":"203.0.113.24","ip-address-type":"inet","prefix":24}]}',
                '{"name":"docker0","hwaddr":"02:42:ac:11:00:01","inet":"172.17.0.1/16"}]',
              ],
              ",",
            ),
          ),
        ),
        rulesOf(guest),
        listing(guestIn("pve1", "lxc")),
        turn(`GET ${guest}/status/current`, yes('{"status":"stopped","cpu":0,"cpus":2,"mem":0,"maxmem":2147483648}')),
        turn(`GET ${guest}/config`, yes('{"cores":2}')),
        rulesOf(guest),
      ]);
      const doing = hypervisor.machine ?? (() => Effect.die("Proxmox tells what a guest does."));
      assert.deepStrictEqual(yield* doing(account), {
        isRunning: true,
        cores: 2,
        load: 0.034,
        memoryMegabytes: 410,
        memoryLimit: 2048,
        diskMegabytes: 1024,
        diskLimit: 20_480,
        addresses: [
          { address: "203.0.113.24", reverse: null },
          { address: "2001:db8::24", reverse: null },
        ],
        connections: open,
      });
      assert.deepStrictEqual(yield* doing(account), {
        isRunning: false,
        cores: 2,
        load: null,
        memoryMegabytes: null,
        memoryLimit: 2048,
        diskMegabytes: null,
        diskLimit: null,
        addresses: [],
        connections: open,
      });
      yield* assertHeard;
    }),
  );
});

layer(database())("A virtual machine", (it) => {
  const guest = "/nodes/pve1/qemu/101";

  it.effect("is cloned, configured and started", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("qemu"),
          nextId(),
          clone(yes(`"${task("qmclone", 9000)}"`)),
          ending("qmclone", undefined, 9000),
          configureMachine(yes()),
          ...startOf(guest, "qmstart"),
        ],
        machine,
      );
      assert.deepStrictEqual(yield* hypervisor.create(fresh), { username: "jo", data: { vmid: "101" } });
      yield* assertHeard;
    }),
  );

  it.effect("is told no user and no password without cloud-init", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("qemu"),
          nextId(),
          clone(yes(`"${task("qmclone", 9000)}"`)),
          ending("qmclone", undefined, 9000),
          turn(`PUT ${guest}/config`, yes(), { name: "example.com", tags: tag, cores: "4", memory: "2048" }),
        ],
        { ...machine, cloudInit: false, start: false },
      );
      yield* hypervisor.create(fresh);
      yield* assertHeard;
      assert.strictEqual((yield* failureOf(givePassword(hypervisor, account))).reason, "Unsupported");
    }),
  );

  it.effect("is completed if an earlier attempt has cloned it", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("qemu", `[{"vmid":9000,"name":"debian","template":1},{"vmid":101,"name":"${tag}"}]`),
          configureMachine(yes()),
          ...startOf(guest, "qmstart"),
        ],
        machine,
      );
      assert.deepStrictEqual(yield* hypervisor.create(fresh), { username: "jo", data: { vmid: "101" } });
      yield* assertHeard;
    }),
  );

  it.effect("is known to be of the service as soon as it is cloned, when it has no tag yet", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(lookup("qemu", `[{"vmid":101,"name":"${tag}"}]`), machine);
      const left = Option.some({ username: "jo", data: { vmid: "101" } });
      assert.deepStrictEqual(yield* hypervisor.earlier(fresh), left);
      yield* assertHeard;
      const nothing = yield* converse(lookup("qemu", `[{"vmid":101,"name":"shop"}]`), machine);
      assert.deepStrictEqual(yield* nothing.hypervisor.earlier(fresh), Option.none());
    }),
  );

  it.effect("stays if an earlier attempt has cloned it and its configuration is refused", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [...lookup("qemu", `[{"vmid":101,"name":"shop","tags":"${tag}"}]`), configureMachine(no("too many cores"))],
        machine,
      );
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Refused",
        detail: "too many cores",
      });
      yield* assertHeard;
    }),
  );

  it.effect("does not exist if its template could not be cloned", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("qemu"),
          nextId(),
          clone(yes(`"${task("qmclone", 9000)}"`)),
          ending("qmclone", yes(`{"status":"stopped","exitstatus":"storage 'ceph' is full"}`), 9000),
          isFree(),
        ],
        machine,
      );
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Refused",
        detail: "storage 'ceph' is full",
      });
      yield* assertHeard;
    }),
  );

  it.effect("does not stay if its configuration is refused", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("qemu"),
          nextId(),
          clone(yes(`"${task("qmclone", 9000)}"`)),
          ending("qmclone", undefined, 9000),
          configureMachine(no("too many cores")),
          stateOf(guest, "stopped"),
          turn(`DELETE ${guest}`, yes(`"${task("qmdestroy")}"`), { purge: "1" }),
          ending("qmdestroy"),
        ],
        machine,
      );
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Refused",
        detail: "too many cores",
      });
      yield* assertHeard;
    }),
  );

  it.effect("stays for the next attempt if there is no answer", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("qemu"),
          nextId(),
          clone(yes(`"${task("qmclone", 9000)}"`)),
          ending("qmclone", undefined, 9000),
          configureMachine({ status: 596, body: "" }),
        ],
        machine,
      );
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Unreachable",
        detail: "Proxmox answered with status 596.",
      });
      yield* assertHeard;
    }),
  );

  it.effect("needs a template", () =>
    Effect.gen(function* () {
      const missing = { reason: "Refused", detail: "The product does not say what its guests are made from." };
      const { assertHeard, hypervisor } = yield* converse([], { ...machine, clone: null });
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), missing);
      const containers = yield* converse([], { ...container, template: "" });
      assert.deepStrictEqual(yield* failureOf(containers.hypervisor.create(fresh)), missing);
      yield* assertHeard;
    }),
  );

  it.effect("is unsuspended by turning it on", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "qemu")),
          ...startOf(guest, "qmstart"),
          listing(guestIn("pve1", "qemu")),
          stateOf(guest, "running"),
        ],
        machine,
      );
      yield* hypervisor.unsuspend(account);
      yield* hypervisor.unsuspend(account);
      yield* assertHeard;
    }),
  );

  it.effect("keeps the disk of its template", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [listing(guestIn("pve1", "qemu")), turn(`PUT ${guest}/config`, yes(), { cores: "4", memory: "2048" })],
        machine,
      );
      yield* hypervisor.change(account);
      yield* assertHeard;
    }),
  );

  it.effect("gets a key through cloud-init, encoded as Proxmox wants it, and none without that", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("qemu", `[{"vmid":"101","name":"b","tags":"${tag}"}]`),
          configureMachine(yes(), { sshkeys: encodeURIComponent(sshKey) }),
        ],
        { ...machine, start: false },
      );
      yield* hypervisor.create({ ...fresh, sshKey });
      yield* assertHeard;
      const { hypervisor: bare } = yield* converse([], { ...machine, cloudInit: false });
      assert.strictEqual((yield* failureOf(bare.create({ ...fresh, sshKey }))).reason, "Unsupported");
    }),
  );

  it.effect("tells what it does, and its addresses only through the agent in its system", () =>
    Effect.gen(function* () {
      const doing = [
        listing(guestIn("pve1", "qemu")),
        turn(
          `GET ${guest}/status/current`,
          yes(
            '{"status":"running","cpu":0.5,"cpus":4,"mem":1073741824,"maxmem":4294967296,"disk":0,"maxdisk":85899345920}',
          ),
        ),
        turn(`GET ${guest}/config`, yes('{"net0":"virtio=BC:24:11:0A:0B:0C,bridge=vmbr1"}')),
      ];
      const cards = `GET ${guest}/agent/network-get-interfaces`;
      const told =
        '{"result":[{"name":"ens18","hardware-address":"bc:24:11:0a:0b:0c","ip-addresses":[{"ip-address":"198.51.100.7","ip-address-type":"ipv4","prefix":24},{"ip-address":"fe80::1","ip-address-type":"ipv6","prefix":64},{"ip-address":"$(reboot)"}]}]}';
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...doing,
          turn(cards, yes(told)),
          rulesOf(guest),
          ...doing,
          turn(cards, no("QEMU guest agent is not running")),
          rulesOf(guest),
        ],
        machine,
      );
      const asked = hypervisor.machine ?? (() => Effect.die("Proxmox tells what a guest does."));
      const running = {
        isRunning: true,
        cores: 4,
        load: 0.5,
        memoryMegabytes: 1024,
        memoryLimit: 4096,
        diskMegabytes: null,
        diskLimit: 81_920,
        addresses: [{ address: "198.51.100.7", reverse: null }],
        connections: open,
      };
      assert.deepStrictEqual(yield* asked(account), running);
      assert.deepStrictEqual(yield* asked(account), { ...running, addresses: [] });
      yield* assertHeard;
    }),
  );

  it.effect("gets a password through cloud-init, and does not tell how full its disk is", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [listing(guestIn("pve1", "qemu")), turn(`PUT ${guest}/config`, yes(), { cipassword: "s3cret&=x" })],
        machine,
      );
      yield* givePassword(hypervisor, account);
      yield* assertHeard;
      assert.isUndefined(hypervisor.usage);
    }),
  );
});

layer(database())("A task of Proxmox", (it) => {
  const running = ending("vzstop", yes('{"status":"running"}'));
  const beginning = [
    listing(guestIn("pve1", "lxc")),
    stateOf("/nodes/pve1/lxc/101", "running"),
    turn("POST /nodes/pve1/lxc/101/status/stop", yes(`"${task("vzstop")}"`)),
  ];

  it.effect("is looked at every two seconds until it has ended", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor, received } = yield* converse([...beginning, running, running, ending("vzstop")]);
      const fiber = yield* Effect.forkChild(hypervisor.suspend(account, "overdue"));
      yield* until(received, 4);
      yield* TestClock.adjust("1999 millis");
      assert.strictEqual((yield* received).length, 4);
      yield* TestClock.adjust("1 millis");
      yield* until(received, 5);
      yield* TestClock.adjust("2 seconds");
      yield* Fiber.join(fiber);
      yield* assertHeard;
    }),
  );

  it.effect("is not waited for longer than 15 minutes", () =>
    Effect.gen(function* () {
      const { hypervisor, received } = yield* converse([...beginning, ...Array.replicate(running, 1000)]);
      const fiber = yield* Effect.forkChild(failureOf(hypervisor.suspend(account, "overdue")));
      yield* until(received, 4);
      yield* TestClock.adjust("15 minutes");
      assert.deepStrictEqual(yield* Fiber.join(fiber), {
        reason: "Unreachable",
        detail: `The task ${task("vzstop")} did not end within 15 minutes.`,
      });
    }),
  );

  it.effect("can be left while it is waited for", () =>
    Effect.gen(function* () {
      const { hypervisor, received } = yield* converse([...beginning, running]);
      const fiber = yield* Effect.forkChild(hypervisor.suspend(account, "overdue"));
      yield* until(received, 4);
      yield* Fiber.interrupt(fiber);
      yield* TestClock.adjust("1 minute");
      assert.strictEqual((yield* received).length, 4);
    }),
  );
});

/** Does what the driver offers for guests, which it must offer. */
const isOn = (guest: string, is: boolean) =>
  turn(`GET ${guest}/firewall/options`, yes(is ? '{"enable":1,"policy_in":"DROP"}' : "{}"));
const isInForce = (is: boolean) => turn("GET /cluster/firewall/options", yes(is ? '{"enable":"1"}' : "{}"));
const rule = (guest: string, parameters: Turn["parameters"]) =>
  turn(`POST ${guest}/firewall/rules`, yes(), { ...parameters, enable: "1", comment: "wsctl" });
/** The firewall of a guest that had none, which stops nothing but what wsctl stops. */
const switchedOn = (guest: string, confines = false) =>
  turn(`PUT ${guest}/firewall/options`, yes(), {
    enable: "1",
    dhcp: "1",
    policy_in: "ACCEPT",
    policy_out: "ACCEPT",
    macfilter: confines ? "1" : "0",
  });

const letThrough = (hypervisor: Panel.Panel, passes: Partial<Panel.MachineConnections>) =>
  (hypervisor.letThrough ?? (() => Effect.die("Proxmox has a firewall.")))(account, { ...open, ...passes });

layer(database())("What a guest may connect to", (it) => {
  const guest = "/nodes/pve1/lxc/101";
  const cards = (isSeen: boolean) =>
    turn(
      `GET ${guest}/config`,
      yes(`{"net0":"name=eth0,bridge=vmbr1,hwaddr=BC:24:11:0A:0B:0C,ip=dhcp${isSeen ? ",firewall=1" : ""}"}`),
    );
  const allowSsh = '{"pos":0,"type":"in","action":"ACCEPT","proto":"tcp","dport":"22","comment":"wsctl"}';
  const dropAll = '{"pos":1,"type":"in","action":"DROP","comment":"wsctl\\n"}';
  const own = '{"pos":2,"type":"in","action":"ACCEPT","proto":"tcp","dport":"443"}';

  it.effect("is told by the rules of wsctl, if they count at all", () =>
    Effect.gen(function* () {
      const doing = [listing(guestIn("pve1", "lxc")), turn(`GET ${guest}/status/current`, yes('{"status":"stopped"}'))];
      const { assertHeard, hypervisor } = yield* converse([
        ...doing,
        cards(true),
        rulesOf(guest, allowSsh, dropAll, own),
        isOn(guest, true),
        isInForce(true),
        ...doing,
        cards(false),
        rulesOf(guest, allowSsh, dropAll, own),
        ...doing,
        cards(true),
        rulesOf(guest, allowSsh, dropAll, own),
        isOn(guest, true),
        isInForce(false),
      ]);
      const asked = Effect.map(
        (hypervisor.machine ?? (() => Effect.die("Proxmox tells what a guest does.")))(account),
        ({ connections }) => connections,
      );
      assert.deepStrictEqual(yield* asked, { ...open, incoming: false });
      assert.deepStrictEqual(yield* asked, open);
      assert.deepStrictEqual(yield* asked, open);
      yield* assertHeard;
    }),
  );

  it.effect("is stopped by rules before all others, for a guest that had no firewall", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        isInForce(true),
        rulesOf(guest),
        rule(guest, { type: "out", action: "DROP" }),
        rule(guest, { type: "in", action: "DROP" }),
        rule(guest, { type: "in", action: "ACCEPT", proto: "tcp", dport: "22" }),
        isOn(guest, false),
        switchedOn(guest),
        cards(false),
        turn(`PUT ${guest}/config`, yes(), {
          net0: "name=eth0,bridge=vmbr1,hwaddr=BC:24:11:0A:0B:0C,ip=dhcp,firewall=1",
        }),
      ]);
      yield* letThrough(hypervisor, { outgoing: false, incoming: false });
      yield* assertHeard;
    }),
  );

  it.effect("loses the former rules of wsctl only after it has the new ones, and keeps those of others", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        isInForce(true),
        rulesOf(guest, allowSsh, dropAll, own),
        rule(guest, { type: "in", action: "DROP" }),
        turn(`DELETE ${guest}/firewall/rules/2`, yes()),
        turn(`DELETE ${guest}/firewall/rules/1`, yes()),
        isOn(guest, true),
        turn(`PUT ${guest}/firewall/options`, yes(), { enable: "1", dhcp: "1" }),
        cards(true),
        listing(guestIn("pve1", "lxc")),
        rulesOf(guest, allowSsh, dropAll, own),
        turn(`DELETE ${guest}/firewall/rules/1`, yes()),
        turn(`DELETE ${guest}/firewall/rules/0`, yes()),
      ]);
      yield* letThrough(hypervisor, { ssh: false, incoming: false });
      yield* letThrough(hypervisor, {});
      yield* assertHeard;
    }),
  );

  it.effect("is not said to be stopped while the firewall of the data center is off", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([listing(guestIn("pve1", "lxc")), isInForce(false)]);
      assert.strictEqual((yield* failureOf(letThrough(hypervisor, { ssh: false }))).reason, "Refused");
      yield* assertHeard;
    }),
  );
});

const acting = (hypervisor: Panel.Panel, action: Panel.MachineAction) =>
  Effect.flatMap(Effect.orDie(Effect.fromNullishOr(hypervisor.act?.[action])), (run) => run(account));

layer(database())("What can be done to a guest", (it) => {
  const lxc = "/nodes/pve1/lxc/101";

  it.effect("shuts it down by asking its system, and only if it runs", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        stateOf(lxc, "running"),
        turn(`POST ${lxc}/status/shutdown`, yes(`"${task("vzshutdown")}"`)),
        ending("vzshutdown"),
        listing(guestIn("pve1", "lxc")),
        stateOf(lxc, "stopped"),
      ]);
      yield* acting(hypervisor, "shutdown");
      yield* acting(hypervisor, "shutdown");
      yield* assertHeard;
    }),
  );

  it.effect("restarts it, or starts it if it is off", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        stateOf(lxc, "running"),
        turn(`POST ${lxc}/status/reboot`, yes(`"${task("vzreboot")}"`)),
        ending("vzreboot"),
        listing(guestIn("pve1", "lxc")),
        stateOf(lxc, "stopped"),
        ...startOf(lxc, "vzstart"),
      ]);
      yield* acting(hypervisor, "reboot");
      yield* acting(hypervisor, "reboot");
      yield* assertHeard;
    }),
  );

  it.effect("makes a container anew over itself, with the same ID", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn(`GET ${lxc}/config`, yes('{"cores":2}')),
        rulesOf(lxc),
        stateOf(lxc, "running"),
        turn(`POST ${lxc}/status/stop`, yes(`"${task("vzstop")}"`)),
        ending("vzstop"),
        turn(`GET ${lxc}/snapshot`, yes('[{"name":"current"}]')),
        createContainer(yes(`"${task("vzcreate")}"`), { force: "1" }),
        ending("vzcreate"),
        ...startOf(lxc, "vzstart"),
      ]);
      yield* acting(hypervisor, "reinstall");
      yield* assertHeard;
    }),
  );

  it.effect("clones a virtual machine anew into its ID", () =>
    Effect.gen(function* () {
      const guest = "/nodes/pve1/qemu/101";
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "qemu")),
          turn(`GET ${guest}/config`, yes('{"net0":"virtio=BC:24:11:0A:0B:0C,bridge=vmbr1,firewall=1"}')),
          rulesOf(guest, '{"pos":0,"type":"out","action":"DROP","comment":"wsctl"}'),
          isOn(guest, true),
          isInForce(true),
          stateOf(guest, "running"),
          turn(`POST ${guest}/status/stop`, yes(`"${task("qmstop")}"`)),
          ending("qmstop"),
          turn(`GET ${guest}/snapshot`, yes('[{"name":"current"}]')),
          turn(`DELETE ${guest}`, yes(`"${task("qmdestroy")}"`), { purge: "1" }),
          ending("qmdestroy"),
          clone(yes(`"${task("qmclone", 9000)}"`)),
          ending("qmclone", undefined, 9000),
          // What was stopped before is stopped before it runs again.
          isInForce(true),
          rulesOf(guest),
          rule(guest, { type: "out", action: "DROP" }),
          isOn(guest, false),
          switchedOn(guest),
          turn(`GET ${guest}/config`, yes('{"net0":"virtio=BC:24:11:0D:0E:0F,bridge=vmbr1"}')),
          turn(`PUT ${guest}/config`, yes(), { net0: "virtio=BC:24:11:0D:0E:0F,bridge=vmbr1,firewall=1" }),
          configureMachine(yes()),
          ...startOf(guest, "qmstart"),
        ],
        machine,
      );
      yield* acting(hypervisor, "reinstall");
      yield* assertHeard;
    }),
  );

  it.effect("keeps its state at some times, of which only those of wsctl are for its customer", () =>
    Effect.gen(function* () {
      const list = turn(
        `GET ${lxc}/snapshot`,
        yes(
          '[{"name":"before-upgrade","snaptime":1767200000},{"name":"wsctl-1767225600","snaptime":1767225600},{"name":"current"}]',
        ),
      );
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "lxc")),
          list,
          listing(guestIn("pve1", "lxc")),
          turn(`POST ${lxc}/snapshot`, yes(`"${task("vzsnapshot")}"`), {
            snapname: "wsctl-0",
            description: "Made by wsctl",
          }),
          ending("vzsnapshot"),
          listing(guestIn("pve1", "lxc")),
          list,
          listing(guestIn("pve1", "lxc")),
          list,
          turn(`DELETE ${lxc}/snapshot/wsctl-1767225600`, yes(`"${task("vzdelsnapshot")}"`)),
          ending("vzdelsnapshot"),
        ],
        { ...container, snapshots: 2 },
      );
      const { all, snapshots } = yield* Effect.fromNullishOr(hypervisor.backups);
      assert(snapshots?.most !== undefined);
      assert.strictEqual(yield* snapshots.most(account), 2);
      assert.deepStrictEqual((yield* all(account)).backups, [
        {
          id: "wsctl-1767225600",
          madeAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
          parts: ["files"],
          megabytes: null,
        },
      ]);
      yield* snapshots.make(account);
      // That of the operator stays, whoever asks for it.
      yield* snapshots.remove(account, "before-upgrade");
      yield* snapshots.remove(account, "wsctl-1767225600");
      yield* assertHeard;
    }),
  );

  it.effect("goes back to a snapshot with what it may have now, and with what is stopped now", () =>
    Effect.gen(function* () {
      const guest = "/nodes/pve1/qemu/101";
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "qemu")),
          stateOf(guest, "running"),
          turn(
            `GET ${guest}/config`,
            yes(
              '{"cores":2,"memory":"2048","net0":"virtio=BC:24:11:0A:0B:0C,firewall=1","ipconfig0":"ip=203.0.113.3/24"}',
            ),
          ),
          rulesOf(guest, '{"pos":0,"type":"out","action":"DROP","comment":"wsctl"}'),
          isOn(guest, true),
          isInForce(true),
          turn(`POST ${guest}/snapshot/wsctl-1767225600/rollback`, yes(`"${task("qmrollback")}"`)),
          ending("qmrollback"),
          // That day it had another address as well, which somebody else can have by now.
          turn(
            `GET ${guest}/config`,
            yes(
              '{"cores":8,"net0":"virtio=BC:24:11:0A:0B:0C","ipconfig0":"ip=203.0.113.9/24","net16":"virtio=BC:24:11:0A:0B:0D","ipconfig16":"ip=203.0.113.4/24"}',
            ),
          ),
          turn(`PUT ${guest}/config`, yes(), {
            cores: "2",
            memory: "2048",
            net0: "virtio=BC:24:11:0A:0B:0C,firewall=1",
            ipconfig0: "ip=203.0.113.3/24",
            delete: "net16,ipconfig16",
          }),
          isInForce(true),
          rulesOf(guest, '{"pos":0,"type":"out","action":"DROP","comment":"wsctl"}'),
          rule(guest, { type: "out", action: "DROP" }),
          turn(`DELETE ${guest}/firewall/rules/1`, yes()),
          isOn(guest, true),
          turn(`PUT ${guest}/firewall/options`, yes(), { enable: "1", dhcp: "1" }),
          turn(`GET ${guest}/config`, yes('{"net0":"virtio=BC:24:11:0A:0B:0C"}')),
          turn(`PUT ${guest}/config`, yes(), { net0: "virtio=BC:24:11:0A:0B:0C,firewall=1" }),
          ...startOf(guest, "qmstart"),
        ],
        machine,
      );
      const restoring = yield* Effect.fromNullishOr(hypervisor.backups?.restoring);
      yield* restoring.restore(account, "wsctl-1767225600", ["files"]);
      yield* assertHeard;
    }),
  );

  it.effect("loses its snapshots when it is made anew", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve1", "lxc")),
        turn(`GET ${lxc}/config`, yes("{}")),
        rulesOf(lxc),
        stateOf(lxc, "stopped"),
        turn(`GET ${lxc}/snapshot`, yes('[{"name":"wsctl-1767225600","snaptime":1767225600},{"name":"current"}]')),
        turn(`DELETE ${lxc}/snapshot/wsctl-1767225600`, yes(`"${task("vzdelsnapshot")}"`)),
        ending("vzdelsnapshot"),
        createContainer(yes(`"${task("vzcreate")}"`), { force: "1" }),
        ending("vzcreate"),
        ...startOf(lxc, "vzstart"),
      ]);
      yield* acting(hypervisor, "reinstall");
      yield* assertHeard;
    }),
  );

  it.effect("starts from a disc of the storage for all customers, and from its disk once that is ejected", () =>
    Effect.gen(function* () {
      const guest = "/nodes/pve1/qemu/101";
      const cloudInit = '"ide2":"ceph:vm-101-cloudinit,media=cdrom"';
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "qemu")),
          turn("GET /nodes/pve1/storage/discs/content", yes('[{"volid":"discs:iso/debian-13.iso","format":"iso"}]'), {
            content: "iso",
          }),
          // Nobody has said from what it starts, and cloud-init has the first place.
          listing(guestIn("pve1", "qemu")),
          turn(`GET ${guest}/config`, yes(`{${cloudInit},"scsi0":"ceph:vm-101-disk-0,size=20G","net0":"virtio"}`)),
          turn(`PUT ${guest}/config`, yes(), {
            ide3: "discs:iso/debian-13.iso,media=cdrom",
            boot: "order=ide3;scsi0;net0",
          }),
          listing(guestIn("pve1", "qemu")),
          turn(
            `GET ${guest}/config`,
            yes(`{${cloudInit},"ide3":"discs:iso/debian-13.iso,media=cdrom,size=700M","boot":"order=ide3;scsi0;net0"}`),
          ),
          turn(`PUT ${guest}/config`, yes(), { ide3: "none,media=cdrom", boot: "order=scsi0;net0" }),
          // Without a disc there is nothing to eject.
          listing(guestIn("pve1", "qemu")),
          turn(`GET ${guest}/config`, yes(`{${cloudInit}}`)),
        ],
        { ...machine, discs: "discs" },
      );
      const { "eject-disc": eject, "insert-disc": insert } = yield* Effect.fromNullishOr(hypervisor.deeds);
      assert(eject !== undefined && insert?.choices !== undefined);
      assert.deepStrictEqual(yield* insert.choices(account), [
        { id: "discs:iso/debian-13.iso", name: "debian-13.iso" },
      ]);
      yield* insert.run(account, "discs:iso/debian-13.iso");
      yield* eject.run(account, null);
      yield* eject.run(account, null);
      yield* assertHeard;
    }),
  );

  it.effect("has no disc inserted where the product names no storage for them, or makes containers", () =>
    Effect.gen(function* () {
      for (const settings of [machine, { ...container, discs: "discs" }]) {
        const { hypervisor } = yield* converse([], settings);
        assert.deepStrictEqual(hypervisor.deeds, { "insert-disc": undefined, "eject-disc": undefined });
      }
    }),
  );

  it.effect("does nothing to a guest that is not there", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([listing(""), isFree()]);
      assert.strictEqual((yield* failureOf(acting(hypervisor, "reboot"))).reason, "Refused");
      yield* assertHeard;
    }),
  );
});

const ipv4 = (ip: string): Panel.GivenAddress => ({ ip, family: "IPv4", prefixLength: 24, gateway: "203.0.113.1" });
const ipv6 = (ip: string): Panel.GivenAddress => ({ ip, family: "IPv6", prefixLength: 64, gateway: "fe80::1" });

/** The lists of addresses from which a guest may send. */
const listsOf = (guest: string, ...names: ReadonlyArray<string>) =>
  turn(
    `GET ${guest}/firewall/ipset`,
    yes(
      `[${Array.join(
        Array.map(names, (name) => `{"name":"${name}"}`),
        ",",
      )}]`,
    ),
  );
const listMade = (guest: string, name: string) => turn(`POST ${guest}/firewall/ipset`, yes(), { name });
const listed = (guest: string, name: string, ...ips: ReadonlyArray<string>) =>
  turn(
    `GET ${guest}/firewall/ipset/${name}`,
    yes(
      `[${Array.join(
        Array.map(ips, (cidr) => `{"cidr":"${cidr}"}`),
        ",",
      )}]`,
    ),
  );
const letIn = (guest: string, name: string, cidr: string) =>
  turn(`POST ${guest}/firewall/ipset/${name}`, yes(), { cidr });
const letOut = (guest: string, name: string, cidr: string) =>
  turn(`DELETE ${guest}/firewall/ipset/${name}/${cidr}`, yes());

/** How many addresses a guest has to have. */
const countOf = (settings: Schema.Json, options: Readonly<Record<string, string>> = {}) =>
  Effect.flatMap(converse([], settings), ({ hypervisor: { addressCount } }) =>
    addressCount === undefined ? Effect.die("Proxmox counts addresses.") : addressCount({ ...account, options }),
  );

layer(database())("The addresses that the operator gives a guest", (it) => {
  const inContainer = "/nodes/pve1/lxc/101";
  const inMachine = "/nodes/pve1/qemu/101";
  const firstCard = "name=eth0,bridge=vmbr1,hwaddr=BC:24:11:0A:0B:0C,rate=10,type=veth";

  it.effect("are as many as the product says, and as many more as were bought", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* countOf(container), { ipv4: null, ipv6: null });
      assert.deepStrictEqual(yield* countOf({ ...container, ipv4: 1 }), { ipv4: 1, ipv6: null });
      assert.deepStrictEqual(yield* countOf({ ...container, ipv4: 1 }, { moreIpv4: "2", moreIpv6: "1" }), {
        ipv4: 3,
        ipv6: 1,
      });
      assert.deepStrictEqual(yield* countOf({ ...container, ipv4: 1 }, { ipv4: "4" }), { ipv4: 4, ipv6: null });
    }),
  );

  it.effect("are those of a new container, which can send from no other", () =>
    Effect.gen(function* () {
      const net0 = "name=eth0,bridge=vmbr1,ip=203.0.113.3/24,gw=203.0.113.1,ip6=2001:db8::3/64,gw6=fe80::1";
      const { assertHeard, hypervisor } = yield* converse(
        [
          ...lookup("lxc"),
          nextId(),
          createContainer(yes(`"${task("vzcreate")}"`), { net0 }),
          ending("vzcreate"),
          turn(`GET ${inContainer}/config`, yes(`{"net0":"${net0},hwaddr=BC:24:11:0A:0B:0C"}`)),
          listsOf(inContainer),
          listMade(inContainer, "ipfilter-net0"),
          letIn(inContainer, "ipfilter-net0", "203.0.113.3"),
          letIn(inContainer, "ipfilter-net0", "2001:db8::3"),
          isOn(inContainer, false),
          switchedOn(inContainer, true),
          turn(`PUT ${inContainer}/config`, yes(), {
            net0: "name=eth0,bridge=vmbr1,hwaddr=BC:24:11:0A:0B:0C,ip=203.0.113.3/24,gw=203.0.113.1,ip6=2001:db8::3/64,gw6=fe80::1,firewall=1",
          }),
          ...startOf(inContainer, "vzstart"),
        ],
        { ...container, ipv4: 1, ipv6: 1 },
      );
      yield* hypervisor.create({ ...fresh, addresses: [ipv4("203.0.113.3"), ipv6("2001:db8::3")] });
      yield* assertHeard;
    }),
  );

  it.effect("get a card each beyond the first, which goes when its address does", () =>
    Effect.gen(function* () {
      const resources = turn(`PUT ${inContainer}/config`, yes(), { cores: "2", memory: "2048" });
      const size = turn(`GET ${inContainer}/config`, yes('{"rootfs":"local-zfs:subvol-101-disk-0,size=20G"}'));
      const first = `${firstCard},firewall=1,ip=203.0.113.3/24,gw=203.0.113.1`;
      const further = "name=eth16,bridge=vmbr1,hwaddr=BC:24:11:0A:0B:0D,firewall=1,ip=203.0.113.4/24";
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "lxc")),
          resources,
          turn(`GET ${inContainer}/config`, yes(`{"net0":"${first}","net1":"name=eth1,bridge=vmbr9"}`)),
          listsOf(inContainer, "ipfilter-net0"),
          listed(inContainer, "ipfilter-net0", "203.0.113.3"),
          listMade(inContainer, "ipfilter-net16"),
          letIn(inContainer, "ipfilter-net16", "203.0.113.4"),
          isOn(inContainer, true),
          turn(`PUT ${inContainer}/firewall/options`, yes(), { enable: "1", dhcp: "1", macfilter: "1" }),
          turn(`PUT ${inContainer}/config`, yes(), {
            net0: first,
            net16: "name=eth16,bridge=vmbr1,rate=10,type=veth,firewall=1,ip=203.0.113.4/24",
          }),
          size,
          listing(guestIn("pve1", "lxc")),
          resources,
          turn(
            `GET ${inContainer}/config`,
            yes(`{"net0":"${first}","net1":"name=eth1,bridge=vmbr9","net16":"${further}"}`),
          ),
          listsOf(inContainer, "ipfilter-net0", "ipfilter-net16"),
          listed(inContainer, "ipfilter-net0", "203.0.113.3"),
          letIn(inContainer, "ipfilter-net0", "203.0.113.9"),
          letOut(inContainer, "ipfilter-net0", "203.0.113.3"),
          isOn(inContainer, true),
          turn(`PUT ${inContainer}/firewall/options`, yes(), { enable: "1", dhcp: "1", macfilter: "1" }),
          turn(`PUT ${inContainer}/config`, yes(), {
            net0: `${firstCard},firewall=1,ip=203.0.113.9/24,gw=203.0.113.1`,
            delete: "net16",
          }),
          size,
        ],
        { ...container, ipv4: 1 },
      );
      yield* hypervisor.change({ ...account, addresses: [ipv4("203.0.113.3"), ipv4("203.0.113.4")] });
      yield* hypervisor.change({ ...account, addresses: [ipv4("203.0.113.9")] });
      yield* assertHeard;
    }),
  );

  it.effect("are told to a virtual machine by cloud-init", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse(
        [
          listing(guestIn("pve1", "qemu")),
          turn(`PUT ${inMachine}/config`, yes(), { cores: "4", memory: "2048" }),
          turn(
            `GET ${inMachine}/config`,
            yes(
              '{"net0":"virtio=BC:24:11:0A:0B:0C,bridge=vmbr1,tag=20","net17":"virtio=BC:24:11:0A:0B:0F,bridge=vmbr1","ipconfig17":"ip=203.0.113.8/24"}',
            ),
          ),
          turn(`PUT ${inMachine}/config`, yes(), {
            net0: "virtio=BC:24:11:0A:0B:0C,bridge=vmbr1,tag=20",
            net16: "virtio,bridge=vmbr1,tag=20",
            ipconfig0: "ip=dhcp,ip6=2001:db8::3/64,gw6=fe80::1",
            ipconfig16: "ip6=2001:db8::4/64",
            delete: "net17,ipconfig17",
          }),
        ],
        { ...machine, ipv6: 2 },
      );
      yield* hypervisor.change({ ...account, addresses: [ipv6("2001:db8::3"), ipv6("2001:db8::4")] });
      yield* assertHeard;
    }),
  );
});

layer(database())("The guests of Proxmox", (it) => {
  const unknown = {
    username: "",
    name: "",
    company: "",
    email: null,
    ip: "",
    since: null,
    reseller: null,
  };

  it.effect("are listed with their sizes and their tags, without what guests are made from", () =>
    Effect.gen(function* () {
      const size = '"maxcpu":2,"maxmem":4294967296,"maxdisk":34359738368';
      const { assertHeard, driver } = yield* converse([
        listing(
          Array.join(
            [
              `{"vmid":101,"node":"pve1","type":"lxc","name":"web01.example.com","status":"running","tags":"blue;${tag}",${size}}`,
              '{"vmid":102,"node":"pve2","type":"qemu","name":"db","status":"stopped","tags":"wsctl-other"}',
              '{"vmid":9000,"node":"pve1","type":"qemu","name":"debian","status":"stopped","template":1}',
            ],
            ",",
          ),
        ),
      ]);
      assert.deepStrictEqual(yield* driver.accounts?.(server) ?? Effect.succeed([]), [
        {
          ...unknown,
          id: "101",
          domain: Domain.HostName.make("web01.example.com"),
          called: "web01.example.com",
          plan: "2 CPU, 4 GB RAM, 32 GB",
          suspended: false,
          data: { vmid: "101" },
          mark: shop.id,
        },
        {
          ...unknown,
          id: "102",
          domain: null,
          called: "db",
          plan: "",
          suspended: null,
          data: { vmid: "102" },
          mark: null,
        },
      ]);
      yield* assertHeard;
    }),
  );

  it.effect("get the tag of a service in place of another one, and keep those of the operator", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        listing(guestIn("pve2", "qemu", "blue;wsctl-0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708")),
        turn("PUT /nodes/pve2/qemu/101/config", yes(), { tags: `blue;${tag}` }),
        listing(guestIn("pve2", "qemu")),
        turn("GET /cluster/resources", yes("[]"), { type: "vm" }),
        isFree(),
      ]);
      const adopt = hypervisor.adopt?.(account) ?? Effect.void;
      yield* adopt;
      // One that has it already, and one that is gone, are left as they are.
      yield* adopt;
      yield* adopt;
      yield* assertHeard;
    }),
  );
});
