/** The other system answers here as its public source does in version 0.8.9. No real one was ever asked. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Fiber, type Layer, Option, Record, Ref, Schema, String, Struct } from "effect";
import { Base64 } from "effect/encoding";
import { TestClock } from "effect/testing";

import { ImportPlan } from "#domain/Imports";
import { Database } from "#server/database/Database";
import * as Imports from "#server/Imports";
import type { Http } from "#server/modules/Http";

import { addAdmin, addDepartment } from "../support/desk.ts";
import { json, type Received, simulate } from "../support/http.ts";
import { readFrom } from "../support/readers.ts";
import * as World from "../support/world.ts";

type Entry = Readonly<Record<string, Schema.Json>>;

const settings = {
  address: "https://billing.example.com/panel",
  key: "a key",
};

const client = {
  id: 1,
  email: "grace@navy.example",
  billing_email: "books@navy.example",
  email_approved: true,
  status: "active",
  first_name: "Grace",
  last_name: "Hopper",
  phone_cc: "1",
  phone: "2125550100",
  company: "Hopper &amp; Daughters",
  company_vat: null,
  address_1: "1 Harbour Road",
  address_2: null,
  city: "New York",
  state: "NY",
  postcode: "10001",
  country: "US",
  currency: "USD",
  lang: "en_US",
  tax_exempt: false,
  notes: null,
  custom_1: "blue",
  custom_2: null,
  created_at: "2020-01-01 08:00:00",
  balance: 5,
  group: null,
};

const order = (id: number, values: Entry) => ({
  id: `${id}`,
  client_id: "1",
  product_id: "1",
  group_id: "a",
  group_master: "1",
  invoice_option: "issue-invoice",
  title: "Plan 1",
  service_id: `${id}`,
  service_type: "hosting",
  period: "1M",
  quantity: "1",
  price: "10.00",
  discount: null,
  status: "active",
  reason: null,
  notes: null,
  config: [],
  meta: [],
  expires_at: "2025-02-01 08:00:00",
  canceled_at: null,
  created_at: "2020-01-01 08:00:00",
  ...values,
});

const orders = [
  order(1, { quantity: "3", price: "11.90", discount: "5.70", invoice_option: "no-invoice" }),
  order(2, {
    group_id: "b",
    title: "Domain registration",
    service_type: "domain",
    period: "1Y",
    price: "12.00",
    expires_at: "2025-03-01 08:00:00",
  }),
  order(3, { group_id: "c", status: "canceled", expires_at: null, canceled_at: "2021-05-01 08:00:00" }),
  order(4, {
    group_id: "d",
    title: "Domain transfer",
    service_type: "domain",
    period: "1Y",
    price: "12.00",
    status: "pending_setup",
    config: { action: "transfer", transfer_sld: "dock", transfer_tld: ".com" },
    expires_at: null,
  }),
];

const addon = order(5, {
  group_master: 0,
  title: "More space",
  service_type: "custom",
  price: 2,
  meta: { cancel_at_period_end: "1" },
});

const domain = {
  domain: "Navy-Yard.com",
  ns1: "ns1.example.net",
  ns2: "ns2.example.net",
  ns3: null,
  ns4: "",
  period: 1,
  privacy: 1,
  registered_at: "2020-03-01 00:00:00",
  expires_at: "2025-03-01 00:00:00",
  registrar: "namesilo",
};

const line = (values: Entry) => ({ title: "Plan 1", quantity: 1, price: "10.00", taxed: 0, order_id: null, ...values });

const invoice = (id: number, values: Entry) => ({
  id,
  client_id: 1,
  serie_nr: `FOSS${id}`,
  taxname: null,
  taxrate: null,
  tax: 0,
  // What it adds up by itself is not always what stands there.
  total: 35.699999999999996,
  status: "unpaid",
  approved: true,
  notes: null,
  due_at: "2025-02-01 08:00:00",
  paid_at: null,
  created_at: "2025-01-14 08:00:00",
  lines: [line({})],
  ...values,
});

const invoices = [
  invoice(1, {
    status: "paid",
    taxname: "VAT",
    taxrate: "19",
    tax: 6.78,
    paid_at: "2024-12-20 10:00:00",
    created_at: "2024-12-18 08:00:00",
    lines: [line({ quantity: 3, price: "11.90", taxed: 1 })],
  }),
  invoice(2, { lines: [line({ quantity: 3, price: "11.90", order_id: 1 }), line({ price: 2, order_id: 5 })] }),
  invoice(3, { approved: false }),
  invoice(4, { status: "paid", paid_at: "2024-11-02 08:00:00", created_at: "2024-11-01 08:00:00" }),
  invoice(5, {
    status: "refunded",
    notes: "2024-11-05 08:00:00: Refund for #4 invoice.       \n",
    lines: [line({ price: "-10.00" })],
  }),
];

const transaction = (id: number, values: Entry) => ({
  id,
  invoice_id: 1,
  txn_id: `PAY-${id}`,
  gateway: "paypal",
  amount: 42.48,
  currency: "USD",
  type: "payment",
  status: "processed",
  note: null,
  created_at: "2024-12-20 10:00:00",
  ...values,
});

const transactions = [
  transaction(1, {}),
  transaction(2, { status: "received" }),
  transaction(3, { invoice_id: 4, amount: 10, created_at: "2024-11-02 08:00:00" }),
  transaction(4, { type: "subscription_create" }),
];

const message = (id: number, values: Entry) => ({
  id,
  admin_id: null,
  content: "It takes **ten** seconds.",
  attachment: null,
  created_at: "2025-01-10 09:00:00",
  ...values,
});

const ticket = (id: number, values: Entry) => ({
  id,
  client_id: null,
  subject: "It is slow",
  status: "on_hold",
  rel_type: null,
  rel_id: null,
  helpdesk: { id: 1, name: "Support" },
  author: { name: "Alan", role: "guest", email: "alan@pilot.example" },
  messages: [message(id * 10, {})],
  notes: [],
  ...values,
});

const tickets = [
  ticket(1, {
    client_id: 1,
    rel_type: "order",
    rel_id: 1,
    author: { id: 1, name: "Grace Hopper", role: "client" },
    messages: [message(1, { attachment: "slow.png" }), message(2, { admin_id: 7, content: "We look." })],
    notes: [{ id: 1, admin_id: 7, note: "The disk.", created_at: "2025-01-10 09:30:00" }],
  }),
  ticket(2, { status: "open" }),
];

const Asked = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

const answers = (action: string, asked: Entry): Option.Option<Schema.Json> => {
  const { id = 0, page = 1, per_page: size = 100 } = asked;
  const list = (all: ReadonlyArray<Schema.Json>, total = all.length) => {
    const [from, many] = [Number(page) - 1, Number(size)];
    return {
      pages: Math.ceil(total / many),
      page,
      per_page: size,
      total,
      list: all.slice(from * many, page === 0 ? 0 : (from + 1) * many),
    };
  };
  const known: Readonly<Record<string, () => Schema.Json>> = {
    "client/get_list": () => list([client]),
    "product/get_pairs": () => ({ 1: "Plan 1" }),
    "servicehosting/server_get_pairs": () => ({ 1: "One" }),
    "servicehosting/account_get_list": () =>
      list([{ id: "1", sld: "navy", tld: ".example", server_id: "1", username: "navy", ip: null }]),
    "staff/get_pairs": () => ({ 7: "Ada" }),
    // An order with two notes about it is counted twice.
    "order/get_list": () => list(orders, orders.length + 1),
    "extension/config_get": () => [],
    "order/addons": () => (Number(id) === 1 ? [addon] : []),
    "order/service": () => (Number(id) === 2 ? domain : null),
    "invoice/get_list": () => list(invoices),
    "invoice/transaction_get_list": () => list(transactions),
    "support/ticket_get_list": () => list(Array.map(tickets, Struct.omit(["messages"]))),
    "invoice/tax_get_list": () =>
      list([{ id: "1", level: null, name: "Sales tax", country: "US", state: "NY", taxrate: "4" }]),
    "support/kb_category_get_list": () => list([{ id: 1, title: "Mail", description: "", articles: [] }]),
    "support/kb_article_get_list": () => list([{ id: 5, title: "A mailbox", status: "active" }]),
    "support/kb_article_get": () => ({
      id: 5,
      title: "A mailbox",
      content: "Open the **settings**.",
      status: "active",
      views: 7,
      created_at: "2024-03-01 10:00:00",
      kb_article_category_id: 1,
    }),
    "support/ticket_get": () => tickets[Number(id) - 1] ?? null,
  };
  return Option.map(Record.get(known, action), (answer) => answer());
};

const actionOf = ({ url }: Received) => String.replace("/panel/api/admin/", "")(url.pathname);
const honest = Effect.fnUntraced(function* (received: Received) {
  const asked = yield* Effect.orDie(Schema.decodeEffect(Asked)(received.body));
  return Option.match(answers(actionOf(received), asked), {
    onNone: () => json({ result: null, error: { message: "It has no such function.", code: 701 } }, 400),
    onSome: (result) => json({ result, error: null }),
  });
});

const readHere = (http: Layer.Layer<Http>) => readFrom("fossbilling", settings, http);

layer(World.layer)("The reader of FOSSBilling", (it) => {
  it.effect("reads all of it into files that can be taken over as they are", () =>
    Effect.gen(function* () {
      yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* addDepartment("Support");
      yield* addAdmin("Ada");
      const { http, received } = yield* simulate(honest);
      const { files, plan, told } = yield* readHere(http);

      for (const request of yield* received) {
        assert.strictEqual(request.url.origin, "https://billing.example.com");
        assert.match(request.url.pathname, /^\/panel\/api\/admin\/\w+\/\w*(?:get|addons|service)\w*$/);
        assert.isTrue(request.isVerified);
        assert.strictEqual(request.headers["authorization"], `Basic ${Base64.encode("admin:a key")}`);
      }
      assert.deepEqual(told, {
        drafts: 1,
        returns: 1,
        attachments: 1,
        fields: 1,
        extras: 1,
        passwords: 1,
        uninvoiced: 1,
        marked: 1,
      });

      const report = yield* Imports.perform(files, yield* Schema.decodeEffect(ImportPlan)(plan), {
        isTrial: false,
        isPartial: false,
      });
      assert.deepEqual([...report.faults, ...Array.flatMap(report.entries, ({ problems }) => problems)], []);
      assert.isTrue(report.isDone);
      for (const { here, there } of report.sums) assert.deepEqual(here, there);

      const { read } = yield* Database;
      const grace = yield* read.query.customers.findFirst({
        where: { name: "Grace Hopper" },
        with: { contacts: true },
      });
      World.isWith(grace, { company: "Hopper & Daughters", phone: "+12125550100", credit: 500, language: "en" });
      assert.deepStrictEqual(Array.map(grace?.contacts ?? [], Struct.get("email")), ["books@navy.example"]);

      const services = yield* read.query.services.findMany({
        orderBy: { registeredOn: "asc", recurringAmount: "desc" },
      });
      const [plan1, ended, space] = services;
      const [end] = yield* read.query.cancelRequests.findMany();
      World.isWith(end, { serviceId: space?.id, endsOn: "2025-02-01" });
      World.isWith(plan1, { quantity: 3, recurringAmount: 3570, domain: "navy.example", username: "navy" });
      World.isWith(ended, { status: "terminated", terminatedOn: "2021-05-01" });
      World.isWith(space, { parentId: plan1?.id, recurringAmount: 200, status: "active" });

      const domains = yield* read.query.domains.findMany({ orderBy: { name: "asc" } });
      World.isWith(domains[0], { name: "dock.com", status: "pending" });
      World.isWith(domains[1], { name: "navy-yard.com", expiresOn: "2025-03-01", autoRenew: true });

      const past = yield* read.query.invoices.findMany({ orderBy: { issuedOn: "asc" } });
      assert.deepStrictEqual(
        Array.map(past, ({ number, status, total }) => `${number} ${status} ${total}`),
        ["FOSS4 refunded 1000", "FOSS1 paid 4248", "FOSS2 unpaid 3770"],
      );

      const asked = yield* read.query.tickets.findMany({
        with: { replies: { orderBy: { createdAt: "asc" } } },
        orderBy: { number: "asc" },
      });
      // Staff have answered it, and nobody has written for so long since that it is closed.
      World.isWith(asked[0], { number: "1", status: "closed", serviceId: plan1?.id });
      World.isWith(asked[1], { number: "2", status: "open", customerId: null, guestEmail: "alan@pilot.example" });
      assert.deepEqual(
        Array.map(asked[0]?.replies ?? [], ({ author, internal, message: said }) => [said, author, internal]),
        [
          ["It takes **ten** seconds.", "customer", false],
          ["We look.", "staff", false],
          ["The disk.", "staff", true],
        ],
      );
    }),
  );

  it.effect("waits for as long as it is told to when it has asked too often", () =>
    Effect.gen(function* () {
      const isFull = yield* Ref.make(true);
      const refusal = json({ result: null, error: { message: "Rate limit exceeded.", code: 429 } }, 429);
      const { http, received } = yield* simulate(
        Effect.fnUntraced(function* (request: Received) {
          return (yield* Ref.getAndSet(isFull, false))
            ? { ...refusal, headers: { "retry-after": "1800" } }
            : yield* honest(request);
        }),
      );
      const reading = yield* Effect.forkChild(readHere(http));
      yield* TestClock.adjust("29 minutes");
      assert.strictEqual((yield* received).length, 1);
      yield* TestClock.adjust("1 minute");
      assert.isNotEmpty(Record.keys((yield* Fiber.join(reading)).files));
      assert.deepStrictEqual(Array.map(Array.take(yield* received, 2), actionOf), [
        "client/get_list",
        "client/get_list",
      ]);
    }),
  );

  it.effect("says that it was not let in, and never repeats the key", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate(() =>
        json({ result: null, error: { message: "Authentication Failed", code: 205 } }, 401),
      );
      const error = yield* Effect.flip(readHere(http));
      World.isWith(error, { reason: "Refused", detail: "client/get_list: Authentication Failed" });
    }),
  );

  it.effect("does not go on with a list from which something is missing", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request: Received) =>
        actionOf(request) === "client/get_list"
          ? Effect.succeed(json({ result: { pages: 1, total: 2, list: [client] }, error: null }))
          : honest(request),
      );
      const error = yield* Effect.flip(readHere(http));
      World.isWith(error, { reason: "Unreachable" });
    }),
  );
});
