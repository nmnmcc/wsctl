/** The other system answers here as its public reference says. No real one was ever asked. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Fiber, type Layer, Option, Record, Schema, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { ImportPlan } from "#domain/Imports";
import { Database } from "#server/database/Database";
import * as Imports from "#server/Imports";
import type { Http } from "#server/modules/Http";

import { addAdmin } from "../support/desk.ts";
import { json, type Received, simulate } from "../support/http.ts";
import { linesOf, readFrom } from "../support/readers.ts";
import * as World from "../support/world.ts";

type Entry = Readonly<Record<string, Schema.Json>>;

const settings = { address: "https://billing.example.com/panel", key: "a key" };

const user = (id: number, values: Entry) => ({
  id,
  first_name: "Grace",
  last_name: "Hopper",
  full_name: "Hopper &amp; Daughters",
  status: "1",
  status_name: "Active",
  customer_group_ids: ["5"],
  date_activated: "2020-01-01",
  currency: "USD",
  email: "grace@navy.example",
  all_emails: ["grace@navy.example", "books@navy.example"],
  phone: "+1.2125550100",
  group_id: "1",
  address: { street: "1 Harbour Road", city: "New York", state: "NY", zip_code: "10001", country: "US" },
  ...values,
});
const users: ReadonlyArray<Entry> = [
  user(1, {}),
  user(2, {
    first_name: "Ada",
    last_name: "Lovelace",
    full_name: "Ada Lovelace",
    status: "7",
    status_name: "Resting",
    customer_group_ids: [],
    currency: "JPY",
    email: "ada@engine.example",
    all_emails: ["ada@engine.example"],
    phone: null,
    address: { street: "1-1 Chiyoda", city: "Tokyo", state: null, zip_code: "100-0001", country: "JP" },
  }),
  user(3, { email: "staff@harbour.example", group_id: "2" }),
  user(4, { email: "alan@pilot.example", group_id: "-1" }),
];

const held = (id: number, values: Entry) => ({
  id,
  status: 1,
  product_id: 1,
  product_name: "Small",
  product_type: "1",
  reference: `#${id} - Small - navy.example`,
  date_activated: "2020-01-31 12:00:00",
  custom_price: null,
  custom_fields: [{ id: "1", name: "Colour", type: "0", value: "blue" }],
  ...values,
});
const packages: ReadonlyArray<Entry> = [
  held(1, {}),
  held(2, { status: 3, reference: "#2 - Small", custom_fields: [] }),
  held(3, {
    product_id: 9,
    product_name: "Domains",
    product_type: "3",
    reference: "#3 - Domains - navy-yard.com",
    custom_price: 13.5,
    custom_fields: [{ id: "2", name: "Code", type: "0", value: null }],
  }),
  // Nobody was ever asked to pay for it.
  held(4, { status: 0, product_id: 2, product_name: "Gift", reference: "#4 - Gift", custom_fields: [] }),
];
const details: Readonly<Record<string, Entry>> = {
  1: { plugin_name: "cpanel", server_id: "30", username: "navy", ip_address: "192.0.2.7" },
  2: { plugin_name: "cpanel", server_id: "30", username: "old" },
  3: { registrar: "namesilo", domain: "Navy-Yard.com", auto_renew: false, period: "Yearly" },
  4: { server_id: null },
};

const entry = (id: number, values: Entry) => ({
  id,
  description: "Small",
  detail: "",
  billing_type_id: -1,
  billing_cycle_id: 1,
  billing_cycle_name: "Monthly",
  quantity: 1,
  unit_price: 9,
  unit_tax: 0,
  taxable: false,
  total: 9,
  package_id: 1,
  period_start: "12/31/2024",
  period_end: "01/30/2025",
  ...values,
});
const invoice = (id: number, values: Entry) => ({
  id,
  client_id: 1,
  status_id: 0,
  status_name: "Not Paid",
  currency: "USD",
  subtotal: 9,
  tax: 0,
  total: 9,
  amount_paid: 0,
  balance_due: 9,
  date_created: "01/14/2025",
  due_date: "01/31/2025",
  date_paid: null,
  payment_reference: null,
  payment_method: null,
  entries: [entry(id * 10, {})],
  ...values,
});
const invoices: ReadonlyArray<Entry> = [
  invoice(1, {
    status_id: 1,
    status_name: "Paid",
    date_created: "12/20/2024",
    date_paid: "12/21/2024",
    subtotal: 20,
    tax: 3.8,
    total: 23.8,
    amount_paid: 23.8,
    balance_due: 0,
    payment_method: "stripe",
    entries: [
      entry(10, { unit_price: 18, unit_tax: 3.42, taxable: true }),
      entry(11, { description: "More space", billing_type_id: -4, unit_price: 2, unit_tax: 0.38, taxable: true }),
    ],
  }),
  invoice(2, {
    total: 24,
    subtotal: 24,
    amount_paid: 4,
    balance_due: 20,
    status_id: 5,
    status_name: "Partially Paid",
    payment_method: "paypal",
    entries: [
      entry(20, { unit_price: 9, period_start: "01/31/2025", period_end: "02/27/2025" }),
      entry(21, {
        description: "More space",
        billing_type_id: -4,
        unit_price: 1,
        quantity: 2,
        period_start: "01/31/2025",
        period_end: "02/27/2025",
      }),
      entry(22, {
        description: "navy-yard.com",
        billing_cycle_id: 12,
        billing_cycle_name: "Yearly",
        unit_price: 13,
        package_id: 3,
        period_start: "03/01/2025",
        period_end: "03/01/2026",
      }),
    ],
  }),
  invoice(3, { status_id: -1, status_name: "Draft" }),
  invoice(4, { status_id: 2, status_name: "Voided" }),
  invoice(5, {
    client_id: 2,
    currency: "JPY",
    status_id: 1,
    status_name: "Paid",
    subtotal: 1000,
    total: 1000,
    amount_paid: 1000,
    date_created: "11/01/2024",
    date_paid: "11/02/2024",
    payment_reference: "by hand",
    entries: [entry(50, { unit_price: 1000, package_id: null, billing_cycle_id: 0 })],
  }),
  invoice(6, {
    status_id: 1,
    status_name: "Paid",
    amount_paid: 9,
    date_created: "02/01/2020",
    date_paid: "02/01/2020",
    payment_reference: "long ago",
    entries: [entry(60, { package_id: 2, period_start: "02/01/2020", period_end: "02/29/2020" })],
  }),
];

const transaction = (id: number, values: Entry) => ({
  id: `${id}`,
  invoice_id: "1",
  transaction_id: `PAY-${id}`,
  accepted: true,
  action: "charge",
  amount: 20,
  currency: "USD",
  plugin_used: "stripe",
  user_id: "1",
  transaction_date: "2024-12-21 12:00:00",
  ...values,
});
const transactions = [
  transaction(1, {}),
  transaction(2, { accepted: false }),
  transaction(3, { amount: 3.8, transaction_id: "NA" }),
];

const cycle = (id: number, values: Entry) => ({
  billing_cycle_id: id,
  billing_cycle_name: "Monthly",
  price: 9,
  setup_fee: 5,
  included: true,
  ...values,
});
const products: ReadonlyArray<Entry> = [
  {
    id: "1",
    name: "Small",
    description: "<p>A <b>small</b> one.</p>",
    group_id: "1",
    group_name: "Hosting",
    group_type: 1,
    pricing: [
      {
        currency: "USD",
        taxable: true,
        cycles: [cycle(1, {}), cycle(12, { price: null, included: false }), cycle(3, { price: 25, setup_fee: null })],
      },
    ],
  },
  {
    id: "2",
    name: "Gift",
    description: "",
    group_id: "2",
    group_name: "More",
    group_type: 0,
    pricing: [{ currency: "USD", taxable: false, cycles: [cycle(0, { price: 0, setup_fee: null })] }],
  },
  {
    id: "9",
    name: "com",
    description: "",
    group_id: "3",
    group_name: "Domains",
    group_type: 3,
    registrar: "namesilo",
    pricing: [
      {
        currency: "USD",
        taxable: false,
        cycles: [{ billing_cycle_id: 12, billing_cycle_name: "Yearly", register: 12, renew: 14, transfer: 11 }],
      },
    ],
  },
];

const coupon = (id: number, values: Entry) => ({
  id: `${id}`,
  code: "HARBOUR",
  description: "",
  quantity: 8,
  discount_type: "percentage",
  discount: 10,
  applicable_to: ["package"],
  start: "2020-01-01",
  expires: null,
  recurring: true,
  recurring_months: null,
  archived: false,
  billing_cycles: ["all"],
  packages: [{ group_id: "1", package_id: null }],
  ...values,
});
const coupons = [
  coupon(1, {}),
  coupon(2, { code: "ADDONS", discount_type: "amount", discount: 3, applicable_to: ["package", "addons"] }),
];
const archived = [coupon(3, { code: "OVER", expires: "2024-01-01", archived: true })];

const ticket = (id: number, values: Entry) => ({
  id,
  subject: "It is slow &amp; sad",
  user_id: 1,
  submitted_by: "Grace Hopper",
  user_email: "grace@navy.example",
  is_guest: false,
  priority: 1,
  status_id: 3,
  status_name: "Waiting on Customer",
  assigned_to_department_id: 1,
  package_id: 1,
  ...values,
});
const tickets = [
  ticket(1, {}),
  ticket(2, {
    subject: "A question",
    user_id: 4,
    submitted_by: "Alan Turing",
    user_email: "alan@pilot.example",
    is_guest: true,
    priority: 3,
    status_id: 8,
    status_name: "At the workshop",
    package_id: null,
  }),
];
const log = (id: number, values: Entry) => ({
  log_id: id,
  log_type: 0,
  author_name: "Grace Hopper",
  is_admin: false,
  created_at: "01/10/2025 02:00:00 pm",
  created_at_unix: 1_736_517_600 + id,
  message: "<p>It takes <b>ten</b> seconds.</p>",
  ...values,
});
const logs: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  1: [
    log(1, {}),
    log(2, { log_type: 6, message: "", new_state: "slow.png" }),
    log(3, { is_admin: true, author_name: "Ada", message: "We look." }),
    log(4, { is_admin: true, log_type: 1, message: "", new_state: "Waiting on Customer" }),
  ],
  2: [log(5, { author_name: "Alan Turing", message: "Do you &amp; yours sell ships?" })],
};

const states = (names: ReadonlyArray<string>) =>
  Array.map(names, (flag, id) => ({ id, name: flag, system: true, alias_to: null, [`is_${flag}`]: true }));

const lists: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  users,
  products,
  invoices,
  transactions,
  currencies: [
    { code: "USD", rate: 1, precision: "2", is_default: true, id: "1" },
    { code: "JPY", rate: 150, precision: "0", is_default: false, id: "2" },
  ],
  "billing-cycles": [
    { id: "0", name: "One Time", time_unit: "Days", amount_of_units: "0" },
    { id: "1", name: "Monthly", time_unit: "Months", amount_of_units: "1" },
    { id: "3", name: "Quarterly", time_unit: "Months", amount_of_units: "3" },
    { id: "12", name: "Yearly", time_unit: "Years", amount_of_units: "1" },
  ],
  servers: [{ id: "30", name: "One", hostname: "one.example.net", plugin: "cpanel" }],
  affiliates: [
    { id: 4, user_id: "1", balance: "&#36;1,090.00", status_id: "1" },
    { id: 5, user_id: "2", balance: "&yen;0", status_id: "0" },
  ],
  commissions: [{ id: 1, affiliate_id: "4", user_package_id: "1" }],
  tickets,
  announcements: [
    { id: 1, title: "New disks", published: "1", postdate: "2025-01-02 09:00:00" },
    { id: 2, title: "Not yet", published: "0", postdate: null },
  ],
  "canned-replies": [
    { id: 1, name: "Thanks", response: "<p>Thank you.</p>" },
    { id: 2, name: "thanks", response: "Many thanks." },
  ],
  "kb-articles": [{ id: 5, title: "A mailbox" }],
};

const wholes: Readonly<Record<string, Schema.Json>> = {
  "user-statuses": [
    ...states(["pending", "active", "inactive", "cancelled"]),
    { id: 7, name: "Resting", system: false, alias_to: 2, is_inactive: true },
  ],
  "package-statuses": states(["pending", "active", "suspended", "cancelled"]),
  "ticket-statuses": [
    ...Array.map(
      [
        [0, "Unassigned"],
        [1, "Open"],
        [2, "In Progress"],
        [3, "Waiting on Customer"],
        [-1, "Closed"],
      ] as const,
      ([id, name]) => ({ id, name, system: true, alias_to: null }),
    ),
    { id: 8, name: "At the workshop", system: false, alias_to: 2 },
  ],
  departments: [{ id: 1, name: "Help desk" }],
  "client-groups": {
    totalcount: 2,
    data: [
      { id: 1, name: "Customers", is_system: true },
      { id: 5, name: "Hosting", is_system: false },
    ],
  },
  "staff-groups": { totalcount: 1, data: [{ id: 2, name: "Administrators" }] },
  "kb-categories": { totalcount: 1, data: [{ id: 1, name: "Mail", parent_id: 0, staff_only: false }] },
};

const byId = (entries: ReadonlyArray<Entry>, id: string): Entry =>
  Option.getOrElse(
    Array.findFirst(entries, (one) => one["id"] === id || one["id"] === Number(id)),
    () => ({}),
  );

/** One of a kind, or what belongs to one. */
const singles: ReadonlyArray<readonly [path: RegExp, answer: (ids: ReadonlyArray<string>) => Schema.Json]> = [
  [/^users\/(\d+)$/, ([id = ""]) => Struct.omit(byId(users, id), ["currency", "status_name"])],
  [/^users\/\d+\/packages\/(\d+)$/, ([id = ""]) => ({ id: Number(id), status_id: "1", ...details[id] })],
  [
    /^products\/(\d+)$/,
    ([id = ""]) => ({ ...byId(products, id), stock: { enabled: id === "1", available_stock: "3" } }),
  ],
  [
    /^affiliates\/(\d+)$/,
    () => ({ id: 4, link: "https://billing.example.com/panel/index.php?aff=4", commission_type: "0" }),
  ],
  [/^announcements\/(\d+)$/, () => ({ content: "<p>They are <b>fast</b>.</p>" })],
  [
    /^kb-articles\/(\d+)$/,
    () => ({
      id: 5,
      category_id: 1,
      access: 2,
      is_draft: false,
      total_visitors: 12,
      created: "Jan 5, 2024",
      content: "<p>Open it.</p>",
    }),
  ],
  [/^tickets\/(\d+)\/logs$/, ([id = ""]) => logs[id] ?? []],
];

const pathOf = ({ pathname }: URL): string => String.slice("/panel/api/v3/".length)(pathname);

const atOnce = 1;
const paged = (entries: ReadonlyArray<Entry>, page: number): Schema.Json => ({
  success: true,
  data: entries.slice((page - 1) * atOnce, page * atOnce),
  meta: { page, per_page: atOnce, total: entries.length, total_pages: Math.ceil(entries.length / atOnce) },
});

const honest = ({ url }: Received) => {
  const [path, asked] = [pathOf(url), url.searchParams];
  const page = Number(asked.get("page") ?? "1");
  const ofUser = /^users\/(\d+)\/(notes|packages)$/.exec(path);
  if (ofUser !== null) {
    const notes = [{ id: 1, subject: "Careful", desc: "She knows more.", visible_by_client: false }];
    return json(paged(ofUser[1] !== "1" ? [] : ofUser[2] === "notes" ? notes : packages, page));
  }
  if (path === "invoices") {
    return json(
      paged(
        Array.filter(invoices, (one) => one["client_id"] === Number(asked.get("customerid"))),
        page,
      ),
    );
  }
  if (path === "coupons") return json(paged(asked.get("archived") === "true" ? archived : coupons, page));
  const [list, whole] = [lists[path], wholes[path]];
  if (list !== undefined) return json(paged(list, page));
  if (whole !== undefined) return json({ success: true, data: whole });
  return Option.match(
    Array.head(
      Array.flatMap(singles, ([pattern, answer]) => {
        const found = pattern.exec(path);
        return found === null ? [] : [answer(found.slice(1))];
      }),
    ),
    {
      onNone: () => json({ success: false, error: { code: 404, message: "Resource not found" } }, 404),
      onSome: (data) => json({ success: true, data }),
    },
  );
};

const readHere = (http: Layer.Layer<Http>) => readFrom("clientexec", settings, http);

layer(World.layer)("The reader of Clientexec", (it) => {
  it.effect("reads all of it into files that can be taken over as they are", () =>
    Effect.gen(function* () {
      yield* addAdmin("Ada");
      const { http, received } = yield* simulate(honest);
      const { files, plan, told } = yield* readHere(http);
      for (const { headers, isVerified, method, url } of yield* received) {
        assert.strictEqual(url.origin, "https://billing.example.com");
        assert.match(url.pathname, /^\/panel\/api\/v3\//);
        assert.strictEqual(method, "GET");
        assert.isTrue(isVerified);
        assert.strictEqual(headers["x-api-key"], "a key");
      }
      assert.deepInclude(told, { drafts: 1, attachments: 1, fields: 1, passwords: 2, lapsed: 1, conditional: 1 });

      const report = yield* Imports.perform(files, yield* Schema.decodeEffect(ImportPlan)(plan), {
        isTrial: false,
        isPartial: false,
      });
      assert.deepEqual([...report.faults, ...Array.flatMap(report.entries, ({ problems }) => problems)], []);
      assert.isTrue(report.isDone);
      for (const { here, there } of report.sums) assert.deepEqual(here, there);

      const { read } = yield* Database;
      const customers = yield* read.query.customers.findMany({ with: { contacts: true } });
      const nameOf = (name: string) => Option.getOrUndefined(Array.findFirst(customers, (one) => one.name === name));
      const grace = nameOf("Grace Hopper");
      World.isWith(grace, { company: "Hopper & Daughters", phone: "+12125550100", status: "active" });
      assert.deepStrictEqual(Array.map(grace?.contacts ?? [], Struct.get("email")), ["books@navy.example"]);
      World.isWith(nameOf("Ada Lovelace"), { currency: "JPY", status: "inactive", company: "" });

      const services = yield* read.query.services.findMany();
      const serviceOf = (username: string) =>
        Option.getOrUndefined(Array.findFirst(services, (one) => one.username === username && one.parentId === null));
      const small = serviceOf("navy");
      // The period that was paid ends with its last day, and the next one costs what the product does now.
      World.isWith(small, { cycle: "monthly", recurringAmount: 900, domain: "navy.example", nextDue: "2025-01-31" });
      World.isWith(Option.getOrUndefined(Array.findFirst(services, ({ parentId }) => parentId === small?.id)), {
        recurringAmount: 200,
        nextDue: "2025-01-31",
      });
      World.isWith(serviceOf("old"), { status: "terminated" });
      World.isWith(Option.getOrUndefined(Array.findFirst(services, ({ status }) => status === "pending")), {
        cycle: "free",
      });
      World.isWith(yield* read.query.domains.findFirst(), {
        name: "navy-yard.com",
        recurringAmount: 1350,
        nextDue: "2025-03-01",
        autoRenew: false,
        years: 1,
      });

      const past = yield* read.query.invoices.findMany({ orderBy: { issuedOn: "asc", number: "asc" } });
      assert.deepStrictEqual(
        Array.map(past, ({ issuedOn, number, status, total }) => `${number} ${issuedOn} ${status} ${total}`),
        [
          "6 2020-02-01 paid 900",
          "5 2024-11-01 paid 1000",
          "1 2024-12-20 paid 2380",
          "2 2025-01-14 unpaid 2400",
          "4 2025-01-14 cancelled 900",
        ],
      );
      const paid = yield* read.query.transactions.findMany({ orderBy: { amount: "asc" } });
      assert.deepStrictEqual(
        Array.map(paid, ({ amount, reference }) => `${amount} ${reference}`),
        ["380 ", "400 ", "900 long ago", "1000 by hand", "2000 PAY-1"],
      );

      World.isWith(yield* read.query.affiliates.findFirst(), { customerId: grace?.id, carried: 109_000 });
      const asked = yield* read.query.tickets.findMany({ with: { replies: true }, orderBy: { number: "asc" } });
      World.isWith(asked[0], { subject: "It is slow & sad", serviceId: small?.id, priority: "high" });
      World.isWith(asked[1], { customerId: null, guestEmail: "alan@pilot.example" });
      assert.deepStrictEqual(
        Array.map(asked[1]?.replies ?? [], ({ author, message }) => [author, message]),
        [["guest", "Do you & yours sell ships?"]],
      );
    }),
  );

  it.effect("finds out how days are written by asking for one of them", () =>
    Effect.gen(function* () {
      const made = invoice(1, { date_created: "02/03/2024", due_date: "02/04/2024", entries: [] });
      const playing = (isAmerican: boolean) => (request: Received) => {
        if (pathOf(request.url) !== "invoices") return honest(request);
        const asked = request.url.searchParams;
        const day = asked.get("startdate");
        const isFound =
          asked.get("customerid") === "1" && (day === null || day === (isAmerican ? "2024-02-03" : "2024-03-02"));
        return json(paged(isFound ? [made] : [], 1));
      };
      const daysWith = Effect.fnUntraced(function* (isAmerican: boolean) {
        const { files } = yield* readHere((yield* simulate(playing(isAmerican))).http);
        return linesOf(files["invoices"])[1];
      });
      assert.include(yield* daysWith(true), "2024-02-03,2024-02-04");
      assert.include(yield* daysWith(false), "2024-03-02,2024-04-02");
    }),
  );

  it.effect("waits as long as it is told to when it has asked too often", () =>
    Effect.gen(function* () {
      const limits = { left: 1 };
      const { http, received } = yield* simulate((request) => {
        if (limits.left === 0) return honest(request);
        limits.left = 0;
        const error = { code: 429, message: "Too many requests" };
        return { ...json({ success: false, error }, 429), headers: { "retry-after": "7" } };
      });
      const reading = yield* Effect.forkChild(readHere(http));
      yield* TestClock.adjust("6 seconds");
      assert.lengthOf(yield* received, 1);
      yield* TestClock.adjust("1 second");
      assert.include(Record.keys((yield* Fiber.join(reading)).files), "customers");
    }),
  );

  it.effect("says that it was not let in, and never repeats the key", () =>
    Effect.gen(function* () {
      const error = { code: 401, message: "Invalid API key" };
      const { http } = yield* simulate(() => json({ success: false, error }, 401));
      World.isWith(yield* Effect.flip(readHere(http)), {
        reason: "Refused",
        detail: "currencies: Invalid API key",
      });
    }),
  );

  it.effect("does not go on with a list from which something is missing", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request) =>
        pathOf(request.url) === "users"
          ? json({ success: true, data: [users[0] ?? {}], meta: { total: 3, total_pages: 1 } })
          : honest(request),
      );
      World.isWith(yield* Effect.flip(readHere(http)), { reason: "Unreachable" });
    }),
  );
});
