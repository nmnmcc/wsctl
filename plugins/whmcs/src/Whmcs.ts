/**
 * Reads what a WHMCS knows through its API and writes it down as the files of an import, which can be read, corrected
 * and taken over like any others. Nothing is changed there.
 *
 * It follows the public reference of that API and nothing else. What an answer lacks is missing in the files, where the
 * check of the import finds it. What the API does not tell, or what wsctl has no place for, is counted.
 */
import { Answers, Failure, Http, Importer } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Number, Option, Record, Result, Schema, String } from "effect";
import { Base64 } from "effect/encoding";

import { type Access, type Ask, asking, listed, listIn, wordsIn } from "./Asking.ts";
import { addonId, catalogueOf, cycleOf } from "./Catalogue.ts";
import { announcementsOf, repliesOf } from "./News.ts";
import { promotionsOf } from "./Promotions.ts";
import { affiliateOf, isAccepted, itemsOf, quoteOf } from "./Selling.ts";

const { count, dayIn, idIn, isEntry, isNothing, isYes, languageNamed, politely, sumOf, text, worded, yes } = Answers;

/** A number with the code of its country has a full stop behind that code. */
const phoneIn = (entry: Answers.Entry): string => {
  const whole = text(entry, "phonenumberformatted");
  return String.startsWith("+")(whole) ? String.replace(".", "")(whole) : text(entry, "phonenumber");
};

const personIn = (entry: Answers.Entry): string =>
  text(entry, "fullname") || String.trim(`${text(entry, "firstname")} ${text(entry, "lastname")}`);

const addressIn = (entry: Answers.Entry) => ({
  address1: text(entry, "address1"),
  address2: text(entry, "address2"),
  city: text(entry, "city"),
  area: text(entry, "state"),
  postcode: text(entry, "postcode"),
  country: text(entry, "countrycode") || text(entry, "country"),
  phone: phoneIn(entry),
});

/** The one who signs in to an account. Before there were several, it was the account itself. */
const ownerIn = (client: Answers.Entry) => Array.findFirst(listIn(client, "users"), (user) => isYes(user, "is_owner"));

const customerOf = (
  listing: Answers.Entry,
  client: Answers.Entry,
  groups: ReadonlyMap<string, string>,
  passwordHash: string,
) => {
  const owner = Option.getOrElse(ownerIn(client), (): Answers.Entry => ({}));
  return {
    id: text(listing, "id"),
    email: text(client, "email"),
    name: personIn(client),
    company: text(client, "companyname"),
    ...addressIn(client),
    taxId: text(client, "tax_id"),
    currency: text(client, "currency_code"),
    language: languageNamed(text(client, "language")),
    group: groups.get(idIn(client, "groupid")) ?? "",
    status: worded(text(client, "status")),
    registeredOn: dayIn(listing, "datecreated"),
    ownerEmail: text(owner, "email"),
    ownerName: text(owner, "name"),
    passwordHash,
    verified: yes(isYes(client, "email_verified")),
    credit: text(client, "credit"),
    gateway: text(client, "defaultgateway"),
    taxExempt: yes(isYes(client, "taxexempt")),
    lateFeeExempt: yes(isYes(client, "latefeeoveride")),
    noticeExempt: yes(isYes(client, "overideduenotices")),
    chargeExempt: yes(isYes(client, "disableautocc")),
    staysActive: yes(isYes(client, "overrideautoclose")),
    separateInvoices: yes(isYes(client, "separateinvoices")),
    marketing: yes(isYes(client, "marketing_emails_opt_in")),
    notes: text(client, "notes"),
  };
};

const copied = {
  generalemails: "general",
  invoiceemails: "invoice",
  productemails: "product",
  domainemails: "domain",
  supportemails: "support",
};

const contactOf = (contact: Answers.Entry) => ({
  id: text(contact, "id"),
  customer: text(contact, "userid"),
  email: text(contact, "email"),
  name: personIn(contact),
  company: text(contact, "companyname"),
  ...addressIn(contact),
  copies: having(contact, copied),
});

/** Which account a contact is of, and their address, by which they are the same. */
const contactName = ({ customer, email }: { readonly customer: string; readonly email: string }): string =>
  `${customer} ${String.toLowerCase(email)}`;

/** What people may do in an account, by its name there. */
const permissions: Readonly<Record<string, string>> = {
  profile: "profile",
  contacts: "contacts",
  products: "services",
  manageproducts: "services.change",
  productsso: "services.access",
  domains: "domains",
  managedomains: "domains.change",
  invoices: "billing",
  quotes: "quotes",
  tickets: "support",
  affiliates: "affiliate",
  emails: "mails",
  orders: "orders",
};

/** Those who sign in to an account beside its owner, with what they may do there. */
const membersOf = Effect.fnUntraced(function* (ask: Ask, customer: string, client: Answers.Entry) {
  const others = Array.filter(listIn(client, "users"), (user) => !isYes(user, "is_owner"));
  return yield* Effect.forEach(others, (user) => {
    const id = text(user, "id");
    const email = text(user, "email");
    return ask("GetUserPermissions", { user_id: id, client_id: customer }).pipe(
      Effect.map((answer) => wordsIn(answer, "permissions")),
      // Without an answer they get in nowhere, until somebody invites them.
      Effect.catchIf(Failure.isRefusal, () => Effect.succeed([])),
      Effect.map((names) => ({
        id: `user-${customer}-${id}`,
        customer,
        email,
        name: text(user, "name") || email,
        permissions: Array.join(
          Array.flatMap(names, (name) => Array.fromNullishOr(permissions[name])),
          " ",
        ),
      })),
    );
  });
});

/** Whether a payment provider has what is charged. Others lie in the database there, and nobody can take them along. */
const isElsewhere = (method: Answers.Entry) =>
  text(method, "gateway_name") !== "" && text(method, "remote_token") !== "";

const Names = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String));

/** What a payment provider calls it. Of one that knows customers, WHMCS keeps both names as JSON. */
const methodOf = (customer: string, method: Answers.Entry) => {
  const token = text(method, "remote_token");
  return {
    id: text(method, "id"),
    customer,
    gateway: text(method, "gateway_name"),
    token: Option.match(Schema.decodeOption(Names)(token), {
      onNone: () => token,
      onSome: (names) => Array.join(Record.values(names), " "),
    }),
  };
};

/** The day from which on a service is not there any more, if its customer wants that: once what is paid is over. */
const endOf = (service: Answers.Entry, request: Answers.Entry | undefined) =>
  request === undefined || !Array.contains(["Active", "Suspended"], text(service, "status"))
    ? {}
    : { endsOn: dayIn(service, "nextduedate") || dayIn(request, "date"), endsFor: text(request, "reason") };

const serviceOf = (service: Answers.Entry) => ({
  id: text(service, "id"),
  customer: text(service, "clientid"),
  product: idIn(service, "pid") || text(service, "name"),
  quantity: text(service, "qty"),
  status: worded(text(service, "status")),
  domain: text(service, "domain"),
  username: text(service, "username"),
  password: text(service, "password"),
  server: text(service, "servername"),
  ip: text(service, "dedicatedip"),
  cycle: cycleOf(service),
  firstAmount: text(service, "firstpaymentamount"),
  recurringAmount: text(service, "recurringamount"),
  registeredOn: dayIn(service, "regdate"),
  paidUntil: dayIn(service, "nextduedate"),
  suspendedFor: text(service, "suspensionreason"),
  overdueExempt: yes(isYes(service, "overideautosuspend")),
  gateway: text(service, "paymentmethod"),
  subscription: text(service, "subscriptionid"),
  notes: text(service, "notes"),
});

const addonOf = (addon: Answers.Entry) => ({
  id: addonId(text(addon, "id")),
  customer: text(addon, "userid"),
  parent: text(addon, "serviceid"),
  // Staff there can sell what is no product as well.
  ...(idIn(addon, "addonid") === ""
    ? { product: "", name: text(addon, "name"), taxed: isYes(addon, "tax") ? "yes" : "no" }
    : { product: addonId(text(addon, "addonid")), name: "", taxed: "" }),
  quantity: text(addon, "qty"),
  status: worded(text(addon, "status")),
  cycle: cycleOf(addon),
  recurringAmount: text(addon, "recurring"),
  registeredOn: dayIn(addon, "regdate"),
  paidUntil: dayIn(addon, "nextduedate"),
  gateway: text(addon, "paymentmethod"),
  notes: text(addon, "notes"),
});

/** What a domain has besides its name. */
const extras = { idprotection: "idProtection", dnsmanagement: "records", emailforwarding: "forwards" };

/** The words for all that an entry has of what it can have. */
const having = (entry: Answers.Entry, words: Readonly<Record<string, string>>): string =>
  Array.join(
    Array.flatMap(Record.toEntries(words), ([flag, word]) => (isYes(entry, flag) ? [word] : [])),
    " ",
  );

const domainOf = (domain: Answers.Entry) => ({
  id: text(domain, "id"),
  customer: text(domain, "userid"),
  name: String.toLowerCase(text(domain, "domainname")),
  registrar: text(domain, "registrar"),
  status: worded(text(domain, "status")),
  years: text(domain, "regperiod"),
  firstAmount: text(domain, "firstpaymentamount"),
  recurringAmount: text(domain, "recurringamount"),
  registeredOn: dayIn(domain, "regdate"),
  expiresOn: dayIn(domain, "expirydate"),
  paidUntil: dayIn(domain, "nextduedate"),
  autoRenew: isYes(domain, "donotrenew") ? "no" : "yes",
  gateway: text(domain, "paymentmethod"),
  notes: text(domain, "notes"),
  extras: having(domain, extras),
});

const invoiceOf = (invoice: Answers.Entry) => {
  const id = text(invoice, "id");
  const status = worded(text(invoice, "status"));
  const isOpen = Array.contains(["unpaid", "collections", "payment_pending"], status);
  return {
    id,
    customer: text(invoice, "userid"),
    number: text(invoice, "invoicenum"),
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
    gateway: text(invoice, "paymentmethod"),
    notes: text(invoice, "notes"),
  };
};

/** What a line of an invoice is for, if that is among what the customer has. */
interface Holding {
  readonly services: ReadonlySet<string>;
  readonly domains: ReadonlySet<string>;
}

const lineOf = (invoice: string, item: Answers.Entry, { domains, services }: Holding) => {
  const type = text(item, "type");
  const id = type === "Addon" ? addonId(text(item, "relid")) : text(item, "relid");
  return {
    invoice,
    description: text(item, "description") || "-",
    amount: text(item, "amount"),
    taxed: isYes(item, "taxed") ? "yes" : "no",
    service: Array.contains(["Hosting", "Addon"], type) && services.has(id) ? id : "",
    domain: String.startsWith("Domain")(type) && domains.has(id) ? id : "",
  };
};

const paymentOf = (transaction: Answers.Entry) => {
  return {
    id: text(transaction, "id"),
    customer: text(transaction, "userid"),
    invoice: idIn(transaction, "invoiceid"),
    gateway: text(transaction, "gateway"),
    reference: text(transaction, "transid"),
    paidOn: dayIn(transaction, "date"),
    amount: text(transaction, "amountin"),
    refund: text(transaction, "amountout"),
    fee: text(transaction, "fees"),
    refundOf: idIn(transaction, "refundid"),
    note: text(transaction, "description"),
  };
};

const ticketOf = (ticket: Answers.Entry, services: ReadonlySet<string>) => {
  const customer = idIn(ticket, "userid");
  const [, service = ""] = /^S(\d+)$/.exec(text(ticket, "service")) ?? [];
  return {
    id: text(ticket, "ticketid"),
    customer,
    guestName: customer === "" ? text(ticket, "name") : "",
    guestEmail: customer === "" ? text(ticket, "email") : "",
    number: text(ticket, "tid"),
    department: text(ticket, "deptname"),
    subject: text(ticket, "subject"),
    status: text(ticket, "status"),
    priority: String.toLowerCase(text(ticket, "priority")),
    service: services.has(service) ? service : "",
  };
};

/** The first reply is the message with which the ticket was opened. Notes are only for the staff. */
const messagesOf = (ticket: Answers.Entry) => {
  const id = text(ticket, "ticketid");
  return [
    ...Array.map(listIn(ticket, "replies"), (reply) => ({
      id: `${id}-${text(reply, "replyid")}`,
      ticket: id,
      author: text(reply, "admin") === "" && text(reply, "requestor_type") !== "Operator" ? "customer" : "staff",
      admin: text(reply, "admin"),
      writtenAt: text(reply, "date"),
      message: text(reply, "message") || "-",
      internal: "",
    })),
    ...Array.map(listIn(ticket, "notes"), (note) => ({
      id: `${id}-note-${text(note, "noteid")}`,
      ticket: id,
      author: "staff",
      admin: text(note, "admin"),
      writtenAt: text(note, "date"),
      message: text(note, "message") || "-",
      internal: "yes",
    })),
  ];
};

/** The files that were sent with a message, which are gone if somebody has cleaned up there. */
const filesWith = (message: Answers.Entry) =>
  Array.filter(listIn(message, "attachments"), (file) => text(file, "filename") !== "");

const isCleaned = (message: Answers.Entry) => isYes(message, "attachments_removed");

/** The end of the name of a file that says of what type it is. */
const typeOf = (name: string): string => /\.[A-Za-z0-9]{1,10}$/.exec(name)?.[0] ?? "";

/** The files of a ticket, with how they are asked for. The message that it was opened with goes by the ticket. */
const attachedTo = (ask: Ask, ticket: Answers.Entry) => {
  const id = text(ticket, "ticketid");
  const of = (message: Answers.Entry, type: string, relatedid: string, own: string) =>
    isCleaned(message)
      ? []
      : Array.map(filesWith(message), (file) => {
          const index = text(file, "index");
          const name = text(file, "filename");
          return {
            row: { id: `${own}-${index}`, reply: own, file: `${own}-${index}${typeOf(name)}`, name },
            content: Effect.flatMap(ask("GetTicketAttachment", { relatedid, type, index }), (answer) =>
              Result.match(Base64.decode(text(answer, "data")), {
                onSuccess: Effect.succeed,
                onFailure: () => Failure.refused(`GetTicketAttachment: ${own} has a file that cannot be read.`),
              }),
            ),
          };
        });
  return [
    ...Array.flatMap(listIn(ticket, "replies"), (reply) => {
      const own = idIn(reply, "replyid");
      const isFirst = own === "";
      return of(reply, isFirst ? "ticket" : "reply", isFirst ? id : own, `${id}-${text(reply, "replyid")}`);
    }),
    ...Array.flatMap(listIn(ticket, "notes"), (note) =>
      of(note, "note", text(note, "noteid"), `${id}-note-${text(note, "noteid")}`),
    ),
  ];
};

const groupOf = (group: Answers.Entry) => ({
  name: text(group, "groupname"),
  discount: text(group, "discountpercent"),
  overdueExempt: yes(isYes(group, "susptermexempt")),
  separateInvoices: yes(isYes(group, "separateinvoices")),
});

/** What the statuses mean that every installation has. Those that somebody added wait for an answer. */
const meanings: Readonly<Record<string, string>> = { Answered: "resting", "On Hold": "held", Closed: "done" };

/** What stands there for a status that is called otherwise here. */
const ownWords = { "Customer-Reply": "open" };
/** Its articles and downloads do not come, so their addresses lead to the help as a whole. */
const addresses = Importer.addresses(
  {
    invoices: ["/viewinvoice.php?id={id}", "/dl.php?type=i&id={id}"],
    quotes: ["/viewquote.php?id={id}", "/dl.php?type=q&id={id}"],
    tickets: ["/viewticket.php?tid={name}"],
    services: ["/clientarea.php?action=productdetails&id={id}", "/upgrade.php?id={id}"],
    domains: ["/clientarea.php?action=domaindetails&id={id}"],
    products: ["/cart.php?a=add&pid={id}"],
    affiliates: ["/aff.php?aff={id}"],
    announcements: ["/announcements/{id}/*", "/announcements.php?id={id}", "/index.php?rp=/announcements/{id}/*"],
  },
  {
    "/clientarea.php": "/",
    "/clientarea.php?action=details": "/account",
    "/clientarea.php?action=domains": "/domains",
    "/clientarea.php?action=invoices": "/invoices",
    "/clientarea.php?action=quotes": "/quotes",
    "/clientarea.php?action=services": "/services",
    "/affiliates.php": "/account/affiliate",
    "/announcements.php": "/news",
    "/announcements": "/news",
    "/index.php?rp=/announcements": "/news",
    "/cart.php": "/store",
    "/cart.php?a=view": "/checkout",
    "/downloads.php": "/help",
    "/downloads/*": "/help",
    "/index.php?rp=/download/*": "/help",
    "/knowledgebase.php": "/help",
    "/knowledgebase/*": "/help",
    "/index.php?rp=/knowledgebase/*": "/help",
    "/register.php": "/register",
    "/serverstatus.php": "/status",
    "/submitticket.php": "/tickets/new",
    "/supporttickets.php": "/tickets",
  },
);

const plan: Importer.Plan = { source: "whmcs", values: { tickets: { status: ownWords } }, addresses };

/** Reads everything. It takes as long as the other side needs for a question for each account, invoice and ticket. */
export const read = Effect.fn("Whmcs.read")(function* (access: Access) {
  const http = yield* Http.Http;
  const ask = asking(access);
  const groups = listIn(yield* ask("GetClientGroups"), "groups");
  const groupNames = new Map(Array.map(groups, (group) => [text(group, "id"), text(group, "groupname")] as const));
  const currencies = listIn(yield* ask("GetCurrencies"), "currencies");
  const everywhere = { ignore_dept_assignments: "true" };
  const departments = listIn(yield* ask("GetSupportDepartments", everywhere), "departments");
  const statuses = listIn(yield* ask("GetSupportStatuses"), "statuses");
  const products = listIn(yield* ask("GetProducts"), "products");
  const tariffs = yield* Effect.forEach(currencies, (currency) =>
    Effect.map(ask("GetTLDPricing", { currencyid: text(currency, "id") }), ({ pricing }) => ({
      currency: text(currency, "code"),
      extensions: isEntry(pricing) ? Array.filter(Record.values(pricing), isEntry) : [],
    })),
  );
  const clients = yield* listed(ask, "GetClients", "clients");
  const accounts = yield* Effect.forEach(
    clients,
    Effect.fnUntraced(function* (listing) {
      const clientid = text(listing, "id");
      const said = yield* ask("GetClientsDetails", { clientid });
      const client = isEntry(said["client"]) ? said["client"] : said;
      const passwordHash = yield* ask("GetClientPassword", { userid: clientid }).pipe(
        Effect.map((answer) => text(answer, "password")),
        // Without the password, its owner asks for a new one.
        Effect.catchIf(Failure.isRefusal, () => Effect.succeed("")),
      );
      const transactions = listIn(yield* ask("GetTransactions", { clientid }), "transactions");
      const methods = listIn(yield* ask("GetPayMethods", { clientid }), "paymethods");
      return {
        id: clientid,
        client,
        members: yield* membersOf(ask, clientid, client),
        transactions,
        methods,
        row: customerOf(listing, client, groupNames, passwordHash),
      };
    }),
    politely,
  );
  const contacts = Array.map(yield* listed(ask, "GetContacts", "contacts"), contactOf);
  const contactNames = new Set(Array.map(contacts, contactName));
  const members = Array.flatMap(accounts, (account) => account.members);
  const allowed = new Map(Array.map(members, (member) => [contactName(member), member.permissions] as const));
  const services = yield* listed(ask, "GetClientsProducts", "products");
  const requests = new Map(
    Array.map(
      yield* listed(ask, "GetCancelledPackages", "packages"),
      (request) => [text(request, "relid"), request] as const,
    ),
  );
  const addons = yield* listed(ask, "GetClientsAddons", "addons");
  const domains = yield* listed(ask, "GetClientsDomains", "domains");
  const [issued, drafts] = Array.partition(yield* listed(ask, "GetInvoices", "invoices"), (invoice) =>
    text(invoice, "status") === "Draft" ? Result.fail(invoice) : Result.succeed(invoice),
  );
  const invoices = yield* Effect.forEach(
    issued,
    (invoice) => Effect.map(ask("GetInvoice", { invoiceid: text(invoice, "id") }), (whole) => ({ invoice, whole })),
    politely,
  );
  const [quotes, accepted] = Array.partition(yield* listed(ask, "GetQuotes", "quotes"), (quote) =>
    isAccepted(quote) ? Result.fail(quote) : Result.succeed(quote),
  );
  const affiliates = yield* listed(ask, "GetAffiliates", "affiliates");
  const currencyCodes = new Map(
    Array.map(currencies, (currency) => [text(currency, "id"), text(currency, "code")] as const),
  );
  const tickets = yield* Effect.forEach(
    yield* listed(ask, "GetTickets", "tickets", everywhere),
    (ticket) => ask("GetTicket", { ticketid: text(ticket, "id"), repliessort: "ASC" }),
    politely,
  );

  const replies = yield* repliesOf(ask);
  const announcements = yield* announcementsOf(ask);

  const catalogue = yield* catalogueOf({ products, tariffs, clients: accounts, services, addons, domains });
  const promotions = listIn(yield* ask("GetPromotions"), "promotions");
  const offered = promotionsOf(
    promotions,
    {
      products: new Set(Array.map(catalogue.lines.products, ({ id }) => id)),
      extensions: new Set(Array.map(catalogue.lines.extensions, ({ name }) => name)),
    },
    DateTime.formatIsoDateUtc(yield* DateTime.now),
  );
  // Of those that lower only some renewals, the price would have to rise after the last.
  const passing = new Set(
    Array.map(
      Array.filter(promotions, (promotion) => isYes(promotion, "recurring") && idIn(promotion, "recurfor") !== ""),
      (promotion) => text(promotion, "id"),
    ),
  );
  const serviceRows = [
    ...Array.map(services, (service) => ({
      ...serviceOf(service),
      ...endOf(service, requests.get(text(service, "id"))),
    })),
    ...Array.map(addons, addonOf),
  ];
  const holding = {
    services: new Set(Array.map(serviceRows, ({ id }) => id)),
    domains: new Set(Array.map(domains, (domain) => text(domain, "id"))),
  };
  const attached = Array.flatMap(tickets, (ticket) => attachedTo(ask, ticket));
  const messages = Array.flatMap(tickets, (ticket) => [...listIn(ticket, "replies"), ...listIn(ticket, "notes")]);
  return {
    plan,
    lines: {
      ...catalogue.lines,
      currencies: Array.map(currencies, (currency) => ({ code: text(currency, "code"), rate: text(currency, "rate") })),
      groups: Array.map(groups, groupOf),
      departments: Array.map(departments, (department) => ({ name: text(department, "name") })),
      statuses: Array.flatMap(statuses, (status) => {
        const name = text(status, "title");
        return name in ownWords ? [] : [{ name, meaning: meanings[name] ?? "" }];
      }),
      customers: Array.map(accounts, ({ row }) => row),
      promotions: offered.rows,
      replies,
      announcements: announcements.rows,
      // Somebody can be a contact and sign in as well.
      contacts: [
        ...Array.map(contacts, (contact) => ({ ...contact, permissions: allowed.get(contactName(contact)) ?? "" })),
        ...Array.filter(members, (member) => !contactNames.has(contactName(member))),
      ],
      methods: Array.flatMap(accounts, ({ id, methods }) =>
        Array.map(Array.filter(methods, isElsewhere), (method) => methodOf(id, method)),
      ),
      services: serviceRows,
      domains: Array.map(domains, domainOf),
      invoices: Array.map(invoices, ({ invoice }) => invoiceOf(invoice)),
      lines: Array.flatMap(invoices, ({ invoice, whole }) =>
        Array.map(listIn(whole, "items"), (item) => lineOf(text(invoice, "id"), item, holding)),
      ),
      payments: Array.flatMap(accounts, ({ transactions }) =>
        Array.filter(
          Array.map(transactions, paymentOf),
          ({ amount, refund }) => !isNothing(amount) || !isNothing(refund),
        ),
      ),
      affiliates: Array.map(affiliates, affiliateOf),
      quotes: Array.map(quotes, (quote) => quoteOf(quote, currencyCodes)),
      items: Array.flatMap(quotes, itemsOf),
      tickets: Array.map(tickets, (ticket) => ticketOf(ticket, holding.services)),
      messages: Array.flatMap(tickets, messagesOf),
      attachments: Array.map(attached, ({ row }) => row),
    },
    enclosures: Array.map(attached, ({ content, row }) => ({
      name: row.file,
      content: Effect.provideService(content, Http.Http, http),
    })),
    told: {
      ...catalogue.told,
      drafts: drafts.length,
      accepted: accepted.length,
      attachments: count(Array.filter(messages, isCleaned), (message) => filesWith(message).length),
      kept: Number.sumAll(
        Array.map(accounts, ({ methods }) => Array.countBy(methods, (method) => !isElsewhere(method))),
      ),
      people: Array.countBy(members, (member) => member.permissions === ""),
      lapsed: offered.lapsed,
      conditional: offered.conditional,
      reduced: Array.filter(services, (service) => passing.has(text(service, "promoid"))).length,
      translations: announcements.translations,
      passwords: Array.filter(accounts, ({ row }) => row.passwordHash === "").length,
    },
  };
});
