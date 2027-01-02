/** The other system answers here as its public reference says. No real one was ever asked. */
import { assert, layer } from "@effect/vitest";
import { hashSync } from "bcryptjs";
import { Array, Effect, type Layer, Option, Record, Schema, Struct } from "effect";

import { ImportPlan } from "#domain/Imports";
import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Imports from "#server/Imports";
import type { Http } from "#server/modules/Http";

import { addAdmin, addDepartment } from "../support/desk.ts";
import { json, type Received, simulate } from "../support/http.ts";
import { readFrom } from "../support/readers.ts";
import * as World from "../support/world.ts";

type Entry = Readonly<Record<string, Schema.Json>>;

const settings = {
  address: "https://billing.example.com/panel",
  identifier: "identifier",
  secret: "a secret",
};

const never = "0000-00-00";

const client = (id: number, values: Entry) => ({
  id: `${id}`,
  email: "grace@navy.example",
  password: hashSync("the old one", 4),
  status: "Active",
  parent_id: "0",
  firstname: "Grace",
  lastname: "Hopper",
  companyname: "",
  address1: "1 Harbour Road",
  address2: "",
  city: "New York",
  state: "New York",
  postcode: "10001",
  country: "US",
  phonenumber: "+1 212 555 0100",
  datecreated: "2020-01-01",
  notes: "",
  language: "english",
  credit: "5.00",
  taxexempt: "0",
  latefeeoveride: "1",
  overideduenotices: "0",
  currency_id: "0",
  group_name: "None",
  ...values,
});

const clients = [
  client(1, {}),
  client(2, {
    email: "alan@pilot.example",
    firstname: "Alan",
    password: "474bf122c92de249ace867a003cb7196",
    credit: "0",
  }),
];
const contact = client(3, { parent_id: "1", email: "books@navy.example", firstname: "Books", lastname: "" });

const account = {
  id: "1",
  client_id: "1",
  parent_id: "0",
  date_created: "2020-01-01",
  domain: "navy.example",
  firstpayment: "10.00",
  total: "10.00",
  billingcycle: "Monthly",
  next_due: "2025-02-01",
  autorenew: "0",
  status: "Active",
  username: "navy",
  password: "panel&password",
  notes: "",
  date_terminated: never,
  qty: "1",
  addons: "1",
  product_name: "Plan 1",
  server_name: "One",
  custom: { 7: { name: "Space", value: "10 GB" } },
  reason_suspend: "",
};

const addon = {
  id: "1",
  name: "Extra Backup Space",
  billingcycle: "Monthly",
  recurring_amount: "2.00",
  status: "Active",
  next_due: "2025-02-01",
};

const domain = {
  id: "1",
  client_id: "1",
  name: "Navy-Yard.com",
  date_created: "2020-03-01",
  firstpayment: "12.00",
  recurring_amount: "12.00",
  period: "1",
  expires: "2025-03-01",
  status: "Active",
  next_due: "2025-03-01",
  idprotection: "1",
  nameservers: ["ns1.example.net", "ns2.example.net", "", ""],
  autorenew: "1",
  notes: "",
};

const invoice = (id: number, values: Entry) => ({
  id: `${id}`,
  paid_id: "",
  status: "Unpaid",
  client_id: "1",
  date: "2025-01-14",
  duedate: "2025-02-01",
  datepaid: `${never} 00:00:00`,
  subtotal: "10.00",
  credit: "0.00",
  tax: "0.00",
  taxrate: "0.00",
  tax2: "0.00",
  taxrate2: "0.00",
  total: "10.00",
  notes: "",
  items: [],
  gateway: "PayPal",
  ...values,
});

const item = (values: Entry) => ({ type: "Other", item_id: "0", description: "", taxed: "0", qty: "1", ...values });

const invoices = [
  invoice(1, {
    paid_id: "2024-1",
    status: "Paid",
    date: "2024-12-18",
    datepaid: "2024-12-20 10:00:00",
    subtotal: "20.00",
    tax: "3.80",
    taxrate: "19.00",
    credit: "3.80",
    total: "20.00",
    items: [item({ invoice_id: "1", description: "Plan 1", amount: "10.00", qty: "2", linetotal: 20, taxed: "1" })],
  }),
  invoice(2, {
    subtotal: "12.00",
    items: [
      item({ invoice_id: "2", type: "Hosting", item_id: "1", description: "Plan 1", amount: "10.00", linetotal: 10 }),
      item({ invoice_id: "2", type: "Addon", item_id: "1", description: "Space", amount: "2.00", linetotal: 2 }),
    ],
  }),
  invoice(3, { status: "Draft" }),
];

const transactions = [
  {
    in: "20.00",
    out: "0.00",
    id: "1",
    date: "2024-12-20 10:00:00",
    description: "",
    fee: "0.60",
    module: "PayPal",
    client_id: "1",
    trans_id: "PAY-1",
    invoice_id: "1",
  },
];

const ticket = {
  ticket: {
    id: "17",
    date: "2025-01-10 09:00:00",
    ticket_number: "814003",
    client_id: "0",
    name: "Somebody",
    email: "somebody@example.net",
    subject: "What does it cost?",
    body: "Do you have &quot;more&quot;?",
    status: "Client-Reply",
    type: "Client",
    deptname: "Support",
  },
  replies: [{ id: "23", name: "Ada", date: "2025-01-10 10:00:00", body: "We do.", type: "Admin" }],
  attachments: [],
  notes: [{ id: "1", name: "Ada", date: "2025-01-10 09:30:00", note: "Be kind." }],
};

const estimate = {
  id: "1",
  status: "Sent",
  subject: "Server maintenance [hours]",
  client_id: "1",
  date_created: "2023-08-10",
  date_expires: "2029-08-17",
  notes: "",
  notes_private: "Call first.",
  items: [{ id: "1", description: "Maintenance\nAt night", amount: "20.00", taxed: "0", qty: "3", linetotal: 60 }],
};
const estimates = [estimate, { ...estimate, id: "2", status: "Invoiced" }];

const answers = (asked: URLSearchParams): Option.Option<Entry> => {
  const id = asked.get("id");
  /** Two of them come at once, whatever is asked for. */
  const part = (name: string, all: ReadonlyArray<Schema.Json>) => {
    const page = Number(asked.get("page"));
    return {
      [name]: all.slice(page * 2, page * 2 + 2),
      sorter: {
        perpage: 2,
        totalpages: Math.ceil(all.length / 2),
        sorterrecords: `${all.length}`,
        sorterpage: page + 1,
      },
    };
  };
  const byId = (all: ReadonlyArray<Entry>): Schema.Json =>
    Option.getOrElse(
      Array.findFirst(all, (one) => one["id"] === id),
      () => ({}),
    );
  const known: Readonly<Record<string, () => Entry>> = {
    getCurrencies: () => ({ main: { id: 0, code: "USD" }, currencies: [{ id: "1", code: "EUR" }] }),
    getClients: () => part("clients", Array.map(clients, Struct.pick(["id", "email"]))),
    getClientDetails: () => ({ client: byId(clients) }),
    getClientContacts: () => part("contacts", id === "1" ? [Struct.pick(contact, ["id", "email"])] : []),
    getClientContact: () => ({ client: contact }),
    getAccounts: () => part("accounts", [{ id: "1", name: "Plan 1" }]),
    getAccountDetails: () => ({ details: account, cancel_request: { id: "25", status: "Active" } }),
    getAccountAddons: () => ({ account_addons: [addon] }),
    getDomains: () => part("domains", [{ id: "1", module: "namesilo" }]),
    getDomainDetails: () => ({ details: domain }),
    getInvoices: () => part("invoices", Array.map(invoices, Struct.pick(["id"]))),
    getInvoiceDetails: () => ({ invoice: byId(invoices), transactions: [] }),
    getTransactions: () => part("transactions", transactions),
    getTickets: () => part("tickets", [{ id: "17", ticket_number: "814003" }]),
    getTicketDetails: () => (id === "814003" ? ticket : {}),
    getEstimates: () => ({ estimates: Array.map(estimates, Struct.pick(["id", "status"])), totalpages: 1 }),
    getEstimateDetails: () => ({ estimate: byId(estimates) }),
    getAffiliates: () => part("affiliates", [{ id: "4", client_id: "1", date_created: "2023-04-20 17:48:19" }]),
    getAffiliate: () => ({
      affiliate: { id: "4", client_id: "1", balance: "90.00" },
      clients: [{ aff_id: "4", client_id: "1", date: "2017-07-31 08:38:38" }],
    }),
    getCountryTaxDetails: () =>
      asked.get("country") === "US"
        ? { taxes: { L1: { type: "L1", name: "Sales tax", rate: "4.00", country: "US" } } }
        : { taxes: [] },
    getKBCategories: () => ({
      categories: {
        categories: [
          { id: "2", parent_cat: "1", name: "Telephones" },
          { id: "1", parent_cat: "0", name: "Mail" },
        ],
      },
    }),
    getKBCategoryArticles: () => ({
      articles: id === "2" ? [{ id: "20", title: "A mailbox", body: "Open the ..." }] : [],
    }),
    getKBArticle: () => ({
      article: {
        id: "20",
        title: "A mailbox",
        body: "<p>Open the <b>settings</b>.</p>",
        registered: "1",
        views: "7",
        upvotes: "2",
        downvotes: "0",
      },
    }),
  };
  return Option.map(Record.get(known, asked.get("call") ?? ""), (answer) => answer());
};

const askedIn = ({ body }: Received) => new URLSearchParams(body);
const honest = (received: Received) =>
  Option.match(answers(askedIn(received)), {
    onNone: () => json({ success: false, error: ["It has no such function."] }),
    onSome: (answer) => json({ success: true, ...answer }),
  });

const readHere = (http: Layer.Layer<Http>) => readFrom("hostbill", settings, http);

layer(World.layer)("The reader of HostBill", (it) => {
  it.effect("reads all of it into files that can be taken over as they are", () =>
    Effect.gen(function* () {
      yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* addDepartment("Support");
      yield* addAdmin("Ada");
      const { http, received } = yield* simulate(honest);
      const { files, plan, told } = yield* readHere(http);

      for (const request of yield* received) {
        assert.strictEqual(request.url.href, "https://billing.example.com/panel/admin/api.php");
        assert.isTrue(request.isVerified);
        const asked = askedIn(request);
        assert.match(asked.get("call") ?? "", /^get/);
        assert.deepEqual([asked.get("api_id"), asked.get("api_key")], ["identifier", "a secret"]);
      }
      assert.deepEqual(told, {
        drafts: 1,
        accepted: 1,
        attachments: 0,
        options: 1,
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
      World.isWith(grace, { phone: "+12125550100", lateFeeExempt: true, credit: 500, currency: "USD" });
      assert.deepStrictEqual(Array.map(grace?.contacts ?? [], Struct.get("name")), ["Books"]);

      const [quote, ...others] = yield* read.query.quotes.findMany({ with: { items: true } });
      assert.lengthOf(others, 0);
      World.isWith(quote, { stage: "delivered", customerId: grace?.id, staffNotes: "Call first." });
      World.isWith(quote?.items[0], { description: "Maintenance", details: "At night", quantity: 3, unitPrice: 2000 });
      World.isWith(yield* read.query.affiliates.findFirst(), { customerId: grace?.id, carried: 9000 });
      assert.isAbove(yield* read.$count(tables.referrals), 0);
      const [article] = yield* read.query.articles.findMany({ with: { category: true } });
      World.isWith(article, { body: { en: "Open the settings." }, readers: "customers", views: 7, useful: 2 });
      World.isWith(article?.category, { name: { en: "Telephones" } });
      World.isWith(yield* read.query.taxRules.findFirst(), { country: "US", area: null, level: 1, rate: 4000 });
      const services = yield* read.query.services.findMany({ orderBy: { recurringAmount: "desc" } });
      World.isWith(services[0], { domain: "navy.example", username: "navy", recurringAmount: 1000 });
      const [end] = yield* read.query.cancelRequests.findMany();
      World.isWith(end, { serviceId: services[0]?.id, endsOn: "2025-02-01" });
      World.isWith(services[1], { parentId: services[0]?.id, recurringAmount: 200, registeredOn: "2020-01-01" });
      const [navy] = yield* read.query.domains.findMany();
      World.isWith(navy, { name: "navy-yard.com", expiresOn: "2025-03-01" });

      const [paid, open] = yield* read.query.invoices.findMany({ orderBy: { issuedOn: "asc" } });
      World.isTaxed(paid, 380, { number: "2024-1", status: "paid", total: 2380, paidOn: "2024-12-20" });
      World.isWith(open, { number: "2", proforma: "2", isFinal: false, status: "unpaid", total: 1200 });

      const [asked] = yield* read.query.tickets.findMany({ with: { replies: { orderBy: { createdAt: "asc" } } } });
      World.isWith(asked, { number: "814003", customerId: null, guestEmail: "somebody@example.net", status: "open" });
      assert.deepEqual(
        Array.map(asked?.replies ?? [], ({ author, internal, message }) => [message, author, internal]),
        [
          ['Do you have "more"?', "guest", false],
          ["Be kind.", "staff", true],
          ["We do.", "staff", false],
        ],
      );
    }),
  );

  it.effect("says that it was not let in, and never repeats the secret", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate(() => json({ success: false, error: ["Wrong API key"] }));
      const error = yield* Effect.flip(readHere(http));
      World.isWith(error, { reason: "Refused", detail: "getCurrencies: Wrong API key" });
    }),
  );

  it.effect("does not go on with a list from which something is missing", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request) =>
        askedIn(request).get("call") === "getClients"
          ? json({ success: true, clients: [clients[0] ?? null], sorter: { totalpages: 1, sorterrecords: 2 } })
          : honest(request),
      );
      const error = yield* Effect.flip(readHere(http));
      World.isWith(error, { reason: "Unreachable" });
    }),
  );
});
