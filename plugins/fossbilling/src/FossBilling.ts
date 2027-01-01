import { Answers, Failure, Http, Importer, Setting } from "@nmnmcc/wsctl/plugin";
/**
 * Reads what a FOSSBilling knows through its API and writes it down as the files of an import, which can be read,
 * corrected and taken over like any others. Nothing is changed there.
 *
 * It follows what version 0.8.9 answers by its public source. What an answer lacks is missing in the files, where the
 * check of the import finds it. What the API does not tell, or what wsctl has no place for, is counted.
 */
import { Array, BigDecimal, Effect, Option, Schema, Stream, String } from "effect";
import { HttpClientRequest } from "effect/http";

const { Answer, count, dayIn, decimalIn, entriesIn, idIn, isEntry, isYes, partsOf, politely, text, within, yes } =
  Answers;

/** How somebody gets in: with the API key of an administrator. */
export const settings = Setting.Struct({ address: Setting.Address, key: Setting.Secret });
type Access = typeof settings.Type;

const Said = Schema.Struct({
  result: Schema.Unknown,
  error: Schema.NullOr(Schema.Struct({ message: Schema.String })),
});

/** An account and an address may only ask so often in an hour. The answer to one question too many says how long to wait. */
const isTooMany = ({ status }: Http.Answer): boolean => status === 429;
const waitOf = ({ headers }: Http.Answer): `${number} seconds` =>
  `${Number(headers["retry-after"] ?? Number.NaN) || 60} seconds`;

/** Asks for one thing. */
const asking = ({ address, key }: Access) =>
  Effect.fnUntraced(function* (action: string, given: Readonly<Record<string, number | string>> = {}) {
    const { verifying } = yield* Http.Http;
    const url = within(address, `api/admin/${action}`);
    const request = HttpClientRequest.post(url).pipe(
      HttpClientRequest.basicAuth("admin", key),
      // An installation can be set to answer only what comes from its own pages.
      HttpClientRequest.setHeader("referer", address.href),
      HttpClientRequest.bodyJsonUnsafe(given),
    );
    const told = yield* Http.exchange(verifying, request).pipe(
      Effect.tap((answer) => (isTooMany(answer) ? Effect.sleep(waitOf(answer)) : Effect.void)),
      Effect.repeat({ while: isTooMany }),
    );
    const { error, result } = yield* Effect.catch(Http.json(Said)(told), () =>
      Failure.unreachable(`No FOSSBilling answers at ${url.href} (status ${told.status}).`),
    );
    return error === null ? result : yield* Failure.refused(`${action}: ${error.message}`);
  });

type Ask = ReturnType<typeof asking>;

const Part = Schema.Struct({ pages: Schema.Int, total: Schema.Int, list: Schema.Array(Answer) });
const partIn = Schema.decodeUnknownEffect(Part);

const atOnce = 100;

/** All entries of a list that comes in parts. What is written there meanwhile moves the parts, so in the end they are counted. */
const listed = Effect.fnUntraced(function* (ask: Ask, action: string) {
  const part = Effect.fnUntraced(function* (page: number) {
    const answer = yield* ask(action, { page, per_page: atOnce });
    const { list, pages, total } = yield* Effect.catch(partIn(answer), () =>
      Failure.unreachable(`${action} answers with something else than a list.`),
    );
    return [[{ list, total }], page < pages ? Option.some(page + 1) : Option.none()] as const;
  });
  const parts = yield* Stream.runCollect(Stream.paginate(1, part));
  const own = new Map(Array.flatMap(parts, ({ list }) => Array.map(list, (entry) => [text(entry, "id"), entry])));
  const [total, ...others] = Array.dedupe(Array.map(parts, (each) => each.total));
  // The list of orders has one as often as there are notes about it.
  const isWhole = total === own.size || action === orders;
  return isWhole && Array.isReadonlyArrayEmpty(others)
    ? Array.fromIterable(own.values())
    : yield* Failure.unreachable(`What ${action} lists has changed meanwhile. Try again when nobody works there.`);
});

const orders = "order/get_list";

/** What goes by which ID, such as the products. */
const namesFrom = (ask: Ask, action: string) =>
  Effect.map(ask(action, { per_page: 100_000 }), (names) => (isEntry(names) ? names : {}));

const statuses: Readonly<Record<string, string>> = { suspended: "inactive", canceled: "closed" };

/** A language goes with its country there, such as `de_DE`. */
const languageOf = (written: string): string => {
  const [language, region = ""] = String.split(written, /[_-]/);
  if (language === "zh") return Array.contains(["TW", "HK", "MO"], region) ? "zh-Hant" : "zh-Hans";
  if (language === "pt") return region === "BR" ? "pt-BR" : "";
  return Array.contains(["en", "de", "fr", "ja"], language) ? language : "";
};

const phoneIn = (client: Answers.Entry): string => {
  const [country, number] = [String.replaceAll(/\D/g, "")(text(client, "phone_cc")), text(client, "phone")];
  return country === "" || number === "" || String.startsWith("+")(number) ? number : `+${country}${number}`;
};

const personIn = (client: Answers.Entry): string =>
  String.trim(`${text(client, "first_name")} ${text(client, "last_name")}`);

const customerOf = (client: Answers.Entry) => {
  const status = text(client, "status");
  return {
    id: text(client, "id"),
    email: text(client, "email"),
    name: personIn(client) || text(client, "company") || text(client, "email"),
    company: text(client, "company"),
    address1: text(client, "address_1"),
    address2: text(client, "address_2"),
    city: text(client, "city"),
    area: text(client, "state"),
    postcode: text(client, "postcode"),
    country: text(client, "country"),
    phone: phoneIn(client),
    taxId: text(client, "company_vat"),
    currency: text(client, "currency"),
    language: languageOf(text(client, "lang")),
    group: text(client, "group"),
    status: statuses[status] ?? status,
    registeredOn: dayIn(client, "created_at"),
    verified: yes(isYes(client, "email_approved")),
    credit: text(client, "balance"),
    taxExempt: yes(isYes(client, "tax_exempt")),
    notes: text(client, "notes"),
  };
};

/** Another address to which the invoices of a client go. */
const billingOf = (client: Answers.Entry) => ({
  id: `billing-${text(client, "id")}`,
  customer: text(client, "id"),
  email: text(client, "billing_email"),
  name: personIn(client) || text(client, "billing_email"),
  language: languageOf(text(client, "lang")),
  copies: "invoice",
});

const cycles: Readonly<Record<string, string>> = {
  "1M": "monthly",
  "3M": "quarterly",
  "6M": "semiannually",
  "1Y": "annually",
  "2Y": "biennially",
  "3Y": "triennially",
};

/** What is paid once has no period there. One that wsctl does not know stays, and is found by the check. */
const cycleOf = (order: Answers.Entry, total: BigDecimal.BigDecimal): string => {
  const period = text(order, "period");
  return period === "" ? (BigDecimal.isZero(total) ? "free" : "onetime") : (cycles[period] ?? period);
};

const isDomain = (order: Answers.Entry): boolean => text(order, "service_type") === "domain";
const isAddon = (order: Answers.Entry): boolean => !isYes(order, "group_master");
const isCanceled = (order: Answers.Entry): boolean => text(order, "status") === "canceled";

/** The price of an order or of a line is for one piece, and the discount for the first period of all. */
const totalOf = (entry: Answers.Entry): BigDecimal.BigDecimal => {
  const [price, quantity] = [decimalIn(entry, "price"), decimalIn(entry, "quantity")];
  return BigDecimal.isZero(quantity) ? price : BigDecimal.multiply(price, quantity);
};

const amountsOf = (order: Answers.Entry) => {
  const total = totalOf(order);
  return {
    firstAmount: BigDecimal.format(BigDecimal.subtract(total, decimalIn(order, "discount"))),
    recurringAmount: BigDecimal.format(total),
    registeredOn: dayIn(order, "created_at"),
    paidUntil: dayIn(order, "expires_at"),
    endedOn: isCanceled(order) ? dayIn(order, "canceled_at") : "",
    notes: text(order, "notes"),
  };
};

/** An order whose setup or renewal has failed goes on there, and is tried again. */
const serviceStatuses: Readonly<Record<string, string>> = {
  pending_setup: "pending",
  failed_setup: "pending",
  failed_renew: "active",
  canceled: "terminated",
};

/** An order and its add-ons are of one group. */
const groupOf = (order: Answers.Entry): string => `${text(order, "client_id")}-${text(order, "group_id")}`;

/** What is known of the things that orders are for. */
interface Known {
  readonly products: Answers.Entry;
  readonly servers: Answers.Entry;
  readonly accounts: ReadonlyMap<string, Answers.Entry>;
  readonly parents: ReadonlyMap<string, string>;
}

const serviceOf = (order: Answers.Entry, { accounts, parents, products, servers }: Known) => {
  const status = text(order, "status");
  const account = text(order, "service_type") === "hosting" ? accounts.get(text(order, "service_id")) : undefined;
  const title = text(order, "title");
  return {
    id: text(order, "id"),
    customer: text(order, "client_id"),
    ...(isAddon(order)
      ? { parent: parents.get(groupOf(order)) ?? "", name: title, taxed: "yes" }
      : { product: text(products, text(order, "product_id")) || title }),
    quantity: text(order, "quantity"),
    status: serviceStatuses[status] ?? status,
    cycle: cycleOf(order, totalOf(order)),
    ...amountsOf(order),
    // It is there for as long as it is paid.
    endsOn: !isCanceled(order) && endsWithPeriod(order) ? dayIn(order, "expires_at") : "",
    suspendedFor: status === "suspended" ? text(order, "reason") : "",
    ...(account === undefined
      ? {}
      : {
          domain: `${text(account, "sld")}${text(account, "tld")}`,
          username: text(account, "username"),
          server: text(servers, text(account, "server_id")),
          ip: text(account, "ip"),
        }),
  };
};

/** What was not paid in time is suspended there also if it is a domain, which nobody can suspend. */
const domainStatuses: Readonly<Record<string, string>> = {
  pending_setup: "pending",
  failed_setup: "pending",
  failed_renew: "active",
  suspended: "expired",
  canceled: "cancelled",
};

const endsWithPeriod = ({ meta }: Answers.Entry): boolean => isEntry(meta) && isYes(meta, "cancel_at_period_end");
const isInvoiced = (order: Answers.Entry): boolean => text(order, "invoice_option") === "issue-invoice";

/** Before a domain is set up, only the order says what it is called. */
const orderedName = ({ config }: Answers.Entry): string => {
  const asked = isEntry(config) ? config : {};
  const action = text(asked, "action");
  return `${text(asked, `${action}_sld`)}${text(asked, `${action}_tld`)}`;
};

const domainOf = (order: Answers.Entry, domain: Answers.Entry) => {
  const status = text(order, "status");
  const years = /^(\d+)Y$/.exec(text(order, "period"))?.[1];
  return {
    id: text(order, "id"),
    customer: text(order, "client_id"),
    name: String.toLowerCase(text(domain, "domain") || orderedName(order)),
    registrar: text(domain, "registrar"),
    status: domainStatuses[status] ?? status,
    years: years ?? text(domain, "period"),
    ...amountsOf(order),
    registeredOn: dayIn(domain, "registered_at") || dayIn(order, "created_at"),
    expiresOn: dayIn(domain, "expires_at"),
    autoRenew: isInvoiced(order) && !endsWithPeriod(order) ? "yes" : "no",
    nameservers: Array.join(
      Array.filter(
        Array.map(["ns1", "ns2", "ns3", "ns4"], (name) => text(domain, name)),
        String.isNonEmpty,
      ),
      " ",
    ),
  };
};

const subtotalOf = (invoice: Answers.Entry): BigDecimal.BigDecimal =>
  BigDecimal.sumAll(Array.map(partsOf(invoice, "lines"), totalOf));

/** A refund is an invoice of its own there, with the lines of the other and less than nothing to pay. */
const isReturn = (invoice: Answers.Entry): boolean => BigDecimal.isNegative(subtotalOf(invoice));

/** The invoice that such a one reverses is only named in its notes. */
const returnedBy = (invoice: Answers.Entry): ReadonlyArray<string> =>
  Array.fromNullishOr(/Refund for #(\d+) invoice/.exec(text(invoice, "notes"))?.[1]);

const invoiceOf = (invoice: Answers.Entry, returned: ReadonlySet<string>) => {
  const id = text(invoice, "id");
  const status = text(invoice, "status");
  return {
    id,
    customer: text(invoice, "client_id"),
    number: text(invoice, "serie_nr"),
    status: returned.has(id) ? "refunded" : status,
    issuedOn: dayIn(invoice, "created_at"),
    dueOn: dayIn(invoice, "due_at"),
    paidOn: dayIn(invoice, "paid_at"),
    total: BigDecimal.format(BigDecimal.sum(subtotalOf(invoice), decimalIn(invoice, "tax"))),
    ...(BigDecimal.isZero(decimalIn(invoice, "tax"))
      ? {}
      : { tax1Name: text(invoice, "taxname"), tax1Rate: text(invoice, "taxrate"), tax1: text(invoice, "tax") }),
    notes: text(invoice, "notes"),
  };
};

/** What a line of an invoice can be for. */
interface Holding {
  readonly services: ReadonlySet<string>;
  readonly domains: ReadonlySet<string>;
}

const lineOf = (invoice: string, line: Answers.Entry, { domains, services }: Holding) => {
  const order = text(line, "order_id");
  return {
    invoice,
    description: text(line, "title") || "-",
    amount: BigDecimal.format(totalOf(line)),
    taxed: isYes(line, "taxed") ? "yes" : "no",
    service: services.has(order) ? order : "",
    domain: domains.has(order) ? order : "",
  };
};

const isRefund = (transaction: Answers.Entry): boolean => text(transaction, "type") === "refund";

/** What was only announced, has failed or was no payment moves no money. */
const isMoney = (transaction: Answers.Entry): boolean =>
  text(transaction, "status") === "processed" &&
  !String.startsWith("subscription")(text(transaction, "type")) &&
  !BigDecimal.isZero(decimalIn(transaction, "amount"));

const paymentOf = (transaction: Answers.Entry, payers: ReadonlyMap<string, string>, invoices: ReadonlySet<string>) => {
  const invoice = idIn(transaction, "invoice_id");
  const amount = BigDecimal.abs(decimalIn(transaction, "amount"));
  return {
    id: text(transaction, "id"),
    customer: payers.get(invoice) ?? "",
    invoice: invoices.has(invoice) ? invoice : "",
    gateway: text(transaction, "gateway"),
    reference: text(transaction, "txn_id"),
    paidOn: dayIn(transaction, "created_at"),
    amount: BigDecimal.format(isRefund(transaction) ? BigDecimal.negate(amount) : amount),
    note: text(transaction, "note"),
  };
};

/** Whoever has no account any more is known by the ticket alone, as somebody who never had one. */
const askerOf = (ticket: Answers.Entry, customers: ReadonlySet<string>): string => {
  const customer = idIn(ticket, "client_id");
  return customers.has(customer) ? customer : "";
};

const ticketOf = (ticket: Answers.Entry, customers: ReadonlySet<string>, services: ReadonlySet<string>) => {
  const customer = askerOf(ticket, customers);
  const [{ author, helpdesk }, about] = [ticket, text(ticket, "rel_type") === "order" ? text(ticket, "rel_id") : ""];
  const guest = customer === "" && isEntry(author) ? author : {};
  return {
    id: text(ticket, "id"),
    customer,
    guestName: text(guest, "name"),
    guestEmail: text(guest, "email"),
    number: text(ticket, "id"),
    department: isEntry(helpdesk) ? text(helpdesk, "name") : "",
    subject: text(ticket, "subject"),
    status: text(ticket, "status"),
    service: services.has(about) ? about : "",
  };
};

/** Notes are only for the staff. */
const messagesOf = (ticket: Answers.Entry, customers: ReadonlySet<string>, staff: Answers.Entry) => {
  const own = { ticket: text(ticket, "id"), markdown: "yes" };
  const asker = askerOf(ticket, customers) === "" ? "guest" : "customer";
  return [
    ...Array.map(partsOf(ticket, "messages"), (message) => {
      const admin = idIn(message, "admin_id");
      return {
        ...own,
        id: text(message, "id"),
        author: admin === "" ? asker : "staff",
        admin: text(staff, admin),
        writtenAt: text(message, "created_at"),
        message: text(message, "content") || "-",
        internal: "",
      };
    }),
    ...Array.map(partsOf(ticket, "notes"), (note) => ({
      ...own,
      id: `note-${text(note, "id")}`,
      author: "staff",
      admin: text(staff, idIn(note, "admin_id")),
      writtenAt: text(note, "created_at"),
      message: text(note, "note") || "-",
      internal: "yes",
    })),
  ];
};

const idsOf = (entries: ReadonlyArray<Answers.Entry>): ReadonlySet<string> =>
  new Set(Array.map(entries, (entry) => text(entry, "id")));

/** A client has twenty fields that the operator can use as they like. */
const custom = Array.makeBy(20, (index) => `custom_${index + 1}`);

/** Its clock is that of UTC unless somebody has set another one. A ticket is on hold there once staff have answered. */
const plan: Importer.Plan = {
  source: "fossbilling",
  timeZone: "UTC",
  values: { tickets: { status: { on_hold: "answered" } } },
  // Invoices and news have addresses there that say nothing of which one it is.
  addresses: Importer.addresses(
    {
      articles: ["/support/kb/*/{name}"],
      services: ["/order/service/manage/{id}"],
      domains: ["/order/service/manage/{id}"],
      tickets: ["/support/ticket/{id}"],
    },
    {
      "/client": "/",
      "/client/profile": "/account",
      "/invoice/*": "/invoices",
      "/news/*": "/news",
      "/order/*": "/store",
      "/order/service": "/products",
      "/support": "/tickets",
      "/support/contact-us": "/tickets/new",
      "/support/kb/*": "/help",
      "/cart": "/checkout",
    },
  ),
};

const taxOf = (tax: Answers.Entry) => ({
  id: text(tax, "id"),
  name: text(tax, "name"),
  taxRate: text(tax, "taxrate"),
  country: text(tax, "country"),
  area: text(tax, "state"),
});

/** An article. Only its own answer has what is written there. */
const articleOf = (article: Answers.Entry) => {
  const isOut = text(article, "status") === "active";
  return {
    id: text(article, "id"),
    category: text(article, "kb_article_category_id"),
    title: text(article, "title"),
    slug: text(article, "slug"),
    body: text(article, "content") || "-",
    readers: isOut ? "everyone" : "nobody",
    publishedAt: isOut ? text(article, "created_at") : "",
    views: text(article, "views"),
  };
};

/** Reads everything. It takes as long as the other side needs for a question for each domain, ticket and article. */
export const read = Effect.fn("FossBilling.read")(function* (access: Access) {
  const ask = asking(access);
  const clients = yield* listed(ask, "client/get_list");
  const products = yield* namesFrom(ask, "product/get_pairs");
  const servers = yield* namesFrom(ask, "servicehosting/server_get_pairs");
  const staff = yield* namesFrom(ask, "staff/get_pairs");
  const accounts = yield* listed(ask, "servicehosting/account_get_list");

  const main = yield* listed(ask, orders);
  const ordering = yield* ask("extension/config_get", { ext: "mod_order" });
  const hidden =
    isEntry(ordering) && isYes(ordering, "show_addons")
      ? []
      : yield* Effect.forEach(
          main,
          (order) => Effect.map(ask("order/addons", { id: text(order, "id") }), entriesIn),
          politely,
        );
  const ordered = [...main, ...Array.flatten(hidden)];
  const services = Array.filter(ordered, (order) => !isDomain(order));
  const domains = yield* Effect.forEach(
    Array.filter(ordered, isDomain),
    (order) =>
      Effect.map(ask("order/service", { id: text(order, "id") }), (domain) => ({
        order,
        domain: isEntry(domain) ? domain : {},
      })),
    politely,
  );

  const invoices = yield* listed(ask, "invoice/get_list");
  const transactions = Array.filter(yield* listed(ask, "invoice/transaction_get_list"), isMoney);
  const tickets = yield* Effect.forEach(
    yield* listed(ask, "support/ticket_get_list"),
    (ticket) =>
      Effect.map(ask("support/ticket_get", { id: text(ticket, "id") }), (whole) => (isEntry(whole) ? whole : ticket)),
    politely,
  );

  const taxes = yield* listed(ask, "invoice/tax_get_list");
  const categories = yield* listed(ask, "support/kb_category_get_list");
  const articles = yield* Effect.forEach(
    yield* listed(ask, "support/kb_article_get_list"),
    (article) =>
      Effect.map(ask("support/kb_article_get", { id: text(article, "id") }), (whole) =>
        isEntry(whole) ? whole : article,
      ),
    politely,
  );

  const customers = idsOf(clients);
  const holding = { services: idsOf(services), domains: idsOf(Array.map(domains, ({ order }) => order)) };
  const known = {
    products,
    servers,
    accounts: new Map(Array.map(accounts, (account) => [text(account, "id"), account])),
    parents: new Map(
      Array.map(
        Array.filter(services, (order) => !isAddon(order)),
        (order) => [groupOf(order), text(order, "id")],
      ),
    ),
  };
  const returns = Array.filter(invoices, isReturn);
  const issued = Array.filter(invoices, (invoice) => isYes(invoice, "approved") && !isReturn(invoice));
  const returned = new Set([
    ...Array.flatMap(returns, returnedBy),
    ...Array.map(Array.filter(transactions, isRefund), (refund) => idIn(refund, "invoice_id")),
  ]);
  const payers = new Map(Array.map(invoices, (invoice) => [text(invoice, "id"), text(invoice, "client_id")]));
  const brought = idsOf(issued);
  const lines: Importer.Lines = {
    taxes: Array.map(taxes, taxOf),
    categories: Array.map(categories, (category) => ({
      id: text(category, "id"),
      name: text(category, "title"),
      readers: "everyone",
    })),
    articles: Array.map(articles, articleOf),
    customers: Array.map(clients, customerOf),
    contacts: Array.map(
      Array.filter(clients, (client) => !Array.contains(["", text(client, "email")], text(client, "billing_email"))),
      billingOf,
    ),
    services: Array.map(services, (order) => serviceOf(order, known)),
    domains: Array.map(domains, ({ domain, order }) => domainOf(order, domain)),
    invoices: Array.map(issued, (invoice) => invoiceOf(invoice, returned)),
    lines: Array.flatMap(issued, (invoice) =>
      Array.map(partsOf(invoice, "lines"), (line) => lineOf(text(invoice, "id"), line, holding)),
    ),
    payments: Array.map(transactions, (transaction) => paymentOf(transaction, payers, brought)),
    tickets: Array.map(tickets, (ticket) => ticketOf(ticket, customers, holding.services)),
    messages: Array.flatMap(tickets, (ticket) => messagesOf(ticket, customers, staff)),
  };
  const running = Array.filter(ordered, (order) => !isCanceled(order) && text(order, "period") !== "");
  const told = {
    drafts: invoices.length - issued.length - returns.length,
    returns: returns.length,
    attachments: count(
      tickets,
      (ticket) => Array.filter(partsOf(ticket, "messages"), (message) => text(message, "attachment") !== "").length,
    ),
    fields: count(clients, (client) => Array.filter(custom, (name) => text(client, name) !== "").length),
    extras: Array.filter(domains, ({ domain }) => isYes(domain, "privacy")).length,
    passwords: clients.length,
    uninvoiced: Array.filter(running, (order) => !isDomain(order) && !isInvoiced(order)).length,
  };
  return { plan, lines, told };
});
