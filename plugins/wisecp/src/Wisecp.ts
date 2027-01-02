import { Answers, Http, type Importer } from "@nmnmcc/wsctl/plugin";
/**
 * Reads what a WISECP knows through its API and writes it down as the files of an import, which can be read, corrected and
 * taken over like any others. Nothing is changed there.
 *
 * It follows the public reference of version 1 of that API and nothing else. What an answer lacks is missing in the files,
 * where the check of the import finds it. What the API does not tell, or what wsctl has no place for, is counted.
 */
import { Array, BigDecimal, DateTime, Effect, Number, Option, Record, Result, String } from "effect";

import { type Access, all, type Ask, asking, entryIn, listed, one } from "./Asking.ts";
import { addonName, catalogueOf, cycleOf, moduleIn, promotionsOf, taxesOf } from "./Catalogue.ts";
import { helpOf, newsOf } from "./Help.ts";
import { statusesOf, ticketOf } from "./Inquiries.ts";

const { decimalIn, inCurrency, isNothing, isYes, languageTagged, partsOf, politely, text, yes } = Answers;

/** What a list has by its ID, such as the currencies by their codes. */
const wordsOf = (entries: ReadonlyArray<Answers.Entry>, name: string): ReadonlyMap<string, string> =>
  new Map(Array.map(entries, (entry) => [text(entry, "id"), text(entry, name)] as const));

/** Countries and currencies are numbers there. */
interface Words {
  readonly countries: ReadonlyMap<string, string>;
  readonly currencies: ReadonlyMap<string, string>;
  readonly groups: ReadonlyMap<string, string>;
}

const statuses: Readonly<Record<string, string>> = { blocked: "inactive", cancelled: "closed" };

/** What a sub-user may do there, and what that is here. */
const permissions: Readonly<Record<string, string>> = {
  view_services: "services",
  manage_services: "services.change",
  view_domains: "domains",
  manage_domains: "domains.change",
  view_invoices: "billing",
  view_tickets: "support",
  view_affiliate: "affiliate",
  new_orders: "orders",
};

/** Who gets to a panel gets to its passwords as well here, so both have to be given there. */
const atPanel = ["view_passwords", "allow_sso"];

const allowedTo = ({ permissions: list }: Answers.Entry): string => {
  const given = Array.isArray(list) ? Array.map(list, (word) => text({ word }, "word")) : [];
  return Array.join(
    [
      ...Array.flatMap(given, (word) => Array.fromNullishOr(permissions[word])),
      ...(Array.every(atPanel, (word) => Array.contains(given, word)) ? ["services.access"] : []),
    ],
    " ",
  );
};

const isActive = (entry: Answers.Entry): boolean => text(entry, "status") === "active";

/** Somebody who was let in to an account. Who was only invited, or is shut out, comes without what they could do. */
const contactOf = (customer: string, person: Answers.Entry) => ({
  id: `sub-${text(person, "id")}`,
  customer,
  email: text(person, "email"),
  name: text(person, "linked_user_name") || text(person, "label") || text(person, "email"),
  permissions: isActive(person) ? allowedTo(person) : "",
});

/** What is asked of each client. */
const clientOf = Effect.fnUntraced(function* (ask: Ask, id: string, { countries, currencies, groups }: Words) {
  const client = yield* one(ask, `clients/${id}`);
  const places = yield* all(ask, `clients/${id}/addresses`);
  const place = Option.getOrElse(
    Option.orElse(
      Array.findFirst(places, (each) => isYes(each, "is_default")),
      () => Array.head(places),
    ),
    (): Answers.Entry => ({}),
  );
  const notes = yield* all(ask, `clients/${id}/notes`);
  const currency = currencies.get(text(client, "currency_id")) ?? "";
  const phone = text(client, "phone");
  const email = text(client, "email");
  return {
    id,
    currency,
    row: {
      id,
      email,
      name: text(client, "full_name") || text(client, "company_name") || email,
      company: text(client, "company_name"),
      address1: text(place, "address"),
      city: text(place, "city"),
      area: text(place, "state"),
      postcode: text(place, "zipcode"),
      country: countries.get(text(place, "country_id")) ?? countries.get(text(client, "country_id")) ?? "",
      // Only its digits are kept, which begin with the code of its country unless somebody has left that out.
      phone: phone === "" || String.startsWith("0")(phone) ? phone : `+${phone}`,
      taxId: text(entryIn(place, "company"), "tax_number"),
      currency,
      language: languageTagged(text(client, "language")),
      group: groups.get(text(client, "group_id")) ?? "",
      status: statuses[text(client, "status")] ?? text(client, "status"),
      registeredOn: text(client, "created_at"),
      credit: isNothing(text(client, "balance"))
        ? ""
        : inCurrency(text(client, "balance"), currencies.get(text(client, "balance_currency_id")) ?? "", currency),
      notes: Array.join(
        Array.map(notes, (note) => text(note, "content")),
        "\n\n",
      ),
    },
    people: Array.map(yield* all(ask, `clients/${id}/subusers`), (person) => contactOf(id, person)),
    cards: yield* all(ask, `clients/${id}/cards`),
    fields: Array.filter(yield* all(ask, `clients/${id}/custom-fields`), ({ value }) =>
      Array.isArray(value) ? Array.isReadonlyArrayNonEmpty(value) : value !== "" && value !== null,
    ).length,
  };
});

/** A service, with its add-ons and what its customer has answered when they ordered it. */
const serviceIn = Effect.fnUntraced(function* (ask: Ask, entry: Answers.Entry) {
  const id = text(entry, "id");
  return {
    id,
    entry,
    service: yield* one(ask, `services/${id}`),
    addons: yield* all(ask, `services/${id}/addons`),
    answers: (yield* all(ask, `services/${id}/requirements`)).length,
  };
});
type Held = Effect.Success<ReturnType<typeof serviceIn>>;

const isDomain = ({ service }: Held): boolean => text(service, "type") === "domain";
const ownerOf = ({ service }: Held): string => text(entryIn(service, "client"), "id");

const serviceStatuses: Readonly<Record<string, string>> = {
  waiting: "pending",
  inprocess: "pending",
  expired: "terminated",
  cancelled: "terminated",
};
const domainStatuses: Readonly<Record<string, string>> = {
  waiting: "pending",
  inprocess: "pending",
  suspended: "expired",
  completed: "active",
};

/** What is known of everything that services are of and for. */
interface Known extends Words {
  readonly customers: ReadonlyMap<string, string>;
  readonly products: ReadonlySet<string>;
  /** When each service ends of which somebody has asked that. */
  readonly endings: ReadonlySet<string>;
  readonly affiliates: ReadonlyMap<string, string>;
}

const amountIn = (entry: Answers.Entry, own: string, { currencies }: Words, name = "total_amount"): string =>
  inCurrency(text(entry, name), currencies.get(text(entry, "currency_id")) ?? "", own);

/** When something ends of which that is known already. */
const endOf = ({ id, service }: Held, { endings }: Known): string =>
  text(service, "cancel_date") || (endings.has(id) ? text(service, "due_at") : "");

const termsOf = (entry: Answers.Entry, own: string, known: Known) => {
  const [cycle, amount] = [cycleOf(entry), amountIn(entry, own, known)];
  const isFree = cycle !== "onetime" && isNothing(text(entry, "total_amount"));
  return {
    cycle: isFree ? "free" : cycle,
    ...(cycle === "onetime" ? { firstAmount: amount } : { recurringAmount: amount }),
    registeredOn: text(entry, "created_at"),
    paidUntil: cycle === "onetime" ? "" : text(entry, "due_at"),
  };
};

const servicesOf = (held: Held, known: Known) => {
  const { addons, entry, id, service } = held;
  const [customer, product] = [ownerOf(held), text(service, "product_id")];
  const own = known.customers.get(customer) ?? "";
  const status = serviceStatuses[text(service, "status")] ?? text(service, "status");
  return [
    {
      id,
      customer,
      ...(known.products.has(product) ? { product } : { name: text(service, "name") || "-" }),
      quantity: text(service, "qty"),
      status,
      domain: String.toLowerCase(text(entry, "domain")),
      username: text(entryIn(service, "access"), "username"),
      server: text(entryIn(service, "server"), "name"),
      ...termsOf(service, own, known),
      endsOn: endOf(held, known),
      affiliate: known.affiliates.get(id) ?? "",
    },
    ...Array.map(addons, (addon) => {
      const ware = addonName(text(addon, "addon_id"), text(addon, "option_id"));
      return {
        id: `addon-${text(addon, "id")}`,
        customer,
        parent: id,
        ...(known.products.has(ware)
          ? { product: ware }
          : {
              name: Array.join(
                Array.filter([text(addon, "addon_name"), text(addon, "option_name")], String.isNonEmpty),
                ": ",
              ),
            }),
        quantity: text(addon, "quantity"),
        status: serviceStatuses[text(addon, "status")] ?? text(addon, "status"),
        ...termsOf(addon, own, known),
      };
    }),
  ];
};

/** A domain is a service there. What hangs on it, such as the protection of its owner, is counted. */
const domainOf = (held: Held, known: Known) => {
  const { entry, id, service } = held;
  const customer = ownerOf(held);
  const years = text(service, "period") === "year" ? text(service, "period_time") : "";
  return {
    id,
    customer,
    name: String.toLowerCase(text(entry, "domain") || text(service, "name")),
    registrar: moduleIn(service),
    status: domainStatuses[text(service, "status")] ?? text(service, "status"),
    years,
    recurringAmount: amountIn(service, known.customers.get(customer) ?? "", known),
    registeredOn: text(service, "created_at"),
    paidUntil: text(service, "due_at"),
    autoRenew: endOf(held, known) === "" ? "yes" : "no",
  };
};

const invoiceStatuses: Readonly<Record<string, string>> = { waiting: "unpaid", refund: "refunded" };

/** What the account of a customer there has paid is no payment, as that came in before. */
const isFromCredit = (payment: Answers.Entry): boolean => text(payment, "payment_method") === "Balance";

/** The taxes of an invoice, of which it tells those of what the payment cost beside the others. */
const taxIn = (invoice: Answers.Entry): string =>
  Answers.sumOf(invoice, ["tax", "payment_method_commission_tax", "installment_surcharge_tax"]);

const invoiceOf = (invoice: Answers.Entry, known: Known) => {
  const id = text(invoice, "id");
  const customer = text(entryIn(invoice, "client"), "id");
  const own = known.customers.get(customer) ?? "";
  const [status, tax] = [text(invoice, "status"), taxIn(invoice)];
  const credit = BigDecimal.sumAll(
    Array.map(Array.filter(partsOf(invoice, "payments"), isFromCredit), (payment) => decimalIn(payment, "amount_in")),
  );
  const taxed = Array.filter(partsOf(invoice, "items"), (item) => !isYes(item, "tax_exempt"));
  return {
    id,
    customer,
    // Without a number of its own, it is called by its ID there.
    number: text(invoice, "number") || `#${id}`,
    status: invoiceStatuses[status] ?? status,
    issuedOn: text(invoice, "created_at"),
    dueOn: text(invoice, "due_date"),
    paidOn: text(invoice, "paid_at"),
    total: amountIn(invoice, own, known, "total"),
    ...(isNothing(tax)
      ? {}
      : {
          tax1: tax,
          tax1Rate: isNothing(text(invoice, "tax_rate"))
            ? Answers.rateOf(
                decimalIn(invoice, "tax"),
                BigDecimal.sumAll(Array.map(taxed, (item) => decimalIn(item, "total_amount"))),
              )
            : text(invoice, "tax_rate"),
        }),
    credit: BigDecimal.isZero(credit) ? "" : BigDecimal.format(credit),
    notes: text(invoice, "notes"),
  };
};

/** What a line of an invoice can be for. */
interface Holding {
  readonly services: ReadonlySet<string>;
  readonly domains: ReadonlySet<string>;
}

/** What was added to an invoice without a line of its own. */
const charges = {
  payment_method_commission: "Payment commission",
  installment_surcharge: "Installment surcharge",
  send_bill_to_address: "Bill by post",
};

const linesOf = (invoice: Answers.Entry, { domains, services }: Holding) => {
  const own = { invoice: text(invoice, "id") };
  const isFree = isNothing(taxIn(invoice));
  return [
    ...Array.map(partsOf(invoice, "items"), (item) => {
      const service = text(item, "service_id");
      return {
        ...own,
        description: text(item, "description") || "-",
        amount: text(item, "total_amount"),
        taxed: isFree || isYes(item, "tax_exempt") ? "no" : "yes",
        service: services.has(service) ? service : "",
        domain: domains.has(service) ? service : "",
      };
    }),
    ...Array.flatMap(Record.toEntries(charges), ([name, description]) =>
      isNothing(text(invoice, name))
        ? []
        : [
            {
              ...own,
              description,
              amount: text(invoice, name),
              taxed: isNothing(text(invoice, `${name}_tax`)) ? "no" : "yes",
              service: "",
              domain: "",
            },
          ],
    ),
  ];
};

/** What came in for an invoice, and with a minus what was paid back. What went back to the credit there has not left. */
const paymentsOf = (invoice: Answers.Entry, known: Known) => {
  const customer = text(entryIn(invoice, "client"), "id");
  const own = known.customers.get(customer) ?? "";
  const moved = Array.filter(
    partsOf(invoice, "payments"),
    (payment) => !isFromCredit(payment) && text(payment, "refund_method") !== "credit",
  );
  return Array.map(moved, (payment) => ({
    id: text(payment, "id"),
    customer,
    invoice: text(invoice, "id"),
    gateway: text(payment, "payment_method"),
    reference: text(payment, "transaction_id"),
    paidOn: text(payment, "paid_at") || text(payment, "created_at"),
    amount: inCurrency(
      BigDecimal.format(BigDecimal.subtract(decimalIn(payment, "amount_in"), decimalIn(payment, "amount_out"))),
      known.currencies.get(text(payment, "currency_id")) ?? "",
      own,
    ),
    fee: isNothing(text(payment, "fees")) ? "" : text(payment, "fees"),
    note: text(payment, "description"),
  }));
};

/** A partner goes by the number of its own record. */
const affiliateOf = (affiliate: Answers.Entry, more: Answers.Entry, known: Words, own: string) => ({
  id: text(affiliate, "id"),
  customer: text(affiliate, "owner_id"),
  joinedOn: text(more, "activated_at") || text(affiliate, "date"),
  commissionRate: isNothing(text(more, "commission_value")) ? "" : text(more, "commission_value"),
  recurring: { lifetime: "yes", onetime: "no" }[text(more, "commission_period")] ?? "",
  earned: inCurrency(text(affiliate, "balance"), known.currencies.get(text(affiliate, "currency")) ?? "", own),
});

/** A discount that is only for some products is none for everything. */
const groupOf = (group: Answers.Entry) => ({
  name: text(group, "name"),
  discount: text(group, "discount_products") === "" ? text(group, "discount_rate") : "",
  overdueExempt: yes(isYes(group, "protection")),
  separateInvoices: yes(isYes(group, "separate_invoices")),
});

/** What people there have asked to end with its term. */
const endingsOf = (requests: ReadonlyArray<Answers.Entry>): ReadonlySet<string> =>
  new Set(
    Array.map(
      Array.filter(requests, (request) => text(request, "urgency") === "period-ending"),
      (request) => text(request, "service_id"),
    ),
  );

/** Reads everything. It takes as long as the other side lets a key ask, for some questions for each client and service. */
export const read = Effect.fn("Wisecp.read")(function* (access: Access) {
  const http = yield* Http.Http;
  const ask = asking(access);
  const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
  const home = yield* one(ask, "settings/localisation");
  const language = text(home, "language");
  const currencies = yield* all(ask, "financial/currencies");
  const groups = yield* all(ask, "clients/groups");
  const words: Words = {
    countries: wordsOf(yield* all(ask, "reference/countries"), "code"),
    currencies: wordsOf(currencies, "code"),
    groups: wordsOf(groups, "name"),
  };
  const taxes = taxesOf(yield* one(ask, "financial/taxation"), yield* all(ask, "financial/tax-rules"));

  const detailed = Effect.fnUntraced(function* (path: string, name = "id") {
    const entries = yield* listed(ask, path);
    return yield* Effect.forEach(entries, (entry) => one(ask, `${path}/${text(entry, name)}`), politely);
  });
  const products = yield* detailed("products");
  const catalogue = yield* catalogueOf({
    products,
    addons: yield* detailed("products/addons"),
    extensions: yield* detailed("products/domain/tlds", "extension"),
    currencies: words.currencies,
    language,
  });
  const promotions = promotionsOf(yield* detailed("financial/coupons"), words.currencies, today);

  const clients = yield* Effect.forEach(
    yield* listed(ask, "clients"),
    (client) => clientOf(ask, text(client, "id"), words),
    politely,
  );
  const customers = new Map(Array.map(clients, ({ currency, id }) => [id, currency] as const));
  const partners = Array.filter(
    yield* listed(ask, "affiliates"),
    (affiliate) => !isYes(affiliate, "disabled") && customers.has(text(affiliate, "owner_id")),
  );
  const affiliates = yield* Effect.forEach(
    partners,
    (partner) => {
      const owner = text(partner, "owner_id");
      return Effect.map(one(ask, `clients/${owner}/affiliate`), (more) =>
        affiliateOf(partner, more, words, customers.get(owner) ?? ""),
      );
    },
    politely,
  );
  const isPartner = new Set(Array.map(affiliates, ({ id }) => id));
  const known: Known = {
    ...words,
    customers,
    products: new Set(Array.map(catalogue.lines.products, ({ id }) => id)),
    endings: endingsOf(yield* listed(ask, "services/cancellation-requests", { status: "pending" })),
    affiliates: new Map(
      Array.flatMap(yield* listed(ask, "affiliates/assigned-services"), (link) => {
        const affiliate = text(link, "affiliate_id");
        return isPartner.has(affiliate) ? [[text(link, "service_id"), affiliate] as const] : [];
      }),
    ),
  };

  const held = yield* Effect.forEach(yield* listed(ask, "services"), (entry) => serviceIn(ask, entry), politely);
  const [named, hosted] = Array.partition(held, (each) => (isDomain(each) ? Result.succeed(each) : Result.fail(each)));
  const services = Array.flatMap(hosted, (each) => servicesOf(each, known));
  const domains = Array.map(named, (each) => domainOf(each, known));
  const holding = {
    services: new Set(Array.map(services, ({ id }) => id)),
    domains: new Set(Array.map(domains, ({ id }) => id)),
  };
  const invoices = yield* detailed("invoices");
  const standings = statusesOf(yield* all(ask, "tickets/statuses"));
  const tickets = yield* Effect.forEach(
    yield* listed(ask, "tickets"),
    (ticket) =>
      ticketOf(ask, text(ticket, "id"), {
        customers: new Set(customers.keys()),
        services: holding.services,
        statuses: standings.names,
      }),
    politely,
  );
  const files = Array.flatMap(tickets, (ticket) => ticket.files);
  const news = yield* newsOf(ask, language);
  const timeZone = text(home, "timezone");
  const plan: Importer.Plan = {
    source: "wisecp",
    ...(Option.isSome(DateTime.zoneMakeNamed(timeZone)) ? { timeZone } : {}),
  };
  return {
    plan,
    lines: {
      ...catalogue.lines,
      currencies: Array.map(Array.filter(currencies, isActive), (currency) => ({
        code: text(currency, "code"),
        rate: text(currency, "rate"),
      })),
      groups: Array.map(groups, groupOf),
      taxes,
      promotions: promotions.rows,
      statuses: standings.rows,
      departments: Array.map(yield* all(ask, "tickets/departments"), (department) => ({
        name: text(department, "name"),
      })),
      announcements: news.rows,
      ...(yield* helpOf(ask, language)),
      customers: Array.map(clients, ({ row }) => row),
      contacts: Array.flatMap(clients, ({ people }) => people),
      affiliates,
      services,
      domains,
      invoices: Array.map(invoices, (invoice) => invoiceOf(invoice, known)),
      lines: Array.flatMap(invoices, (invoice) => linesOf(invoice, holding)),
      payments: Array.flatMap(invoices, (invoice) => paymentsOf(invoice, known)),
      tickets: Array.map(tickets, ({ row }) => row),
      messages: Array.flatMap(tickets, ({ messages }) => messages),
      attachments: Array.map(files, ({ row }) => row),
    },
    enclosures: Array.map(files, ({ content, row }) => ({
      name: row.file,
      content: Effect.provideService(content, Http.Http, http),
    })),
    told: {
      fields: Number.sumAll([
        ...Array.map(clients, ({ fields }) => fields),
        ...Array.map(held, ({ answers }) => answers),
        ...Array.map(tickets, ({ fields }) => fields),
      ]),
      // It tells of each that there is one, and not what the payment provider calls it.
      kept: Number.sumAll(Array.map(clients, ({ cards }) => cards.length)),
      extras: Number.sumAll(Array.map(named, ({ addons }) => addons.length)),
      unpriced: catalogue.unpriced,
      passwords: clients.length,
      lapsed: promotions.lapsed,
      conditional: promotions.conditional,
      translations: news.translations,
    },
  };
});
