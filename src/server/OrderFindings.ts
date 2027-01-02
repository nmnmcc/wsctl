/**
 * What is found out about an order and its customer without asking anybody else. Each may be a reason to look closer, and
 * counts as much as the operator wants.
 */
import { and, between, count, eq, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, pipe, Predicate, Struct } from "effect";
import type { IpNetwork } from "effect/net";

import { freeMailboxAt } from "#domain/FreeMail";
import type { CustomerId, InvoiceId, OrderId } from "#domain/Ids";
import { isWithin, networkOfVisitor } from "#domain/Network";
import type { OrderChecks } from "#domain/Orders";
import type { CountryCode, Email } from "#domain/Text";
import { type InvoiceStatus, isForWebsites } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { isFrom, naming } from "./database/Search.ts";
import * as HostedDomains from "./HostedDomains.ts";
import { countryOfAddress } from "./NetworkCountries.ts";
import { ofName } from "./Reference.ts";

/** What has to be known of an order to find out more. */
export interface Ordered {
  readonly id: OrderId;
  readonly createdAt: DateTime.Utc;
  readonly ip: string | null;
  readonly invoice: { readonly id: InvoiceId; readonly status: InvoiceStatus } | null;
  readonly customer: {
    readonly id: CustomerId;
    readonly address: { readonly country: CountryCode } | null;
    readonly createdAt: DateTime.Utc;
    readonly email: Email | null;
  };
}

/** So much is shown of what is alike. More of it says nothing more. */
const most = 10;

/** What others did from the same address within a day of the order. That the customer orders from it again is nothing unusual. */
const fromSameAddress = Effect.fnUntraced(function* ({ createdAt, customer }: Ordered, network: IpNetwork.IpNetwork) {
  const { read } = yield* Database;
  const { activities } = tables;
  const begin = DateTime.subtract(createdAt, { days: 1 });
  const end = DateTime.add(createdAt, { days: 1 });
  const orders = yield* read.query.orders.findMany({
    where: {
      customerId: { ne: customer.id },
      createdAt: { gte: begin, lte: end },
      RAW: ({ ip }) => isFrom(ip, network),
    },
    columns: { id: true, number: true, customerId: true },
    with: { customer: ofName },
    orderBy: { id: "desc" },
    limit: most,
  });
  const opened = yield* read
    .select({ customerId: activities.customerId, ip: activities.ip })
    .from(activities)
    .where(
      and(
        between(activities.createdAt, begin, end),
        eq(sql`${activities.activity} ->> '_tag'`, "AccountCreated"),
        // Staff open accounts for many customers from one place.
        ne(activities.actor, "admin"),
      ),
    );
  const others = pipe(
    opened,
    Array.filter(({ ip }) => isWithin([network], ip)),
    Array.map(Struct.get("customerId")),
    Array.filter(Predicate.isNotNull),
    Array.filter((other) => other !== customer.id && !Array.some(orders, ({ customerId }) => customerId === other)),
  );
  const customers = yield* read.query.customers.findMany({
    ...ofName,
    where: { id: { in: others } },
    orderBy: { id: "desc" },
    limit: most,
  });
  return { orders: Array.map(orders, Struct.omit(["customerId"])), customers };
});

/** How often the payment of an invoice failed, and where the card is from that paid it. One from elsewhere counts more. */
const inPayment = Effect.fnUntraced(function* ({ customer }: Ordered, invoiceId: InvoiceId) {
  const { read } = yield* Database;
  const { activities, allocations, transactions } = tables;
  const { activity } = activities;
  const failures = yield* read.$count(
    activities,
    and(
      eq(activities.customerId, customer.id),
      inArray(sql`${activity} ->> '_tag'`, ["ChargeFailed", "PaymentFailed"]),
      naming(activities.names, [invoiceId]),
    ),
  );
  const [paid] = yield* (
    read
      .select({ card: transactions.cardCountry })
      .from(allocations)
      .innerJoin(transactions, eq(transactions.id, allocations.transactionId))
      .where(and(eq(allocations.invoiceId, invoiceId), isNotNull(transactions.cardCountry)))
      // Of several cards, one from elsewhere counts more.
      .orderBy(...(customer.address === null ? [] : [eq(transactions.cardCountry, customer.address.country)]))
      .limit(1)
  );
  return { failures, card: paid?.card ?? null };
});

/** Where the customer gets mails, and whether somebody reads them there. */
const mailboxOf = Effect.fnUntraced(function* (address: Email) {
  const { read } = yield* Database;
  const reader = yield* read.query.users.findFirst({
    where: { email: address, verifiedAt: { isNotNull: true } },
    columns: { id: true },
  });
  return { address, isConfirmed: reader !== undefined, freeAt: freeMailboxAt(address) };
});

/** What the customer had ordered before, and how much of that was paid back. */
const before = Effect.fnUntraced(function* ({ customer, id }: Ordered) {
  const { read } = yield* Database;
  const { invoices, orders } = tables;
  const [found] = yield* read
    .select({ count: count(), refunded: count(sql`case when ${eq(invoices.status, "refunded")} then 1 end`) })
    .from(orders)
    .leftJoin(invoices, eq(invoices.id, orders.invoiceId))
    .where(and(eq(orders.customerId, customer.id), lt(orders.id, id)));
  return found ?? { count: 0, refunded: 0 };
});

/** The country in which the network is registered from which an order came. Nothing if nobody knows. */
const networkOf = Effect.fnUntraced(function* (orderId: OrderId) {
  const { read } = yield* Database;
  const { orders } = tables;
  const [found] = yield* read
    .select({ country: countryOfAddress(sql`host(${orders.ip})`) })
    .from(orders)
    .where(eq(orders.id, orderId));
  return found?.country ?? null;
});

/** The websites that others have here for the domains of those in an order. */
const hostedOf = Effect.fnUntraced(function* ({ customer, id }: Ordered) {
  const { read } = yield* Database;
  const ordered = yield* read.query.services.findMany({
    where: { orderId: id, parentId: { isNull: true }, domain: { isNotNull: true } },
    columns: { domain: true },
    with: { product: { columns: { kind: true } } },
  });
  const domains = Array.flatMap(ordered, ({ domain, product }) =>
    isForWebsites(product?.kind) ? Array.fromNullishOr(domain) : [],
  );
  return yield* HostedDomains.ofOthers(domains, customer.id, most);
});

/** All of it. What a service says that looks for fraud is another question, and so is what the customer owes. */
export const of = Effect.fn("OrderFindings.of")(function* (order: Ordered) {
  const { read } = yield* Database;
  const { createdAt, customer, id, invoice, ip } = order;
  const frauds = yield* read.query.orders.findMany({
    where: { customerId: customer.id, status: "fraud", id: { ne: id } },
    columns: { id: true, number: true },
    orderBy: { id: "desc" },
    limit: most,
  });
  const visitor = ip === null ? Option.none() : networkOfVisitor(ip);
  const { card, failures } = invoice === null ? { card: null, failures: 0 } : yield* inPayment(order, invoice.id);
  return {
    country: { customer: customer.address?.country ?? null, card, network: yield* networkOf(id) },
    email: customer.email === null ? null : yield* mailboxOf(customer.email),
    account: {
      openedAt: customer.createdAt,
      isNew: DateTime.isLessThan(createdAt, DateTime.add(customer.createdAt, { days: 1 })),
    },
    earlier: yield* before(order),
    failedPayments: failures,
    sameAddress: Option.isNone(visitor) ? null : yield* fromSameAddress(order, visitor.value),
    frauds,
    hosted: yield* hostedOf(order),
  } satisfies Omit<OrderChecks, "assessment" | "owed">;
});
