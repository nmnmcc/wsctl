import { assert, layer } from "@effect/vitest";
import { Domain } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, json, Panels, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Redacted, Schema, String } from "effect";

import { tcadmin } from "../src/TCAdmin.ts";

const { account, addressUnproven, enter, givePassword, play, server, unproven } = Panels;

const settings = { gameId: 3, slots: 12, datacenterId: 2, serverId: null, variables: '{"RconPassword": "abc"}' };

const userOf = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  userId: 9,
  username: "jo",
  firstName: "Jo",
  lastName: "Example",
  email: "Jo@example.org",
  userType: "User",
  ...values,
});

const machineOf = (values: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  serviceId: 5,
  name: "example.com",
  blueprintName: "Minecraft",
  ownerId: 9,
  ownerUsername: "jo",
  billingId: account.id,
  billingStatus: "Active",
  ipAddress: "203.0.113.7",
  slots: 12,
  gamePort: 25_565,
  ...values,
});

const page = (...data: ReadonlyArray<Schema.Json>) => json({ count: data.length, data });
const done = json({ taskId: 1, status: "Completed" });
const missing = json({ title: "Not Found", status: 404 }, 404);

type Answers = Readonly<Record<string, Reply>>;

const Body = Schema.fromJsonString(Schema.Json);

const pathOf = ({ pathname, search }: URL) => `${String.replace("/api", "")(pathname)}${decodeURIComponent(search)}`;

const ofService = `GET /GameService/Search?Filter=billingId=${account.id}`;
const withAddress = "GET /User/Search?Filter=email=jo@example.org/i";

const usual: Answers = {
  [ofService]: page(machineOf()),
  [withAddress]: page(userOf()),
  "GET /User/9": json(userOf()),
  "GET /GameService/5": json(machineOf()),
};

/** A TCAdmin that answers by what it is asked for, and the changes that were ordered from it. */
const open = Effect.fnUntraced(function* (answers: Answers = {}, chosen: Schema.Json = settings) {
  const all = { ...usual, ...answers };
  const { driver, received } = yield* play(
    tcadmin,
    ({ method, url }) => all[`${method} ${pathOf(url)}`] ?? (method === "GET" ? missing : json({})),
  );
  return {
    driver,
    received,
    panel: yield* driver.open(server, chosen),
    changes: Effect.flatMap(received, (requests) =>
      Effect.forEach(
        Array.filter(requests, ({ method }) => method !== "GET"),
        Effect.fnUntraced(function* ({ body, method, url }) {
          const what = `${method} ${pathOf(url)}`;
          return body === "" ? [what] : [what, yield* Effect.orDie(Schema.decodeEffect(Body)(body))];
        }),
      ),
    ),
  };
});

const waiting = `billingId=${account.id}&waitUntilComplete=true&waitSeconds=20`;

layer(database())("TCAdmin", (it) => {
  it.effect("finds the game server of a service that was made before, and asks with the key", () =>
    Effect.gen(function* () {
      const { changes, panel, received } = yield* open();
      const made = { username: "jo", data: { serviceId: "5", userId: "9" }, isUserKnown: true };
      assert.deepStrictEqual(yield* panel.create(account), made);
      assert.deepStrictEqual(yield* changes, []);
      const earlier = yield* Effect.orDie(Effect.fromNullishOr(panel.earlier));
      assert.deepStrictEqual(yield* earlier(account), Option.some(made));
      const [first] = yield* received;
      assert.strictEqual(first?.url.origin, "https://panel.example.net");
      assert.strictEqual(first?.headers["authorization"], "ApiKey TOKEN123");
    }),
  );

  it.effect("makes a game server in the data center, for the user with the address of the customer", () =>
    Effect.gen(function* () {
      const { panel, received } = yield* open({ [ofService]: page(), "POST /GameService/CreateGameService": done });
      // Nothing is listed for the service, so that wsctl cannot tell which one it is.
      assert.deepStrictEqual(yield* failureOf(panel.create({ ...account, options: { slots: "20" } })), {
        reason: "Refused",
        detail: "The game server does not exist any more.",
      });
      const order = Array.findFirst(yield* received, ({ method }) => method === "POST");
      const sent = yield* Effect.flatMap(Effect.orDie(Effect.fromOption(order)), ({ body }) =>
        Schema.decodeEffect(Body)(body),
      );
      assert.deepStrictEqual(sent, {
        gameId: 3,
        ownerId: 9,
        billingId: account.id,
        name: "example.com",
        slots: 20,
        datacenterId: 2,
        startAfterCreation: true,
        startup: "Automatic",
        priority: "Normal",
        variables: { RconPassword: "abc" },
      });
    }),
  );

  it.effect("makes a user with a role and the password, and none who would be left without", () =>
    Effect.gen(function* () {
      const nobody = { [ofService]: page(), [withAddress]: page(userOf({ userType: "Admin" })) };
      const made = { [`GET /User/Search?Filter=username=${account.username}`]: page(userOf({ username: "joshop" })) };
      const { changes, panel } = yield* open({ ...nobody, ...made });
      yield* Effect.ignore(panel.create(account));
      assert.deepStrictEqual(Array.take(yield* changes, 3), [
        [
          "POST /User",
          {
            username: "joshop",
            email: "jo@example.org",
            firstName: "Jo",
            lastName: "Jo",
            userType: "User",
            userStatus: "Active",
          },
        ],
        ["PUT /User/9/SetRoleType?roleType=User"],
        ["POST /User/9/ChangePassword", { newPassword: "s3cret&=x", confirmNewPassword: "s3cret&=x" }],
      ]);

      const weak = json({ title: "Bad Request", detail: "The password is too weak." }, 400);
      const failing = yield* open({ ...nobody, ...made, "POST /User/9/ChangePassword": weak });
      assert.deepStrictEqual(yield* failureOf(failing.panel.create(account)), {
        reason: "Refused",
        detail: "The password is too weak.",
      });
      assert.deepStrictEqual(Array.last(yield* failing.changes), Option.some(["DELETE /User/9"]));
    }),
  );

  it.effect("takes nobody for the customer whose address is not known to be theirs", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open({ [ofService]: page() });
      assert.deepStrictEqual(yield* failureOf(panel.create(unproven(account))), addressUnproven);
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("needs a place, and variables that are an object", () =>
    Effect.gen(function* () {
      const nowhere = yield* open({}, { ...settings, datacenterId: null });
      assert.deepStrictEqual(yield* failureOf(nowhere.panel.create(account)), {
        reason: "Refused",
        detail: "The product names neither a data center nor a server.",
      });
      const list = yield* open({}, { ...settings, variables: "[1]" });
      assert.deepStrictEqual(yield* failureOf(list.panel.create(account)), {
        reason: "Refused",
        detail: "The variables of the product are not a JSON object.",
      });
    }),
  );

  it.effect("suspends and deletes by the ID of the service, and only what is not done yet", () =>
    Effect.gen(function* () {
      const suspended = { [ofService]: page(machineOf({ billingStatus: "Suspended" })) };
      const suspend = `POST /Billing/Suspend?${waiting}`;
      const unsuspend = `POST /Billing/Unsuspend?${waiting}`;
      const terminate = `POST /Billing/Terminate?${waiting}`;
      const active = yield* open({ [suspend]: done, [terminate]: done });
      yield* active.panel.suspend(account, "Unpaid");
      yield* active.panel.unsuspend(account);
      yield* active.panel.terminate(account);
      assert.deepStrictEqual(yield* active.changes, [[suspend], [terminate]]);

      const stopped = yield* open({ ...suspended, [unsuspend]: done });
      yield* stopped.panel.suspend(account, "Unpaid");
      yield* stopped.panel.unsuspend(account);
      assert.deepStrictEqual(yield* stopped.changes, [[unsuspend]]);

      const gone = yield* open({ [ofService]: page() });
      yield* gone.panel.terminate(account);
      assert.deepStrictEqual(yield* gone.changes, []);

      const slow = yield* open({ [suspend]: json({ status: "Running" }) });
      assert.strictEqual((yield* failureOf(slow.panel.suspend(account, ""))).reason, "Unreachable");
      const failed = yield* open({ [suspend]: json({ status: "Failed" }) });
      assert.strictEqual((yield* failureOf(failed.panel.suspend(account, ""))).reason, "Refused");
    }),
  );

  it.effect("changes the slots, and leaves the rest as TCAdmin has it", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open();
      yield* panel.change({ ...account, options: { slots: "24" } });
      assert.deepStrictEqual(yield* changes, [["PUT /GameService/5/UpdateGameService", machineOf({ slots: 24 })]]);
    }),
  );

  it.effect("takes over a game server by giving it the ID of the service", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open({ "GET /GameService/5": json(machineOf({ billingId: null })) });
      const adopt = yield* Effect.orDie(Effect.fromNullishOr(panel.adopt));
      yield* adopt({ ...account, data: { serviceId: "5", userId: "9" } });
      yield* adopt({ ...account, data: { serviceId: "6", userId: "9" } });
      assert.deepStrictEqual(yield* changes, [["PUT /GameService/5/UpdateGameService", machineOf()]]);
    }),
  );

  it.effect("starts, stops and reinstalls, and says why it did not", () =>
    Effect.gen(function* () {
      const turned = json({ success: true, message: null });
      const { changes, panel } = yield* open({
        "POST /Service/5/Start": turned,
        "POST /Service/5/Stop": turned,
        "POST /Service/5/Restart": json({ success: false, message: "The service is updating." }),
      });
      const act = yield* Effect.orDie(Effect.fromNullishOr(panel.act));
      const deedOf = (name: "reboot" | "reinstall" | "shutdown" | "start") =>
        Effect.flatMap(Effect.orDie(Effect.fromNullishOr(act[name])), (deed) => deed(account));
      yield* deedOf("start");
      yield* deedOf("shutdown");
      assert.deepStrictEqual(yield* failureOf(deedOf("reboot")), {
        reason: "Refused",
        detail: "The service is updating.",
      });
      yield* deedOf("reinstall");
      assert.deepStrictEqual(yield* changes, [
        ["POST /Service/5/Start"],
        ["POST /Service/5/Stop"],
        ["POST /Service/5/Restart"],
        [
          "POST /GameService/ReinstallGameService",
          { serviceId: 5, startAfterReinstall: true, clearInstalledMods: true, clearCustomCommandLines: false },
        ],
      ]);
    }),
  );

  it.effect("signs its customer in, and gives them a password", () =>
    Effect.gen(function* () {
      const { changes, panel } = yield* open({ "POST /Sso/Token": json({ token: "a+b", expiresInSeconds: 60 }) });
      assert.strictEqual((yield* enter(panel, account)).href, "https://panel.example.net/Auth/Sso?token=a%2Bb");
      yield* givePassword(panel, { ...account, password: Redacted.make("a long secret phrase") });
      assert.deepStrictEqual(yield* changes, [
        ["POST /Sso/Token", { userId: 9, returnUrl: "/" }],
        [
          "POST /User/9/ChangePassword",
          { newPassword: "a long secret phrase", confirmNewPassword: "a long secret phrase" },
        ],
      ]);
    }),
  );

  it.effect("lists its game servers with their owners, page by page", () =>
    Effect.gen(function* () {
      const { driver } = yield* open({
        "GET /GameService/Search?Page=1&PageSize=100": json({ count: 101, data: [machineOf()] }),
        "GET /GameService/Search?Page=2&PageSize=100": json({
          count: 101,
          data: [machineOf({ serviceId: 6, name: "Guild", ownerId: 1, billingId: "12", billingStatus: "Suspended" })],
        }),
        "GET /User/Search?Page=1&PageSize=100": page(userOf()),
      });
      const accounts = yield* Effect.orDie(Effect.fromNullishOr(driver.accounts));
      assert.deepStrictEqual(
        Array.map(yield* accounts(server), ({ called, domain, email, mark, name, plan, suspended }) => [
          called,
          domain,
          name,
          email,
          plan,
          suspended,
          mark,
        ]),
        [
          ["example.com", "example.com", "Jo Example", "jo@example.org", "Minecraft (12)", false, account.id],
          ["Guild", null, "", null, "Minecraft (12)", true, null],
        ],
      );
    }),
  );

  it.effect("writes the signs of a filter as they are", () =>
    Effect.gen(function* () {
      const email = Domain.Email.make("jo|x@example.org");
      const { panel, received } = yield* open({ [ofService]: page() });
      yield* Effect.ignore(panel.create({ ...account, owner: { ...account.owner, email } }));
      assert.isTrue(
        Array.some(yield* received, ({ url }) => url.searchParams.get("Filter") === "email=jo\\|x@example.org/i"),
      );
    }),
  );
});
