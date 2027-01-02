/** The other system answers here as its public reference says. No real one was ever asked. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, type Layer, Option, Order, Record, Schema, String, Struct } from "effect";

import { ImportPlan } from "#domain/Imports";
import { Database } from "#server/database/Database";
import * as Imports from "#server/Imports";
import type { Http } from "#server/modules/Http";

import { addAdmin } from "../support/desk.ts";
import { json, type Received, simulate } from "../support/http.ts";
import { linesOf, readFrom } from "../support/readers.ts";
import * as World from "../support/world.ts";

type Entry = Readonly<Record<string, Schema.Json>>;

const settings = { company: "", address: "https://billing.example.com/panel", identifier: "a user", secret: "a key" };

const companies = [{ id: 1, name: "Harbour Hosting" }];

const person = (id: number, values: Entry) => ({
  id,
  user_id: null,
  contact_type: "primary",
  first_name: "Grace",
  last_name: "Hopper",
  company: null,
  email: "grace@navy.example",
  address1: "1 Harbour Road",
  address2: null,
  city: "New York",
  state: "NY",
  zip: "10001",
  country: "US",
  ...values,
});

const clients = [
  {
    ...person(1, { company: "Hopper & Daughters" }),
    contact_id: 11,
    group_name: "General",
    status: "active",
    date_added: "2020-01-01 02:00:00",
    settings: { default_currency: "USD", language: "en_us", tax_id: null, tax_exempt: "false" },
  },
  {
    ...person(2, {
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@engine.example",
      address1: "1-1 Chiyoda",
      city: "Tokyo",
      state: null,
      zip: "100-0001",
      country: "JP",
    }),
    contact_id: 21,
    group_name: "General",
    status: "inactive",
    date_added: "2021-03-01 12:00:00",
    settings: [
      { key: "default_currency", value: "JPY" },
      { key: "language", value: "ja_jp" },
      { key: "tax_exempt", value: "true" },
    ],
  },
];

const contacts: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  1: [
    person(11, { client_id: 1 }),
    person(12, { client_id: 1, contact_type: "billing", email: "books@navy.example", user_id: 9 }),
  ],
  2: [person(21, { client_id: 2, email: "ada@engine.example" })],
};

const price = (values: Entry) => ({
  term: 1,
  period: "month",
  price: "10.0000",
  price_renews: null,
  price_transfer: null,
  setup_fee: "5.0000",
  cancel_fee: "0.0000",
  currency: "USD",
  ...values,
});

const packages: ReadonlyArray<Entry> = [
  {
    id: 1,
    name: "Small",
    description: "",
    description_html: "<p>A <b>small</b> one.</p>",
    module_id: 3,
    taxable: 1,
    single_term: 0,
    status: "active",
    meta: { package: "starter" },
    groups: [{ id: 1, name: "Hosting", type: "standard" }],
    pricing: [price({}), price({ term: 1, period: "year", price: "50.0000", price_renews: "100.0000" })],
  },
  {
    id: 2,
    name: "More space",
    description: "",
    module_id: null,
    taxable: 0,
    status: "active",
    meta: [],
    groups: [{ id: 2, name: "Extras", type: "addon" }],
    pricing: [price({ price: "2.0000", setup_fee: "0.0000" })],
  },
  {
    id: 9,
    name: ".com",
    module_id: 4,
    status: "active",
    meta: [],
    groups: [{ id: 3, name: "TLDs", type: "standard" }],
    pricing: [
      price({
        period: "year",
        price: "12.0000",
        price_renews: "14.0000",
        price_transfer: "11.0000",
        setup_fee: "0.0000",
      }),
    ],
  },
];

const service = (id: number, values: Entry) => ({
  id,
  parent_service_id: null,
  client_id: 1,
  module_row_id: 30,
  qty: 1,
  override_price: null,
  override_currency: null,
  status: "active",
  suspension_reason: null,
  date_added: "2020-01-01 12:00:00",
  date_renews: "2025-02-01 05:00:00",
  date_canceled: null,
  fields: [],
  package: packages[0] ?? {},
  package_pricing: { ...price({}), package_id: 1 },
  options: [],
  name: "navy.example",
  ...values,
});

const services: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  1: [
    service(1, {
      qty: 2,
      fields: [
        { key: "cpanel_domain", value: "navy.example", encrypted: 0 },
        { key: "cpanel_username", value: "navy", encrypted: 0 },
        { key: "cpanel_password", value: "x1y2", encrypted: 1 },
      ],
      options: [{ id: 1 }],
    }),
    service(2, {
      parent_service_id: 1,
      package: packages[1] ?? {},
      package_pricing: { ...price({ price: "2.0000" }), package_id: 2 },
      date_canceled: "2025-02-01 05:00:00",
    }),
    service(3, { status: "canceled", date_canceled: "2021-05-01 12:00:00", module_row_id: 0 }),
    service(4, {
      name: "navy-yard.com",
      fields: [{ key: "domain", value: "Navy-Yard.com", encrypted: 0 }],
      package: packages[2] ?? {},
      package_pricing: { ...price({ period: "year", price: "12.0000" }), package_id: 9 },
      date_renews: "2025-03-01 05:00:00",
    }),
  ],
};
const renewals: Readonly<Record<string, number>> = { 1: 20.5, 2: 2, 4: 14 };

const item = (values: Entry) => ({
  id: 1,
  service_id: null,
  description: "Small",
  qty: "1.0000",
  amount: "10.0000",
  subtotal: "10.0000",
  tax_total: 0,
  ...values,
});

const invoice = (id: number, values: Entry) => ({
  id,
  client_id: 1,
  id_code: `H-${id}`,
  status: "active",
  currency: "USD",
  date_billed: "2025-01-14 05:00:00",
  date_due: "2025-02-01 05:00:00",
  date_closed: null,
  subtotal: "10.0000",
  total: "10.0000",
  tax_total: 0,
  taxes: [],
  note_public: null,
  line_items: [item({})],
  ...values,
});

const invoices: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  1: [
    invoice(1, {
      date_billed: "2024-12-18 12:00:00",
      date_closed: "2024-12-20 12:00:00",
      total: "23.8000",
      tax_total: "3.8000",
      taxes: [{ id: 1, name: "VAT", amount: "19.0000", level: 1 }],
      line_items: [item({ qty: "2.0000", subtotal: "20.0000", tax_total: "3.8000" })],
    }),
    invoice(2, {
      total: "34.5000",
      line_items: [
        item({ service_id: 1, subtotal: "20.5000" }),
        item({ service_id: 4, description: "navy-yard.com", subtotal: "14.0000" }),
      ],
    }),
    invoice(3, { status: "draft" }),
    invoice(4, { status: "proforma" }),
    invoice(5, { status: "void" }),
  ],
  2: [
    invoice(6, {
      client_id: 2,
      currency: "JPY",
      date_closed: "2024-11-02 12:00:00",
      date_billed: "2024-11-01 12:00:00",
      total: "1000.0000",
      line_items: [item({ subtotal: "1000.0000" })],
    }),
  ],
};

const transaction = (id: number, values: Entry) => ({
  id,
  client_id: 1,
  amount: "30.0000",
  currency: "USD",
  type: "cc",
  gateway_id: 5,
  transaction_id: `PAY-${id}`,
  status: "approved",
  date_added: "2024-12-20 12:00:00",
  ...values,
});
const transactions = [
  transaction(1, {}),
  transaction(2, {
    client_id: 2,
    amount: "1000.0000",
    currency: "JPY",
    type: "other",
    gateway_id: null,
    date_added: "2024-11-02 12:00:00",
  }),
];
const applied: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  1: [{ invoice_id: 1, amount: "23.8000" }],
  2: [{ invoice_id: 6, amount: "1000.0000" }],
};

const quotations: ReadonlyArray<Entry> = [
  {
    id: 1,
    title: "A bigger one",
    status: "pending",
    currency: "USD",
    notes: "Until then.",
    private_notes: "Call first.",
    date_created: "2025-01-10 12:00:00",
    date_expires: "2025-02-10 12:00:00",
    line_items: [{ description: "Maintenance\nAt night", qty: "3.0000", amount: "20.0000", tax: 1 }],
  },
  { id: 2, title: "An old one", status: "invoiced", line_items: [] },
];

const option = (id: number, values: Entry) => ({
  id,
  label: "Memory",
  name: "ram",
  type: "select",
  addable: 1,
  hidden: 0,
  values: [
    { id: 1, name: "1 GB", value: "1", status: "active", pricing: [price({ price: "0.0000", setup_fee: "0.0000" })] },
    { id: 2, name: "2 GB", value: "2", status: "active", pricing: [price({ price: "3.0000", setup_fee: "0.0000" })] },
  ],
  ...values,
});
const options: ReadonlyArray<Entry> = [
  option(1, {}),
  option(2, { label: "A wish", name: "wish", type: "textarea", values: [] }),
];

const coupon = (id: number, values: Entry) => ({
  id,
  code: "HARBOUR",
  used_qty: 2,
  max_qty: 10,
  start_date: null,
  end_date: null,
  status: "active",
  recurring: 1,
  internal_use_only: 0,
  amounts: [
    { currency: "USD", amount: "10.0000", type: "percent" },
    { currency: "JPY", amount: "10.0000", type: "percent" },
  ],
  packages: [{ package_id: 1 }],
  ...values,
});
const coupons = [
  coupon(1, {}),
  coupon(2, { code: "OVER", end_date: "2024-01-01 00:00:00" }),
  coupon(3, { code: "STAFF", internal_use_only: 1, amounts: [{ currency: "USD", amount: "3.0000", type: "amount" }] }),
];

const reply = (id: number, values: Entry) => ({
  id,
  type: "reply",
  details: "It takes ten seconds.",
  staff_id: null,
  client_id: null,
  date_added: "2025-01-10 14:00:00",
  attachments: [],
  ...values,
});
const tickets: ReadonlyArray<Entry> = [
  {
    id: 1,
    code: 814_003,
    client_id: 1,
    service_id: 1,
    email: null,
    department_name: "Help desk",
    summary: "It is slow",
    priority: "emergency",
    status: "awaiting_reply",
    replies: [
      reply(1, { client_id: 1, attachments: [{ id: 1, name: "slow.png" }] }),
      reply(2, { staff_id: 7, details: "We look.", date_added: "2025-01-10 15:00:00" }),
      reply(3, { staff_id: 7, type: "note", details: "The disk.", date_added: "2025-01-10 16:00:00" }),
      reply(4, { staff_id: 7, type: "log", details: "The status has been changed." }),
    ],
  },
  {
    id: 2,
    code: 814_004,
    client_id: null,
    service_id: null,
    email: "alan@pilot.example",
    department_name: "Help desk",
    summary: "A question",
    priority: "low",
    status: "in_progress",
    replies: [reply(5, {})],
  },
];

/** What is found by the ID that the question names. */
const among = (entries: ReadonlyArray<Entry>, id: string | null): Schema.Json =>
  Option.getOrElse(
    Array.findFirst(entries, (entry) => id !== null && entry["id"] === Number(id)),
    () => false,
  );

const everyOf = (entries: Readonly<Record<string, ReadonlyArray<Entry>>>) => Array.flatten(Record.values(entries));

const atOnce = 1;

const answers = ({ searchParams: asked }: URL): Readonly<Record<string, () => Schema.Json>> => {
  const id = (name: string) => asked.get(name);
  const ofClient = (entries: Readonly<Record<string, ReadonlyArray<Entry>>>): Schema.Json =>
    entries[id("client_id") ?? ""] ?? false;
  const part = (entries: ReadonlyArray<Entry>): Schema.Json => {
    const from = (Number(asked.get("page")) - 1) * atOnce;
    return from < entries.length ? entries.slice(from, from + atOnce) : false;
  };
  const ofStatus = Array.filter(tickets, ({ status }) => (status === "closed") === (asked.get("status") === "closed"));
  const support = "support_manager.support_manager_";
  return {
    "companies/getAll": () => companies,
    "companies/getSettings": () => [
      { key: "default_currency", value: "USD" },
      { key: "language", value: "en_us" },
      { key: "timezone", value: "America/New_York" },
    ],
    "currencies/getAll": () => [
      { code: "USD", exchange_rate: "1.000000", precision: 2 },
      { code: "JPY", exchange_rate: "150.000000", precision: 0 },
    ],
    "client_groups/getAll": () => [{ id: 1, name: "General" }],
    "taxes/getAll": () => [
      { id: 1, level: 1, name: "Sales tax", amount: "4.0000", country: "US", state: "NY", status: "active" },
      { id: 2, level: 1, name: "Old", amount: "1.0000", country: "US", state: null, status: "inactive" },
    ],
    "staff/getAll": () => [{ id: 7, first_name: "Ada", last_name: "" }],
    "gateway_manager/getAll": () => [{ id: 5, name: "Stripe", class: "stripe" }],
    "module_manager/getAll": () => [{ id: 3 }, { id: 4 }],
    "module_manager/get": () =>
      id("module_id") === "3"
        ? { id: 3, class: "cpanel", rows: [{ id: 30, meta: { server_name: "One", host_name: "one.example.net" } }] }
        : { id: 4, class: "namesilo", rows: [] },
    "plugin_manager/isInstalled": () => asked.get("dir") !== "unknown",
    "clients/getListCount": () => clients.length,
    "clients/getList": () => part(Array.map(clients, Struct.pick(["id", "email"]))),
    "clients/get": () => among(clients, id("client_id")),
    "clients/getNoteList": () =>
      id("client_id") === "1" ? [{ id: 1, title: "Careful", description: "She knows more." }] : false,
    "clients/getCustomFieldValues": () =>
      id("client_id") === "1" ? [{ id: 1, name: "Colour", value: "blue" }] : false,
    "contacts/getAll": () => ofClient(contacts),
    "contacts/getNumbers": () => (id("contact_id") === "11" ? [{ id: 1, number: "+1.2125550100" }] : false),
    "transactions/getTotalCredit": () => (id("client_id") === "1" ? 6.2 : 0),
    "accounts/getAllCcByClient": () =>
      id("client_id") === "1"
        ? [
            { id: 1, gateway_id: 5, reference_id: "pm_one", client_reference_id: "cus_one" },
            { id: 2, gateway_id: null, reference_id: null, client_reference_id: null },
          ]
        : [],
    "accounts/getAllAchByClient": () => [],
    "services/getAllByClient": () => ofClient(services),
    "services/get": () => among(everyOf(services), id("service_id")),
    "services/getRenewalPrice": () => renewals[id("service_id") ?? ""] ?? 0,
    "invoices/getAll": () => ofClient(invoices),
    "invoices/get": () => among(everyOf(invoices), id("invoice_id")),
    "quotations/getAll": () => (id("client_id") === "1" ? quotations : []),
    "quotations/get": () => among(quotations, id("quotation_id")),
    "transactions/getListCount": () => transactions.length,
    "transactions/getList": () => part(transactions),
    "transactions/getApplied": () => applied[id("transaction_id") ?? ""] ?? false,
    "packages/getAll": () => Array.map(packages, Struct.pick(["id"])),
    "packages/get": () => among(packages, id("package_id")),
    "package_groups/getAll": () => [
      { id: 1, type: "standard" },
      { id: 2, type: "addon" },
    ],
    "package_groups/get": () => ({ id: 2, type: "addon", parents: [{ id: 1, name: "Hosting" }] }),
    "package_option_groups/getAll": () => [{ id: 1, name: "Sizes" }],
    "package_option_groups/getAllPackageIds": () => [{ id: 1 }],
    "package_option_groups/getAllOptions": () => Array.map(options, Struct.pick(["id"])),
    "package_options/get": () => among(options, id("option_id")),
    "coupons/getListCount": () => coupons.length,
    "coupons/getList": () => part(Array.map(coupons, Struct.pick(["id"]))),
    "coupons/get": () => among(coupons, id("coupon_id")),
    "domains.domains_tlds/getAll": () => [
      { id: 1, tld: ".com", package_id: 9, module_id: 4, epp_code: 1, id_protection: 1 },
    ],
    "domains.domains_domains/getRegistrationDate": () => "2020-03-01 12:00:00",
    "domains.domains_domains/getExpirationDate": () => "2025-03-01 12:00:00",
    "order.order_affiliates/getAll": () => [
      { id: 4, client_id: 1, code: "navy", status: "active", date_added: "2022-01-01 12:00:00" },
    ],
    "order.order_affiliate_settings/getSettings": () => [{ key: "total_available", value: "90.0000" }],
    [`${support}departments/getAll`]: () => [{ id: 1, name: "Help desk", status: "visible" }],
    [`${support}tickets/getListCount`]: () => ofStatus.length,
    [`${support}tickets/getList`]: () => part(ofStatus),
    [`${support}tickets/get`]: () => among(tickets, id("ticket_id")),
    [`${support}kb_categories/getAll`]: () => [
      { id: 1, parent_id: null, name: "Mail", access: "public" },
      { id: 2, parent_id: 1, name: "Telephones", access: "private" },
    ],
    [`${support}kb_articles/getAll`]: () =>
      id("category_id") === "1" || id("category_id") === "2"
        ? [{ id: 5, access: "public" }]
        : id("category_id") === null
          ? [{ id: 6, access: "staff" }]
          : false,
    [`${support}kb_articles/getContent`]: () => [
      { lang: "de_de", title: "Ein Postfach", body: "Öffnen.", content_type: "text" },
      { lang: "en_us", title: `A mailbox ${id("article_id")}`, body: "<p>Open the <b>settings</b>.</p>" },
    ],
    [`${support}responses/getAllCategories`]: () =>
      id("category_id") === null
        ? [{ id: 1, name: "Hello" }]
        : id("category_id") === "1"
          ? [{ id: 2, name: "Bye" }]
          : [],
    [`${support}responses/getAll`]: () => [{ id: 1, name: "Thanks", details: "Thank you." }],
  };
};

const methodOf = ({ pathname }: URL): string => String.slice("/panel/api/".length, -".json".length)(pathname);

const honest = ({ url }: Received) => {
  const answer = answers(url)[methodOf(url)];
  return answer === undefined
    ? json({ message: "The requested resource does not exist." }, 404)
    : json({ response: answer() });
};

const readHere = (http: Layer.Layer<Http>, more: Entry = {}) => readFrom("blesta", { ...settings, ...more }, http);

layer(World.layer)("The reader of Blesta", (it) => {
  it.effect("reads all of it into files that can be taken over as they are", () =>
    Effect.gen(function* () {
      yield* addAdmin("Ada");
      const { http, received } = yield* simulate(honest);
      const {
        files: { methods, ...files },
        plan,
        told,
      } = yield* readHere(http);

      for (const { headers, isVerified, method, url } of yield* received) {
        assert.strictEqual(url.origin, "https://billing.example.com");
        assert.match(url.pathname, /^\/panel\/api\/[\w.]+\/(?:get\w*|isInstalled)\.json$/);
        assert.strictEqual(method, "GET");
        assert.isTrue(isVerified);
        assert.strictEqual(headers["blesta-api-key"], "a key");
        // Numbers of cards are only told to whoever asks for them in clear.
        assert.isFalse(url.searchParams.has("decrypt"));
      }
      assert.deepEqual(told, {
        drafts: 1,
        accepted: 1,
        attachments: 1,
        fields: 1,
        kept: 1,
        options: 1,
        unpriced: 1,
        people: 1,
        passwords: 2,
        lapsed: 1,
        conditional: 1,
        marked: 0,
      });

      // The payment provider that the tests play takes over nothing.
      assert.deepStrictEqual(linesOf(methods), ["id,customer,gateway,token", "cc-1,1,stripe,cus_one pm_one"]);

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
      World.isWith(grace, { company: "Hopper & Daughters", phone: "+12125550100", credit: 620, language: "en" });
      assert.deepStrictEqual(Array.map(grace?.contacts ?? [], Struct.get("email")), ["books@navy.example"]);
      const ada = yield* read.query.customers.findFirst({ where: { name: "Ada Lovelace" } });
      World.isWith(ada, { currency: "JPY", status: "inactive", language: "ja", taxExempt: true });

      const products = yield* read.query.products.findMany({ with: { prices: true } });
      const small = Array.findFirst(products, ({ name }) => name["en"] === "Small");
      assert.deepInclude(Option.getOrUndefined(small), { module: "cpanel", status: "draft" });
      const held = yield* read.query.services.findMany({ orderBy: { registeredOn: "asc", recurringAmount: "desc" } });
      const plan1 = Option.getOrUndefined(Array.findFirst(held, ({ username }) => username === "navy"));
      // It costs what it costs there with its options, and not what the package does.
      World.isWith(plan1, { quantity: 2, recurringAmount: 2050, domain: "navy.example", nextDue: "2025-02-01" });
      const space = Option.getOrUndefined(Array.findFirst(held, ({ parentId }) => parentId === plan1?.id));
      World.isWith(space, { recurringAmount: 200, status: "active" });
      const [end] = yield* read.query.cancelRequests.findMany();
      World.isWith(end, { serviceId: space?.id, endsOn: "2025-02-01" });
      World.isWith(Option.getOrUndefined(Array.findFirst(held, ({ status }) => status === "terminated")), {
        terminatedOn: "2021-05-01",
      });
      World.isWith(yield* read.query.domains.findFirst(), {
        name: "navy-yard.com",
        expiresOn: "2025-03-01",
        recurringAmount: 1400,
      });

      const past = yield* read.query.invoices.findMany({ orderBy: { issuedOn: "asc", number: "asc" } });
      assert.deepStrictEqual(
        Array.map(past, ({ number, proforma, status, total }) => `${number} ${proforma} ${status} ${total}`),
        [
          "H-6 null paid 1000",
          "H-1 null paid 2380",
          "H-2 null unpaid 3450",
          "H-4 H-4 unpaid 1000",
          "H-5 null cancelled 1000",
        ],
      );
      const paid = yield* read.query.transactions.findMany({ orderBy: { amount: "asc" } });
      assert.deepStrictEqual(
        Array.map(paid, ({ amount, gateway, reference }) => `${amount} ${gateway} ${reference}`),
        ["620 stripe PAY-1", "1000 other PAY-2", "2380 stripe PAY-1"],
      );

      World.isWith(yield* read.query.quotes.findFirst(), { stage: "delivered", staffNotes: "Call first." });
      World.isWith(yield* read.query.affiliates.findFirst(), { customerId: grace?.id, carried: 9000, code: "navy" });
      const articles = yield* read.query.articles.findMany({ with: { category: true } });
      assert.deepStrictEqual(
        Array.sort(
          Array.map(articles, ({ category, readers, title }) => `${title["en"]} ${category?.name["en"]} ${readers}`),
          Order.String,
        ),
        ["A mailbox 5 Mail everyone", "A mailbox 6 General nobody"],
      );

      const asked = yield* read.query.tickets.findMany({
        with: { replies: { orderBy: { createdAt: "asc" } } },
        orderBy: { number: "asc" },
      });
      World.isWith(asked[0], { number: "814003", serviceId: plan1?.id, priority: "high" });
      World.isWith(asked[1], { number: "814004", customerId: null, guestEmail: "alan@pilot.example" });
      assert.deepEqual(
        Array.map(asked[0]?.replies ?? [], ({ author, internal, message }) => [message, author, internal]),
        [
          ["It takes ten seconds.", "customer", false],
          ["We look.", "staff", false],
          ["The disk.", "staff", true],
        ],
      );
    }),
  );

  it.effect("asks for nothing that only a plugin has if that is not there", () =>
    Effect.gen(function* () {
      const { http, received } = yield* simulate((request) =>
        methodOf(request.url) === "plugin_manager/isInstalled" ? json({ response: false }) : honest(request),
      );
      const { files } = yield* readHere(http);
      assert.notInclude(Record.keys(files), "tickets");
      assert.deepStrictEqual(
        Array.filter(yield* received, ({ url }) => String.includes(".")(methodOf(url))),
        [],
      );
    }),
  );

  it.effect("wants to know which company is meant if there are several", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request) =>
        methodOf(request.url) === "companies/getAll"
          ? json({ response: [...companies, { id: 2, name: "Yard" }] })
          : honest(request),
      );
      World.isWith(yield* Effect.flip(readHere(http)), {
        reason: "Refused",
        detail: "companies/getAll: There are Harbour Hosting, Yard. Say with company which one is meant.",
      });
      yield* readHere(http, { company: "Harbour Hosting" });
    }),
  );

  it.effect("leaves an amount in another currency to whoever checks the files", () =>
    Effect.gen(function* () {
      const other = transaction(3, { currency: "EUR" });
      const { http } = yield* simulate((request) => {
        const method = methodOf(request.url);
        if (method === "transactions/getListCount") return json({ response: 1 });
        return method === "transactions/getList" ? json({ response: [other] }) : honest(request);
      });
      const { files, plan } = yield* readHere(http);
      const report = yield* Imports.perform(files, yield* Schema.decodeEffect(ImportPlan)(plan), {
        isTrial: true,
        isPartial: false,
      });
      assert.deepInclude(
        Array.flatMap(report.entries, ({ problems }) => problems),
        {
          file: "payments",
          line: 2,
          column: "amount",
          fault: { _tag: "Field", problem: { _tag: "NotLike", like: "1234.50" }, value: "30 EUR" },
        },
      );
    }),
  );

  it.effect("says that it was not let in, and never repeats the key", () =>
    Effect.gen(function* () {
      const message = "The authorization details given appear to be invalid.";
      const { http } = yield* simulate(() => json({ message }, 401));
      World.isWith(yield* Effect.flip(readHere(http)), { reason: "Refused", detail: `companies/getAll: ${message}` });
    }),
  );

  it.effect("does not go on with a list from which something is missing", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request) =>
        methodOf(request.url) === "clients/getListCount" ? json({ response: 3 }) : honest(request),
      );
      World.isWith(yield* Effect.flip(readHere(http)), { reason: "Unreachable" });
    }),
  );
});
