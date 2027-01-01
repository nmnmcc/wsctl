/** The other system answers here as its public reference says. No real one was ever asked. */
import { assert, layer } from "@effect/vitest";
import { hashSync } from "bcryptjs";
import { Array, Effect, type Layer, Option, Record, Schema, Stream, String } from "effect";
import { Base64 } from "effect/encoding";

import { allRights } from "#domain/ContactRights";
import { ImportPlan } from "#domain/Imports";
import { Database } from "#server/database/Database";
import * as Imports from "#server/Imports";
import type { Http } from "#server/modules/Http";

import { addAdmin } from "../support/desk.ts";
import { json, type Received, simulate } from "../support/http.ts";
import { readFrom } from "../support/readers.ts";
import * as World from "../support/world.ts";

type Entry = Readonly<Record<string, Schema.Json>>;

const settings = {
  address: "https://billing.example.com/panel",
  identifier: "identifier",
  secret: "a secret",
  accessKey: "a key",
};

const never = "0000-00-00 00:00:00";

const client = {
  id: 1,
  firstname: "Grace",
  lastname: "Hopper",
  companyname: "Hopper &amp; Daughters",
  email: "grace@navy.example",
  status: "Active",
};

const details = {
  ...client,
  address1: "1 Harbour Road",
  address2: "",
  city: "New York",
  state: "New York",
  postcode: "10001",
  countrycode: "US",
  phonenumber: "2125550100",
  phonenumberformatted: "+1.2125550100",
  tax_id: "",
  currency_code: "USD",
  groupid: 1,
  notes: "",
  credit: "5.00",
  taxexempt: false,
  latefeeoveride: true,
  overideduenotices: false,
  separateinvoices: false,
  disableautocc: false,
  overrideautoclose: false,
  email_verified: true,
  language: "",
  defaultgateway: "",
  customfields: [{ id: 1, value: "blue" }],
  users: {
    user: [
      { id: 1, name: "Grace Hopper", email: "grace@navy.example", is_owner: true },
      { id: 2, name: "Alan", email: "alan@navy.example", is_owner: false },
      { id: 3, name: "Jean", email: "jean@navy.example", is_owner: false },
    ],
  },
};

/** What an amount is for each cycle, of which those that are not offered have none. */
const costs = (amounts: Entry) => ({
  USD: {
    prefix: "$",
    suffix: " USD",
    msetupfee: "0.00",
    asetupfee: "0.00",
    monthly: "-1.00",
    quarterly: "-1.00",
    semiannually: "-1.00",
    annually: "-1.00",
    biennially: "-1.00",
    triennially: "-1.00",
    ...amounts,
  },
});

const space = {
  id: 1,
  name: "disk|Space",
  type: "1",
  minqty: 0,
  maxqty: 0,
  options: {
    option: [
      { id: 1, name: "5 GB", rawName: "5|5 GB", recurring: 0, required: null, pricing: costs({ monthly: "0.00" }) },
      { id: 2, name: "20 GB", rawName: "20|20 GB", recurring: 0, required: null, pricing: costs({ monthly: "3.00" }) },
    ],
  },
};

const products = [
  {
    pid: 1,
    gid: 4,
    type: "hostingaccount",
    name: "Plan 1",
    slug: "plan-1",
    description: "<p>For <b>small</b> sites:</p><ul><li>Mail &amp; web</li></ul>",
    module: "cpanel",
    paytype: "recurring",
    allowqty: 0,
    quantity_available: 0,
    pricing: costs({ monthly: "10.00", annually: "100.00", asetupfee: "5.00" }),
    customfields: {
      customfield: [{ id: 2, name: "Root password", description: "As you like it", required: "on" }],
    },
    configoptions: {
      configoption: [
        space,
        {
          id: 2,
          name: "Addresses",
          type: "4",
          minqty: 1,
          maxqty: 0,
          options: { option: [{ id: 5, name: "address", rawName: null, pricing: costs({ monthly: "2.00" }) }] },
        },
        {
          id: 3,
          name: "Backups",
          type: "3",
          minqty: 0,
          maxqty: 0,
          options: { option: [{ id: 6, name: "Every day", rawName: null, pricing: costs({ monthly: "1.00" }) }] },
        },
        {
          id: 4,
          name: "Cores",
          type: "2",
          minqty: 0,
          maxqty: 0,
          // What one is called is the ID of the other.
          options: {
            option: [
              { id: 8, name: "7", rawName: null, pricing: costs({ monthly: "0.00" }) },
              { id: 7, name: "8", rawName: null, pricing: costs({ monthly: "0.00" }) },
            ],
          },
        },
      ],
    },
  },
  {
    pid: 2,
    gid: 5,
    type: "other",
    name: "Advice",
    description: "By the hour.",
    module: "",
    paytype: "onetime",
    allowqty: 2,
    quantity_available: 3,
    pricing: costs({ monthly: "80.00" }),
    customfields: { customfield: [] },
    configoptions: { configoption: [space] },
  },
];

const extension = (tld: string, values: Entry) => ({
  tld,
  categories: ["Popular"],
  addons: { dns: false, email: false, idprotect: false },
  group: "",
  register: { 1: "14.95" },
  transfer: { 1: "15.95" },
  renew: { 1: "16.95" },
  grace_period: null,
  redemption_period: null,
  ...values,
});

const service = {
  id: "1",
  qty: "1",
  clientid: "1",
  pid: "1",
  regdate: "2020-01-01",
  name: "Plan 1",
  groupname: "Shared",
  domain: "navy.example",
  dedicatedip: "",
  servername: "One",
  suspensionreason: "",
  firstpaymentamount: "10.00",
  recurringamount: "10.00",
  paymentmethod: "paypal",
  billingcycle: "Monthly",
  nextduedate: "2025-02-01",
  status: "Active",
  username: "navy",
  password: "panel&password",
  subscriptionid: "",
  promoid: "1",
  overideautosuspend: 0,
  notes: "",
  customfields: {
    customfield: [
      { id: "2", name: "Root password", value: "a secret of old" },
      { id: "3", name: "Rack", value: "Third from the left" },
    ],
  },
  configoptions: {
    configoption: [
      { id: "1", option: "Space", type: "dropdown", value: "10 GB" },
      { id: "2", option: "Addresses", type: "quantity", value: "4" },
      { id: "3", option: "Backups", type: "yesno", value: "1" },
      { id: "4", option: "Cores", type: "radio", value: "8" },
    ],
  },
};

/** One of a product that nobody can order any more, and an option that this has no longer. */
const old = {
  ...service,
  id: "2",
  pid: "9",
  name: "Museum",
  groupname: "Old plans",
  domain: "",
  servername: "",
  username: "",
  password: "",
  recurringamount: "4.00",
  firstpaymentamount: "4.00",
  regdate: "2019-01-01",
  customfields: { customfield: [] },
  configoptions: { configoption: [{ id: "1", option: "Space", type: "dropdown", value: "1 GB" }] },
};

const flat = (path: string, entries: ReadonlyArray<Entry>): Entry =>
  Record.fromEntries(
    Array.flatMap(entries, (entry, index) =>
      Array.map(Record.toEntries(entry), ([name, value]) => [`${path}[${index}][${name}]`, value] as const),
    ),
  );

const addons = flat("addons[addon]", [
  {
    id: 1,
    qty: 1,
    userid: 1,
    serviceid: 1,
    addonid: 7,
    name: "More space",
    setupfee: "0.00",
    recurring: "2.00",
    billingcycle: "Monthly",
    tax: "",
    status: "Active",
    regdate: "2021-01-01",
    nextduedate: "2025-02-01",
    paymentmethod: "paypal",
    notes: "",
  },
  {
    id: 2,
    qty: 1,
    userid: 1,
    serviceid: 1,
    addonid: 0,
    name: "A favour",
    setupfee: "0.00",
    recurring: "1.00",
    billingcycle: "Monthly",
    tax: "on",
    status: "Active",
    regdate: "2022-01-01",
    nextduedate: "2025-02-01",
    paymentmethod: "paypal",
    notes: "",
  },
]);

const domains = flat("domains[domain]", [
  {
    id: 1,
    userid: 1,
    regtype: "Register",
    domainname: "Navy-Yard.com",
    registrar: "namesilo",
    regperiod: 1,
    firstpaymentamount: "12.00",
    recurringamount: "12.00",
    paymentmethod: "paypal",
    regdate: "2020-03-01",
    expirydate: "2025-03-01",
    nextduedate: "2025-03-01",
    status: "Active",
    dnsmanagement: 1,
    emailforwarding: 0,
    idprotection: 1,
    donotrenew: 0,
    notes: "",
  },
]);

const invoice = (id: number, values: Entry) => ({
  id,
  userid: 1,
  invoicenum: "",
  date: "2024-12-18",
  duedate: "2025-01-01",
  datepaid: never,
  subtotal: "10.00",
  credit: "0.00",
  tax: "0.00",
  tax2: "0.00",
  total: "10.00",
  taxrate: "0.000",
  taxrate2: "0.000",
  status: "Unpaid",
  paymentmethod: "paypal",
  notes: "",
  ...values,
});

const invoices = [
  invoice(1, {
    invoicenum: "2024-1",
    status: "Paid",
    datepaid: "2024-12-20 10:00:00",
    tax: "1.90",
    total: "11.90",
    taxrate: "19.000",
  }),
  invoice(2, { subtotal: "12.00", total: "12.00", date: "2025-01-14", duedate: "2025-02-01" }),
  invoice(3, { status: "Draft" }),
];

const items: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  1: [{ id: 1, type: "Hosting", relid: 1, description: "Plan 1", amount: "10.00", taxed: 1 }],
  2: [
    { id: 2, type: "Hosting", relid: 1, description: "Plan 1", amount: "10.00", taxed: 0 },
    { id: 3, type: "Addon", relid: 1, description: "More space", amount: "2.00", taxed: 0 },
    { id: 4, type: "", relid: 0, description: "", amount: "0.00", taxed: 0 },
  ],
};

const transactions = [
  {
    id: "1",
    userid: "1",
    currency: "0",
    gateway: "paypal",
    date: "2024-12-20 10:00:00",
    description: "Invoice Payment",
    amountin: "11.90",
    fees: "0.60",
    amountout: "0.00",
    transid: "PAY-1",
    invoiceid: "1",
    refundid: "0",
  },
];

const quote = {
  id: 2,
  subject: "",
  stage: "Delivered",
  validuntil: "2026-01-30",
  userid: 1,
  currency: 1,
  proposal: "As discussed:",
  customernotes: "Thank you.",
  adminnotes: "He wants it soon.",
  datecreated: "2025-12-30",
  datesent: "2025-12-30",
  items: {
    item: [
      { id: 1, description: "Apple\r\nA red one", quantity: "1", unitprice: "1.23", discount: "0.00", taxable: 1 },
      { id: 2, description: "Pear", quantity: "3", unitprice: "5.00", discount: "2.50", taxable: 0 },
    ],
  },
};

const quotes = [
  quote,
  {
    ...quote,
    id: 3,
    userid: 0,
    stage: "Dead",
    subject: "A tree",
    firstname: "William",
    lastname: "Smith",
    email: "william@example.com",
    country: "US",
    datesent: "0000-00-00",
  },
  { ...quote, id: 4, stage: "Accepted" },
];

const ticket = {
  ticketid: "1",
  tid: "516757",
  deptid: "1",
  deptname: "Support",
  userid: "1",
  name: "Grace Hopper",
  email: "grace@navy.example",
  subject: "It is slow",
  status: "Customer-Reply",
  priority: "High",
  service: "S1",
  replies: {
    reply: [
      {
        replyid: "0",
        requestor_type: "Owner",
        date: "2025-01-10 09:00:00",
        message: "I wrote &lt;b&gt;.",
        attachments: [{ filename: "slow.png", index: 0 }],
        admin: "",
      },
      {
        replyid: "1",
        requestor_type: "Operator",
        date: "2025-01-10 10:00:00",
        message: "Use <b> & look.",
        attachments: [{ filename: "answer.pdf", index: 0 }],
        attachments_removed: true,
        admin: "Alan",
      },
    ],
  },
  notes: {
    note: [{ noteid: "1", date: "2025-01-10 09:30:00", message: "The disk.", attachments: [[]], admin: "Alan" }],
  },
};

const promotion = (code: string, values: Entry) => ({
  id: 1,
  code,
  type: "Percentage",
  recurring: 0,
  value: 10,
  cycles: "",
  appliesto: "",
  requires: "",
  requiresexisting: 0,
  startdate: "0000-00-00",
  expirationdate: "0000-00-00",
  maxuses: 0,
  uses: 1,
  lifetimepromo: 0,
  applyonce: 0,
  newsignups: 0,
  existingclient: 0,
  onceperclient: 0,
  recurfor: 0,
  upgrades: 0,
  notes: "",
  ...values,
});

const promotions = [
  promotion("SPRING", {
    recurring: 1,
    recurfor: 3,
    appliesto: "1,A7,99",
    cycles: "Monthly,Semi-Annually",
    expirationdate: "2030-05-31",
    maxuses: 5,
    onceperclient: 1,
  }),
  promotion("TOGETHER", {
    id: 2,
    type: "Fixed Amount",
    value: "2.50",
    requires: "2",
    applyonce: 1,
    notes: "For the fair",
    appliesto: "D.co.uk",
  }),
  promotion("STILL", { id: 3, type: "Free Setup", value: "0.00", newsignups: 1 }),
  promotion("RIDDLE", { id: 8, appliesto: "Dcom", cycles: "1Years" }),
  promotion("OVER", { id: 4, expirationdate: "2020-05-31" }),
  promotion("ALLUSED", { id: 5, maxuses: 3, uses: 3 }),
  promotion("GONE", { id: 6, appliesto: "99" }),
  promotion("NOTHING", { id: 7, value: 0 }),
];

const requests = flat("packages[package]", [
  { id: "1", date: "2025-01-02 21:27:04", relid: "1", reason: "It is too slow", type: "End of Billing Period" },
  { id: "2", date: "2024-01-02 21:27:04", relid: "77", reason: "", type: "Immediate" },
]);

const news = flat("announcements[announcement]", [
  {
    id: "1",
    date: "2016-02-24 21:27:04",
    title: "New servers",
    announcement: "<p>They are <b>fast</b>.</p>",
    published: "1",
    parentid: "0",
    language: "",
  },
  {
    id: "2",
    date: "2016-02-24 21:27:04",
    title: "Neu",
    announcement: "Schnell.",
    published: "1",
    parentid: "1",
    language: "german",
  },
  {
    id: "3",
    date: "2024-02-24 21:27:04",
    title: "Later",
    announcement: "Not yet.",
    published: "",
    parentid: "0",
    language: "",
  },
]);

const replies: Readonly<Record<string, ReadonlyArray<Entry>>> = {
  1: [{ name: "Welcome", reply: "Hello [NAME],\r\n\r\nwelcome.\r\n\r\n" }],
  2: [{ name: "Welcome", reply: "Good day" }],
};

/** More of them than come at once, which are fewer than are asked for. */
const contacts = Array.makeBy(251, (index) => ({
  id: index + 1,
  userid: 1,
  firstname: "Reader",
  lastname: `${index + 1}`,
  email: `reader${index + 1}@navy.example`,
  invoiceemails: index === 0,
  generalemails: false,
}));

const answers = (asked: URLSearchParams): Entry => {
  const part = (all: ReadonlyArray<Schema.Json>) => {
    const start = Number(asked.get("limitstart"));
    return all.slice(start, start + Math.min(100, Number(asked.get("limitnum"))));
  };
  const known: Readonly<Record<string, () => Entry>> = {
    GetClientGroups: () => ({
      totalresults: 1,
      groups: {
        group: [{ id: 1, groupname: "Friends", discountpercent: "10.00", susptermexempt: "on", separateinvoices: "" }],
      },
    }),
    GetCurrencies: () => ({
      totalresults: "2",
      ...flat("currencies[currency]", [
        { id: "1", code: "USD", rate: "1.00000" },
        { id: "2", code: "EUR", rate: "0.90000" },
      ]),
    }),
    GetSupportDepartments: () => ({ totalresults: 1, departments: { department: [{ id: "1", name: "Support" }] } }),
    GetSupportStatuses: () => ({
      totalresults: 3,
      statuses: { status: [{ title: "Open" }, { title: "Customer-Reply" }, { title: "On the road" }] },
    }),
    GetProducts: () => ({ totalresults: products.length, products: { product: products } }),
    GetTLDPricing: () =>
      asked.get("currencyid") === "1"
        ? {
            currency: { id: 1, code: "USD" },
            pricing: {
              com: extension("com", { addons: { dns: true, email: false, idprotect: true } }),
              "co.uk": extension("co.uk", {
                group: "HOT",
                register: { 1: "9.00", 2: "17.00" },
                transfer: { 1: "-1.00" },
                grace_period: { days: 30, price: "0.00" },
              }),
            },
          }
        : { currency: { id: 2, code: "EUR" }, pricing: { com: extension("com", { register: { 1: "13.95" } }) } },
    GetUserPermissions: () =>
      asked.get("user_id") === "2"
        ? { permissions: { permission: ["invoices", "manageproducts", "somethingnew"] } }
        : {},
    GetPayMethods: () => ({
      clientid: "1",
      paymethods: [
        { id: 1, type: "CreditCard", gateway_name: "", card_last_four: "4242", remote_token: "" },
        {
          id: 2,
          type: "RemoteCreditCard",
          gateway_name: "stripe",
          card_last_four: "4242",
          remote_token: '{"customer":"cus_7","method":"pm_2"}',
        },
        { id: 3, type: "RemoteBankAccount", gateway_name: "stripe", remote_token: "pm_3" },
      ],
    }),
    GetClients: () => ({ totalresults: 1, clients: { client: [{ ...client, datecreated: "2020-01-01" }] } }),
    GetClientsDetails: () => ({ client: details }),
    GetClientPassword: () => ({ password: hashSync("the old one", 4) }),
    GetTransactions: () => ({ totalresults: 1, transactions: { transaction: transactions } }),
    GetContacts: () => ({ totalresults: contacts.length, contacts: { contact: part(contacts) } }),
    GetClientsProducts: () => ({ totalresults: "2", products: { product: [service, old] } }),
    GetCancelledPackages: () => ({ totalresults: "2", ...requests }),
    GetPromotions: () => ({ totalresults: promotions.length, promotions: { promotion: promotions } }),
    GetTicketPredefinedCats: () => ({
      totalresults: "2",
      categories: {
        category: [
          { id: "1", parentid: "0", name: "Sales" },
          { id: "2", parentid: "1", name: "Support" },
        ],
      },
    }),
    GetTicketPredefinedReplies: () => ({
      predefinedreplies: { predefinedreply: replies[asked.get("catid") ?? ""] ?? [] },
    }),
    GetAnnouncements: () => ({ totalresults: "3", ...news }),
    GetClientsAddons: () => ({ totalresults: "2", ...addons }),
    GetClientsDomains: () => ({ totalresults: 1, ...domains }),
    GetInvoices: () => ({ totalresults: invoices.length, invoices: { invoice: part(invoices) } }),
    GetInvoice: () => ({ items: { item: items[asked.get("invoiceid") ?? ""] ?? [] }, transactions: "" }),
    GetTickets: () => ({ totalresults: 1, tickets: { ticket: [{ id: "1" }] } }),
    GetTicket: () => ticket,
    GetTicketAttachment: () => ({
      filename: "slow.png",
      data: Base64.encode(`${asked.get("type") ?? ""} ${asked.get("relatedid") ?? ""} ${asked.get("index") ?? ""}`),
    }),
    GetQuotes: () => ({ totalresults: quotes.length, quotes: { quote: part(quotes) } }),
    GetAffiliates: () => ({
      totalresults: "1",
      "affiliates[affiliate][0][id]": "1",
      "affiliates[affiliate][0][date]": "2022-01-08",
      "affiliates[affiliate][0][clientid]": "1",
      "affiliates[affiliate][0][paytype]": "percentage",
      "affiliates[affiliate][0][payamount]": "15.00",
      "affiliates[affiliate][0][onetime]": "0",
      "affiliates[affiliate][0][balance]": "12.50",
    }),
  };
  const found = Record.get(known, asked.get("action") ?? "");
  return Option.match(found, {
    onNone: () => ({ result: "error", message: "It has no such function." }),
    onSome: (answer) => ({ result: "success", ...answer() }),
  });
};

const askedIn = ({ body }: Received) => new URLSearchParams(body);
const honest = (received: Received) => json(answers(askedIn(received)));

/** Reads all of it from a system that is played. */
const readHere = (http: Layer.Layer<Http>) => readFrom("whmcs", settings, http);

/** What a file has, line by line. */
const linesOf = (file: Uint8Array | undefined) => String.split(String.trim(new TextDecoder().decode(file)), /\r?\n/);

layer(World.layer, { buildPerTest: true })("The reader of WHMCS", (it) => {
  it.effect("writes down what is sold, and what customers have that is not sold any more", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate(honest);
      const { files } = yield* readHere(http);
      assert.deepEqual(linesOf(files["products"]), [
        "id,productGroup,parents,name,description,kind,status,paid,panel,quantities,taxed",
        '1,Shared,,Plan 1,"For small sites:',
        "",
        ' * Mail & web",hosting,,recurring,cpanel,one,',
        "2,Group 5,,Advice,By the hour.,other,,onetime,,scaling,",
        "9,Old plans,,Museum,,,retired,,,,",
        "addon-7,,1,More space,,,,recurring,,,no",
      ]);
      assert.deepEqual(linesOf(files["options"]), [
        "id,products,optionGroup,name,key,kind,minimum,hidden",
        '1,1 2,"Plan 1, Advice",Space,disk,select,,',
        "2,1,Plan 1,Addresses,,quantity,1,",
        "3,1,Plan 1,Backups,,toggle,,",
        "4,1,Plan 1,Cores,,select,,",
        "1-former,9,Museum,Space,,select,,yes",
      ]);
      assert.deepEqual(linesOf(files["values"]), [
        "option,id,name,key,hidden",
        "1,1,5 GB,5,",
        "1,2,20 GB,20,",
        "1,former-1,10 GB,,yes",
        "2,5,address,,",
        "3,6,Every day,,",
        "4,8,7,,",
        "4,7,8,,",
        "1-former,former-1,1 GB,,yes",
      ]);
      assert.deepEqual(linesOf(files["prices"]), [
        "product,option,value,currency,cycle,price,setupFee",
        "1,,,USD,monthly,10.00,0.00",
        "1,,,USD,annually,100.00,5.00",
        "2,,,USD,onetime,80.00,0.00",
        "addon-7,,,USD,monthly,2.00,0.00",
        ",1,2,USD,onetime,3.00,0.00",
        ",1,2,USD,monthly,3.00,0.00",
        ",2,,USD,monthly,2.00,0.00",
        ",3,,USD,monthly,1.00,0.00",
      ]);
      assert.deepEqual(linesOf(files["choices"]), [
        "service,option,value",
        "1,1,former-1",
        "1,2,4",
        "1,3,yes",
        "1,4,7",
        "2,1-former,former-1",
      ]);
      assert.deepEqual(linesOf(files["fields"]), [
        "id,product,name,description,kind,internal,required,atOrder",
        "2,1,Root password,As you like it,password,no,yes,yes",
        "1,,Field 1,,line,,,",
        "3,1,Rack,,line,,,",
      ]);
      assert.deepEqual(linesOf(files["answers"]), [
        "field,customer,service,value",
        "1,1,,blue",
        "2,,1,a secret of old",
        "3,,1,Third from the left",
      ]);
      assert.deepEqual(linesOf(files["extensions"]), [
        "name,registrar,label,graceDays",
        ".com,namesilo,,",
        ".co.uk,,hot,30",
      ]);
      assert.deepEqual(linesOf(files["terms"]), [
        "extension,currency,term,register,transfer,renew",
        ".com,USD,1,14.95,15.95,16.95",
        ".co.uk,USD,1,9.00,,16.95",
        ".co.uk,USD,2,17.00,,",
        ".com,EUR,1,13.95,15.95,16.95",
      ]);
      assert.deepEqual(linesOf(files["fees"]), ["extension,currency,grace", ".co.uk,USD,0.00"]);
      assert.deepEqual(linesOf(files["statuses"]), ["name", "Open", "On the road"]);
      assert.deepEqual(linesOf(files["promotions"]), [
        "code,kind,value,recurring,renewals,cycles,products,extensions,endsOn,maxUses,oncePerCustomer,newCustomersOnly,notes",
        "SPRING,percent,10,yes,3,monthly semiannually,1 addon-7,,2030-05-31,4,yes,,",
        'TOGETHER,amount,2.50,,,,,.co.uk,,,,,"For the fair',
        "",
        'requires=2 applyonce=1"',
        "STILL,setup,,,,,,,,,,yes,",
        "RIDDLE,percent,10,,,,,,,,,,appliesto=Dcom cycles=1Years",
      ]);
      assert.deepEqual(linesOf(files["replies"]), [
        "name,category,message",
        'Welcome,Sales,"Hello {{name}},',
        "",
        'welcome."',
        "Welcome (2),Support,Good day",
      ]);
      assert.deepEqual(linesOf(files["announcements"]), [
        "id,title,body,publishedAt",
        "1,New servers,They are fast.,2016-02-24 21:27:04",
        "3,Later,Not yet.,",
      ]);
      assert.deepEqual(linesOf(files["methods"]), [
        "id,customer,gateway,token",
        "2,1,stripe,cus_7 pm_2",
        "3,1,stripe,pm_3",
      ]);
      assert.deepEqual(linesOf(files["affiliates"]), [
        "id,customer,joinedOn,commissionRate,recurring,earned",
        "1,1,2022-01-08,15.00,yes,12.50",
      ]);
      assert.deepEqual(linesOf(files["attachments"]), ["id,reply,file,name", "1-0-0,1-0,1-0-0.png,slow.png"]);
    }),
  );

  it.effect("reads all of it into files that can be taken over as they are", () =>
    Effect.gen(function* () {
      yield* addAdmin("Alan");
      const { http, received } = yield* simulate(honest);
      const { enclosures, files, plan, told } = yield* readHere(http);
      const beside = yield* Effect.forEach(enclosures, ({ content, name }) =>
        Effect.map(content, (bytes) => [name, Stream.succeed(bytes)] as const),
      );

      for (const request of yield* received) {
        assert.strictEqual(request.url.href, "https://billing.example.com/panel/includes/api.php");
        assert.isTrue(request.isVerified);
        const asked = askedIn(request);
        assert.match(asked.get("action") ?? "", /^Get/);
        assert.deepEqual(
          [asked.get("identifier"), asked.get("secret"), asked.get("accesskey")],
          ["identifier", "a secret", "a key"],
        );
      }
      assert.deepEqual(told, {
        drafts: 1,
        accepted: 1,
        attachments: 1,
        kept: 1,
        unnamed: 2,
        guessed: 3,
        addons: 1,
        unpriced: 1,
        people: 1,
        lapsed: 4,
        conditional: 2,
        reduced: 2,
        translations: 1,
        passwords: 0,
        marked: 2,
      });

      const decoded = yield* Schema.decodeEffect(ImportPlan)(plan);
      const report = yield* World.stripeWith({ adopt: () => Effect.die("Nobody is asked before all is written.") })(
        Imports.perform(files, decoded, { isTrial: false, isPartial: false }, new Map(beside)),
      );
      assert.deepEqual([...report.faults, ...Array.flatMap(report.entries, ({ problems }) => problems)], []);
      assert.isTrue(report.isDone);
      for (const { here, there } of report.sums) assert.deepEqual(here, there);

      const { read } = yield* Database;
      const grace = yield* read.query.customers.findFirst({
        where: { name: "Grace Hopper" },
        with: { contacts: true },
      });
      World.isWith(grace, { company: "Hopper & Daughters", phone: "+12125550100", lateFeeExempt: true, credit: 500 });
      World.isWith(grace?.address ?? undefined, { area: "NY", lines: ["1 Harbour Road"] });
      assert.lengthOf(grace?.contacts ?? [], contacts.length + 2);
      const calledBy = (name: string) =>
        Option.getOrUndefined(Array.findFirst(grace?.contacts ?? [], (contact) => contact.name === name));
      // Nobody told what Jean may do there.
      World.isWith(calledBy("Jean"), { rights: null, userId: null, copies: [] });
      World.isWith(calledBy("Alan"), {
        rights: { ...allRights, permissions: ["services", "services.change", "billing"] },
        copies: [],
      });
      const [oldest, hosting, more, favour] = yield* read.query.services.findMany({ orderBy: { registeredOn: "asc" } });
      World.isWith(more, { parentId: hosting?.id, recurringAmount: 200, custom: null });
      World.isWith(favour, { parentId: hosting?.id, productId: null });
      const sold = new Map(
        Array.map(yield* read.query.products.findMany(), (product) => [product.id, product] as const),
      );
      const productOf = (one: typeof hosting) =>
        Option.getOrUndefined(
          Option.flatMap(Option.fromNullishOr(one?.productId), (id) => Option.fromNullishOr(sold.get(id))),
        );
      World.isWith(productOf(oldest), { name: { en: "Museum" }, status: "retired" });
      World.isWith(productOf(hosting), { name: { en: "Plan 1" }, status: "draft" });
      World.isWith(productOf(more), { name: { en: "More space" }, status: "draft" });
      assert.lengthOf(hosting?.choices ?? [], 4);
      assert.lengthOf(oldest?.choices ?? [], 1);
      const ends = yield* read.query.cancelRequests.findMany();
      assert.lengthOf(ends, 1);
      World.isWith(ends[0], { serviceId: hosting?.id, endsOn: "2025-02-01", reason: "It is too slow" });
      const [paid, open] = yield* read.query.invoices.findMany({ with: { items: true }, orderBy: { issuedOn: "asc" } });
      World.isTaxed(paid, 190, { number: "2024-1", status: "paid", total: 1190, paidOn: "2024-12-20" });
      // It has no number, though others have one: it is only a request for payment.
      World.isWith(open, { number: "2", proforma: "2", isFinal: false, status: "unpaid", total: 1200 });
      const [asked] = yield* read.query.tickets.findMany({ with: { replies: { orderBy: { createdAt: "asc" } } } });
      World.isWith(asked, { number: "516757", priority: "high", serviceId: hosting?.id });
      const sent = yield* read.query.attachments.findMany();
      // The message that opened the ticket is asked for by the ticket.
      assert.deepEqual(
        Array.map(sent, ({ name, size }) => [name, size]),
        [["slow.png", "ticket 1 0".length]],
      );
      const offered = yield* read.query.quotes.findMany({ with: { items: true }, orderBy: { subject: "asc" } });
      assert.deepEqual(
        Array.map(offered, ({ customerId, items: lines, notes, stage, subject }) => [
          subject,
          stage,
          notes,
          customerId === grace?.id,
          Array.map(lines, (line) => `${line.description} ${line.details} ${line.discount}`),
        ]),
        [
          ["-", "delivered", "Thank you.", true, ["Apple A red one 0", "Pear  2500"]],
          ["A tree", "withdrawn", "Thank you.", false, ["Apple A red one 0", "Pear  2500"]],
        ],
      );
      assert.deepEqual(
        Array.map(asked?.replies ?? [], ({ internal, message }) => [message, internal]),
        [
          ["I wrote <b>.", false],
          ["The disk.", true],
          ["Use <b> & look.", false],
        ],
      );
    }),
  );

  it.effect("says that it was not let in, and never repeats the secret", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate(() => json({ result: "error", message: "Authentication Failed" }, 403));
      const error = yield* Effect.flip(readHere(http));
      World.isWith(error, { reason: "Refused", detail: "GetClientGroups: Authentication Failed" });
    }),
  );

  it.effect("does not go on with a list from which something is missing", () =>
    Effect.gen(function* () {
      const { http } = yield* simulate((request) =>
        askedIn(request).get("action") === "GetClients"
          ? json({ result: "success", totalresults: 2, clients: { client: [client] } })
          : honest(request),
      );
      const error = yield* Effect.flip(readHere(http));
      World.isWith(error, { reason: "Unreachable" });
    }),
  );
});
