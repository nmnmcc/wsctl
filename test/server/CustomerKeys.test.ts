/** The keys with which programs act in the accounts of customers. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Context, DateTime, Effect, Function, Iterable, Layer, Redacted, Schema, String } from "effect";
import { HttpServer } from "effect/http";
import { HttpApi } from "effect/http-api";
import { IpNetwork } from "effect/net";
import { TestClock } from "effect/testing";

import { CustomerAccess, CustomerInPerson, WhileLooking } from "#domain/api/Access";
import { CustomerSide } from "#domain/api/CustomerSide";
import { Forbidden, Unauthorized } from "#domain/Errors";
import type { EventArea } from "#domain/Hooks";
import type { CustomerId, UserId } from "#domain/Ids";
import type { CustomerKeyInput } from "#domain/Keys";
import { Placement } from "#domain/Orders";
import { CurrencyCode } from "#domain/Text";
import { Actor } from "#server/Actor";
import * as Captcha from "#server/Captcha";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { Backend } from "#server/http/Backend";
import * as Keys from "#server/Keys";
import * as Logs from "#server/Logs";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Sessions from "#server/Sessions";

import { cookieOf, jsonOf, send, type Sent } from "../support/calls.ts";
import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const services = Backend.layer.pipe(Layer.provide(HttpServer.layerServices), Layer.provideMerge(World.layer));

const shop: CustomerKeyInput = {
  description: "Shop",
  permissions: ["billing"],
  networks: [],
  days: null,
  mayChange: false,
};

/** Has somebody make a key for an account in which they are. */
const makeFor = Effect.fnUntraced(function* (
  customerId: CustomerId,
  values: Partial<CustomerKeyInput> = {},
  maker?: UserId,
) {
  const userId = maker ?? (yield* World.ownerOf(customerId)).id;
  return yield* World.onAccount(customerId, Keys.addForCustomer(userId, { ...shop, ...values })).pipe(
    Effect.provideService(Actor, { _tag: "User", id: userId, contactId: null, program: null, ip: "" }),
  );
});

/** An account whose customer may have keys. */
const account = Effect.gen(function* () {
  yield* World.setRules({ customerKeys: true });
  return yield* World.addCustomer();
});

const show = (key: Redacted.Redacted, path: string, sent: Sent = {}) =>
  send(path, {
    ...sent,
    isProgram: true,
    headers: { ...sent.headers, authorization: `Bearer ${Redacted.value(key)}` },
  });

const statusOf = (...asked: Parameters<typeof show>) => Effect.map(show(...asked), ({ status }) => status);

const bodyOf = <A, I>(answer: Response, schema: Schema.Codec<A, I>) =>
  Effect.flatMap(
    Effect.promise(() => answer.json()),
    Schema.decodeUnknownEffect(schema),
  );

/** What the log has of a part of wsctl. */
const loggedIn = (area: EventArea) =>
  Effect.map(inquiry(Logs.activities({ area })), ({ entries }) =>
    Array.flatMap(entries, ({ activity }) => ("name" in activity ? [`${activity._tag} ${activity.name}`] : [])),
  );

/** What a program is told whose key does not work. */
const refusal = Effect.fnUntraced(function* (key: Redacted.Redacted, path = "/api/invoices", sent: Sent = {}) {
  const answer = yield* show(key, path, sent);
  assert.strictEqual(answer.status, 401);
  return (yield* bodyOf(answer, Unauthorized)).why;
});

/** What stands in the way of a program that is known, with the permission that it lacks. */
const obstacle = Effect.fnUntraced(function* (key: Redacted.Redacted, path: string, method = "GET") {
  const answer = yield* show(key, path, { method });
  assert.strictEqual(answer.status, 403, path);
  const { needs, why } = yield* bodyOf(answer, Forbidden);
  return [why, ...needs];
});

const listed = (id: CustomerId) => inquiry(ofAccount(id)(Keys.listOfAccount()));

const orderOf = Effect.fnUntraced(function* () {
  const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
  return yield* Schema.encodeEffect(Schema.toCodecJson(Placement))({
    cart: {
      products: [World.cartProduct(plan)],
      domains: [],
      renewals: [],
      renewedServices: [],
      renewedNames: [],
      promotion: null,
    },
    registrant: null,
    gateway: null,
    notes: "",
    referrer: null,
  });
});

const Entry = Schema.Struct({ by: Schema.Struct({ name: Schema.String }), program: Schema.NullOr(Schema.String) });
const Front = Schema.Struct({ currency: Schema.Struct({ code: CurrencyCode }) });

type Headers = Readonly<Record<string, string>>;

/** What the browser of somebody sends who is signed in. */
const headersOf = (id: UserId) =>
  Effect.map(operation(Sessions.begin({ _tag: "User", id }, ["password"])), (token): Headers => ({
    cookie: cookieOf("customer", token),
  }));

/** Has a request name the account that it is about. */
const naming = (id: CustomerId) => Effect.provideService(Sessions.Named, id);

const keysFor = Effect.fnUntraced(function* (headers: Headers) {
  const answer = yield* send("/api/account/keys", { headers });
  const keys = yield* bodyOf(answer, Schema.Array(Schema.Struct({ id: Schema.String })));
  return Array.map(keys, ({ id }) => id);
});

const replace = (headers: Headers, id: string) =>
  send(`/api/account/keys/${id}/replacement`, { method: "POST", headers, body: { days: 7 } });
const remove = (headers: Headers, id: string) =>
  Effect.map(send(`/api/account/keys/${id}`, { method: "DELETE", headers }), ({ status }) => status);

const someId = "01948a3e-0000-7000-8000-000000000000";

layer(services, { buildPerTest: true })("The key of a customer", (test) => {
  test.effect("lets a program see what it was made for, and no more", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const { key } = yield* makeFor(id);
      World.isWith(yield* jsonOf(yield* show(key, "/api/account/session")), { id, permissions: ["billing"] });
      assert.strictEqual(yield* statusOf(key, "/api/invoices"), 200);
      assert.deepStrictEqual(yield* obstacle(key, "/api/services"), ["permission", "services"]);
      assert.deepStrictEqual(yield* obstacle(key, "/api/account/contacts"), ["permission", "contacts"]);
      // The other half of wsctl knows nothing of it, and the keys of staff open no account.
      assert.strictEqual(yield* refusal(key, "/api/staff/self"), "other_side");
      const ada = yield* Desk.addAdmin("Ada");
      const staff = yield* operation(
        Keys.addForStaff(ada, { description: "Script", permissions: ["all"], networks: [], days: null }),
      );
      assert.strictEqual(yield* refusal(staff.key), "other_side");
    }),
  );

  test.effect("changes nothing if it may only read, and never does what is left to people", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const permissions = [
        "services.change",
        "services.access",
        "domains.change",
        "domains.transfer",
        "billing",
        "quotes",
        "orders",
        "support",
        "projects",
        "affiliate",
        "mails",
        "profile",
      ] as const;
      const reader = yield* makeFor(id, { permissions });
      const writer = yield* makeFor(id, { permissions, mayChange: true });
      const calls = Array.empty<{
        readonly method: string;
        readonly path: string;
        readonly isForPeople: boolean;
        readonly isLooking: boolean;
      }>();
      HttpApi.reflect(CustomerSide, {
        onGroup: Function.constVoid,
        onEndpoint: ({ endpoint: { method, middlewares, path }, mergedAnnotations }) => {
          const has = (wanted: string) => Iterable.some(middlewares, ({ key }) => key === wanted);
          const isLooking = method === "GET" || Context.get(mergedAnnotations, WhileLooking);
          if (has(CustomerAccess.key)) calls.push({ method, path, isForPeople: has(CustomerInPerson.key), isLooking });
        },
      });
      const getsThrough = (key: Redacted.Redacted, some: typeof calls) =>
        Effect.filter(some, ({ method, path }) =>
          Effect.map(
            statusOf(key, String.replaceAll(/:[a-zA-Z]+/g, someId)(path), { method }),
            (status) => status !== 403,
          ),
        ).pipe(Effect.map(Array.map(({ method, path }) => `${method} ${path}`)));

      const changing = Array.filter(calls, ({ isLooking }) => !isLooking);
      assert.isNotEmpty(changing);
      assert.deepStrictEqual(yield* getsThrough(reader.key, changing), []);
      const forPeople = Array.filter(calls, ({ isForPeople }) => isForPeople);
      assert.isNotEmpty(forPeople);
      assert.deepStrictEqual(yield* getsThrough(writer.key, forPeople), []);
      assert.deepStrictEqual(yield* obstacle(reader.key, "/api/orders", "POST"), ["read_only"]);
      assert.deepStrictEqual(yield* obstacle(writer.key, "/api/account/keys", "POST"), ["in_person"]);
      assert.deepStrictEqual(yield* obstacle(writer.key, "/api/account/closing", "POST"), ["in_person"]);
    }),
  );

  test.effect("orders once however often it is sent, and the log says with which program", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      // People have to show that they are some. A program could not.
      yield* operation(Captcha.save({ places: ["checkout"], who: "everybody" }));
      const { key } = yield* makeFor(id, { permissions: ["orders"], mayChange: true });
      const body = yield* orderOf();
      const sent = { method: "POST", body, headers: { "idempotency-key": "shop-1" } };
      const answers = yield* Effect.forEach([1, 2], () => show(key, "/api/orders", sent));
      assert.deepStrictEqual(
        Array.map(answers, ({ headers, status }) => [status, headers.get("idempotent-replayed")]),
        [
          [200, null],
          [200, "true"],
        ],
      );
      const { read } = yield* Database;
      assert.strictEqual(yield* read.$count(tables.orders, eq(tables.orders.customerId, id)), 1);
      const deeds = yield* read.query.activities.findMany({ where: { customerId: id } });
      const order = yield* Effect.fromOption(Array.findFirst(deeds, ({ activity }) => activity._tag === "OrderPlaced"));
      World.isWith(order, { program: "Shop" });
      const { id: orderId } = yield* known(read.query.orders.findFirst({ where: { customerId: id } }));
      const history = yield* show(key, `/api/account/history?about=${orderId}`);
      const { entries } = yield* bodyOf(history, Schema.Struct({ entries: Schema.Array(Entry) }));
      assert.deepStrictEqual(entries, [{ by: { name: "Ada Lovelace" }, program: "Shop" }]);
    }),
  );

  test.effect("stands in the log with the customers, and that of an administrator with the administrators", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const made = yield* makeFor(id);
      yield* World.onAccount(id, Keys.replaceOfAccount((yield* World.ownerOf(id)).id, made.id, { days: 7 }));
      const ada = yield* Desk.addAdmin("Ada");
      yield* operation(Keys.addForStaff(ada, { description: "Books", permissions: [], networks: [], days: null }));
      assert.deepStrictEqual(yield* loggedIn("admins"), ["RecordSaved Books"]);
      assert.deepStrictEqual(yield* loggedIn("customers"), ["AccountKeyReplaced Shop", "RecordSaved Shop"]);
    }),
  );

  test.effect("works from its networks, for its account and until its end", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const other = yield* World.addCustomer("Grace Hopper");
      const { key } = yield* makeFor(id, { days: 30 });
      const placed = yield* makeFor(id, { networks: [IpNetwork.fromStringUnsafe("203.0.113.0/28")] });
      assert.deepStrictEqual(yield* obstacle(placed.key, "/api/invoices"), ["network"]);
      assert.strictEqual(yield* statusOf(key, "/api/invoices").pipe(naming(id)), 200);
      assert.strictEqual(yield* refusal(key).pipe(naming(other.id)), "unknown");
      yield* TestClock.adjust("30 days");
      assert.strictEqual(yield* refusal(key), "expired");
    }),
  );

  test.effect("may no more than whoever has made it, and rests while they do not get in", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const member = yield* Desk.addMember(id, { rights: World.rightsTo("billing", "services") });
      const { key } = yield* makeFor(id, { permissions: ["billing", "services"] }, member.userId);
      assert.strictEqual(yield* statusOf(key, "/api/services"), 200);

      const change = (values: Partial<typeof tables.contacts.$inferInsert>) =>
        operation(
          Writer.use((writer) => writer.update(tables.contacts).set(values).where(eq(tables.contacts.id, member.id))),
        );
      yield* change({ rights: World.rightsTo("billing") });
      assert.deepStrictEqual(yield* obstacle(key, "/api/services"), ["permission", "services"]);
      assert.strictEqual(yield* statusOf(key, "/api/invoices"), 200);

      yield* change({ userId: null, joinedAt: null });
      assert.strictEqual(yield* refusal(key), "unknown");
      const [resting] = yield* listed(id);
      World.isWith(resting, { isResting: true, maker: { id: member.userId, name: "Charles Babbage" } });

      yield* change({ userId: member.userId, joinedAt: yield* DateTime.now });
      assert.strictEqual(yield* statusOf(key, "/api/invoices"), 200);
      World.isWith((yield* listed(id))[0], { isResting: false });
    }),
  );

  test.effect("does nothing while customers may have none, and none is made then", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const { key } = yield* makeFor(id);
      yield* World.setRules({ customerKeys: false });
      assert.strictEqual(yield* refusal(key), "customer_keys_off");
      assert.strictEqual(yield* Desk.answerOf(makeFor(id)), "customer_keys_off");
      yield* World.setRules({ customerKeys: true });
      assert.strictEqual(yield* statusOf(key, "/api/invoices"), 200);
    }),
  );

  test.effect("is told the prices of its account where everybody can ask, and is nobody there if it is wrong", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const yen = CurrencyCode.make("JPY");
      yield* operation(
        Writer.use((writer) =>
          writer.update(tables.customers).set({ currency: yen }).where(eq(tables.customers.id, id)),
        ),
      );
      const { key } = yield* makeFor(id);
      yield* World.addProduct({ prices: { monthly: 1000 } });
      const currencies = yield* Effect.forEach([key, Redacted.make("wsctl_none")], (shown) =>
        Effect.flatMap(show(shown, "/api/store/?language=en"), (answer) => bodyOf(answer, Front)),
      );
      assert.deepStrictEqual(
        Array.map(currencies, ({ currency }) => currency.code),
        [yen, World.usd],
      );
    }),
  );

  test.effect("is replaced by whoever has made it, and removed by those who decide who gets in as well", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const owner = yield* World.ownerOf(id);
      const member = yield* Desk.addMember(id, { rights: World.rightsTo("billing") });
      const theirs = yield* makeFor(id, { days: 90 }, member.userId);
      const own = yield* makeFor(id);
      const ofMember = yield* headersOf(member.userId);
      const ofOwner = yield* headersOf(owner.id);
      assert.deepStrictEqual(yield* keysFor(ofMember), [theirs.id]);
      assert.sameMembers(yield* keysFor(ofOwner), [theirs.id, own.id]);

      assert.strictEqual((yield* replace(ofOwner, theirs.id)).status, 404);
      assert.strictEqual((yield* replace(ofMember, own.id)).status, 404);
      assert.strictEqual(yield* remove(ofMember, own.id), 404);
      assert.strictEqual((yield* replace(ofMember, theirs.id)).status, 200);
      const now = yield* DateTime.now;
      const [before, , after] = yield* listed(id);
      World.isWith(before, { id: theirs.id, isReplaced: true, expiresAt: DateTime.add(now, { days: 7 }) });
      World.isWith(after ?? before, { permissions: ["billing"] });
      assert.strictEqual(yield* remove(ofOwner, theirs.id), 204);
      assert.strictEqual(yield* refusal(theirs.key), "unknown");
    }),
  );

  test.effect("is no secret to staff, who can shut a program out", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const other = yield* World.addCustomer("Grace Hopper");
      const made = yield* makeFor(id);
      const ada = yield* Desk.addAdmin("Ada");
      const token = yield* operation(Sessions.begin({ _tag: "Admin", id: ada }, ["password"]));
      const headers = { cookie: cookieOf("staff", token) };
      const answer = yield* send(`/api/staff/customers/${id}/keys`, { headers });
      const text = yield* Effect.promise(() => answer.text());
      assert.include(text, made.id);
      assert.notInclude(text, Redacted.value(made.key));
      const removal = (customerId: CustomerId) =>
        Effect.map(
          send(`/api/staff/customers/${customerId}/keys/${made.id}`, { method: "DELETE", headers }),
          ({ status }) => status,
        );
      assert.strictEqual(yield* removal(other.id), 404);
      assert.strictEqual(yield* removal(id), 204);
      assert.strictEqual(yield* refusal(made.key), "unknown");
    }),
  );

  test.effect("is told of to whoever it is made for, as somebody else may have got in", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const ada = yield* Desk.addAdmin("Ada");
      const told = Effect.andThen(World.work, World.mailsOf("SignInChanged"));
      const { id: first } = yield* makeFor(id);
      assert.strictEqual(yield* told, 1);
      const { id: userId } = yield* World.ownerOf(id);
      yield* World.onAccount(id, Keys.replaceOfAccount(userId, first, { days: 7 }));
      assert.strictEqual(yield* told, 2);
      yield* operation(
        Keys.addForStaff(ada, { description: "Script", permissions: ["all"], networks: [], days: null }),
      );
      assert.strictEqual(yield* told, 3);
    }),
  );

  test.effect("is told of to whoever has made it a week before it ends, once, unless it was replaced", () =>
    Effect.gen(function* () {
      const { id } = yield* account;
      const { id: userId } = yield* World.ownerOf(id);
      yield* makeFor(id, { days: 30 });
      const second = yield* makeFor(id, { days: 30, description: "Accounting" });
      const told = Keys.tellOfEnds.pipe(Effect.andThen(World.work), Effect.andThen(World.mailsOf("KeyEnding")));
      yield* TestClock.adjust("22 days");
      assert.strictEqual(yield* told, 0);
      yield* World.onAccount(id, Keys.replaceOfAccount(userId, second.id, { days: 7 }));
      yield* TestClock.adjust("1 day");
      assert.strictEqual(yield* told, 1);
      assert.strictEqual(yield* told, 1);
    }),
  );
});
