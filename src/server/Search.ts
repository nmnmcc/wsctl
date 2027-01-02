/** Finds what staff look for among all records, as far as they may see them. */
import { and, inArray, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import type { AnyPgTable, PgColumn } from "drizzle-orm/pg-core";
import { Array, Effect, HashMap, Option, Schema, Stream, String, Struct } from "effect";

import { contactName } from "#domain/Accounts";
import { costOf } from "#domain/Billables";
import * as CalendarDate from "#domain/CalendarDate";
import {
  ArticleId,
  BillableId,
  ExpenseId,
  ContactId,
  CustomerId,
  DisputeId,
  DomainId,
  InvoiceId,
  MistakeId,
  OrderId,
  PayMethodId,
  ProjectId,
  QuoteId,
  ServerId,
  ServiceId,
  TicketId,
  TransactionId,
} from "#domain/Ids";
import { type Related, RelatedKind } from "#domain/Matter";
import { oneMore, pageOf } from "#domain/Page";
import { grants } from "#domain/Permission";
import {
  Closeness,
  type Found,
  type Hit,
  HitKind,
  isEnough,
  mostOfKind,
  needsOfHit,
  type Search,
  type SearchFilter,
  type SearchList,
} from "#domain/Search";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { being, closeness, comingTo, matching, searchable } from "./database/Search.ts";
import { hasFailed } from "./Failures.ts";
import { amountsOf } from "./InvoiceList.ts";
import { asked, Office } from "./Operation.ts";
import { statesOf } from "./OrderStates.ts";
import * as Projects from "./Projects.ts";
import { publicationOf } from "./Readers.ts";
import {
  ofCustomer,
  ofInvoice,
  ofMistake,
  ofName,
  ofOrder,
  ofPayer,
  ofProduct,
  payerFrom,
  serviceName,
} from "./Reference.ts";
import * as Services from "./Services.ts";
import { self } from "./Staff.ts";
import * as Support from "./Support.ts";
import * as Taxes from "./Taxes.ts";

const {
  activities,
  articles,
  billables,
  contacts,
  currencies,
  customers,
  disputes,
  domains,
  expenses,
  invoices,
  mistakes,
  orders,
  payMethods,
  projects,
  quotes,
  servers,
  licenses,
  services,
  ticketAliases,
  tickets,
  transactions,
} = tables;

type Ids = ReadonlyArray<string>;
type Hits<H extends Hit> = ReadonlyArray<readonly [id: string, hit: H]>;

/** Where the records of a kind are, what they are found by, and how those that were found are read. */
interface Place<H extends Hit, E, R> {
  readonly table: AnyPgTable & { readonly id: PgColumn };
  readonly text: SQL;
  /**
   * The customer whose it is. Whoever looks for a customer by name finds what that customer has as well, but the persons
   * and cards of an account stand on its page, and a payment on its invoice.
   */
  readonly holder?: PgColumn;
  /** Whether they are people, whom somebody looks for by any of their names. */
  readonly arePeople?: true;
  /**
   * What else they are found by, less directly, and which of them it is about. A secret is found by all of it: its parts
   * would tell it piece by piece to whoever may not read it.
   */
  readonly also?: { readonly from: AnyPgTable; readonly id: PgColumn; readonly text: SQL; readonly isSecret?: true };
  /** What they come to, in the currency of the customer. */
  readonly sum?: { readonly amounts: ReadonlyArray<SQLWrapper>; readonly payer: PgColumn };
  /** Which of them someone sees who may see the kind. Without it, that is all of them. */
  readonly isSeen?: Effect.Effect<SQL | undefined, E, R>;
  readonly load: (ids: Ids) => Effect.Effect<Hits<H>, E, R>;
}
const place = <H extends Hit, E, R>(where: Place<H, E, R>) => where;

/** Where each kind is looked for. */
export const places = {
  Customer: place({
    table: customers,
    text: searchable.customer(customers),
    arePeople: true,
    also: { from: customers, id: customers.id, text: searchable.resident(customers) },
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.customers.findMany({
        where: { id: { in: Array.map(ids, (id) => CustomerId.make(id)) } },
        columns: { ...ofName.columns, company: true, email: true, status: true },
      });
      // An erased account is nobody to find.
      return Array.flatMap(found, ({ company, email, status, ...customer }): Hits<Hit> =>
        email === null || status === "erased"
          ? []
          : [[customer.id, { _tag: "Customer", customer, company, email, status }]],
      );
    }),
  }),
  Contact: place({
    table: contacts,
    text: searchable.contact(contacts),
    arePeople: true,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.contacts.findMany({
        where: { id: { in: Array.map(ids, (id) => ContactId.make(id)) } },
        columns: { id: true, name: true, email: true },
        with: { customer: ofName },
      });
      return Array.map(found, (contact) => [contact.id, { _tag: "Contact", ...contact, name: contactName(contact) }]);
    }),
  }),
  Service: place({
    table: services,
    text: searchable.service(services),
    also: { from: licenses, id: licenses.serviceId, text: searchable.license(licenses), isSecret: true },
    holder: services.customerId,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.services.findMany({
        where: { id: { in: Array.map(ids, (id) => ServiceId.make(id)) } },
        columns: {
          id: true,
          domain: true,
          custom: true,
          status: true,
          cycle: true,
          firstAmount: true,
          recurringAmount: true,
        },
        extras: { hasFailed },
        with: { product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } }, customer: ofPayer },
      });
      const taxation = yield* Taxes.now;
      return Array.map(found, ({ customer: payer, hasFailed: isUnmade, ...service }) => {
        const { customer, ...paying } = payerFrom(payer, taxation);
        const { cycle, id, status } = service;
        const recurring = Services.costOf(service, paying);
        return [
          id,
          { _tag: "Service", service: serviceName(service), status, hasFailed: isUnmade, recurring, cycle, customer },
        ];
      });
    }),
  }),
  Domain: place({
    table: domains,
    text: searchable.domain(domains),
    holder: domains.customerId,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.domains.findMany({
        where: { id: { in: Array.map(ids, (id) => DomainId.make(id)) } },
        columns: { id: true, name: true, status: true, years: true, recurringAmount: true },
        with: { customer: ofPayer },
      });
      const taxation = yield* Taxes.now;
      const taxedAs = yield* Taxes.ofDomains;
      return Array.map(found, ({ customer: payer, recurringAmount, ...domain }) => {
        const { customer, due } = payerFrom(payer, taxation);
        const recurring = due(recurringAmount, taxedAs(domain.name));
        return [domain.id, { _tag: "Domain", ...domain, recurring, customer }];
      });
    }),
  }),
  Invoice: place({
    table: invoices,
    text: searchable.invoice(invoices),
    holder: invoices.customerId,
    sum: { amounts: amountsOf(invoices), payer: invoices.customerId },
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.invoices.findMany({
        ...ofInvoice,
        where: { id: { in: Array.map(ids, (id) => InvoiceId.make(id)) } },
        columns: { ...ofInvoice.columns, total: true },
        with: { customer: ofCustomer },
      });
      return Array.map(found, ({ customer: { money: currency, ...customer }, total, ...invoice }) => [
        invoice.id,
        { _tag: "Invoice", invoice, total: { amount: total, currency }, customer },
      ]);
    }),
  }),
  Order: place({
    table: orders,
    text: searchable.order(orders),
    holder: orders.customerId,
    sum: { amounts: [orders.total], payer: orders.customerId },
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.orders.findMany({
        where: { id: { in: Array.map(ids, (id) => OrderId.make(id)) } },
        columns: { ...ofOrder.columns, total: true },
        with: { customer: ofCustomer },
      });
      const states = yield* statesOf(Array.map(found, Struct.get("id")));
      return Array.flatMap(found, ({ customer: { money: currency, ...customer }, total, ...order }): Hits<Hit> =>
        Option.match(HashMap.get(states, order.id), {
          onNone: () => [],
          onSome: (state) => [
            [order.id, { _tag: "Order", order, state, total: { amount: total, currency }, customer }],
          ],
        }),
      );
    }),
  }),
  Quote: place({
    table: quotes,
    text: searchable.quote(quotes),
    holder: quotes.customerId,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const { today } = yield* Office;
      const found = yield* read.query.quotes.findMany({
        where: { id: { in: Array.map(ids, (id) => QuoteId.make(id)) } },
        columns: { id: true, number: true, subject: true, stage: true, prospect: true, validUntil: true },
        with: { customer: { columns: { id: true, name: true } } },
      });
      return Array.map(found, ({ customer, prospect, validUntil, ...quote }) => [
        quote.id,
        {
          _tag: "Quote",
          ...quote,
          isExpired: CalendarDate.isBefore(validUntil, today),
          recipient: customer?.name ?? prospect?.name ?? "",
          customer,
        },
      ]);
    }),
  }),
  Ticket: place({
    table: tickets,
    text: searchable.ticket(tickets),
    also: { from: ticketAliases, id: ticketAliases.ticketId, text: searchable.formerTicket(ticketAliases) },
    holder: tickets.customerId,
    isSeen: Support.isSeen,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.tickets.findMany({
        where: { id: { in: Array.map(ids, (id) => TicketId.make(id)) } },
        columns: { id: true, number: true, subject: true, guestName: true },
        with: { customer: { columns: { id: true, name: true } }, state: Support.state },
      });
      return Array.map(found, ({ customer, guestName, state: status, ...ticket }) => [
        ticket.id,
        { _tag: "Ticket", ...ticket, status, requester: customer?.name ?? guestName ?? "", customer },
      ]);
    }),
  }),
  Project: place({
    table: projects,
    text: searchable.project(projects),
    holder: projects.customerId,
    isSeen: Projects.isSeen,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.projects.findMany({
        where: { id: { in: Array.map(ids, (id) => ProjectId.make(id)) } },
        columns: { id: true, title: true },
        with: { customer: ofName, state: Projects.state },
      });
      return Array.map(found, ({ state: status, ...project }) => [project.id, { _tag: "Project", ...project, status }]);
    }),
  }),
  Server: place({
    table: servers,
    text: searchable.server(servers),
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.servers.findMany({
        where: { id: { in: Array.map(ids, (id) => ServerId.make(id)) } },
        columns: { id: true, name: true, hostname: true },
      });
      return Array.map(found, (server) => [server.id, { _tag: "Server", ...server }]);
    }),
  }),
  Payment: place({
    table: transactions,
    text: searchable.transaction(transactions),
    sum: { amounts: [transactions.amount], payer: transactions.customerId },
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.transactions.findMany({
        where: { id: { in: Array.map(ids, (id) => TransactionId.make(id)) } },
        columns: { id: true, reference: true, amount: true },
        with: { customer: ofCustomer },
      });
      return Array.map(found, ({ amount, customer: { money: currency, ...customer }, id, reference }) => [
        id,
        { _tag: "Payment", id, reference, amount: { amount, currency }, customer },
      ]);
    }),
  }),
  Billable: place({
    table: billables,
    text: searchable.billable(billables),
    holder: billables.customerId,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.billables.findMany({
        where: { id: { in: Array.map(ids, (id) => BillableId.make(id)) } },
        columns: { id: true, description: true, worth: true },
        with: { customer: ofCustomer },
      });
      return Array.map(found, ({ customer: { money: currency, ...customer }, worth, ...billable }) => [
        billable.id,
        { _tag: "Billable", ...billable, amount: { amount: costOf(worth), currency }, customer },
      ]);
    }),
  }),
  Expense: place({
    table: expenses,
    text: searchable.expense(expenses),
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.expenses.findMany({
        where: { id: { in: Array.map(ids, (id) => ExpenseId.make(id)) } },
        columns: { id: true, description: true, supplier: true, amount: true },
        with: { money: { columns: { code: true, decimals: true } } },
      });
      return Array.map(found, ({ amount, money: currency, ...expense }) => [
        expense.id,
        { _tag: "Expense", ...expense, amount: { amount, currency } },
      ]);
    }),
  }),
  Dispute: place({
    table: disputes,
    text: searchable.dispute(disputes),
    holder: disputes.customerId,
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.disputes.findMany({
        where: { id: { in: Array.map(ids, (id) => DisputeId.make(id)) } },
        columns: { id: true, reference: true, state: true, amount: true },
        with: { customer: ofCustomer },
      });
      return Array.map(found, ({ amount, customer: { money: currency, ...customer }, ...dispute }) => [
        dispute.id,
        { _tag: "Dispute", ...dispute, amount: { amount, currency }, customer },
      ]);
    }),
  }),
  Card: place({
    table: payMethods,
    text: searchable.payMethod(payMethods),
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.payMethods.findMany({
        where: { id: { in: Array.map(ids, (id) => PayMethodId.make(id)) } },
        columns: { id: true, label: true },
        with: { customer: ofName },
      });
      return Array.map(found, ({ id, ...card }) => [id, { _tag: "Card", ...card }]);
    }),
  }),
  Mistake: place({
    table: mistakes,
    text: searchable.mistake(mistakes),
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const found = yield* read.query.mistakes.findMany({
        where: { id: { in: Array.map(ids, (id) => MistakeId.make(id)) } },
        ...ofMistake,
      });
      return Array.map(found, (mistake) => [mistake.id, { _tag: "Mistake", ...mistake }]);
    }),
  }),
  Article: place({
    table: articles,
    text: searchable.article(articles),
    load: Effect.fnUntraced(function* (ids) {
      const { read } = yield* Database;
      const stateOf = yield* publicationOf;
      const found = yield* read.query.articles.findMany({
        where: { id: { in: Array.map(ids, (id) => ArticleId.make(id)) } },
        columns: { id: true, title: true, publishedAt: true, readers: true },
        with: { category: { columns: { name: true } } },
      });
      return Array.map(found, ({ category, id, title, ...rest }) => [
        id,
        { _tag: "Article", id, title, state: stateOf(rest), category: category.name },
      ]);
    }),
  }),
};

/** The kinds come in this order, and so does what fits as well as something else. */
const kindsInOrder = sql`array[${sql.join(
  Array.map(HitKind.literals, (kind) => sql`${kind}`),
  sql`, `,
)}]::text[]`;

/** Which records of a kind the one who asks sees, if not all of them. */
export const seenOf = (kind: HitKind) => {
  const where = places[kind];
  return "isSeen" in where && where.isSeen !== undefined ? where.isSeen : Effect.undefined;
};

/** Shows some records of a kind by their IDs, as far as the one who asks may see them. */
export const shown = Effect.fn("Search.shown")(function* (kind: HitKind, ids: Ids) {
  if (Array.isReadonlyArrayEmpty(ids)) return HashMap.empty<string, Hit>();
  const { permissions } = yield* self;
  if (!grants(permissions, needsOfHit[kind])) return HashMap.empty<string, Hit>();
  const { read } = yield* Database;
  const { load, table } = places[kind];
  const isSeen = yield* seenOf(kind);
  const seen =
    isSeen === undefined
      ? ids
      : Array.map(
          yield* read
            .select({ id: sql<string>`${table.id}` })
            .from(table)
            .where(and(inArray(table.id, [...ids]), isSeen)),
          Struct.get("id"),
        );
  return HashMap.fromIterable<string, Hit>(yield* load(seen));
});

/** The same for records of any kind. */
export const shownAll = Effect.fn("Search.shownAll")(function* (related: ReadonlyArray<Related>) {
  const groups = Array.groupBy(related, ({ _tag }) => _tag);
  const found = yield* Effect.forEach(
    RelatedKind.literals,
    (kind) => shown(kind, Array.dedupe(Array.map(groups[kind] ?? [], ({ id }) => id))),
    { concurrency: 3 },
  );
  return Array.reduce(found, HashMap.empty<string, Hit>(), (all, some) => HashMap.union(all, some));
});

/** A record that the one who asks may see. It is not there for anybody else. */
export const record = Effect.fn("Search.record")(function* (kind: RelatedKind, id: string) {
  return yield* asked(Effect.map(shown(kind, [id]), (found) => Option.getOrUndefined(HashMap.get(found, id))));
});

/** The same for what something else says that it is about. */
export const see = ({ _tag, id }: Related) => record(_tag, id);

/** What something is about once somebody says so. Whoever does not see what it was about takes nothing of that away. */
export const aboutOf = Effect.fnUntraced(function* (now: Related | null, wanted: Related | null) {
  if (now?.id === wanted?.id) return now;
  if (wanted !== null) return yield* Effect.as(see(wanted), wanted);
  const isSeen = now !== null && !HashMap.isEmpty(yield* shownAll([now]));
  return isSeen ? null : now;
});

const Candidate = Schema.Struct({ kind: HitKind, id: Schema.String, closeness: Closeness });
type Candidate = typeof Candidate.Type;

/** One of those that fit best, with how many there are of its kind. */
const Ranked = Schema.Struct({ ...Candidate.fields, count: Schema.Int });

const rowsOf = Effect.fnUntraced(function* <A>(query: SQL, schema: Schema.Codec<A, unknown>) {
  const { stream } = yield* Database;
  const rows = yield* Stream.runCollect(stream(query));
  return yield* Effect.orDie(Effect.forEach(rows, (row) => Schema.decodeUnknownEffect(schema)(row)));
});

/** Which records come to what somebody has typed. A number alone is in everything, and has to be written as an amount. */
const costing = (search: string, { amounts, payer }: NonNullable<Place<Hit, never, never>["sum"]>) => {
  const isIt = /^\d+$/u.test(search) ? undefined : comingTo(search, amounts, currencies.decimals);
  return (
    isIt &&
    sql`exists (select from ${customers} join ${currencies} on ${currencies.code} = ${customers.currency}
      where ${customers.id} = ${payer} and ${isIt})`
  );
};

/**
 * The records of some kinds in which a text is found, and those of the customers in whom it is found. It is one query,
 * as it is asked again with every letter, and what it is for goes on with the table `candidates`.
 */
const candidates = Effect.fnUntraced(function* (search: string, kinds: ReadonlyArray<HitKind>) {
  const { permissions } = yield* self;
  const knowsCustomers = grants(permissions, needsOfHit.Customer);
  const queries = yield* Effect.forEach(
    kinds,
    Effect.fnUntraced(function* (kind) {
      const where: Place<Hit, unknown, unknown> = places[kind];
      const { also, arePeople, holder, sum, table, text } = where;
      const isSeen = yield* seenOf(kind);
      const from = (found: SQL, closest: SQL) =>
        sql`(select ${kind}::text as kind, ${table.id} as id, ${closest}::text as closeness
          from ${table} where ${and(found, isSeen)} limit ${mostOfKind})`;
      const by = (other: SQL) => closeness(search, other, arePeople);
      const costs = sum === undefined ? undefined : costing(search, sum);
      return [
        from(matching(search, text) ?? sql`false`, by(text)),
        ...(also === undefined
          ? []
          : [
              sql`(select ${kind}::text, ${table.id}, ${by(also.text)}::text from ${table}
                ${also.from === table ? sql`` : sql`join ${also.from} on ${also.id} = ${table.id}`}
                where ${and(also.isSecret ? being(search, also.text) : matching(search, also.text), isSeen)}
                limit ${mostOfKind})`,
            ]),
        ...(costs === undefined ? [] : [from(costs, sql`0`)]),
        ...(!knowsCustomers || holder === undefined
          ? []
          : [from(sql`${holder} = any(array(select id from holders))`, sql`4`)]),
      ];
    }),
  );
  return sql`with
    holders as (select ${customers.id} from ${customers}
      where ${matching(search, places.Customer.text)} limit ${mostOfKind}),
    candidates as (select kind, id, min(closeness) as closeness
      from (${sql.join(Array.flatten(queries), sql` union all `)}) as found group by kind, id)`;
});

/** The kinds that are only looked for with what can be theirs, as numbers are in everything. */
const forms: Partial<Readonly<Record<HitKind, RegExp>>> = {
  /** The last four digits of a card are all that wsctl knows of its number. */
  Card: /^\d{4}$/u,
  /** A code, or the trace that begins with it. */
  Mistake: /^[\da-f]{8}(?:[\da-f]{24})?$/iu,
};

/** The kinds among which someone gets to see what they look for. */
const kindsFor = Effect.fnUntraced(function* (search: string) {
  const { permissions } = yield* self;
  return isEnough(search)
    ? Array.filter(
        HitKind.literals,
        (kind) => grants(permissions, needsOfHit[kind]) && forms[kind]?.test(search) !== false,
      )
    : [];
});

/** Reads what was found, in the order in which it was. */
const loaded = Effect.fnUntraced(function* (found: ReadonlyArray<Candidate>) {
  const groups = Array.groupBy(found, ({ kind }) => kind);
  const hits = yield* Effect.forEach(
    HitKind.literals,
    Effect.fnUntraced(function* (kind) {
      const ids = Array.map(groups[kind] ?? [], Struct.get("id"));
      return Array.isReadonlyArrayEmpty(ids) ? [] : yield* places[kind].load(ids);
    }),
    { concurrency: 3 },
  );
  const byId = HashMap.fromIterable<string, Hit>(Array.flatten(hits));
  return Array.getSomes(Array.map(found, (one) => Option.map(HashMap.get(byId, one.id), (hit) => ({ ...one, hit }))));
});

/**
 * The best of each kind, for whoever is still typing. The kinds keep their places, so that nobody opens a domain where a
 * customer was, unless something of a kind is just what was typed, such as the number of an invoice.
 */
export const find = Effect.fn("Search.find")(function* ({ each = 20, q }: Search) {
  const search = String.trim(q);
  const kinds = yield* kindsFor(search);
  if (Array.isReadonlyArrayEmpty(kinds)) return [];
  const best = yield* rowsOf(
    sql`${yield* candidates(search, kinds)}
      select kind, id, closeness, count from (
        select *, (count(*) over (partition by kind))::int as count,
          row_number() over (partition by kind order by closeness, id desc) as place
        from candidates
      ) as ranked where place <= ${each}
      order by min(closeness) over (partition by kind) <> '0', array_position(${kindsInOrder}, kind), place`,
    Ranked,
  );
  const entries = yield* loaded(best);
  const first = Array.dedupeWith(best, (one, other) => one.kind === other.kind);
  return Array.map(first, ({ count, kind }) => ({
    kind,
    count,
    entries: Array.flatMap(entries, (one) => (one.kind === kind ? [one.hit] : [])),
  })) satisfies Found;
});

/** When something was last done with each of some records or, for a customer, with anything of theirs. */
const changed = Effect.fnUntraced(function* (ids: Ids) {
  const { read } = yield* Database;
  const id = sql`record.id::uuid`;
  const rows = yield* read
    .select({
      id: sql<string>`record.id`,
      at: sql`coalesce(
        greatest(
          (select max(${activities.createdAt}) from ${activities} where ${activities.names} ? record.id),
          (select ${activities.createdAt} from ${activities} where ${activities.customerId} = ${id}
            order by ${activities.id} desc limit 1)
        ),
        uuid_extract_timestamp(${id})
      )`.mapWith(activities.createdAt),
    })
    .from(sql`unnest(${sql.param([...ids])}::text[]) as record(id)`);
  return new Map(Array.map(rows, ({ at, id: about }) => [about, at] as const));
});

const Counted = Schema.Struct({ kind: HitKind, count: Schema.Int });

/** All that is found, in parts, with how much there is of each kind. */
export const list = Effect.fn("Search.list")(function* ({ before, kind, limit, q }: SearchFilter) {
  const search = String.trim(q);
  const kinds = yield* kindsFor(search);
  if (Array.isReadonlyArrayEmpty(kinds)) return { counts: [], entries: [], next: null } satisfies SearchList;
  const all = yield* candidates(search, kinds);
  const byKind = sql`array_position(${kindsInOrder}, kind)`;
  const isNext = Option.match(Option.fromUndefinedOr(before), {
    onNone: () => undefined,
    onSome: ([fits, , last, , id]) => {
      const there = sql`(${fits}, array_position(${kindsInOrder}, ${last}))`;
      return sql`((closeness, ${byKind}) > ${there} or (closeness, ${byKind}) = ${there} and id < ${id}::uuid)`;
    },
  });
  const isAsked = and(kind === undefined ? undefined : sql`kind = ${kind}`, isNext) ?? sql`true`;
  const counts = yield* rowsOf(
    sql`${all} select kind, count(*)::int as count from candidates group by kind order by ${byKind}`,
    Counted,
  );
  const found = yield* rowsOf(
    sql`${all} select kind, id, closeness from candidates where ${isAsked}
      order by closeness, ${byKind}, id desc limit ${oneMore({ limit })}`,
    Candidate,
  );
  const { entries: part } = pageOf(found, { limit });
  const last = part.length < found.length ? Array.last(part) : Option.none();
  const [entries, changes] = [yield* loaded(part), yield* changed(Array.map(part, Struct.get("id")))];
  return {
    counts,
    entries: Array.flatMap(entries, ({ hit, id }) => {
      const changedAt = changes.get(id);
      return changedAt === undefined ? [] : [{ hit, changedAt }];
    }),
    next: Option.getOrNull(Option.map(last, ({ closeness: fits, id, kind: of }) => [fits, "~", of, "~", id] as const)),
  } satisfies SearchList;
});
