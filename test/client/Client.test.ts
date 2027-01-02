/** The client of the API for other programs, with wsctl at the other end. */
import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Cause, DateTime, Effect, Layer, Record, Redacted, Result, Schema, Stream } from "effect";
import { FetchHttpClient, HttpEffect } from "effect/http";

import * as Client from "#client/Client";
import type { CustomerFilter } from "#domain/Accounts";
import { NewCustomer } from "#domain/Accounts";
import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { AccountRequest } from "#domain/Credentials";
import { TooMany } from "#domain/Errors";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { GatewayName } from "#domain/Modules";
import { size } from "#domain/Page";
import { Share } from "#domain/Rate";
import { TicketForCustomerInput } from "#domain/Support";
import { GroupTerms } from "#domain/Terms";
import { CurrencyCode, Email } from "#domain/Text";
import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { Backend } from "#server/http/Backend";
import * as Keys from "#server/Keys";
import { known, operation } from "#server/Operation";

import { inVain, origin, patiently } from "../support/calls.ts";
import { addAdmin, addDepartment, question } from "../support/desk.ts";
import * as World from "../support/world.ts";

const services = Backend.layer.pipe(Layer.provide(NodeHttpServer.layerHttpServices), Layer.provideMerge(World.layer));

const about = {
  name: "Kim Lee",
  company: "",
  email: "kim@example.com",
  address: null,
  phone: null,
  taxId: "",
  language: "en",
  timeZone: null,
  currency: "USD",
  marketing: "none",
};
const newCustomer = Schema.decodeEffect(Schema.toCodecJson(NewCustomer))(about);
const request = Schema.decodeEffect(AccountRequest)({ email: about.email, language: "en" });

const customers = Database.use(({ read }) => read.$count(tables.customers));

type Fetch = typeof globalThis.fetch;

/** The network to wsctl. What it does with the requests is up to the test. */
const network = Effect.gen(function* () {
  const { answer } = yield* Backend;
  const handle = HttpEffect.toWebHandler(answer);
  const context = yield* Effect.context();
  const fetch: Fetch = (input, init) => handle(new Request(input, init), context);
  return fetch;
});

/** Brings each request to wsctl, and loses the first `lost` answers. */
const losing = (reach: Fetch, lost: number) => {
  const sent = Array.empty<string | null>();
  const fetch: Fetch = (input, init) => {
    sent.push(new Headers(init?.headers).get("idempotency-key"));
    return reach(input, init).then((answer) =>
      sent.length > lost ? answer : Promise.reject(new TypeError("The connection is gone")),
    );
  };
  return { fetch, sent };
};

const withFetch = (fetch: Fetch) => Effect.provideService(FetchHttpClient.Fetch, fetch);

const addKey = Effect.gen(function* () {
  const { key } = yield* operation(
    Keys.addForStaff(yield* addAdmin("Ada"), { description: "Shop", permissions: ["all"], networks: [], days: null }),
  );
  return key;
});

layer(services, { buildPerTest: true })("The client", (test) => {
  test.effect("calls as whoever has the key, and as a stranger without one", () =>
    Effect.gen(function* () {
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey });
      const stranger = yield* Client.make({ url: new URL(origin) });
      const { mine, refused } = yield* Effect.all({
        mine: wsctl.staffSelf.get(),
        refused: Effect.flip(stranger.staffSelf.get()),
      }).pipe(withFetch(yield* network));
      assert.strictEqual(mine.name, "Ada");
      assert.strictEqual(refused._tag, "Unauthorized");
    }),
  );

  test.effect("shows each side the key that is for it", () =>
    Effect.gen(function* () {
      yield* World.setRules({ customerKeys: true });
      const { id } = yield* World.addCustomer();
      const owner = yield* World.ownerOf(id);
      const { key: accountKey } = yield* World.onAccount(
        id,
        Keys.addForCustomer(owner.id, {
          description: "Shop",
          permissions: ["support"],
          networks: [],
          days: null,
          mayChange: true,
        }),
      );
      const departmentId = yield* addDepartment("Support");
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey, accountKey });
      const input = { ...question, departmentId };
      const { fetch, sent } = losing(yield* network, 2);
      yield* patiently(wsctl.tickets.open({ payload: { input } }).pipe(withFetch(fetch)));
      assert.lengthOf(new Set(sent), 1);
      const { mine, staff } = yield* Effect.all({
        mine: wsctl.tickets.list({ query: {} }),
        staff: wsctl.staffSelf.get(),
      }).pipe(withFetch(yield* network));
      assert.lengthOf(mine.entries, 1);
      assert.strictEqual(staff.name, "Ada");
    }),
  );

  test.effect("sends again what got no answer, and it is done once", () =>
    Effect.gen(function* () {
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey });
      const { fetch, sent } = losing(yield* network, 2);
      yield* patiently(wsctl.customers.add({ payload: yield* newCustomer }).pipe(withFetch(fetch)));
      assert.strictEqual(yield* customers, 1);
      assert.lengthOf(sent, 3);
      assert.lengthOf(new Set(sent), 1);
    }),
  );

  test.effect("takes a key of the program, with which it can begin from the start", () =>
    Effect.gen(function* () {
      const key = yield* addKey;
      const payload = yield* newCustomer;
      const run = Effect.flatMap(Client.make({ url: origin, key }), (wsctl) => wsctl.customers.add({ payload })).pipe(
        Client.once("kim"),
        withFetch(yield* network),
      );
      assert.strictEqual(yield* run, yield* run);
      assert.strictEqual(yield* customers, 1);
    }),
  );

  test.effect("changes only what is still as it was read, also when the answer to that is lost", () =>
    Effect.gen(function* () {
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey });
      const reach = yield* network;
      const terms = {
        name: "Resellers",
        discount: Share.make(0),
        hourlyRate: null,
        ...Record.map(GroupTerms.fields, () => false),
      };
      const id = yield* wsctl.customers.addGroup({ payload: terms }).pipe(withFetch(reach));
      const read = wsctl.customers
        .getGroup({ params: { id }, responseMode: "decoded-and-response" })
        .pipe(withFetch(reach));
      const [, before] = yield* read;
      const rename = (name: string) =>
        wsctl.customers
          .editGroup({ params: { id }, payload: { ...terms, name, tellsCustomers: false } })
          .pipe(Client.unlessChangedSince(before));
      yield* patiently(rename("Partners").pipe(withFetch(losing(reach, 2).fetch)));
      const late = yield* Effect.flip(rename("Friends").pipe(withFetch(reach)));
      assert.strictEqual(late._tag, "Outdated");
      const [group] = yield* read;
      assert.strictEqual(group.name, "Partners");
    }),
  );

  test.effect("solves the puzzle, and does not send again what a stranger may have done", () =>
    Effect.gen(function* () {
      const stranger = yield* Client.make({ url: origin });
      const asking = stranger.entrance.requestAccountCode({ payload: yield* request });
      const reach = yield* network;
      const nothing = losing(reach, Infinity);
      assert.isTrue(Result.isFailure(yield* Effect.result(asking.pipe(withFetch(nothing.fetch)))));
      assert.lengthOf(nothing.sent, 1);
      yield* asking.pipe(withFetch(reach));
      assert.strictEqual(yield* Database.use(({ read }) => read.$count(tables.signIns)), 1);
    }),
  );

  test.effect("waits as long as a limit says, but not for longer than a minute", () =>
    Effect.gen(function* () {
      const wsctl = yield* Client.make({ url: origin, key: Redacted.make("a key") });
      const tooMany = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.toCodecJson(TooMany)))(
        new TooMany({ policy: "order", limit: 1, seconds: 60, until: yield* DateTime.now }),
      );
      const limited = (seconds: number) => {
        let asked = 0;
        const fetch: Fetch = () => {
          asked += 1;
          return Promise.resolve(
            new Response(tooMany, {
              status: 429,
              headers: { "content-type": "application/json", "retry-after": `${seconds}` },
            }),
          );
        };
        return Effect.map(inVain(Effect.flip(wsctl.staffHosted.lookAgain().pipe(withFetch(fetch)))), ({ _tag }) => ({
          _tag,
          asked,
        }));
      };
      assert.deepStrictEqual(yield* limited(30), { _tag: "TooMany", asked: 5 });
      assert.deepStrictEqual(yield* limited(900), { _tag: "TooMany", asked: 1 });
    }),
  );

  test.effect("says which call was wrong, and where the program has made it", () =>
    Effect.gen(function* () {
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey });
      const reach = yield* network;
      const saidBy = <A, E>(call: Effect.Effect<A, E>) =>
        Effect.map(Effect.sandbox(call).pipe(Effect.flip, withFetch(reach)), Cause.pretty);
      const payment = {
        gateway: GatewayName.make("banktransfer"),
        reference: "1",
        paidOn: CalendarDate.make("2025-01-15"),
        // Nothing is no payment, which the type cannot say.
        amount: Amount.make(0),
        fee: Amount.make(0),
        note: "",
        notify: false,
      };
      const params = { id: InvoiceId.make("0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708") };
      const unsent = yield* saidBy(wsctl.staffBilling.addPayment({ params, payload: payment }));
      assert.include(unsent, "Expected a value greater than 0");
      assert.match(unsent, /at wsctl\.staffBilling\.addPayment \(.*Client\.test\.ts/);
      const id = CustomerId.make("0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708");
      assert.match(yield* saidBy(wsctl.customers.get({ params: { id } })), /at wsctl\.customers\.get \(/);
    }),
  );

  test.effect("says that no wsctl is there, if the address is another one", () =>
    Effect.gen(function* () {
      const wsctl = yield* Client.make({ url: "https://www.example.com/shop", key: Redacted.make("a key") });
      const saidOf = (body: string, status: number, type: string) =>
        Effect.map(
          Effect.sandbox(wsctl.staffHosted.lookAgain()).pipe(
            Effect.flip,
            withFetch(() => Promise.resolve(new Response(body, { status, headers: { "content-type": type } }))),
          ),
          Cause.pretty,
        );
      const nobody = "No wsctl answers at https://www.example.com/shop.";
      assert.include(yield* saidOf("<h1>Not Found</h1>", 404, "text/html"), nobody);
      assert.include(yield* saidOf("Not Found", 404, "text/plain"), nobody);
      assert.include(yield* saidOf("<h1>Welcome</h1>", 200, "text/html; charset=utf-8"), nobody);
      // Who stands in front of wsctl says so when it is not there for a moment.
      assert.notInclude(yield* saidOf("<h1>Bad Gateway</h1>", 501, "text/html"), nobody);
      const reach = yield* network;
      const here = yield* Client.make({ url: origin, key: Redacted.make("a key") });
      const said = yield* Effect.sandbox(here.staffHosted.lookAgain()).pipe(Effect.flip, withFetch(reach));
      assert.notInclude(Cause.pretty(said), "No wsctl answers");
    }),
  );

  test.effect("takes a call without what has a usual value, wherever that stands in it", () =>
    Effect.gen(function* () {
      const reach = withFetch(yield* network);
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey });
      const id = yield* wsctl.customers
        .add({
          payload: {
            name: "Kim Lee",
            company: "",
            email: Email.make("kim@example.com"),
            address: null,
            phone: null,
            taxId: "",
            language: "en",
            timeZone: null,
            currency: CurrencyCode.make("USD"),
            marketing: "none",
          },
        })
        .pipe(reach);
      const productId = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { invoice } = yield* wsctl.selling
        .placeOrder({
          params: { id },
          payload: {
            cart: { products: [{ productId, cycle: "monthly" }] },
            isAccepted: true,
            isConfirmed: false,
            invoicing: { _tag: "Silent" },
          },
        })
        .pipe(reach);
      World.isWith(yield* World.invoiceNow(yield* known(Effect.succeed(invoice?.id))), { total: 1000 });
    }),
  );

  test.effect("reads a list to its end, whether it says where it goes on or only that it does", () =>
    Effect.gen(function* () {
      const reach = withFetch(yield* network);
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey });
      const names = Array.makeBy(size + 3, (index) => `Customer ${index}`);
      yield* Effect.forEach(names, (name) => World.addCustomer(name));
      const all = Stream.paginate({}, (from: Pick<CustomerFilter, "before">) =>
        Effect.map(
          wsctl.customers.list({ query: { order: { by: "name", isDescending: false }, ...from } }),
          Client.part,
        ),
      );
      const found = Array.map(yield* Stream.runCollect(all).pipe(reach), ({ name }) => name);
      assert.sameMembers(found, names);
    }),
  );

  test.effect("sends a ticket with a file and one without, and knows the types of both", () =>
    Effect.gen(function* () {
      const wsctl = yield* Client.make({ url: origin, key: yield* addKey });
      const { id } = yield* World.addCustomer();
      const params = { id };
      const departmentId = yield* addDepartment("Support");
      const input = yield* Schema.decodeEffect(TicketForCustomerInput)({
        departmentId,
        subject: "The website is slow",
        message: "Every page takes ten seconds.",
        priority: "medium",
        serviceId: null,
        answers: {},
      });
      const reach = withFetch(yield* network);
      yield* wsctl.staffTickets.openFor({ params, payload: { input } }).pipe(reach);
      const payload = yield* Client.form("staffTickets", "openFor", { input, files: [new File(["500"], "error.log")] });
      yield* wsctl.staffTickets.openFor({ params, payload }).pipe(reach);
      const names = yield* Database.use(({ read }) => read.query.attachments.findMany({ columns: { name: true } }));
      assert.deepStrictEqual(names, [{ name: "error.log" }]);
      assert.strictEqual(yield* Database.use(({ read }) => read.$count(tables.tickets)), 2);
    }),
  );
});
