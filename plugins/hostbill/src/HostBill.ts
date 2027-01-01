import { Answers, Failure, Http, Importer, Setting } from "@nmnmcc/wsctl/plugin";
/**
 * Reads what a HostBill knows through its Admin API and writes it down as the files of an import, which can be read,
 * corrected and taken over like any others. Nothing is changed there.
 *
 * It follows the public reference of that API and nothing else. What an answer lacks is missing in the files, where the
 * check of the import finds it. What the API does not tell, or what wsctl has no place for, is counted.
 */
import { Array, Effect, Option, Record, Redacted, Schema, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

const {
  Answer,
  count,
  dayIn,
  idIn,
  isEntry,
  isNothing,
  isYes,
  languageNamed,
  partsOf,
  plainly,
  politely,
  sumOf,
  text,
  within,
  worded,
  yes,
} = Answers;

/** How somebody gets in: with an API ID and its key. */
export const settings = Setting.Struct({
  address: Setting.Address,
  identifier: Setting.Line,
  secret: Setting.Secret,
});
type Access = typeof settings.Type;

/** Asks for one thing. */
const asking = ({ address, identifier, secret }: Access) =>
  Effect.fnUntraced(function* (call: string, given: Readonly<Record<string, string>> = {}) {
    const { verifying } = yield* Http.Http;
    const url = within(address, "admin/api.php");
    const request = HttpClientRequest.post(url).pipe(
      HttpClientRequest.bodyUrlParams({ ...given, api_id: identifier, api_key: Redacted.value(secret), call }),
    );
    const told = yield* Http.exchange(verifying, request);
    const answer = yield* Effect.catch(Http.json(Answer)(told), () =>
      Failure.unreachable(`No HostBill answers at ${url.href} (status ${told.status}).`),
    );
    if (answer["success"] === true) return answer;
    const { error } = answer;
    const why = Array.isArray(error) ? Array.filter(error, Schema.is(Schema.String)) : [];
    return yield* Failure.refused(`${call}: ${Array.join(why, " ") || "It did not say why."}`);
  });

type Ask = ReturnType<typeof asking>;

const atOnce = 100;

/** Where an answer is one part of a list, it says how many there are. */
const Sorter = Schema.Struct({
  totalpages: Schema.Union([Schema.Finite, Schema.FiniteFromString]),
  sorterrecords: Schema.Union([Schema.Finite, Schema.FiniteFromString]),
});
const sorterIn = Schema.decodeUnknownOption(Sorter);

/** All entries of a list that comes in parts, the first of which is 0. What is written there meanwhile moves the parts, so they are counted. */
const listed = Effect.fnUntraced(function* (
  ask: Ask,
  call: string,
  name: string,
  given: Readonly<Record<string, string>> = {},
) {
  const part = Effect.fnUntraced(function* (page: number) {
    const answer = yield* ask(call, { ...given, page: `${page}`, perpage: `${atOnce}` });
    const entries = partsOf(answer, name);
    const { sorterrecords: total, totalpages: pages } = Option.getOrElse(sorterIn(answer["sorter"]), () => ({
      // Some lists say how many parts there are, and not how much is in all of them.
      sorterrecords: null,
      totalpages: Number(text(answer, "totalpages")),
    }));
    return [[{ entries, total }], page + 1 < pages ? Option.some(page + 1) : Option.none()] as const;
  });
  const parts = yield* Stream.runCollect(Stream.paginate(0, part));
  const own = new Map(
    Array.flatMap(parts, ({ entries }) => Array.map(entries, (entry) => [text(entry, "id"), entry] as const)),
  );
  return Array.some(parts, ({ total }) => total !== null && total !== own.size)
    ? yield* Failure.unreachable(`What ${call} lists has changed meanwhile. Try again when nobody works there.`)
    : Array.fromIterable(own.values());
});

/** What an answer has under a name, such as the `client` of its details. */
const partOf = (answer: Answers.Entry, name: string): Answers.Entry => {
  const part = answer[name];
  return isEntry(part) ? part : {};
};

/** A list with names of its own is no list in the answer, but one without entries is. */
const sizeOf = (list: unknown): number => (Array.isArray(list) ? list.length : isEntry(list) ? Record.size(list) : 0);

const personIn = (entry: Answers.Entry): string =>
  String.trim(`${text(entry, "firstname")} ${text(entry, "lastname")}`);

const profileOf = (client: Answers.Entry) => ({
  id: text(client, "id"),
  email: text(client, "email"),
  name: personIn(client) || text(client, "companyname") || text(client, "email"),
  company: text(client, "companyname"),
  address1: text(client, "address1"),
  address2: text(client, "address2"),
  city: text(client, "city"),
  area: text(client, "state"),
  postcode: text(client, "postcode"),
  country: text(client, "country"),
  phone: text(client, "phonenumber"),
  language: languageNamed(text(client, "language")),
});

/** An older HostBill has made something of passwords that nobody should go on with. */
const hashIn = (client: Answers.Entry): string => {
  const hash = text(client, "password");
  return String.startsWith("$")(hash) ? hash : "";
};

const customerOf = (client: Answers.Entry, currencies: ReadonlyMap<string, string>) => {
  const group = text(client, "group_name");
  return {
    ...profileOf(client),
    currency: currencies.get(text(client, "currency_id")) ?? "",
    group: group === "None" ? "" : group,
    status: worded(text(client, "status")),
    registeredOn: dayIn(client, "datecreated"),
    passwordHash: hashIn(client),
    credit: text(client, "credit"),
    taxExempt: yes(isYes(client, "taxexempt")),
    lateFeeExempt: yes(isYes(client, "latefeeoveride")),
    noticeExempt: yes(isYes(client, "overideduenotices")),
    overdueExempt: yes(isYes(client, "overideautosusp")),
    notes: text(client, "notes"),
  };
};

/** Services and their add-ons have IDs of their own, which can be the same. */
const addonId = (id: string): string => `addon-${id}`;

const serviceOf = (account: Answers.Entry, isEnding: boolean) => ({
  id: text(account, "id"),
  customer: text(account, "client_id"),
  parent: idIn(account, "parent_id"),
  product: text(account, "product_name"),
  quantity: text(account, "qty"),
  status: worded(text(account, "status")),
  domain: text(account, "domain"),
  username: text(account, "username"),
  password: text(account, "password"),
  server: text(account, "server_name"),
  cycle: text(account, "billingcycle"),
  firstAmount: text(account, "firstpayment"),
  recurringAmount: text(account, "total"),
  registeredOn: dayIn(account, "date_created"),
  paidUntil: dayIn(account, "next_due"),
  // It is there for as long as it is paid.
  endsOn: isEnding ? dayIn(account, "next_due") : "",
  endedOn: dayIn(account, "date_terminated"),
  suspendedFor: text(account, "reason_suspend"),
  notes: text(account, "notes"),
});

/** When an add-on began is not told, but not before what it belongs to. */
const addonOf = (account: Answers.Entry, addon: Answers.Entry) => ({
  id: addonId(text(addon, "id")),
  customer: text(account, "client_id"),
  parent: text(account, "id"),
  name: text(addon, "name"),
  taxed: "yes",
  status: worded(text(addon, "status")),
  cycle: text(addon, "billingcycle"),
  recurringAmount: text(addon, "recurring_amount"),
  registeredOn: dayIn(account, "date_created"),
  paidUntil: dayIn(addon, "next_due"),
});

const domainOf = (listing: Answers.Entry, domain: Answers.Entry) => ({
  id: text(domain, "id"),
  customer: text(domain, "client_id"),
  name: String.toLowerCase(text(domain, "name")),
  registrar: text(listing, "module"),
  status: worded(text(domain, "status")),
  years: text(domain, "period"),
  firstAmount: text(domain, "firstpayment"),
  recurringAmount: text(domain, "recurring_amount"),
  registeredOn: dayIn(domain, "date_created"),
  expiresOn: dayIn(domain, "expires"),
  paidUntil: dayIn(domain, "next_due"),
  autoRenew: isYes(domain, "autorenew") ? "yes" : "no",
  nameservers: Array.join(
    Array.isArray(domain["nameservers"]) ? Array.filter(domain["nameservers"], Schema.is(Schema.NonEmptyString)) : [],
    " ",
  ),
  notes: text(domain, "notes"),
});

const invoiceOf = (invoice: Answers.Entry) => {
  const status = worded(text(invoice, "status"));
  const isOpen = Array.contains(["unpaid", "collections", "payment_pending"], status);
  return {
    id: text(invoice, "id"),
    customer: text(invoice, "client_id"),
    number: text(invoice, "paid_id"),
    status: isOpen ? "unpaid" : status,
    issuedOn: dayIn(invoice, "date"),
    dueOn: dayIn(invoice, "duedate"),
    paidOn: dayIn(invoice, "datepaid"),
    total: sumOf(invoice, ["subtotal", "tax", "tax2"]),
    tax1Rate: text(invoice, "taxrate"),
    tax1: text(invoice, "tax"),
    tax2Rate: text(invoice, "taxrate2"),
    tax2: text(invoice, "tax2"),
    credit: text(invoice, "credit"),
    gateway: text(invoice, "gateway"),
    notes: text(invoice, "notes"),
  };
};

/** What a line of an invoice is for, if that is among what the customer has. */
interface Holding {
  readonly services: ReadonlySet<string>;
  readonly domains: ReadonlySet<string>;
}

const lineOf = (item: Answers.Entry, { domains, services }: Holding) => {
  const type = text(item, "type");
  const id = type === "Addon" ? addonId(text(item, "item_id")) : text(item, "item_id");
  return {
    invoice: text(item, "invoice_id"),
    description: text(item, "description") || "-",
    amount: text(item, "linetotal") || text(item, "amount"),
    taxed: isYes(item, "taxed") ? "yes" : "no",
    service: Array.contains(["Hosting", "Addon"], type) && services.has(id) ? id : "",
    domain: String.startsWith("Domain")(type) && domains.has(id) ? id : "",
  };
};

const paymentOf = (transaction: Answers.Entry) => ({
  id: text(transaction, "id"),
  customer: text(transaction, "client_id"),
  invoice: idIn(transaction, "invoice_id"),
  gateway: text(transaction, "module"),
  reference: text(transaction, "trans_id"),
  paidOn: dayIn(transaction, "date"),
  amount: text(transaction, "in"),
  refund: text(transaction, "out"),
  fee: text(transaction, "fee"),
  note: text(transaction, "description"),
});

/** A ticket is told with what was written in it beside it. */
const ticketOf = (answer: Answers.Entry) => {
  const ticket = partOf(answer, "ticket");
  const customer = idIn(ticket, "client_id");
  return {
    id: text(ticket, "id"),
    customer,
    guestName: customer === "" ? text(ticket, "name") : "",
    guestEmail: customer === "" ? text(ticket, "email") : "",
    number: text(ticket, "ticket_number"),
    department: text(ticket, "deptname"),
    subject: text(ticket, "subject"),
    status: text(ticket, "status"),
  };
};

/** The ticket itself has the message with which it was opened. Notes are only for the staff. */
const messagesOf = (answer: Answers.Entry) => {
  const ticket = partOf(answer, "ticket");
  const id = text(ticket, "id");
  const asker = idIn(ticket, "client_id") === "" ? "guest" : "customer";
  const written = (message: Answers.Entry, name: string) => {
    const isStaff = text(message, "type") === "Admin";
    return {
      id: name,
      ticket: id,
      author: isStaff ? "staff" : asker,
      admin: isStaff ? text(message, "name") : "",
      writtenAt: text(message, "date"),
      message: text(message, "body") || "-",
      internal: "",
    };
  };
  return [
    written(ticket, `${id}-0`),
    ...Array.map(partsOf(answer, "replies"), (reply) => written(reply, `${id}-${text(reply, "id")}`)),
    ...Array.map(partsOf(answer, "notes"), (note) => ({
      id: `${id}-note-${text(note, "id")}`,
      ticket: id,
      author: "staff",
      admin: text(note, "name"),
      writtenAt: text(note, "date"),
      message: text(note, "note") || "-",
      internal: "yes",
    })),
  ];
};

const stages: Readonly<Record<string, string>> = {
  Draft: "draft",
  Sent: "delivered",
  Dead: "withdrawn",
};
/** One that somebody has taken, for which there is an invoice. */
const isTaken = (estimate: Answers.Entry): boolean =>
  Array.contains(["Accepted", "Invoiced"], text(estimate, "status"));

const quoteOf = (estimate: Answers.Entry) => {
  const stage = text(estimate, "status");
  return {
    id: text(estimate, "id"),
    customer: text(estimate, "client_id"),
    subject: text(estimate, "subject") || "-",
    stage: stages[stage] ?? stage,
    sentOn: stage === "Draft" ? "" : dayIn(estimate, "date_created"),
    validUntil: dayIn(estimate, "date_expires"),
    closing: text(estimate, "notes"),
    notes: text(estimate, "notes_private"),
  };
};

const itemsOf = (estimate: Answers.Entry) =>
  Array.map(partsOf(estimate, "items"), (item) => {
    const [description, ...more] = String.split(/\r?\n/)(String.trim(text(item, "description")));
    return {
      quote: text(estimate, "id"),
      description: description || "-",
      details: Array.join(more, "\n"),
      quantity: text(item, "qty"),
      price: text(item, "amount"),
      taxed: isYes(item, "taxed") ? "yes" : "no",
    };
  });

/** The categories of the help with their articles, of which the list has only the beginning. */
const helpOf = Effect.fnUntraced(function* (ask: Ask) {
  const categories = partsOf(
    partOf(yield* ask("getKBCategories", { with_subcategories: "1" }), "categories"),
    "categories",
  );
  const articles = yield* Effect.forEach(
    categories,
    Effect.fnUntraced(function* (category) {
      const listing = partsOf(yield* ask("getKBCategoryArticles", { id: text(category, "id") }), "articles");
      return yield* Effect.forEach(listing, (entry) =>
        Effect.gen(function* () {
          const article = partOf(yield* ask("getKBArticle", { id: text(entry, "id") }), "article");
          return {
            id: text(entry, "id"),
            category: text(category, "id"),
            title: text(article, "title"),
            body: (yield* plainly(text(article, "body"))) || "-",
            // Some are only for those who have signed in.
            readers: isYes(article, "registered") ? "customers" : "everyone",
            views: text(article, "views"),
            useful: text(article, "upvotes"),
            useless: text(article, "downvotes"),
          };
        }),
      );
    }),
    politely,
  );
  return {
    categories: Array.map(categories, (category) => ({
      id: text(category, "id"),
      within: idIn(category, "parent_cat"),
      name: text(category, "name"),
      readers: "everyone",
    })),
    articles: Array.flatten(articles),
  };
});

/** What is charged in a country, or in one of its areas. The second one is charged beside the first. */
const taxesIn = (country: string, answer: Answers.Entry) =>
  Array.map(Array.filter(Record.values(partOf(answer, "taxes")), isEntry), (tax) => ({
    id: `${country}-${text(tax, "type")}`,
    name: text(tax, "name"),
    taxRate: text(tax, "rate"),
    country,
    second: yes(text(tax, "type") === "L2"),
  }));

/** What stands there for a status that is called otherwise here. */
const plan: Importer.Plan = {
  source: "hostbill",
  values: { tickets: { status: { "Client-Reply": "open", "In-Progress": "open", Resolved: "closed" } } },
  // Its products do not come, and its documentation names no addresses of anything else.
  addresses: Importer.addresses(
    {},
    {
      "/cart/*": "/store",
      "/index.php?cmd=cart": "/store",
      "/clientarea/*": "/",
      "/index.php?cmd=clientarea": "/",
    },
  ),
};

/** Reads everything. It takes as long as the other side needs for a question for each record that is not a payment. */
export const read = Effect.fn("HostBill.read")(function* (access: Access) {
  const ask = asking(access);
  const money = yield* ask("getCurrencies");
  const currencies = new Map(
    Array.map([partOf(money, "main"), ...partsOf(money, "currencies")], (currency) => [
      text(currency, "id"),
      text(currency, "code"),
    ]),
  );
  /** Everything of a list with all that is known of each. */
  const detailed = (entries: ReadonlyArray<Answers.Entry>, call: string, name = "id") =>
    Effect.forEach(
      entries,
      (entry) => Effect.map(ask(call, { id: text(entry, name) }), (answer) => ({ entry, answer })),
      politely,
    );

  const clients = Array.map(
    yield* detailed(yield* listed(ask, "getClients", "clients"), "getClientDetails"),
    ({ answer }) => partOf(answer, "client"),
  );
  const contacts = yield* Effect.forEach(
    clients,
    (client) => listed(ask, "getClientContacts", "contacts", { id: text(client, "id") }),
    politely,
  );
  const people = Array.map(yield* detailed(Array.flatten(contacts), "getClientContact"), ({ answer }) =>
    partOf(answer, "client"),
  );
  const accounts = yield* Effect.forEach(
    yield* detailed(yield* listed(ask, "getAccounts", "accounts", { list: "all" }), "getAccountDetails"),
    Effect.fnUntraced(function* ({ answer }) {
      const account = partOf(answer, "details");
      const addons = isNothing(text(account, "addons"))
        ? []
        : partsOf(yield* ask("getAccountAddons", { id: text(account, "id") }), "account_addons");
      return { account, addons, isEnding: text(partOf(answer, "cancel_request"), "status") === "Active" };
    }),
    politely,
  );
  const domains = Array.map(
    yield* detailed(yield* listed(ask, "getDomains", "domains", { list: "all" }), "getDomainDetails"),
    ({ answer, entry }) => ({ listing: entry, domain: partOf(answer, "details") }),
  );
  const invoices = Array.map(
    yield* detailed(yield* listed(ask, "getInvoices", "invoices", { list: "all" }), "getInvoiceDetails"),
    ({ answer }) => partOf(answer, "invoice"),
  );
  const transactions = yield* listed(ask, "getTransactions", "transactions");
  const tickets = Array.map(
    yield* detailed(yield* listed(ask, "getTickets", "tickets"), "getTicketDetails", "ticket_number"),
    ({ answer }) => answer,
  );

  const estimates = Array.map(
    yield* detailed(yield* listed(ask, "getEstimates", "estimates"), "getEstimateDetails"),
    ({ answer }) => partOf(answer, "estimate"),
  );
  const affiliates = Array.map(
    yield* detailed(yield* listed(ask, "getAffiliates", "affiliates"), "getAffiliate"),
    ({ answer, entry }) => ({
      affiliate: { ...entry, ...partOf(answer, "affiliate") },
      brought: partsOf(answer, "clients"),
    }),
  );
  const broughtBy = new Map(
    Array.flatMap(affiliates, ({ affiliate, brought }) =>
      Array.map(brought, (client) => [text(client, "client_id"), text(affiliate, "id")] as const),
    ),
  );
  const taxes = Array.flatten(
    yield* Effect.forEach(
      Array.filter(Array.dedupe(Array.map(clients, (client) => text(client, "country"))), String.isNonEmpty),
      (country) => Effect.map(ask("getCountryTaxDetails", { country }), (answer) => taxesIn(country, answer)),
      politely,
    ),
  );
  const help = yield* helpOf(ask);

  const services = Array.flatMap(accounts, ({ account, addons, isEnding }) => {
    // Whoever brought a client gets something for all that they have.
    const affiliate = broughtBy.get(text(account, "client_id")) ?? "";
    return Array.map(
      [serviceOf(account, isEnding), ...Array.map(addons, (addon) => addonOf(account, addon))],
      (service) => ({ ...service, affiliate }),
    );
  });
  const holding = {
    services: new Set(Array.map(services, ({ id }) => id)),
    domains: new Set(Array.map(domains, ({ domain }) => text(domain, "id"))),
  };
  const issued = Array.filter(invoices, (invoice) => text(invoice, "status") !== "Draft");
  const offered = Array.filter(estimates, (estimate) => !isTaken(estimate));
  const lines: Importer.Lines = {
    taxes,
    ...help,
    affiliates: Array.map(affiliates, ({ affiliate }) => ({
      id: text(affiliate, "id"),
      customer: text(affiliate, "client_id"),
      joinedOn: dayIn(affiliate, "date_created"),
      earned: text(affiliate, "balance"),
    })),
    quotes: Array.map(offered, quoteOf),
    items: Array.flatMap(offered, itemsOf),
    customers: Array.map(clients, (client) => customerOf(client, currencies)),
    contacts: Array.map(people, (person) => ({ ...profileOf(person), customer: text(person, "parent_id") })),
    services,
    domains: Array.map(domains, ({ domain, listing }) => domainOf(listing, domain)),
    invoices: Array.map(issued, (invoice) => invoiceOf(invoice)),
    lines: Array.flatMap(issued, (invoice) => Array.map(partsOf(invoice, "items"), (item) => lineOf(item, holding))),
    payments: Array.filter(
      Array.map(transactions, paymentOf),
      ({ amount, refund }) => !isNothing(amount) || !isNothing(refund),
    ),
    tickets: Array.map(tickets, ticketOf),
    messages: Array.flatMap(tickets, messagesOf),
  };
  const running = Array.filter(accounts, ({ account }) =>
    Array.contains(["Active", "Suspended"], text(account, "status")),
  );
  const told = {
    drafts: invoices.length - issued.length,
    accepted: estimates.length - offered.length,
    attachments: count(tickets, ({ attachments }) => sizeOf(attachments)),
    options: count(
      Array.map(accounts, ({ account }) => account),
      ({ custom }) => sizeOf(custom),
    ),
    extras: Array.filter(domains, ({ domain }) => isYes(domain, "idprotection")).length,
    passwords: Array.filter(clients, (client) => hashIn(client) === "").length,
    uninvoiced: Array.filter(running, ({ account }) => text(account, "autorenew") === "0").length,
  };
  return { plan, lines, told };
});
