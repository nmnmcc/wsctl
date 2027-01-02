/** The other system answers here as its public reference says. No real one was ever asked. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Fiber, type Layer, Option, Record, Schema, Stream, String } from "effect";
import { Base64 } from "effect/encoding";
import { TestClock } from "effect/testing";

import { ImportPlan } from "#domain/Imports";
import { PromotionCode } from "#domain/Promotions";
import { Database } from "#server/database/Database";
import * as Imports from "#server/Imports";
import type { Http } from "#server/modules/Http";

import { addAdmin } from "../support/desk.ts";
import { json, type Received, simulate } from "../support/http.ts";
import { linesOf, readFrom } from "../support/readers.ts";
import * as World from "../support/world.ts";

type Entry = Readonly<Record<string, Schema.Json>>;

const settings = { address: "https://billing.example.com/panel", key: "a key" };

const clients: ReadonlyArray<Entry> = [
  {
    id: 1,
    full_name: "Grace Hopper",
    status: "active",
    country_id: 840,
    currency_id: 1,
    group_id: 5,
    balance: 6.2,
    balance_currency_id: 1,
    company_name: "Hopper & Daughters",
    email: "grace@navy.example",
    phone: "12125550100",
    language: "en",
    created_at: "2020-01-01 09:00:00",
  },
  {
    id: 2,
    full_name: "Ada Lovelace",
    status: "blocked",
    country_id: 392,
    currency_id: 2,
    group_id: 0,
    balance: 0,
    balance_currency_id: 2,
    company_name: "",
    email: "ada@engine.example",
    phone: "",
    language: "ja",
    created_at: "2021-03-01 09:00:00",
  },
];

const address = (values: Entry) => ({
  id: 1,
  company: { name: "", tax_number: "", tax_office: "" },
  country_id: 840,
  state: "NY",
  city: "New York",
  address: "1 Harbour Road",
  zipcode: "10001",
  is_default: true,
  ...values,
});

const service = (id: number, values: Entry) => ({
  id,
  name: "Small",
  type: "hosting",
  product_id: 15,
  domain: "",
  status: "active",
  total_amount: 20,
  currency_id: 1,
  qty: 2,
  period: "month",
  period_time: 1,
  created_at: "2020-01-01 12:00:00",
  due_at: "2025-02-01 12:00:00",
  cancel_date: null,
  module: "cPanel",
  client: { id: 1 },
  server: { id: 30, name: "One" },
  access: { username: "" },
  ...values,
});
const services = [
  service(1, { domain: "navy.example", access: { username: "navy" } }),
  service(2, { status: "cancelled", qty: 1, total_amount: 10 }),
  service(3, {
    name: "navy-yard.com",
    domain: "Navy-Yard.com",
    type: "domain",
    product_id: 3,
    qty: 1,
    total_amount: 14,
    period: "year",
    due_at: "2025-03-01 12:00:00",
    module: "NameSilo",
    server: null,
  }),
  // What was asked for by itself, and no product that is there any more.
  service(4, {
    name: "A move",
    product_id: 99,
    status: "completed",
    period: "none",
    period_time: 0,
    total_amount: 50,
    qty: 1,
    server: null,
  }),
];
const addons = [
  {
    id: 7,
    addon_id: 148,
    addon_name: "More space",
    option_id: 1,
    option_name: "10 GB",
    status: "active",
    total_amount: 2,
    quantity: 1,
    currency_id: 1,
    period: "month",
    period_time: 1,
    created_at: "2020-01-01 12:00:00",
    due_at: "2025-02-01 12:00:00",
  },
];

const item = (id: number, values: Entry) => ({
  id,
  service_id: 0,
  description: "Small",
  quantity: 1,
  tax_exempt: false,
  amount: 10,
  total_amount: 10,
  ...values,
});
const payment = (id: number, values: Entry) => ({
  id,
  amount_in: 10,
  amount_out: 0,
  refund_method: null,
  fees: 0,
  currency_id: 1,
  payment_method: "Stripe",
  transaction_id: `PAY-${id}`,
  description: "",
  paid_at: "2024-12-20 12:00:00",
  ...values,
});
const invoice = (id: number, values: Entry) => ({
  id,
  number: `H-${id}`,
  status: "paid",
  currency_id: 1,
  created_at: "2024-12-18 12:00:00",
  due_date: "2025-01-01 12:00:00",
  paid_at: "2024-12-20 12:00:00",
  subtotal: 10,
  tax: 0,
  total: 10,
  tax_rate: 0,
  payment_method_commission: 0,
  payment_method_commission_tax: 0,
  installment_surcharge: 0,
  installment_surcharge_tax: 0,
  send_bill_to_address: 0,
  notes: "",
  client: { id: 1 },
  items: [item(id, {})],
  payments: [payment(id, {})],
  ...values,
});
const invoices = [
  // What the payment cost was added, with its tax.
  invoice(1, {
    subtotal: 20,
    tax: 3.8,
    tax_rate: 19,
    payment_method_commission: 1,
    payment_method_commission_tax: 0.19,
    total: 24.99,
    items: [item(1, { total_amount: 20 })],
    payments: [payment(1, { amount_in: 24.99, fees: 0.8 })],
  }),
  invoice(2, {
    number: null,
    status: "unpaid",
    created_at: "2025-01-14 12:00:00",
    due_date: "2025-02-01 12:00:00",
    paid_at: null,
    total: 34,
    subtotal: 34,
    items: [
      item(2, { service_id: 1, total_amount: 20 }),
      item(3, { service_id: 3, description: "navy-yard.com", total_amount: 14 }),
    ],
    payments: [],
  }),
  // Half of it came from the account of the customer.
  invoice(3, { payments: [payment(3, { amount_in: 4 }), payment(4, { amount_in: 6, payment_method: "Balance" })] }),
  invoice(4, {
    status: "refund",
    payments: [payment(5, {}), payment(6, { amount_in: 0, amount_out: 10, refund_method: "gateway" })],
  }),
  invoice(5, {
    client: { id: 2 },
    currency_id: 2,
    total: 1000,
    subtotal: 1000,
    items: [item(5, { total_amount: 1000 })],
    payments: [payment(7, { amount_in: 1000, currency_id: 2, payment_method: "BankTransfer", transaction_id: null })],
  }),
];

const ticket = (id: number, values: Entry) => ({
  id,
  subject: "It is slow",
  status: "waiting",
  custom_status_id: 0,
  priority: 3,
  lang: "en",
  created_at: "2025-01-10 14:00:00",
  sender: { name: "", email: "" },
  department: { id: 1, name: "Help desk" },
  client: { id: 1 },
  service: { id: 1 },
  custom_fields: [{ name: "Colour", value: "blue" }],
  ...values,
});
const tickets = [
  ticket(1, {}),
  ticket(2, {
    custom_status_id: 8,
    client: { id: 0, name: "", email: "" },
    sender: { name: "Alan Turing", email: "alan@pilot.example" },
    service: null,
    custom_fields: [],
  }),
];
const reply = (id: number, values: Entry) => ({
  id,
  author_name: "Grace Hopper",
  is_admin: false,
  hidden: false,
  message: "<p>It takes <b>ten</b> seconds.</p>",
  created_at: `2025-01-10 14:0${id}:00`,
  attachments: [],
  ...values,
});
/** From the newest to the oldest, as they are told. */
const replies: Readonly<Record<string, ReadonlyArray<ReturnType<typeof reply>>>> = {
  1: [
    reply(3, { is_admin: true, author_name: "Ada", message: "The disk.", hidden: true }),
    reply(2, { is_admin: true, author_name: "Ada", message: "We look." }),
    reply(1, { attachments: [{ id: 202, name: "215d8151c44f.png", file_name: "../slow.png", size: 4 }] }),
  ],
  2: [reply(4, { author_name: "Alan Turing" })],
};

const product = {
  id: 15,
  type: "hosting",
  category: { id: 439, name: "Hosting" },
  status: "active",
  module: "cPanel",
  module_data: { plan: "small" },
  tax_exempt: false,
  stock: null,
  addon_ids: [148],
  langs: {
    en: { title: "Small", description: "<p>A <b>small</b> one.</p>" },
    tr: { title: "Küçük", description: "" },
  },
};
const addon = {
  id: 148,
  status: "active",
  type: "select",
  tax_exempt: false,
  langs: {
    en: {
      name: "More space",
      options: [
        { id: 1, name: "10 GB", period: "month", period_time: 1, amount: 2, cid: 1 },
        {
          id: 2,
          name: "20 GB",
          period: "year",
          period_time: 1,
          pricing: { 1: { enabled: true, amount: 30 }, 2: { enabled: false, amount: 0 } },
        },
      ],
    },
  },
};
const price = (amount: number) => ({ 1: { USD: { amount, status: true }, JPY: { amount: 0, status: false } } });
const extension = {
  id: 3,
  extension: "com",
  status: "active",
  module: "NameSilo",
  features: { dns_manage: true, epp_code: true, whois_privacy: false },
  pricing: { register: price(12), renewal: price(14), transfer: price(11) },
};

const coupon = (id: number, values: Entry) => ({
  id,
  code: "HARBOUR",
  status: "active",
  type: "percentage",
  rate: 10,
  amount: 0,
  product_services: [],
  validity_cycles: {},
  required_products: [],
  min_amount: 0,
  max_uses: 10,
  uses: 2,
  recurring: true,
  recurring_num: 3,
  apply_once: true,
  notes: "",
  start_date: null,
  due_date: null,
  ...values,
});
const coupons = [
  coupon(1, {}),
  coupon(2, { code: "SOME", product_services: ["hosting/15"], recurring: false }),
  coupon(3, { code: "OVER", due_date: "2024-01-01 00:00:00" }),
  coupon(4, { code: "GONE", uses: 10 }),
];

const category = { id: 1, title: "Mail", parent_id: 0, status: "active", translations: { en: { title: "Mail" } } };
const article = {
  id: 5,
  title: "A mailbox",
  category_id: 1,
  status: "published",
  private: false,
  views: 12,
  useful: 3,
  useless: 1,
  created_at: "2024-01-05 09:00:00",
  translations: { en: { title: "A mailbox", route: "a-mailbox", content: "<p>Open it.</p>" } },
};
const news = {
  id: 6,
  status: "active",
  created_at: "2025-01-02 09:00:00",
  languages: {
    tr: { title: "Yeni diskler", content: "<p>Hızlı.</p>" },
    en: { title: "New disks", content: "<p>They are <b>fast</b>.</p>" },
  },
};

/** What comes in parts, and by itself under the ID of each. */
const lists: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  clients,
  services,
  invoices,
  tickets,
  products: [product],
  "products/addons": [addon],
  "products/domain/tlds": [extension],
  "financial/coupons": coupons,
  affiliates: [
    { id: 4, owner_id: 1, disabled: 0, balance: "90.0000", currency: 1, date: "2022-01-01 12:00:00" },
    { id: 5, owner_id: 2, disabled: 1, balance: "0.0000", currency: 2, date: "2022-01-01 12:00:00" },
  ],
  "affiliates/assigned-services": [{ id: 1, affiliate_id: 4, service_id: 1 }],
  "services/cancellation-requests": [
    { id: 1, service_id: 3, status: "pending", urgency: "period-ending" },
    { id: 2, service_id: 1, status: "pending", urgency: "now" },
  ],
  "knowledgebase/categories": [category],
  "knowledgebase/articles": [article],
  "website/pages": [news],
};

/** What comes as a whole. */
const wholes: Readonly<Record<string, Schema.Json>> = {
  "settings/localisation": { language: "en", currency: 1, timezone: "America/New_York" },
  "financial/currencies": [
    { id: 1, code: "USD", status: "active", local: true, rate: 1 },
    { id: 2, code: "JPY", status: "active", local: false, rate: 150 },
    { id: 3, code: "EUR", status: "inactive", local: false, rate: 1 },
  ],
  "clients/groups": [{ id: 5, name: "Hosting", discount_rate: 5, discount_products: "", protection: true }],
  "reference/countries": [
    { id: 840, code: "US" },
    { id: 392, code: "JP" },
  ],
  "financial/taxation": { enabled: true, rate: 0 },
  "financial/tax-rules": [
    { country_id: 840, cc: "US", state_id: 7, state_name: "NY", tax_rate: 4, rates: [{ name: "Sales tax", value: 4 }] },
  ],
  "tickets/statuses": [
    { key: "waiting", name: "Waiting", type: "standard" },
    { key: "process-8", name: "At the workshop", type: "custom", id: 8, base: "process" },
  ],
  "tickets/departments": [{ id: 1, name: "Help desk" }],
  "clients/1/addresses": [
    address({ id: 2, is_default: false, city: "Boston" }),
    address({ company: { tax_number: "" } }),
  ],
  "clients/2/addresses": [
    address({ country_id: 392, state: "Tokyo", city: "Chiyoda", address: "1-1", zipcode: "100-0001" }),
  ],
  "clients/1/notes": [{ id: "a", content: "She knows more." }],
  "clients/1/subusers": [
    {
      id: 4,
      email: "books@navy.example",
      label: "Books",
      status: "active",
      permissions: ["view_invoices", "manage_services", "view_passwords"],
      linked_user_name: null,
    },
  ],
  "clients/1/cards": [{ id: 88, last4: "4242", module: "Stripe" }],
  "clients/1/custom-fields": [
    { id: 2, name: "Colour", value: "blue" },
    { id: 3, name: "Ships", value: [] },
  ],
  "clients/1/affiliate": { is_affiliate: true, commission_value: 12.5, commission_period: "lifetime" },
  "services/1/addons": addons,
  "services/1/requirements": [{ id: 12, name: "Colour", response: "blue" }],
  "tickets/1/notes": [{ id: "b", message: "Look at the disk.", created_at: "2025-01-10 15:00:00", attachments: [] }],
  "tickets/1/attachments/202": { id: 202, content_base64: Base64.encode("slow") },
};

const atOnce = 2;
const messagesOf = (id: string, before: string | null) => {
  const all = Array.filter(replies[id] ?? [], (one) => before === null || one.id < Number(before));
  const data = Array.take(all, atOnce);
  const oldest = Option.match(Array.last(data), { onNone: () => 0, onSome: (one) => one.id });
  return json({ data, meta: { total: all.length, oldest_reply_id: oldest, has_more: all.length > atOnce } });
};

const pathOf = ({ pathname }: URL): string => String.slice("/panel/api/v1/admin/".length)(pathname);

const honest = ({ url }: Received) => {
  const path = pathOf(url);
  const [list, whole] = [lists[path], wholes[path]];
  if (list !== undefined) {
    const from = (Number(url.searchParams.get("page")) - 1) * 100;
    const [data, total] = [list.slice(from, from + 100), list.length];
    return json(path === "services" ? { data, total } : { data, meta: { total } });
  }
  if (whole !== undefined) return json({ data: whole });
  const spoken = /^tickets\/(\d+)\/messages$/.exec(path)?.[1];
  if (spoken !== undefined) return messagesOf(spoken, url.searchParams.get("before_reply_id"));
  const [, above = "", id = ""] = /^(.+)\/(\w+)$/.exec(path) ?? [];
  const found = Array.findFirst(lists[above] ?? [], (one) => one["extension"] === id || one["id"] === Number(id));
  // Most of what belongs to one of them is an empty list.
  return json({ data: Option.getOrElse(found, (): Schema.Json => []) });
};

const readHere = (http: Layer.Layer<Http>) => readFrom("wisecp", settings, http);

layer(World.layer)("The reader of WISECP", (it) => {
  it.effect("reads all of it into files that can be taken over as they are", () =>
    Effect.gen(function* () {
      yield* addAdmin("Ada");
      const { http, received } = yield* simulate(honest);
      const { enclosures, files, plan, told } = yield* readHere(http);
      const beside = yield* Effect.forEach(enclosures, ({ content, name }) =>
        Effect.map(content, (bytes) => [name, Stream.succeed(bytes)] as const),
      );
      for (const { headers, isVerified, method, url } of yield* received) {
        assert.strictEqual(url.origin, "https://billing.example.com");
        assert.strictEqual(method, "GET");
        assert.isTrue(isVerified);
        assert.strictEqual(headers["authorization"], "Bearer a key");
        // What the other side keeps as a secret stays there.
        assert.notMatch(url.pathname, /private-data|auth-code|credentials/);
      }
      assert.deepInclude(told, {
        fields: 3,
        kept: 1,
        extras: 0,
        unpriced: 1,
        passwords: 2,
        lapsed: 2,
        conditional: 1,
        translations: 1,
      });

      const decoded = yield* Schema.decodeEffect(ImportPlan)(plan);
      const report = yield* Imports.perform(files, decoded, { isTrial: false, isPartial: false }, new Map(beside));
      assert.deepEqual([...report.faults, ...Array.flatMap(report.entries, ({ problems }) => problems)], []);
      assert.isTrue(report.isDone);
      for (const { here, there } of report.sums) assert.deepEqual(here, there);

      const { read } = yield* Database;
      const customers = yield* read.query.customers.findMany({ with: { contacts: true } });
      const nameOf = (name: string) => Option.getOrUndefined(Array.findFirst(customers, (one) => one.name === name));
      const grace = nameOf("Grace Hopper");
      World.isWith(grace, { company: "Hopper & Daughters", phone: "+12125550100", credit: 620 });
      World.isWith(grace?.address ?? undefined, { locality: "New York", lines: ["1 Harbour Road"] });
      // Whoever sees passwords there and cannot sign in to a panel gets to neither here.
      assert.deepStrictEqual(
        Array.map(grace?.contacts ?? [], ({ rights }) => rights?.permissions),
        [["services", "services.change", "billing"]],
      );
      World.isWith(nameOf("Ada Lovelace"), { currency: "JPY", status: "inactive", language: "ja" });

      const products = yield* read.query.products.findMany({ with: { prices: true } });
      const productOf = (name: string) =>
        Option.getOrUndefined(Array.findFirst(products, (one) => one.name["en"] === name));
      World.isWith(productOf("Small"), { module: "cpanel", status: "draft" });
      assert.deepStrictEqual(
        Array.map(productOf("More space (20 GB)")?.prices ?? [], ({ currency, cycle, price: asked }) => [
          currency,
          cycle,
          asked,
        ]),
        [["USD", "annually", 3000]],
      );

      // It was used twice of ten times, and counts the first invoice among the three that it is for.
      World.isWith(yield* read.query.promotions.findFirst({ where: { code: PromotionCode.make("HARBOUR") } }), {
        maxUses: 8,
        renewals: 2,
      });
      const rules = yield* read.query.taxRules.findMany();
      assert.isTrue(Array.some(rules, ({ area, country }) => country === "US" && area === "NY"));

      const own = yield* read.query.services.findMany();
      const small = Option.getOrUndefined(Array.findFirst(own, ({ username }) => username === "navy"));
      World.isWith(small, { quantity: 2, recurringAmount: 2000, domain: "navy.example", nextDue: "2025-02-01" });
      World.isWith(Option.getOrUndefined(Array.findFirst(own, ({ parentId }) => parentId === small?.id)), {
        recurringAmount: 200,
        productId: productOf("More space (10 GB)")?.id,
      });
      World.isWith(Option.getOrUndefined(Array.findFirst(own, ({ status }) => status === "completed")), {
        cycle: "onetime",
        firstAmount: 5000,
      });
      World.isWith(yield* read.query.domains.findFirst(), {
        name: "navy-yard.com",
        recurringAmount: 1400,
        autoRenew: false,
        nextDue: "2025-03-01",
      });

      const past = yield* read.query.invoices.findMany({ orderBy: { number: "asc" } });
      assert.deepStrictEqual(
        Array.map(past, ({ number, status, total }) => `${number} ${status} ${total}`),
        ["#2 unpaid 3400", "H-1 paid 2499", "H-3 paid 1000", "H-4 refunded 1000", "H-5 paid 1000"],
      );
      const paid = yield* read.query.transactions.findMany({ orderBy: { amount: "asc" } });
      assert.includeMembers(
        Array.map(paid, ({ amount, gateway }) => `${amount} ${gateway}`),
        ["-1000 Stripe", "400 Stripe", "1000 Stripe", "1000 BankTransfer", "2499 Stripe"],
      );

      World.isWith(yield* read.query.affiliates.findFirst(), { customerId: grace?.id, carried: 9000 });
      World.isWith(yield* read.query.articles.findFirst(), { readers: "everyone", views: 12 });
      const asked = yield* read.query.tickets.findMany({
        with: { replies: { orderBy: { createdAt: "asc" }, with: { attachments: true } } },
        orderBy: { number: "asc" },
      });
      World.isWith(asked[0], { serviceId: small?.id, status: "open" });
      World.isWith(asked[1], { customerId: null, guestEmail: "alan@pilot.example" });
      assert.deepEqual(
        Array.map(asked[0]?.replies ?? [], ({ attachments, author, internal, message }) => [
          message,
          author,
          internal,
          Array.map(attachments, ({ name }) => name),
        ]),
        [
          ["It takes ten seconds.", "customer", false, ["slow.png"]],
          ["We look.", "staff", false, []],
          ["The disk.", "staff", true, []],
          ["Look at the disk.", "staff", true, []],
        ],
      );
    }),
  );

  it.effect("leaves what is in another currency to whoever checks the files", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request) =>
        pathOf(request.url) === "clients/1"
          ? json({ data: { ...clients[0], balance_currency_id: 2 } })
          : honest(request),
      );
      assert.include(linesOf((yield* readHere(http)).files["customers"])[1], "6.2 JPY");
    }),
  );

  it.effect("waits as long as it is told to when it has asked too often", () =>
    Effect.gen(function* () {
      const limits = { left: 1 };
      const { http, received } = yield* simulate((request) => {
        if (limits.left === 0) return honest(request);
        limits.left = 0;
        const error = { code: "rate_limited", message: "Too many requests." };
        return { ...json({ error }, 429), headers: { "retry-after": "7" } };
      });
      const reading = yield* Effect.forkChild(readHere(http));
      yield* TestClock.adjust("6 seconds");
      assert.lengthOf(yield* received, 1);
      yield* TestClock.adjust("1 second");
      assert.include(Record.keys((yield* Fiber.join(reading)).files), "customers");
    }),
  );

  it.effect("names what its key may not do, and never repeats the key", () =>
    Effect.gen(function* () {
      const error = { code: "insufficient_scope", message: "API key lacks the required scope Financial/GetCoupons." };
      const { http } = yield* simulate((request) =>
        pathOf(request.url) === "financial/coupons" ? json({ error }, 403) : honest(request),
      );
      World.isWith(yield* Effect.flip(readHere(http)), {
        reason: "Refused",
        detail: `financial/coupons: ${error.message}`,
      });
    }),
  );

  it.effect("does not go on with a list from which something is missing", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request) =>
        pathOf(request.url) === "clients" ? json({ data: clients, meta: { total: 3 } }) : honest(request),
      );
      World.isWith(yield* Effect.flip(readHere(http)), { reason: "Unreachable" });
    }),
  );
});
