import { assert, layer } from "@effect/vitest";
import { Domain, type Panel } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Panels, type Received } from "@nmnmcc/wsctl/plugin/testing";
import { Array, DateTime, Effect, Option, Redacted, Schema, String } from "effect";
import { TestClock } from "effect/testing";

import { solusvm2 } from "../src/SolusVm2.ts";

const { account: shop, play, server: other } = Panels;

const server: Panel.Server = { ...other, username: "", secret: Redacted.make("eyJ0eXAiOiJKV1Qi") };

const mark = `wsctl-${shop.id}`;
const fresh: Panel.Account = { ...shop, password: Redacted.make("s3cret&=X0") };
const account: Panel.Account = { ...fresh, data: { id: "42" } };

const settings = { projectId: 7, planId: 11, locationId: 3, osId: 152 };

/** What SolusVM answers: a status, and JSON or nothing. */
interface Reply {
  readonly status?: number;
  readonly data: Schema.Json;
}

interface Turn {
  /** The method and the path after the version of the API. */
  readonly request: string;
  readonly body: Schema.Json;
  readonly reply: Reply;
}

const turn = (request: string, reply: Reply, body: Schema.Json = null): Turn => ({ request, body, reply });

const Json = Schema.fromJsonString(Schema.Json);

const heardIn = ({ body, method, url }: Received) =>
  Effect.map(Schema.decodeEffect(Json)(body === "" ? "null" : body), (sent) => ({
    request: `${method} ${String.replace("/api/v1", "")(url.pathname)}`,
    body: sent,
  }));

const textOf = ({ data, status = 200 }: Reply) =>
  Effect.map(data === null ? Effect.succeed("") : Schema.encodeEffect(Json)(data), (body) => ({ status, body }));

/** SolusVM as it speaks in a conversation, which is an answer to each request in turn. */
const converse = Effect.fnUntraced(function* (conversation: ReadonlyArray<Turn>, chosen: Schema.Json = settings) {
  const replies = (yield* Effect.forEach(conversation, ({ reply }) => textOf(reply)))[Symbol.iterator]();
  const { driver, received } = yield* play(solusvm2, () => replies.next().value ?? { status: 418, body: "" });
  return {
    driver,
    hypervisor: yield* driver.open(server, chosen),
    received,
    /** That everything was asked, and nothing else. */
    assertHeard: Effect.gen(function* () {
      const heard = yield* Effect.forEach(yield* received, heardIn);
      assert.deepStrictEqual(
        heard,
        Array.map(conversation, ({ body, request }) => ({ request, body })),
      );
    }),
  };
});

/** A machine as the documentation describes it, with the examples that it gives. */
const machine = ({
  description = mark,
  id = 42,
  plan = 11,
  status = "started",
  suspended = false,
  isMeasured = true,
  isBusy = false,
  isNamed = true,
}: {
  readonly description?: string;
  readonly id?: number;
  readonly plan?: number;
  readonly status?: string;
  readonly suspended?: boolean;
  /** SolusVM has measured what it uses. */
  readonly isMeasured?: boolean;
  /** SolusVM does something with it. */
  readonly isBusy?: boolean;
  /** Its address of IPv4 leads back to a name. */
  readonly isNamed?: boolean;
} = {}): Schema.Json => ({
  id,
  name: "example.com",
  description,
  uuid: "7a1b2c3d-0000-4000-8000-000000000042",
  os_type: "Linux",
  specifications: { disk: 20, ram: 2_147_483_648, vcpu: 2 },
  status,
  real_status: status,
  virtualization_type: "kvm",
  plan: { id: plan, name: "Small" },
  fqdns: ["example.com"],
  boot_mode: "disk",
  is_suspended: suspended,
  is_processing: isBusy,
  progress: 0,
  user: { id: 32_421, email: "admin@example.net" },
  ...(isMeasured && {
    usage: {
      cpu: 3,
      network: { incoming: 1_073_741_824, outgoing: 536_870_912 },
      disk: { actual_size: 3_221_225_472 },
    },
  }),
  ips: [
    { id: 9, ip: "2001:db8::7", is_primary: true, is_reverse_dns_enabled: false, reverse_dns: [] },
    {
      id: 8,
      ip: "192.0.2.7",
      is_primary: true,
      is_reverse_dns_enabled: true,
      reverse_dns: isNamed ? [{ id: 5, ip_id: 8, ip: "192.0.2.7", domain: "shop.example.com", is_primary: true }] : [],
    },
  ],
  created_at: "2026-12-01T10:00:00+00:00",
});

const one = (data: Schema.Json): Reply => ({ data: { data } });
const task = one({ id: 981, user_email: "admin@example.net", compute_resource: { id: 1, name: "node1" } });
const reading = (data = machine()) => turn("GET /servers/42", one(data));
const gone = turn("GET /servers/42", { status: 404, data: { message: "Not found" } });
const project = (...machines: ReadonlyArray<Schema.Json>) => turn("GET /projects/7/servers", one(machines));

const creation = (reply: Reply = { status: 201, data: { data: machine({ status: "processing" }) } }) =>
  turn("POST /servers", reply, {
    name: "example.com",
    description: mark,
    password: "s3cret&=X0",
    project: 7,
    plan: 11,
    location: 3,
    os: 152,
  });

layer(database())("SolusVM 2", (it) => {
  it.effect("lets wsctl in with a token alone, at the usual port of a server with a valid certificate", () =>
    Effect.gen(function* () {
      // SolusVM answers with 204, which a simulated answer cannot give, as it always has a body.
      const { driver, received } = yield* converse([turn("GET /auth", { data: null })]);
      yield* driver.test(server);
      const [request] = yield* received;
      assert.strictEqual(request?.url.href, "https://panel.example.net/api/v1/auth");
      assert.strictEqual(request?.headers["authorization"], "Bearer eyJ0eXAiOiJKV1Qi");
      assert.strictEqual(request?.headers["accept"], "application/json");
      assert.isTrue(request?.isVerified);
    }),
  );

  it.effect.each([
    [401, "Refused", "SolusVM does not accept the token."],
    [403, "Refused", "The token may not do this."],
    [500, "Unreachable", "SolusVM answered with status 500."],
  ] as const)("says with status %j that it is not ready", ([status, reason, detail]) =>
    Effect.gen(function* () {
      const { driver } = yield* converse([turn("GET /auth", { status, data: null })]);
      assert.deepStrictEqual(yield* failureOf(driver.test(server)), { reason, detail });
    }),
  );
});

layer(database())("A machine of SolusVM 2", (it) => {
  it.effect("is made in the project of the product, with the ID of its service in its description", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        project(machine({ id: 41, description: "web" })),
        creation(),
      ]);
      assert.deepStrictEqual(yield* hypervisor.create(fresh), { username: "root", data: { id: "42" } });
      yield* assertHeard;
    }),
  );

  it.effect("is found if it was made already and the answer got lost", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        project(machine({ id: 41, description: "web" }), machine()),
      ]);
      assert.deepStrictEqual(yield* hypervisor.create(fresh), { username: "root", data: { id: "42" } });
      yield* assertHeard;
      const web = machine({ id: 41, description: "web" });
      const left = yield* converse([project(web, machine()), project(web)]);
      const own = Option.some({ username: "root", data: { id: "42" } });
      assert.deepStrictEqual(yield* left.hypervisor.earlier(fresh), own);
      assert.deepStrictEqual(yield* left.hypervisor.earlier(fresh), Option.none());
    }),
  );

  it.effect("has what the customer chose, and its user name without a domain", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        project(),
        turn(
          "POST /servers",
          { status: 201, data: { data: machine() } },
          {
            name: "joshop",
            description: mark,
            password: "s3cret&=X0",
            project: 7,
            plan: 12,
            location: 3,
            os: 160,
          },
        ),
      ]);
      yield* hypervisor.create({ ...fresh, domain: null, options: { planId: "12", osId: "160", disk: "20" } });
      yield* assertHeard;
    }),
  );

  it.effect("is not made if SolusVM refuses", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        project(),
        creation({ status: 422, data: { message: "The given data was invalid." } }),
      ]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.create(fresh)), {
        reason: "Refused",
        detail: "SolusVM refused the request with status 422.",
      });
      yield* assertHeard;
    }),
  );

  it.effect("is suspended and resumed by SolusVM, once", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        turn("POST /servers/42/suspend", task),
        reading(machine({ status: "stopped", suspended: true })),
        reading(machine({ status: "stopped", suspended: true })),
        turn("POST /servers/42/resume", task),
        reading(),
      ]);
      yield* hypervisor.suspend(account, "overdue");
      yield* hypervisor.suspend(account, "overdue");
      yield* hypervisor.unsuspend(account);
      yield* hypervisor.unsuspend(account);
      yield* assertHeard;
    }),
  );

  it.effect("is left alone if its description is not that of the service", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([reading(machine({ description: "wsctl-another" }))]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.terminate(account)), {
        reason: "Refused",
        detail: `The machine 42 does not have ${mark} in its description. It may belong to someone else.`,
      });
      yield* assertHeard;
    }),
  );

  it.effect("must be known and exist to be changed", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([gone]);
      assert.deepStrictEqual(yield* failureOf(hypervisor.suspend(fresh, "overdue")), {
        reason: "Refused",
        detail: "It is not known which machine the service has.",
      });
      assert.deepStrictEqual(yield* failureOf(hypervisor.suspend(account, "overdue")), {
        reason: "Refused",
        detail: "The machine does not exist any more.",
      });
      yield* assertHeard;
    }),
  );

  it.effect("is deleted, and then it is gone", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([reading(), turn("DELETE /servers/42", task), gone]);
      yield* hypervisor.terminate(account);
      yield* hypervisor.terminate(account);
      yield* assertHeard;
    }),
  );

  it.effect("is deleted if the answer to its deletion got lost", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        turn("DELETE /servers/42", { status: 422, data: null }),
        gone,
      ]);
      yield* hypervisor.terminate(account);
      yield* assertHeard;
    }),
  );

  it.effect("gets the plan that the options give it, and keeps the one that it has", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        reading(),
        turn("POST /servers/42/resize", task, { plan_id: 12, preserve_disk: false }),
      ]);
      yield* hypervisor.change(account);
      yield* hypervisor.change({ ...account, options: { planId: "12" } });
      yield* assertHeard;
    }),
  );

  it.effect("gets a new password of root that SolusVM chooses, and no link to sign in", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        turn("POST /servers/42/reset_password", one({ password: "q7Vb2kLm9Rt4" }), {
          send_password_to_current_user: false,
        }),
        reading(machine({ description: "someone else's" })),
      ]);
      const renew = hypervisor.newPassword ?? (() => Effect.die("SolusVM chooses passwords."));
      assert.strictEqual(Redacted.value(yield* renew(account)), "q7Vb2kLm9Rt4");
      assert.strictEqual((yield* failureOf(renew(account))).reason, "Refused");
      assert.isUndefined(hypervisor.setPassword);
      assert.isUndefined(hypervisor.login);
      yield* assertHeard;
    }),
  );

  it.effect("tells how full its disk is and how much traffic it had, in megabytes", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([reading(), reading(machine({ isMeasured: false }))]);
      const usage = hypervisor.usage ?? (() => Effect.die("SolusVM tells what is used."));
      assert.deepStrictEqual(yield* usage(account), {
        disk: { used: 3072, limit: 20_480 },
        traffic: { used: 1536, limit: null },
      });
      assert.deepStrictEqual(yield* failureOf(usage(account)), {
        reason: "Unreachable",
        detail: "SolusVM does not tell yet what the machine uses.",
      });
      yield* assertHeard;
    }),
  );
});

const listed = (...snapshots: ReadonlyArray<Schema.Json>) => turn("GET /servers/42/snapshots", one(snapshots));

/** Does what the driver offers for machines, which it must offer. */
const acting = (hypervisor: Panel.Panel, action: Panel.MachineAction) =>
  Effect.flatMap(Effect.orDie(Effect.fromNullishOr(hypervisor.act?.[action])), (run) => run(account));

layer(database())("What can be done to a machine of SolusVM 2", (it) => {
  const stopped = machine({ status: "stopped" });

  it.effect("starts it, if it is off", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(stopped),
        turn("POST /servers/42/start", task),
        reading(),
      ]);
      yield* acting(hypervisor, "start");
      yield* acting(hypervisor, "start");
      yield* assertHeard;
    }),
  );

  it.effect("shuts it down by asking its system, and only if it runs", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        turn("POST /servers/42/stop", task, { force: false }),
        reading(stopped),
      ]);
      yield* acting(hypervisor, "shutdown");
      yield* acting(hypervisor, "shutdown");
      yield* assertHeard;
    }),
  );

  it.effect("restarts it, or starts it if it is off", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        turn("POST /servers/42/restart", task, { force: false }),
        reading(stopped),
        turn("POST /servers/42/start", task),
      ]);
      yield* acting(hypervisor, "reboot");
      yield* acting(hypervisor, "reboot");
      yield* assertHeard;
    }),
  );

  it.effect("installs its system anew from the image of the product", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        turn("POST /servers/42/reinstall", one(machine({ status: "processing" })), { os: 152 }),
      ]);
      yield* acting(hypervisor, "reinstall");
      yield* assertHeard;
    }),
  );
});

layer(database())("What customers find at a machine of SolusVM 2", (it) => {
  const first = { id: 31, name: "wsctl-1735689600", size: 12, status: "available", created_at: "2025-01-01" };
  const ofStaff = { ...first, id: 32, name: "before the move" };

  it.effect("is whether it runs, what it has, and where its addresses lead back to", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([reading()]);
      const state = yield* Effect.flatMap(Effect.fromNullishOr(hypervisor.machine), (tell) => tell(account));
      assert.deepStrictEqual(state, {
        isRunning: true,
        cores: 2,
        load: null,
        memoryMegabytes: null,
        memoryLimit: 2048,
        diskMegabytes: 3072,
        diskLimit: 20_480,
        addresses: [
          { address: "192.0.2.7", reverse: Domain.HostName.make("shop.example.com") },
          { address: "2001:db8::7", reverse: null },
        ],
        connections: null,
      });
      yield* assertHeard;
    }),
  );

  it.effect("are names for its addresses, which can be given, changed and taken away", () =>
    Effect.gen(function* () {
      const unnamed = machine({ isNamed: false });
      const given = { ip: "192.0.2.7", domain: "www.example.com" };
      const { assertHeard, hypervisor } = yield* converse([
        reading(unnamed),
        turn("POST /reverse_dns", { status: 201, data: { data: { id: 5, ...given } } }, { ...given, ip_id: 8 }),
        reading(),
        turn("PATCH /reverse_dns/5", one({ id: 5, ...given }), given),
        reading(),
        turn("DELETE /reverse_dns/5", { data: null }),
        reading(unnamed),
        reading(),
        reading(),
      ]);
      const name = yield* Effect.fromNullishOr(hypervisor.nameAddress);
      const www = Domain.HostName.make("www.example.com");
      yield* name(account, "192.0.2.7", www);
      yield* name(account, "192.0.2.7", www);
      yield* name(account, "192.0.2.7", null);
      yield* name(account, "192.0.2.7", null);
      assert.deepStrictEqual(yield* failureOf(name(account, "198.51.100.9", www)), {
        reason: "Refused",
        detail: "198.51.100.9 is none of the addresses of the machine.",
      });
      assert.deepStrictEqual(yield* failureOf(name(account, "2001:db8::7", www)), {
        reason: "Refused",
        detail: "Names for 2001:db8::7 are not switched on in SolusVM.",
      });
      yield* assertHeard;
    }),
  );

  it.effect("are the snapshots that were made for them, and none of the operator", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(1_735_689_600_000);
      const { assertHeard, hypervisor } = yield* converse(
        [
          reading(),
          turn("POST /servers/42/snapshots", one([first]), { name: "wsctl-1735689600" }),
          reading(),
          listed(first, ofStaff),
          reading(),
          listed(first, ofStaff),
          turn("POST /snapshots/31/revert", one([])),
          reading(machine({ isBusy: true })),
          reading(),
          reading(),
          listed(first, ofStaff),
          turn("DELETE /snapshots/31", one([])),
        ],
        { ...settings, snapshots: 2 },
      );
      const { all, restoring, snapshots } = yield* Effect.fromNullishOr(hypervisor.backups);
      const { make, most, remove } = yield* Effect.fromNullishOr(snapshots);
      const { restore, restored } = yield* Effect.fromNullishOr(restoring);
      const since = yield* DateTime.now;
      assert.strictEqual(yield* (yield* Effect.fromNullishOr(most))(account), 2);
      yield* make(account);
      assert.deepStrictEqual(yield* all(account), {
        backups: [{ id: "31", madeAt: since, parts: ["files"], megabytes: null }],
        most: null,
      });
      yield* restore(account, "31", ["files"]);
      assert.strictEqual(yield* restored(account, "31", since), "running");
      assert.strictEqual(yield* restored(account, "31", since), "done");
      yield* remove(account, "31");
      yield* assertHeard;
    }),
  );

  it.effect("are not those of the operator or of another machine, whatever they name", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([reading(), listed(ofStaff), reading(), listed(ofStaff)]);
      const { restoring, snapshots } = yield* Effect.fromNullishOr(hypervisor.backups);
      const { remove } = yield* Effect.fromNullishOr(snapshots);
      const { restore } = yield* Effect.fromNullishOr(restoring);
      yield* remove(account, "32");
      assert.deepStrictEqual(yield* failureOf(restore(account, "32", ["files"])), {
        reason: "Refused",
        detail: "The snapshot does not exist any more.",
      });
      yield* assertHeard;
    }),
  );

  it.effect("is a system for repairs, until it starts from its disk", () =>
    Effect.gen(function* () {
      const { assertHeard, hypervisor } = yield* converse([
        reading(),
        turn("PATCH /servers/42", one(machine()), { boot_mode: "rescue" }),
        turn("POST /servers/42/restart", task, { force: true }),
        reading(machine({ status: "stopped" })),
        turn("PATCH /servers/42", one(machine()), { boot_mode: "disk" }),
        turn("POST /servers/42/start", task),
      ]);
      const { disk, rescue } = yield* Effect.fromNullishOr(hypervisor.deeds);
      yield* (yield* Effect.fromNullishOr(rescue)).run(account, null);
      yield* (yield* Effect.fromNullishOr(disk)).run(account, null);
      yield* assertHeard;
    }),
  );
});

/** One of two pages of the list of machines. */
const page = (...data: ReadonlyArray<Schema.Json>) => turn("GET /servers", { data: { data, meta: { last_page: 2 } } });

layer(database())("The machines of SolusVM 2", (it) => {
  it.effect("are listed on all pages with their plans and the services in their descriptions", () =>
    Effect.gen(function* () {
      const { assertHeard, driver, received } = yield* converse([
        page(machine({ description: `Rack 4 ${mark}` })),
        page(machine({ description: "For the guild", id: 43, suspended: true })),
      ]);
      const first = {
        id: "42",
        username: "",
        domain: Domain.HostName.make("example.com"),
        called: "example.com",
        name: "",
        company: "",
        email: null,
        plan: "Small",
        ip: "192.0.2.7",
        suspended: false,
        since: Domain.CalendarDate.make("2026-12-01"),
        reseller: null,
        data: { id: "42" },
        mark: shop.id,
      };
      assert.deepStrictEqual(yield* driver.accounts?.(server) ?? Effect.succeed([]), [
        first,
        { ...first, id: "43", suspended: true, data: { id: "43" }, mark: null },
      ]);
      yield* assertHeard;
      assert.deepStrictEqual(
        Array.map(yield* received, ({ url }) => url.search),
        ["?page=1", "?page=2"],
      );
    }),
  );

  it.effect("have a service in their description after whatever else is written there", () =>
    Effect.gen(function* () {
      const named = (description: string) => turn("PATCH /servers/42", one(machine()), { description });
      const { assertHeard, hypervisor } = yield* converse([
        reading(machine({ description: "For the guild" })),
        named(`For the guild ${mark}`),
        reading(machine({ description: "wsctl-0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708" })),
        named(mark),
        gone,
        reading(machine({ description: `For the guild ${mark}` })),
      ]);
      const adopt = hypervisor.adopt?.(account) ?? Effect.void;
      yield* adopt;
      yield* adopt;
      yield* adopt;
      yield* hypervisor.unsuspend(account);
      yield* assertHeard;
    }),
  );
});
