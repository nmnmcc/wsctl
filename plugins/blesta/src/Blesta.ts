import { Answers, Importer } from "@nmnmcc/wsctl/plugin";
/**
 * Reads what a Blesta knows through its API and writes it down as the files of an import, which can be read, corrected and
 * taken over like any others. Nothing is changed there.
 *
 * It follows the public reference of that API and nothing else. What an answer lacks is missing in the files, where the
 * check of the import finds it. What the API does not tell, or what wsctl has no place for, is counted.
 */
import { Array, BigDecimal, DateTime, Effect, Number, Option, Result, String } from "effect";

import {
  type Access,
  type Ask,
  asking,
  companyOf,
  entryIn,
  hasPlugin,
  listed,
  listIn,
  momentIn,
  pairsIn,
  wordIn,
} from "./Asking.ts";
import { catalogueOf, cycleOf, moduleOf, promotionsOf } from "./Catalogue.ts";
import { helpOf, repliesOf } from "./Help.ts";

const { count, decimalIn, idIn, inCurrency, isNothing, isYes, languageTagged, partsOf, politely, rateOf, text, yes } =
  Answers;

const personIn = (entry: Answers.Entry): string =>
  String.trim(`${text(entry, "first_name")} ${text(entry, "last_name")}`);

const profileOf = (contact: Answers.Entry) => ({
  email: text(contact, "email"),
  name: personIn(contact) || text(contact, "company") || text(contact, "email"),
  company: text(contact, "company"),
  address1: text(contact, "address1"),
  address2: text(contact, "address2"),
  city: text(contact, "city"),
  area: text(contact, "state"),
  postcode: text(contact, "zip"),
  country: text(contact, "country"),
});

/** Somebody who belongs to a client, with how they are called. */
interface Person {
  readonly contact: Answers.Entry;
  readonly phone: string;
}

const isOwner = ({ contact }: Person): boolean => text(contact, "contact_type") === "primary";

const contactOf = ({ contact, phone }: Person) => ({
  id: text(contact, "id"),
  customer: text(contact, "client_id"),
  ...profileOf(contact),
  phone,
  copies: text(contact, "contact_type") === "billing" ? "invoice" : "",
});

/** What is asked of each client. */
const clientOf = Effect.fnUntraced(function* (ask: Ask, client_id: string) {
  const client = entryIn(yield* ask("clients/get", { client_id }));
  const people = yield* Effect.forEach(listIn(yield* ask("contacts/getAll", { client_id })), (contact) =>
    Effect.map(ask("contacts/getNumbers", { contact_id: text(contact, "id"), type: "phone" }), (numbers): Person => ({
      contact,
      phone: Option.match(Array.head(listIn(numbers)), {
        onNone: () => "",
        onSome: (number) => text(number, "number"),
      }),
    })),
  );
  const settings = pairsIn(client["settings"]);
  const currency = text(settings, "default_currency");
  const notes = Array.map(listIn(yield* ask("clients/getNoteList", { client_id })), (note) =>
    Array.join(Array.filter([text(note, "title"), text(note, "description")], String.isNonEmpty), "\n"),
  );
  return {
    id: client_id,
    currency,
    people,
    row: {
      id: client_id,
      ...profileOf(client),
      phone: Option.match(Array.findFirst(people, isOwner), { onNone: () => "", onSome: ({ phone }) => phone }),
      taxId: text(settings, "tax_id"),
      currency,
      language: languageTagged(text(settings, "language")),
      group: text(client, "group_name"),
      status: text(client, "status"),
      registeredOn: momentIn(client, "date_added"),
      credit: wordIn(yield* ask("transactions/getTotalCredit", { client_id, currency })),
      taxExempt: yes(isYes(settings, "tax_exempt")),
      notes: Array.join(notes, "\n\n"),
    },
    fields: listIn(yield* ask("clients/getCustomFieldValues", { client_id })).length,
    cards: listIn(yield* ask("accounts/getAllCcByClient", { client_id })),
    accounts: listIn(yield* ask("accounts/getAllAchByClient", { client_id })),
    services: yield* Effect.forEach(
      listIn(yield* ask("services/getAllByClient", { client_id, status: "all" })),
      (service) => serviceIn(ask, text(service, "id")),
    ),
    invoices: yield* Effect.forEach(listIn(yield* ask("invoices/getAll", { client_id, status: "all" })), (invoice) =>
      Effect.map(ask("invoices/get", { invoice_id: text(invoice, "id") }), entryIn),
    ),
    quotations: yield* Effect.forEach(
      listIn(yield* ask("quotations/getAll", { client_id, status: "all" })),
      (quotation) => Effect.map(ask("quotations/get", { quotation_id: text(quotation, "id") }), entryIn),
    ),
  };
});
type Client = Effect.Success<ReturnType<typeof clientOf>>;

/** A card or an account that a payment provider keeps has a name there, and so can whoever has it. */
const methodOf = (customer: string, kind: string, method: Answers.Entry, gateways: ReadonlyMap<string, string>) => ({
  id: `${kind}-${text(method, "id")}`,
  customer,
  gateway: gateways.get(text(method, "gateway_id")) ?? "",
  token: Array.join(
    Array.filter([text(method, "client_reference_id"), text(method, "reference_id")], String.isNonEmpty),
    " ",
  ),
});
const isElsewhere = (method: Answers.Entry): boolean => text(method, "reference_id") !== "";

const isCanceled = (service: Answers.Entry): boolean => text(service, "status") === "canceled";

/** A service, with what it costs the next time, which nobody else can say who does not know all of its options. */
const serviceIn = Effect.fnUntraced(function* (ask: Ask, service_id: string) {
  const service = entryIn(yield* ask("services/get", { service_id }));
  const pricing = entryIn(service["package_pricing"]);
  const isOver = isCanceled(service) || text(pricing, "period") === "onetime";
  return {
    service,
    pricing,
    renewal: isOver ? "" : wordIn(yield* ask("services/getRenewalPrice", { service_id })),
  };
});
type Service = Effect.Success<ReturnType<typeof serviceIn>>;

const packageIn = ({ pricing, service }: Service): string =>
  text(entryIn(service["package"]), "id") || text(pricing, "package_id");

/** What is asked for, or what its package costs as often as it was taken. */
const priceOf = ({ pricing, renewal, service }: Service, own: string): string => {
  const isOverridden = text(service, "override_price") !== "";
  const price = decimalIn(isOverridden ? service : pricing, isOverridden ? "override_price" : "price");
  const pieces = decimalIn(service, "qty");
  const amount = renewal || BigDecimal.format(BigDecimal.isZero(pieces) ? price : BigDecimal.multiply(price, pieces));
  return inCurrency(amount, text(service, "override_currency") || text(pricing, "currency"), own);
};

/** It can be known already when something ends. Some of it ends with the first term that is paid. */
const endOf = (service: Answers.Entry): string => {
  const said = momentIn(service, "date_canceled");
  return said === "" && isYes(entryIn(service["package"]), "single_term") ? momentIn(service, "date_renews") : said;
};

/** What a panel knows a service by has the name of the module before it, such as `cpanel_username`. */
const fieldIn = (service: Answers.Entry, name: string): string =>
  Option.match(
    Array.findFirst(partsOf(service, "fields"), (field) => {
      const key = text(field, "key");
      return !isYes(field, "encrypted") && (key === name || String.endsWith(`_${name}`)(key));
    }),
    { onNone: () => "", onSome: (field) => text(field, "value") },
  );

const serviceOf = (held: Service, own: Client, services: ReadonlySet<string>, servers: ReadonlyMap<string, string>) => {
  const { pricing, service } = held;
  const [amount, above] = [priceOf(held, own.currency), idIn(service, "parent_service_id")];
  const cycle = cycleOf(pricing);
  return {
    id: text(service, "id"),
    customer: own.id,
    parent: services.has(above) ? above : "",
    product: packageIn(held),
    quantity: text(service, "qty"),
    status: text(service, "status"),
    domain: fieldIn(service, "domain"),
    username: fieldIn(service, "username"),
    server: servers.get(text(service, "module_row_id")) ?? "",
    cycle,
    ...(cycle === "onetime" ? { firstAmount: amount } : { recurringAmount: amount }),
    registeredOn: momentIn(service, "date_added"),
    paidUntil: momentIn(service, "date_renews"),
    endedOn: isCanceled(service) ? momentIn(service, "date_canceled") : "",
    endsOn: isCanceled(service) ? "" : endOf(service),
    suspendedFor: text(service, "status") === "suspended" ? text(service, "suspension_reason") : "",
  };
};

/** A domain is a service there, with a package for its extension. */
const domainOf = (held: Service, own: Client, registrar: string, days: Days) => {
  const { pricing, service } = held;
  return {
    id: text(service, "id"),
    customer: own.id,
    name: String.toLowerCase(fieldIn(service, "domain") || text(service, "name")),
    registrar,
    status: text(service, "status"),
    years: text(pricing, "period") === "year" ? text(pricing, "term") : "",
    recurringAmount: priceOf(held, own.currency),
    registeredOn: momentIn(days, "registration") || momentIn(service, "date_added"),
    expiresOn: momentIn(days, "expiration"),
    paidUntil: momentIn(service, "date_renews"),
    endedOn: isCanceled(service) ? momentIn(service, "date_canceled") : "",
    autoRenew: isCanceled(service) || endOf(service) !== "" ? "no" : "yes",
  };
};

/** From when on and until when a domain is registered. */
interface Days extends Answers.Entry {
  readonly registration: string;
  readonly expiration: string;
}

const isDraft = (invoice: Answers.Entry): boolean => text(invoice, "status") === "draft";

const invoiceOf = (invoice: Answers.Entry, own: Client) => {
  const isClosed = momentIn(invoice, "date_closed") !== "";
  const number = text(invoice, "id_code");
  const taxes = partsOf(invoice, "taxes");
  const [tax = {}, ...others] = taxes;
  return {
    id: text(invoice, "id"),
    customer: own.id,
    ...(text(invoice, "status") === "proforma" ? { proforma: number } : { number }),
    status: text(invoice, "status") === "void" ? "cancelled" : isClosed ? "paid" : "unpaid",
    issuedOn: momentIn(invoice, "date_billed"),
    dueOn: momentIn(invoice, "date_due"),
    paidOn: momentIn(invoice, "date_closed"),
    total: inCurrency(text(invoice, "total"), text(invoice, "currency"), own.currency),
    ...(isNothing(text(invoice, "tax_total"))
      ? {}
      : {
          // Of several taxes only the sum is told.
          tax1: text(invoice, "tax_total"),
          tax1Name: Array.join(
            Array.filter(
              Array.map(taxes, (one) => text(one, "name")),
              String.isNonEmpty,
            ),
            ", ",
          ),
          tax1Rate: Array.isReadonlyArrayEmpty(others)
            ? text(tax, "amount")
            : rateOf(
                decimalIn(invoice, "tax_total"),
                BigDecimal.sumAll(
                  Array.map(
                    Array.filter(partsOf(invoice, "line_items"), (item) => !isNothing(text(item, "tax_total"))),
                    (item) => decimalIn(item, "subtotal"),
                  ),
                ),
              ),
        }),
    notes: text(invoice, "note_public"),
  };
};

/** What a line of an invoice can be for. */
interface Holding {
  readonly services: ReadonlySet<string>;
  readonly domains: ReadonlySet<string>;
}

const lineOf = (invoice: Answers.Entry, item: Answers.Entry, { domains, services }: Holding) => {
  const service = text(item, "service_id");
  return {
    invoice: text(invoice, "id"),
    description: text(item, "description") || "-",
    amount: text(item, "subtotal"),
    taxed: isNothing(text(item, "tax_total")) ? "no" : "yes",
    service: services.has(service) ? service : "",
    domain: domains.has(service) ? service : "",
  };
};

/** One payment can be for several invoices, and what is left of it for none. */
const paymentsOf = (
  transaction: Answers.Entry,
  applied: ReadonlyArray<Answers.Entry>,
  invoices: ReadonlySet<string>,
  gateways: ReadonlyMap<string, string>,
  own: string,
) => {
  const id = text(transaction, "id");
  const shares = Array.flatMap(applied, (share) => {
    const [invoice, amount] = [text(share, "invoice_id"), decimalIn(share, "amount")];
    return invoices.has(invoice) && BigDecimal.isPositive(amount) ? [{ id: `${id}-${invoice}`, invoice, amount }] : [];
  });
  const rest = BigDecimal.subtract(
    decimalIn(transaction, "amount"),
    BigDecimal.sumAll(Array.map(shares, ({ amount }) => amount)),
  );
  const parts = [...shares, ...(BigDecimal.isPositive(rest) ? [{ id, invoice: "", amount: rest }] : [])];
  return Array.map(parts, ({ amount, ...part }) => ({
    ...part,
    customer: text(transaction, "client_id"),
    gateway: gateways.get(text(transaction, "gateway_id")) || text(transaction, "type"),
    reference: text(transaction, "transaction_id"),
    paidOn: momentIn(transaction, "date_added"),
    amount: inCurrency(BigDecimal.format(amount), text(transaction, "currency"), own),
  }));
};

const isTaken = (quotation: Answers.Entry): boolean =>
  Array.contains(["approved", "invoiced"], text(quotation, "status"));

/** One that is over is still one that was sent, as its last day says. */
const stages: Readonly<Record<string, string>> = {
  pending: "delivered",
  expired: "delivered",
  dead: "withdrawn",
};

const quoteOf = (quotation: Answers.Entry, own: Client) => {
  const stage = text(quotation, "status");
  return {
    id: text(quotation, "id"),
    customer: own.id,
    subject: text(quotation, "title") || "-",
    stage: stages[stage] ?? stage,
    sentOn: stage === "draft" ? "" : momentIn(quotation, "date_created"),
    validUntil: momentIn(quotation, "date_expires"),
    closing: text(quotation, "notes"),
    notes: text(quotation, "private_notes"),
  };
};

/** What a quote is about. The first line says what it is. */
const itemsOf = (quotation: Answers.Entry, own: Client) =>
  Array.map(partsOf(quotation, "line_items"), (item) => {
    const [description, ...more] = String.split(/\r?\n/)(String.trim(text(item, "description")));
    return {
      quote: text(quotation, "id"),
      description: description || "-",
      details: Array.join(more, "\n"),
      quantity: text(item, "qty"),
      price: inCurrency(text(item, "amount"), text(quotation, "currency"), own.currency),
      taxed: isNothing(text(item, "tax_total")) && !isYes(item, "tax") ? "no" : "yes",
    };
  });

const taxOf = (tax: Answers.Entry) => ({
  id: text(tax, "id"),
  name: text(tax, "name"),
  taxRate: text(tax, "amount"),
  country: text(tax, "country"),
  area: text(tax, "state"),
  second: yes(text(tax, "level") === "2"),
});

const priorities: Readonly<Record<string, string>> = { emergency: "high", critical: "high" };

const ticketOf = (ticket: Answers.Entry, customers: ReadonlySet<string>, services: ReadonlySet<string>) => {
  const [asker, service, priority] = [text(ticket, "client_id"), text(ticket, "service_id"), text(ticket, "priority")];
  const customer = customers.has(asker) ? asker : "";
  return {
    id: text(ticket, "id"),
    customer,
    guestEmail: customer === "" ? text(ticket, "email") : "",
    number: text(ticket, "code"),
    department: text(ticket, "department_name"),
    subject: text(ticket, "summary") || "-",
    status: text(ticket, "status"),
    priority: priorities[priority] ?? priority,
    service: services.has(service) ? service : "",
  };
};

/** Notes are only for the staff. What was noted by itself, such as a new status, is not written by anybody. */
const messagesOf = (ticket: Answers.Entry, customers: ReadonlySet<string>, staff: ReadonlyMap<string, string>) =>
  Array.flatMap(partsOf(ticket, "replies"), (reply) => {
    const [admin, type] = [idIn(reply, "staff_id"), text(reply, "type")];
    const asker = customers.has(text(ticket, "client_id")) ? "customer" : "guest";
    return type === "log"
      ? []
      : [
          {
            id: text(reply, "id"),
            ticket: text(ticket, "id"),
            author: admin === "" ? asker : "staff",
            admin: staff.get(admin) ?? "",
            writtenAt: momentIn(reply, "date_added"),
            message: text(reply, "details") || "-",
            internal: yes(type === "note"),
          },
        ];
  });

const affiliateOf = (affiliate: Answers.Entry, settings: Answers.Entry) => ({
  id: text(affiliate, "id"),
  customer: text(affiliate, "client_id"),
  code: text(affiliate, "code"),
  joinedOn: momentIn(affiliate, "date_added"),
  earned: text(settings, "total_available"),
});

/** What stands there for what is called otherwise here. Its documentation names no address of a single record. */
const plan: Importer.Plan = {
  source: "blesta",
  values: {
    products: { panel: { direct_admin: "directadmin" } },
    customers: { status: { fraud: "closed" } },
    services: { status: { canceled: "terminated", in_review: "pending" } },
    domains: { status: { canceled: "cancelled", in_review: "pending", suspended: "expired" } },
    tickets: { status: { awaiting_reply: "answered", in_progress: "In progress", on_hold: "On hold" } },
  },
  addresses: Importer.addresses(
    {},
    {
      "/client": "/",
      "/client/*": "/",
      "/client/plugin/support_manager/knowledgebase/*": "/help",
      "/order/*": "/store",
    },
  ),
};

/** The statuses that wsctl has not by itself. */
const statuses: ReadonlyArray<Importer.Line<"statuses">> = [
  { name: "In progress", meaning: "waiting" },
  { name: "On hold", meaning: "held" },
];

/** What its plugin for support has, which not every company uses. */
const supportOf = Effect.fnUntraced(function* (ask: Ask, company: string, language: string) {
  const model = "support_manager.support_manager_tickets";
  const open = yield* listed(ask, model, { status: "not_closed" });
  const closed = yield* listed(ask, model, { status: "closed" });
  return {
    statuses,
    departments: Array.map(
      listIn(yield* ask("support_manager.support_manager_departments/getAll", { company_id: company })),
      (department) => ({
        name: text(department, "name"),
        offered: text(department, "status") === "hidden" ? "no" : "yes",
      }),
    ),
    tickets: yield* Effect.forEach(
      [...open, ...closed],
      (ticket) => Effect.map(ask(`${model}/get`, { ticket_id: text(ticket, "id") }), entryIn),
      politely,
    ),
    help: yield* helpOf(ask, company, language),
    replies: yield* repliesOf(ask, company),
  };
});

const affiliatesOf = Effect.fnUntraced(function* (ask: Ask, company: string) {
  return yield* Effect.forEach(
    listIn(yield* ask("order.order_affiliates/getAll", { company_id: company })),
    (affiliate) =>
      Effect.map(
        ask("order.order_affiliate_settings/getSettings", { affiliate_id: text(affiliate, "id") }),
        (settings) => affiliateOf(affiliate, pairsIn(settings)),
      ),
    politely,
  );
});

/** The modules by what they are called, with the servers that each has. */
const modulesOf = Effect.fnUntraced(function* (ask: Ask, company: string) {
  const all = yield* Effect.forEach(
    listIn(yield* ask("module_manager/getAll", { company_id: company })),
    (one) => Effect.map(ask("module_manager/get", { module_id: text(one, "id") }), entryIn),
    politely,
  );
  return {
    modules: new Map(Array.map(all, (one) => [text(one, "id"), text(one, "class")] as const)),
    servers: new Map(
      Array.flatMap(all, (one) =>
        Array.map(partsOf(one, "rows"), (row) => {
          const meta = pairsIn(row["meta"]);
          return [text(row, "id"), text(meta, "server_name") || text(meta, "host_name")] as const;
        }),
      ),
    ),
  };
});

/** Reads everything. It takes as long as the other side needs for some questions for each client, service and invoice. */
export const read = Effect.fn("Blesta.read")(function* (access: Access) {
  const ask = asking(access);
  const company = yield* companyOf(ask, access);
  const given = { company_id: company };
  const settings = pairsIn(yield* ask("companies/getSettings", given));
  const currencies = listIn(yield* ask("currencies/getAll", given));
  const groups = listIn(yield* ask("client_groups/getAll", given));
  const taxes = Array.filter(listIn(yield* ask("taxes/getAll", given)), (tax) => text(tax, "status") !== "inactive");
  const staff = new Map(
    Array.map(listIn(yield* ask("staff/getAll", given)), (one) => [text(one, "id"), personIn(one)] as const),
  );
  const gateways = new Map(
    Array.map(
      listIn(yield* ask("gateway_manager/getAll", given)),
      (gateway) => [text(gateway, "id"), text(gateway, "class")] as const,
    ),
  );
  const { modules, servers } = yield* modulesOf(ask, company);

  const clients = yield* Effect.forEach(
    yield* listed(ask, "clients", { "filters[company_id]": company }),
    (client) => clientOf(ask, text(client, "id")),
    politely,
  );
  const held = Array.flatMap(clients, (client) => Array.map(client.services, (service) => ({ client, service })));
  const tlds = (yield* hasPlugin(ask, company, "domains"))
    ? listIn(yield* ask("domains.domains_tlds/getAll", { "filters[company_id]": company }))
    : [];
  const catalogue = yield* catalogueOf(
    ask,
    company,
    modules,
    Array.map(held, ({ service }) => packageIn(service)),
    tlds,
  );
  const [named, hosted] = Array.partition(held, (one) =>
    catalogue.extensionsByPackage.has(packageIn(one.service)) ? Result.succeed(one) : Result.fail(one),
  );
  const domains = yield* Effect.forEach(
    named,
    Effect.fnUntraced(function* ({ client, service }) {
      const one = { service_id: text(service.service, "id") };
      const registration = wordIn(yield* ask("domains.domains_domains/getRegistrationDate", one));
      const expiration = wordIn(yield* ask("domains.domains_domains/getExpirationDate", one));
      const registrar = moduleOf(entryIn(service.service["package"]), modules);
      return domainOf(service, client, registrar, { registration, expiration });
    }),
    politely,
  );
  const holding = {
    services: new Set(Array.map(hosted, ({ service }) => text(service.service, "id"))),
    domains: new Set(Array.map(domains, ({ id }) => id)),
  };

  const invoices = Array.flatMap(clients, (client) => Array.map(client.invoices, (invoice) => ({ client, invoice })));
  const issued = Array.filter(invoices, ({ invoice }) => !isDraft(invoice));
  const issuedIds = new Set(Array.map(issued, ({ invoice }) => text(invoice, "id")));
  const customers = new Map(Array.map(clients, ({ currency, id }) => [id, currency] as const));
  const transactions = Array.filter(yield* listed(ask, "transactions", { status: "approved" }), (transaction) =>
    customers.has(text(transaction, "client_id")),
  );
  const payments = yield* Effect.forEach(
    transactions,
    (transaction) =>
      Effect.map(ask("transactions/getApplied", { transaction_id: text(transaction, "id") }), (applied) =>
        paymentsOf(
          transaction,
          listIn(applied),
          issuedIds,
          gateways,
          customers.get(text(transaction, "client_id")) ?? "",
        ),
      ),
    politely,
  );
  const quotations = Array.flatMap(clients, (client) =>
    Array.map(client.quotations, (quotation) => ({ client, quotation })),
  );
  const offered = Array.filter(quotations, ({ quotation }) => !isTaken(quotation));
  const methods = Array.flatMap(clients, ({ accounts, cards, id }) => [
    ...Array.map(cards, (method) => ({ id, kind: "cc", method })),
    ...Array.map(accounts, (method) => ({ id, kind: "ach", method })),
  ]);
  const elsewhere = Array.filter(methods, ({ method }) => isElsewhere(method));

  const coupons = yield* listed(ask, "coupons", given);
  const promotions = promotionsOf(
    yield* Effect.forEach(
      coupons,
      (coupon) => Effect.map(ask("coupons/get", { coupon_id: text(coupon, "id") }), entryIn),
      politely,
    ),
    {
      currency: text(settings, "default_currency"),
      products: catalogue.productIds,
      extensions: catalogue.extensionsByPackage,
    },
    DateTime.formatIsoDateUtc(yield* DateTime.now),
  );
  const support = (yield* hasPlugin(ask, company, "support_manager"))
    ? yield* supportOf(ask, company, text(settings, "language"))
    : { statuses: [], departments: [], tickets: [], help: { categories: [], articles: [] }, replies: [] };
  const affiliates = (yield* hasPlugin(ask, company, "order")) ? yield* affiliatesOf(ask, company) : [];
  const known = new Set(customers.keys());
  const people = Array.flatMap(clients, (client) => Array.filter(client.people, (person) => !isOwner(person)));
  const timeZone = text(settings, "timezone");
  return {
    // Its days are those of its own clock, though it tells them by that of UTC.
    plan: { ...plan, timeZone: Option.isSome(DateTime.zoneMakeNamed(timeZone)) ? timeZone : "UTC" },
    lines: {
      ...catalogue.lines,
      currencies: Array.map(currencies, (currency) => ({
        code: text(currency, "code"),
        rate: text(currency, "exchange_rate"),
      })),
      groups: Array.map(groups, (group) => ({ name: text(group, "name") })),
      taxes: Array.map(taxes, taxOf),
      promotions: promotions.rows,
      statuses: support.statuses,
      departments: support.departments,
      replies: support.replies,
      ...support.help,
      customers: Array.map(clients, ({ row }) => row),
      contacts: Array.map(people, contactOf),
      methods: Array.map(elsewhere, ({ id, kind, method }) => methodOf(id, kind, method, gateways)),
      affiliates,
      services: Array.map(hosted, ({ client, service }) => serviceOf(service, client, holding.services, servers)),
      domains,
      invoices: Array.map(issued, ({ client, invoice }) => invoiceOf(invoice, client)),
      lines: Array.flatMap(issued, ({ invoice }) =>
        Array.map(partsOf(invoice, "line_items"), (item) => lineOf(invoice, item, holding)),
      ),
      payments: Array.flatten(payments),
      quotes: Array.map(offered, ({ client, quotation }) => quoteOf(quotation, client)),
      items: Array.flatMap(offered, ({ client, quotation }) => itemsOf(quotation, client)),
      tickets: Array.map(support.tickets, (ticket) => ticketOf(ticket, known, holding.services)),
      messages: Array.flatMap(support.tickets, (ticket) => messagesOf(ticket, known, staff)),
    },
    told: {
      drafts: invoices.length - issued.length,
      accepted: quotations.length - offered.length,
      attachments: count(support.tickets, (ticket) =>
        count(partsOf(ticket, "replies"), (reply) => listIn(reply["attachments"]).length),
      ),
      fields: Number.sumAll(Array.map(clients, ({ fields }) => fields)),
      kept: methods.length - elsewhere.length,
      options: Number.sumAll(Array.map(held, ({ service }) => listIn(service.service["options"]).length)),
      unpriced: catalogue.unpriced,
      people: Array.countBy(people, ({ contact }) => idIn(contact, "user_id") !== ""),
      passwords: clients.length,
      lapsed: promotions.lapsed,
      conditional: promotions.conditional,
    },
  };
});
