import { Answers, Importer } from "@nmnmcc/wsctl/plugin";
/**
 * Reads what a Clientexec knows through its API and writes it down as the files of an import, which can be read, corrected
 * and taken over like any others. Nothing is changed there.
 *
 * It follows the public reference of version 3 of that API and nothing else. What an answer lacks is missing in the files,
 * where the check of the import finds it. What the API does not tell, or what wsctl has no place for, is counted.
 */
import { Array, DateTime, Effect, Number, Option, Record, Result, String } from "effect";

import { type Access, amountShown, type Ask, asking, daysOf, listed, one } from "./Asking.ts";
import { catalogueOf, pricesIn, promotionsOf, rhythmsOf } from "./Catalogue.ts";
import { announcementsOf, helpOf, repliesOf, statusesOf, ticketOf, unescaped } from "./Help.ts";
import {
  chargesOf,
  domainOf,
  type Held,
  invoiceOf,
  isDomain,
  isIssued,
  type Known,
  linesOf,
  paymentsOf,
  servicesOf,
  statesOf,
} from "./Holdings.ts";

const { count, idIn, isEntry, isYes, partsOf, politely, text } = Answers;

/** What a list has by its ID. */
const namesOf = (entries: ReadonlyArray<Answers.Entry>): ReadonlyMap<string, string> =>
  new Map(Array.map(entries, (entry) => [text(entry, "id"), text(entry, "name")] as const));

const idsOf = (entries: ReadonlyArray<Answers.Entry>): ReadonlySet<string> =>
  new Set(Array.map(entries, (entry) => text(entry, "id")));

/** What is known before anybody is asked for. */
interface Setting {
  readonly others: ReadonlySet<string>;
  readonly groups: ReadonlyMap<string, string>;
  readonly statuses: ReadonlyMap<string, string>;
}

/** What a client can be here. Whoever waits to be let in has an account as well. */
const statusOf = (status: Answers.Entry): string =>
  isYes(status, "is_cancelled") || isYes(status, "is_fraud")
    ? "closed"
    : isYes(status, "is_inactive")
      ? "inactive"
      : "active";

/** Whoever has only asked something has an account there as well, in this group. */
const guests = "-1";

/** What is asked of each client. Staff and guests are people there as well, and no customers here. */
const clientOf = Effect.fnUntraced(function* (ask: Ask, entry: Answers.Entry, { groups, others, statuses }: Setting) {
  const id = text(entry, "id");
  const user = yield* one(ask, `users/${id}`);
  if (others.has(text(user, "group_id"))) return [];
  const { address } = user;
  const place = yield* Effect.all(
    Record.map({ street: "", city: "", state: "", zip_code: "", country: "" }, (_, name) =>
      unescaped(isEntry(address) ? text(address, name) : ""),
    ),
  );
  const person = String.trim(yield* unescaped(`${text(user, "first_name")} ${text(user, "last_name")}`));
  const called = yield* unescaped(text(user, "full_name"));
  const email = text(user, "email");
  const name = person || called || email;
  const currency = text(entry, "currency");
  const [address1, ...further] = String.split(/\r?\n/)(place.street);
  const notes = Array.map(yield* listed(ask, `users/${id}/notes`), (note) =>
    Array.join(Array.filter([text(note, "subject"), text(note, "desc")], String.isNonEmpty), "\n"),
  );
  const packages = yield* listed(ask, `users/${id}/packages`);
  const { all_emails: emails, customer_group_ids: groupIds } = user;
  return [
    {
      id,
      currency,
      row: {
        id,
        email,
        name,
        company: called === person ? "" : called,
        address1,
        address2: Array.join(further, ", "),
        city: place.city,
        area: place.state,
        postcode: place.zip_code,
        country: place.country,
        phone: text(user, "phone"),
        currency,
        group: Array.head(
          Array.flatMap(Array.isArray(groupIds) ? groupIds : [], (group) =>
            Array.fromNullishOr(groups.get(text({ group }, "group"))),
          ),
        ).pipe(Option.getOrElse(() => "")),
        status: statuses.get(text(entry, "status")) ?? text(entry, "status_name"),
        registeredOn: text(user, "date_activated"),
        notes: yield* unescaped(Array.join(notes, "\n\n")),
      },
      contacts: Array.map(
        Array.filter(
          Array.map(Array.isArray(emails) ? emails : [], (each) => text({ each }, "each")),
          (each) => each !== "" && each !== email,
        ),
        (each, index) => ({ id: `${id}-${index + 1}`, customer: id, email: each, name }),
      ),
      packages: yield* Effect.forEach(packages, (each) =>
        Effect.map(one(ask, `users/${id}/packages/${text(each, "id")}`), (more): Held => ({
          customer: id,
          currency,
          one: each,
          more,
        })),
      ),
      // Without a client, only those of some are listed.
      invoices: yield* listed(ask, "invoices", { customerid: id }),
    },
  ];
});

/** The affiliates that were let in, with what they have not been paid yet. */
const affiliatesOf = Effect.fnUntraced(function* (
  ask: Ask,
  currencies: ReadonlyMap<string, string>,
  decimals: ReadonlyMap<string, number>,
) {
  const approved = Array.filter(
    yield* listed(ask, "affiliates"),
    (affiliate) => text(affiliate, "status_id") === "1" && currencies.has(text(affiliate, "user_id")),
  );
  return yield* Effect.forEach(
    approved,
    (affiliate) =>
      Effect.map(one(ask, `affiliates/${text(affiliate, "id")}`), (more) => ({
        id: text(affiliate, "id"),
        customer: text(affiliate, "user_id"),
        recurring: { 0: "yes", 1: "no" }[text(more, "commission_type")] ?? "",
        earned: amountShown(
          text(affiliate, "balance"),
          decimals.get(currencies.get(text(affiliate, "user_id")) ?? "") ?? 2,
        ),
      })),
    politely,
  );
});

/** The link that an affiliate passes on is the only address that the reference names. */
const addresses = Importer.addresses({ affiliates: ["/index.php?aff={id}"] }, {});

/** Reads everything. It takes as long as the other side needs for some questions for each client, package and ticket. */
export const read = Effect.fn("Clientexec.read")(function* (access: Access) {
  const ask = asking(access);
  const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
  const currencies = yield* listed(ask, "currencies", { status: "all" });
  const main = Array.findFirst(currencies, (currency) => isYes(currency, "is_default"));
  const groups = Array.filter(yield* listed(ask, "client-groups"), (group) => !isYes(group, "is_system"));
  const departments = namesOf(yield* listed(ask, "departments"));
  const statuses = statusesOf(yield* listed(ask, "ticket-statuses"));
  const rhythms = rhythmsOf(yield* listed(ask, "billing-cycles"));
  const products = yield* Effect.forEach(
    yield* listed(ask, "products", { include: "pricing" }),
    // Only by itself it says how many are left.
    (product) => Effect.map(one(ask, `products/${text(product, "id")}`), ({ stock = null }) => ({ ...product, stock })),
    politely,
  );
  const catalogue = yield* catalogueOf(products, rhythms);

  const setting = {
    others: new Set([guests, ...idsOf(yield* listed(ask, "staff-groups"))]),
    groups: namesOf(groups),
    statuses: new Map(
      Array.map(yield* listed(ask, "user-statuses"), (status) => [text(status, "id"), statusOf(status)] as const),
    ),
  };
  const users = yield* listed(ask, "users");
  const clients = Array.flatten(yield* Effect.forEach(users, (user) => clientOf(ask, user, setting), politely));
  const customers = new Map(Array.map(clients, ({ currency, id }) => [id, currency] as const));
  const all = Array.flatMap(clients, ({ invoices }) => invoices);
  const invoices = Array.filter(all, isIssued);
  const dayOf = yield* daysOf(ask, all);

  const affiliates = yield* affiliatesOf(
    ask,
    customers,
    new Map(
      Array.map(
        currencies,
        (each) => [text(each, "code"), Option.getOrElse(Number.parse(text(each, "precision")), () => 2)] as const,
      ),
    ),
  );
  const isAffiliate = new Set(Array.map(affiliates, ({ id }) => id));
  const brought = new Map(
    Array.flatMap(yield* listed(ask, "commissions"), (commission) => {
      const [service, affiliate] = [idIn(commission, "user_package_id"), text(commission, "affiliate_id")];
      return service === "" || !isAffiliate.has(affiliate) ? [] : [[service, affiliate] as const];
    }),
  );
  const known: Known = {
    wares: new Map(
      Array.map(products, (product) => [text(product, "id"), { product, prices: pricesIn(product, rhythms) }] as const),
    ),
    servers: namesOf(yield* listed(ask, "servers")),
    states: statesOf(yield* listed(ask, "package-statuses")),
    // What was taken back or never asked for says nothing of what is paid.
    charges: chargesOf(
      Array.filter(invoices, (invoice) => !Array.contains(["2", "3"], text(invoice, "status_id"))),
      rhythms,
      dayOf,
    ),
    dayOf,
    today,
  };
  const packages = Array.flatMap(clients, (client) => client.packages);
  const [named, hosted] = Array.partition(packages, (held) =>
    isDomain(held) ? Result.succeed(held) : Result.fail(held),
  );
  const services = Array.flatMap(hosted, (held) => servicesOf(held, known, brought));
  const domains = Array.map(named, (held) => domainOf(held, known, rhythms));
  const holding = {
    services: new Set(Array.map(services, ({ id }) => id)),
    domains: new Set(Array.map(domains, ({ id }) => id)),
  };

  const transactions = Array.groupBy(yield* listed(ask, "transactions"), (each) => text(each, "invoice_id"));
  const ownCurrency = (invoice: Answers.Entry): string => customers.get(text(invoice, "client_id")) ?? "";
  const tickets = yield* Effect.forEach(
    yield* listed(ask, "tickets", { status: "all" }),
    (ticket) =>
      ticketOf(ask, ticket, {
        customers: new Set(customers.keys()),
        services: holding.services,
        departments,
        statuses: statuses.names,
      }),
    politely,
  );
  const promotions = promotionsOf(
    [...(yield* listed(ask, "coupons")), ...(yield* listed(ask, "coupons", { archived: "true" }))],
    products,
    rhythms,
    { currency: Option.match(main, { onNone: () => "", onSome: (currency) => text(currency, "code") }), today },
  );
  return {
    plan: { source: "clientexec", addresses },
    lines: {
      products: catalogue.products,
      prices: catalogue.prices,
      extensions: catalogue.extensions,
      terms: catalogue.terms,
      currencies: Array.map(currencies, (currency) => ({ code: text(currency, "code"), rate: text(currency, "rate") })),
      groups: Array.map(groups, (group) => ({ name: text(group, "name") })),
      promotions: promotions.rows,
      statuses: statuses.rows,
      departments: Array.map(Array.fromIterable(departments.values()), (name) => ({ name })),
      replies: yield* repliesOf(ask),
      announcements: yield* announcementsOf(ask),
      ...(yield* helpOf(ask)),
      customers: Array.map(clients, ({ row }) => row),
      contacts: Array.flatMap(clients, ({ contacts }) => contacts),
      affiliates,
      services,
      domains,
      invoices: Array.map(invoices, (invoice) => invoiceOf(invoice, ownCurrency(invoice), dayOf)),
      lines: Array.flatMap(invoices, (invoice) => linesOf(invoice, holding)),
      payments: Array.flatMap(invoices, (invoice) =>
        paymentsOf(invoice, transactions[text(invoice, "id")] ?? [], ownCurrency(invoice), dayOf),
      ),
      tickets: Array.map(tickets, ({ row }) => row),
      messages: Array.flatMap(tickets, ({ messages }) => messages),
    },
    told: {
      drafts: all.length - invoices.length,
      attachments: Number.sumAll(Array.map(tickets, ({ attachments }) => attachments)),
      fields: count(
        Array.map(packages, ({ one: each }) => each),
        (each) => Array.filter(partsOf(each, "custom_fields"), (field) => text(field, "value") !== "").length,
      ),
      passwords: clients.length,
      lapsed: promotions.lapsed,
      conditional: promotions.conditional,
    },
  };
});
