/**
 * The exports that staff keep, and their files. A filter becomes a condition
 * on the same expression that computes its column, so that what a filter
 * finds is what the column shows.
 */
import { and, eq, inArray, isNotNull, or, type SQL, sql, type SQLWrapper, type Table } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Record, Stream, Struct } from "effect";

import type { CustomersInFile } from "#domain/Accounts";
import type { BillableSumsFilter } from "#domain/Billables";
import * as CalendarDate from "#domain/CalendarDate";
import type { StaffCorrectionSelection } from "#domain/Corrections";
import type { DisputeSelection } from "#domain/Disputes";
import type { DomainsInFile } from "#domain/Domains";
import {
  type ExportView,
  columnOf,
  columnsOf,
  type ExportColumn,
  type ExportContents,
  type ExportFigure,
  type ExportInput,
  type ExportKind,
  type Filter,
  kinds,
  needsOfExport,
  previewedRows,
} from "#domain/Exports";
import type { CorrectionId, ExportId, InvoiceId } from "#domain/Ids";
import type { InvoiceSumsFilter } from "#domain/Invoices";
import type { OrdersInFile } from "#domain/Orders";
import type { TransactionSumsFilter } from "#domain/Payments";
import type { QuoteSelection } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import { Cell } from "#domain/Reports";
import type { ServicesInFile } from "#domain/Services";
import { companyCountry } from "#domain/Settings";
import { normalized } from "#domain/Unicode";
import type { UsersInFile } from "#domain/Users";

import * as Accounts from "./Accounts.ts";
import { actingAdmin } from "./Actor.ts";
import * as BillableList from "./BillableList.ts";
import * as Billables from "./Billables.ts";
import * as CorrectionList from "./CorrectionList.ts";
import { encode } from "./Csv.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { containing } from "./database/Search.ts";
import * as Disputes from "./Disputes.ts";
import * as DomainList from "./DomainList.ts";
import { registrationDay } from "./Domains.ts";
import { priceOn } from "./IncludedDomains.ts";
import * as InvoiceList from "./InvoiceList.ts";
import * as Modules from "./Modules.ts";
import { asked, audit, first, known, Office } from "./Operation.ts";
import * as OrderList from "./OrderList.ts";
import * as Quotes from "./Quotes.ts";
import { dayOf, money } from "./ReportQueries.ts";
import { tableOf } from "./Reports.ts";
import * as ServiceList from "./ServiceList.ts";
import * as Sessions from "./Sessions.ts";
import { permitted } from "./Staff.ts";
import * as Transactions from "./Transactions.ts";
import * as Users from "./Users.ts";
import { type Reads, wordingFor } from "./Wording.ts";

const {
  affiliates,
  allocations,
  billables,
  expenses,
  commissions,
  corrections,
  currencies,
  customerGroups,
  customers,
  disputes,
  domains,
  exports,
  identities,
  identityProviders,
  invoiceItems,
  invoices,
  orders,
  products,
  promotions,
  quoteItems,
  quotes,
  referrals,
  servers,
  services,
  transactions,
  users,
} = tables;

interface Query<Kind extends ExportKind> {
  readonly columns: Readonly<Record<ExportColumn<Kind>, SQLWrapper>>;
  /** The tables, joined so that each row is one record of the kind, and with the currency of its customer. */
  readonly from: SQL;
  readonly order: SQL;
  /** Rows of another nature, by the column that tells them apart. Without a filter of that column they are left out. */
  readonly apart?: Readonly<Partial<Record<ExportColumn<Kind>, SQL>>>;
}

const inside = (zone: string, today: CalendarDate.CalendarDate): { readonly [Kind in ExportKind]: Query<Kind> } => {
  const day = (moment: SQLWrapper) => dayOf(moment, { zone });
  const customer = { customer: customers.name, email: customers.email, currency: customers.currency };
  const owned = (table: Table, owner: SQLWrapper) => sql`from ${table}
    join ${customers} on ${customers.id} = ${owner}
    join ${currencies} on ${currencies.code} = ${customers.currency}`;
  const isProforma = sql`(${invoices.number} is not null and not ${invoices.isFinal})`;
  const isPast = sql`(${invoices.past} is not null)`;
  // Neither they nor drafts, which have no number, are invoices, and they would be in every sum of them. What an
  // earlier system has issued is in its own.
  const elsewhere = { proforma: isProforma, past: isPast, status: sql`${invoices.number} is null` };
  const change = sql`case ${corrections.kind} when 'credit_note' then -1 else 1 end`;
  // Of a prospect who has no account yet, the quote itself says who it is.
  const reader = (what: "email" | "name") =>
    sql`coalesce(${customers[what]}, ${quotes.prospect} ->> ${sql.raw(`'${what}'`)})`;
  const accounts = Sessions.namesOfPlaces(today);
  const full = sql`(${quoteItems.quantity}::numeric * ${quoteItems.unitPrice})`;
  // Money may be for several invoices at once.
  const paidBy = (transaction: SQLWrapper) => sql`(
    select string_agg(${invoices.number}, ', ' order by ${invoices.number}) from ${allocations}
    join ${invoices} on ${invoices.id} = ${allocations.invoiceId}
    where ${allocations.transactionId} = ${transaction}
  )`;
  return {
    customers: {
      columns: {
        ...customer,
        company: customers.company,
        phone: customers.phone,
        country: sql`${customers.address} ->> 'country'`,
        language: customers.language,
        group: customerGroups.name,
        vatNumber: customers.taxId,
        status: customers.status,
        credit: money(sql`${customers.credit}`),
        marketing: customers.marketing,
        registeredOn: day(customers.createdAt),
        lastSignIn: day(customers.lastLoginAt),
        reading: customers.reading,
      },
      from: sql`from ${customers}
        join ${currencies} on ${currencies.code} = ${customers.currency}
        left join ${customerGroups} on ${customerGroups.id} = ${customers.groupId}`,
      order: sql`${customers.name}, ${customers.id}`,
    },
    users: {
      columns: {
        person: users.name,
        email: users.email,
        confirmed: isNotNull(users.verifiedAt),
        language: users.language,
        ownAccounts: accounts.own,
        otherAccounts: accounts.others,
        password: Users.has.password,
        passkey: Users.has.passkey,
        signInServices: sql`(
          select string_agg(${identityProviders.name}, ', ' order by ${identityProviders.name}) from ${identities}
          join ${identityProviders} on ${identityProviders.id} = ${identities.providerId}
          where ${identities.userId} = ${users.id} and ${identityProviders.enabled}
        )`,
        twoStep: Sessions.isTwoStep.user,
        registeredOn: day(users.createdAt),
        lastSignIn: day(users.lastLoginAt),
      },
      from: sql`from ${users}`,
      order: sql`${users.name}, ${users.id}`,
    },
    domains: {
      columns: {
        ...customer,
        domain: domains.name,
        status: domains.status,
        registrar: domains.registrar,
        registeredOn: registrationDay,
        expiresOn: domains.expiresOn,
        nextDue: domains.nextDue,
        autoRenew: domains.autoRenew,
        recurring: money(priceOn(domains.nextInvoice)),
      },
      from: owned(domains, domains.customerId),
      order: sql`${domains.name}, ${domains.id}`,
    },
    invoices: {
      columns: {
        ...customer,
        number: invoices.number,
        country: sql`${invoices.buyer} ->> 'country'`,
        vatNumber: sql`${invoices.buyer} ->> 'taxId'`,
        proforma: isProforma,
        past: isPast,
        status: invoices.status,
        issuedOn: invoices.issuedOn,
        dueOn: invoices.dueOn,
        paidOn: invoices.paidOn,
        subtotal: money(sql`${invoices.subtotal}`),
        taxes: money(sql`taxes_of(${invoices.charges})`),
        total: money(sql`${invoices.total}`),
        // Credit notes make it less, and debit notes more.
        adjusted: money(sql`${invoices.adjusted}`),
        paid: money(sql`${invoices.paid} + ${invoices.credit}`),
        balance: money(sql`case ${invoices.status} when 'unpaid'
          then ${invoices.payable} - ${invoices.paid} - ${invoices.credit} else 0 end`),
      },
      from: owned(invoices, invoices.customerId),
      order: sql`${invoices.issuedOn}, ${invoices.id}`,
      apart: elsewhere,
    },
    lines: {
      columns: {
        ...customer,
        number: invoices.number,
        note: corrections.number,
        proforma: isProforma,
        past: isPast,
        status: invoices.status,
        issuedOn: sql`coalesce(${corrections.issuedOn}, ${invoices.issuedOn})`,
        description: invoiceItems.description,
        periodStart: invoiceItems.periodStart,
        // The day after the last one is kept.
        periodEnd: sql`${invoiceItems.periodEnd} - 1`,
        taxed: invoiceItems.taxable,
        amount: money(sql`${invoiceItems.amount}`),
        credited: money(sql`${invoiceItems.credited}`),
      },
      from: sql`from ${invoiceItems}
        join ${invoices} on ${invoices.id} = ${invoiceItems.invoiceId}
        join ${customers} on ${customers.id} = ${invoices.customerId}
        join ${currencies} on ${currencies.code} = ${customers.currency}
        left join ${corrections} on ${corrections.id} = ${invoiceItems.correctionId}`,
      order: sql`${invoices.issuedOn}, ${invoices.id}, ${invoiceItems.id}`,
      apart: elsewhere,
    },
    corrections: {
      columns: {
        ...customer,
        number: corrections.number,
        kind: corrections.kind,
        invoice: invoices.number,
        country: sql`${invoices.buyer} ->> 'country'`,
        vatNumber: sql`${invoices.buyer} ->> 'taxId'`,
        issuedOn: corrections.issuedOn,
        reason: corrections.reason,
        subtotal: money(sql`${change} * ${corrections.subtotal}`),
        taxes: money(sql`${change} * taxes_of(${corrections.charges})`),
        total: money(sql`${change} * ${corrections.total}`),
      },
      from: sql`from ${corrections}
        join ${invoices} on ${invoices.id} = ${corrections.invoiceId}
        join ${customers} on ${customers.id} = ${invoices.customerId}
        join ${currencies} on ${currencies.code} = ${customers.currency}`,
      order: sql`${corrections.issuedOn}, ${corrections.id}`,
    },
    orders: {
      columns: {
        ...customer,
        number: orders.number,
        status: orders.status,
        placedOn: orders.placedOn,
        code: promotions.code,
        invoice: invoices.number,
        total: money(sql`${orders.total}`),
      },
      from: sql`${owned(orders, orders.customerId)}
        left join ${promotions} on ${promotions.id} = ${orders.promotionId}
        left join ${invoices} on ${invoices.id} = ${orders.invoiceId}`,
      order: sql`${orders.placedOn}, ${orders.id}`,
    },
    quotes: {
      columns: {
        number: quotes.number,
        subject: quotes.subject,
        customer: reader("name"),
        email: reader("email"),
        stage: quotes.stage,
        writtenOn: day(quotes.createdAt),
        validUntil: quotes.validUntil,
        invoice: invoices.number,
        currency: currencies.code,
        subtotal: money(sql`(
          select coalesce(sum(${full} - round(${full} * ${quoteItems.discount} / ${Rate.whole}::numeric)), 0)
          from ${quoteItems} where ${quoteItems.quoteId} = ${quotes.id}
        )`),
      },
      from: sql`from ${quotes}
        left join ${customers} on ${customers.id} = ${quotes.customerId}
        join ${currencies} on ${currencies.code} = coalesce(${customers.currency}, ${quotes.currency})
        left join ${invoices} on ${invoices.id} = ${quotes.invoiceId}`,
      order: sql`${quotes.createdAt}, ${quotes.id}`,
    },
    billables: {
      columns: {
        ...customer,
        description: billables.description,
        writtenOn: day(billables.createdAt),
        doneOn: billables.doneOn,
        hours: sql`(${billables.worth} ->> 'hours')::float8`,
        taxed: billables.taxable,
        // What recurs is on one after the other.
        invoice: sql`(
          select string_agg(distinct ${invoices.number}, ', ') from ${invoiceItems}
          join ${invoices} on ${invoices.id} = ${invoiceItems.invoiceId}
          where ${invoiceItems.billableId} = ${billables.id} and ${invoiceItems.standing} <> 'withdrawn'
        )`,
        amount: money(Billables.costIn(billables)),
      },
      from: owned(billables, billables.customerId),
      order: sql`${billables.createdAt}, ${billables.id}`,
    },
    expenses: {
      columns: {
        paidOn: expenses.paidOn,
        supplier: expenses.supplier,
        description: expenses.description,
        reference: expenses.reference,
        account: expenses.account,
        gateway: expenses.gateway,
        currency: currencies.code,
        tax: money(sql`${expenses.tax}`),
        amount: money(sql`${expenses.amount}`),
      },
      from: sql`from ${expenses} join ${currencies} on ${currencies.code} = ${expenses.currency}`,
      order: sql`${expenses.paidOn}, ${expenses.id}`,
    },
    commissions: {
      columns: {
        ...customer,
        code: affiliates.code,
        product: sql`coalesce(${products.name}, ${services.custom} -> 'name')`,
        domain: sql`coalesce(${services.domain}, ${domains.name})`,
        invoice: invoices.number,
        writtenOn: day(commissions.createdAt),
        maturesOn: commissions.maturesOn,
        reversed: commissions.reversed,
        amount: money(sql`${commissions.amount}`),
      },
      from: sql`from ${commissions}
        join ${affiliates} on ${affiliates.id} = ${commissions.affiliateId}
        join ${customers} on ${customers.id} = ${affiliates.customerId}
        join ${currencies} on ${currencies.code} = ${customers.currency}
        join ${invoices} on ${invoices.id} = ${commissions.invoiceId}
        left join ${referrals} on ${referrals.id} = ${commissions.referralId}
        left join ${services} on ${services.id} = ${referrals.serviceId}
        left join ${products} on ${products.id} = ${services.productId}
        left join ${domains} on ${domains.id} = ${referrals.domainId}`,
      order: sql`${commissions.createdAt}, ${commissions.id}`,
    },
    services: {
      columns: {
        ...customer,
        // What staff sold without a product has a name of its own.
        product: sql`coalesce(${products.name}, ${services.custom} -> 'name')`,
        quantity: services.quantity,
        domain: services.domain,
        status: services.status,
        server: servers.name,
        cycle: services.cycle,
        recurring: money(sql`${services.recurringAmount}`),
        registeredOn: services.registeredOn,
        nextDue: services.nextDue,
        endsOn: services.endsOn,
      },
      from: sql`${owned(services, services.customerId)}
        left join ${products} on ${products.id} = ${services.productId}
        left join ${servers} on ${servers.id} = ${services.serverId}`,
      order: sql`${services.registeredOn}, ${services.id}`,
    },
    transactions: {
      columns: {
        ...customer,
        day: transactions.paidOn,
        invoice: paidBy(transactions.id),
        gateway: transactions.gateway,
        reference: transactions.reference,
        amount: money(sql`${transactions.amount}`),
        fee: money(sql`${transactions.fee}`),
        past: transactions.isPast,
      },
      from: owned(transactions, transactions.customerId),
      order: sql`${transactions.paidOn}, ${transactions.id}`,
      apart: { past: sql`${transactions.isPast}` },
    },
    disputes: {
      columns: {
        ...customer,
        reference: disputes.reference,
        invoice: paidBy(disputes.transactionId),
        gateway: disputes.gateway,
        disputeCause: disputes.cause,
        reported: disputes.reason,
        status: disputes.state,
        openedOn: day(disputes.createdAt),
        respondBy: day(disputes.dueBy),
        answeredOn: day(disputes.submittedAt),
        amount: money(sql`${disputes.amount}`),
        fee: money(sql`${disputes.fee}`),
      },
      from: owned(disputes, disputes.customerId),
      order: sql`${disputes.createdAt}, ${disputes.id}`,
    },
  };
};

/** A value as text, whatever it is: a name in several languages is found in any of them. */
const asText = (value: SQLWrapper) => sql`(to_jsonb(${value}) #>> '{}')`;

/** An amount in its whole units, as people write it in a filter, or a number. */
const asNumber = (value: SQLWrapper, isMoney: boolean) =>
  isMoney
    ? sql`((${value} ->> 'amount')::numeric / 10::numeric ^ (${value} -> 'currency' ->> 'decimals')::int)`
    : sql`(${value})::numeric`;

const conditionOf = (value: SQLWrapper, isMoney: boolean, filter: Filter, today: CalendarDate.CalendarDate): SQL => {
  switch (filter.test) {
    case "contains":
      // Texts have spaces and signs that look like those that somebody types, and are others.
      return sql`normalize(${asText(value)}, NFKC) ilike ${containing(normalized("NFKC")(filter.value))}`;
    case "is":
      return inArray(asText(value), [...filter.value]);
    case "atLeast":
      return sql`${asNumber(value, isMoney)} >= ${filter.value}`;
    case "atMost":
      return sql`${asNumber(value, isMoney)} <= ${filter.value}`;
    case "from":
      return sql`(${value})::date >= ${filter.value}::date`;
    case "until":
      return sql`(${value})::date <= ${filter.value}::date`;
    case "last":
      return sql`(${value})::date between ${CalendarDate.addDays(today, -filter.value)}::date and ${today}::date`;
    default:
      return sql`(${value})::date between ${today}::date and ${CalendarDate.addDays(today, filter.value)}::date`;
  }
};

/** The records that an export finds, and the expressions for all that it can tell of one. */
const foundBy = Effect.fnUntraced(function* (
  { filters, kind }: Pick<ExportContents, "filters" | "kind">,
  ...only: ReadonlyArray<SQL>
) {
  const { settings, today } = yield* Office;
  const query: Query<ExportKind> = inside(DateTime.zoneToString(settings.timeZone), today)[kind];
  const values: Readonly<Record<string, SQLWrapper>> = query.columns;
  const conditions = Array.getSomes(
    Array.map(filters, (filter) =>
      Option.map(Record.get(values, filter.column), (value) =>
        conditionOf(value, Option.contains(columnOf(kind, filter.column), "Money"), filter, today),
      ),
    ),
  );
  const apart: Readonly<Record<string, SQL>> = query.apart ?? {};
  const hidden = Record.filter(apart, (_, column) => !Array.some(filters, (filter) => filter.column === column));
  const all = [...conditions, ...Array.map(Record.values(hidden), (isApart) => sql`not (${isApart})`), ...only];
  const where = Array.isReadonlyArrayNonEmpty(all) ? sql`where ${sql.join(all, sql` and `)}` : sql``;
  return { values, from: sql`${query.from} ${where}`, order: query.order };
});

/** The rows of an export, each with the cells of its columns. */
const rowsOf = Effect.fnUntraced(function* ({ columns, ...wanted }: ExportContents, ...only: ReadonlyArray<SQL>) {
  const { from, order, values } = yield* foundBy(wanted, ...only);
  return yield* tableOf(columnsOf(wanted.kind, columns), values, sql`${from} order by ${order}`);
});

/** Some columns of all records of a kind of which something is true, whatever else they are. */
export const those = Effect.fn("Exports.those")(function* (
  kind: ExportKind,
  columns: ReadonlyArray<ExportColumn>,
  which: SQL,
) {
  const { settings, today } = yield* Office;
  const {
    columns: values,
    from,
    order,
  }: Query<ExportKind> = inside(DateTime.zoneToString(settings.timeZone), today)[kind];
  return yield* Stream.runCollect(
    yield* tableOf(columnsOf(kind, columns), values, sql`${from} where ${which} order by ${order}`),
  );
});

const countOf = Effect.fnUntraced(function* (wanted: Pick<ExportContents, "filters" | "kind">) {
  const { from } = yield* foundBy(wanted);
  const counted = yield* Stream.runCollect(yield* tableOf([["rows", "Count"]], { rows: sql`count(*)` }, from));
  return Option.match(Array.findFirst(Array.flatten(counted), Cell.guards.Count), {
    onNone: () => 0,
    onSome: ({ value }) => value,
  });
});

const withDownload = { with: { downloader: { columns: { name: true } } } } as const;
const find = Effect.fnUntraced(function* (id: ExportId) {
  const { read } = yield* Database;
  return yield* asked(read.query.exports.findFirst({ ...withDownload, where: { id } }));
});
const viewOf = ({ downloadedAt, downloader, ...kept }: Effect.Success<ReturnType<typeof find>>): ExportView => ({
  ...Struct.omit(kept, ["downloadedBy"]),
  downloaded: downloadedAt === null ? null : { at: downloadedAt, by: downloader?.name ?? null },
});

/** The exports of which whoever asks may see all that they tell. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const may = yield* permitted;
  const found = yield* read.query.exports.findMany({ ...withDownload, orderBy: { name: "asc", id: "asc" } });
  return Array.filter(Array.map(found, viewOf), (kept) => Array.every(needsOfExport(kept), may));
}).pipe(Effect.withSpan("Exports.list"));

export const get = (id: ExportId) => Effect.map(find(id), viewOf);

const saved = (name: string) => audit({ _tag: "RecordSaved", record: "export", name });

export const add = Effect.fn("Exports.add")(function* (input: ExportInput) {
  const writer = yield* Writer;
  const { id } = yield* known(first(writer.insert(exports).values(input).returning({ id: exports.id })));
  yield* saved(input.name);
  return id;
});

export const edit = Effect.fn("Exports.edit")(function* (id: ExportId, input: ExportInput) {
  const writer = yield* Writer;
  yield* asked(first(writer.update(exports).set(input).where(eq(exports.id, id)).returning({ id: exports.id })));
  yield* saved(input.name);
});

export const remove = Effect.fn("Exports.remove")(function* (id: ExportId) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.delete(exports).where(eq(exports.id, id)).returning({ name: exports.name })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "export", name });
});

/** How many rows the file of an export has now. */
export const count = Effect.fn("Exports.count")(function* (id: ExportId) {
  return yield* countOf(yield* get(id));
});

/** The same of all exports that whoever asks may see. */
export const figures = Effect.flatMap(
  list,
  Effect.forEach(({ id, ...wanted }) => Effect.map(countOf(wanted), (rows): ExportFigure => ({ id, count: rows }))),
).pipe(Effect.withSpan("Exports.figures"));

/** What an export would have that nobody has saved yet. */
export const preview = Effect.fn("Exports.preview")(function* (wanted: ExportContents) {
  const rows = yield* Stream.runCollect(Stream.take(yield* rowsOf(wanted), previewedRows));
  return { columns: wanted.columns, rows, count: yield* countOf(wanted) };
});

/** What an export finds as a file for the spreadsheet of whoever asks, who writes numbers like the country they work in. */
const written = Effect.fnUntraced(function* (
  wanted: Pick<ExportInput, "columns" | "filters" | "kind" | "name">,
  { language, timeZone }: Omit<Reads, "region">,
  ...only: ReadonlyArray<SQL>
) {
  const { settings, today } = yield* Office;
  const wording = yield* wordingFor({ language, timeZone, region: companyCountry(settings) }, settings);
  return {
    name: `${wanted.name} ${today}.csv`,
    type: "text/csv; charset=utf-8",
    content: encode(
      Array.map(columnsOf(wanted.kind, wanted.columns), ([column]) => wording.messages.report.column[column]),
      yield* rowsOf(wanted, ...only),
      wording,
      yield* Modules.named,
    ),
  };
});

/** Notes that somebody takes the file of an export now. */
export const noteDownload = Effect.fn("Exports.noteDownload")(function* (id: ExportId) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { name } = yield* asked(
    first(
      writer
        .update(exports)
        .set({ downloadedAt: now, downloadedBy: yield* actingAdmin })
        .where(eq(exports.id, id))
        .returning({ name: exports.name }),
    ),
  );
  yield* audit({ _tag: "ExportDownloaded", name });
});

export const file = Effect.fn("Exports.file")(function* (id: ExportId, reader: Omit<Reads, "region">) {
  return yield* written(yield* get(id), reader);
});

/** Everything that an export can tell of the customers whom staff have chosen, or of all that match. */
export const ofCustomers = Effect.fn("Exports.ofCustomers")(function* (
  { customers: chosen, ...filter }: CustomersInFile,
  reader: Omit<Reads, "region">,
) {
  const may = yield* permitted;
  const columns = Array.filter(Struct.keys(kinds.customers), (column) => column !== "credit" || may("billing"));
  return yield* written(
    { name: "customers", kind: "customers", columns, filters: [] },
    reader,
    inArray(customers.id, yield* Accounts.whoMatch(filter)),
    ...(chosen === undefined ? [] : [inArray(customers.id, chosen)]),
  );
});

/** The same of the people whom staff have chosen, or of all that match. */
export const ofUsers = Effect.fn("Exports.ofUsers")(function* (
  { users: chosen, ...filter }: UsersInFile,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "people", kind: "users", columns: Struct.keys(kinds.users), filters: [] },
    reader,
    inArray(users.id, yield* Users.thoseThatMatch(filter)),
    ...(chosen === undefined ? [] : [inArray(users.id, chosen)]),
  );
});

/** The same of the orders that staff have chosen, or of all that match. */
export const ofOrders = Effect.fn("Exports.ofOrders")(function* (
  { orders: chosen, ...filter }: OrdersInFile,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "orders", kind: "orders", columns: Struct.keys(kinds.orders), filters: [] },
    reader,
    inArray(orders.id, yield* OrderList.thoseThatMatch(filter)),
    ...(chosen === undefined ? [] : [inArray(orders.id, chosen)]),
  );
});

/** The same of the credit notes and debit notes that match. */
export const ofCorrections = Effect.fn("Exports.ofCorrections")(function* (
  filter: StaffCorrectionSelection,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "corrections", kind: "corrections", columns: Struct.keys(kinds.corrections), filters: [] },
    reader,
    inArray(corrections.id, yield* CorrectionList.thoseThatMatch(filter)),
  );
});

/** What invoices and their corrections have in common, with the columns of both that tell them apart. */
const ofBoth = [
  "number",
  "kind",
  "invoice",
  "customer",
  "email",
  "country",
  "vatNumber",
  "issuedOn",
  "currency",
  "subtotal",
  "taxes",
  "total",
] as const;

/**
 * Some invoices and what corrects them in one table, in the order in which they were issued. The amounts of credit notes
 * are negative, so that all of them add up.
 */
export const ofDocuments = Effect.fn("Exports.ofDocuments")(function* (
  chosen: { readonly invoices: ReadonlyArray<InvoiceId>; readonly corrections: ReadonlyArray<CorrectionId> },
  { language, timeZone }: Omit<Reads, "region">,
) {
  const { settings, today } = yield* Office;
  const wording = yield* wordingFor({ language, timeZone, region: companyCountry(settings) }, settings);
  const queries = inside(DateTime.zoneToString(settings.timeZone), today);
  const values = {
    ...queries.corrections.columns,
    number: sql`coalesce(${corrections.number}, ${invoices.number})`,
    kind: sql`coalesce(${corrections.kind}, 'invoice')`,
    invoice: sql`case when ${corrections.id} is not null then ${invoices.number} end`,
    issuedOn: sql`coalesce(${corrections.issuedOn}, ${invoices.issuedOn})`,
    ...Record.map(
      {
        subtotal: queries.invoices.columns.subtotal,
        taxes: queries.invoices.columns.taxes,
        total: queries.invoices.columns.total,
      },
      (ofInvoice, name) =>
        sql`case when ${corrections.id} is null then ${ofInvoice} else ${queries.corrections.columns[name]} end`,
    ),
  };
  // Each invoice stands there itself, and once more with each of its corrections.
  const from = sql`from ${invoices}
    join ${customers} on ${customers.id} = ${invoices.customerId}
    join ${currencies} on ${currencies.code} = ${customers.currency}
    join lateral (select null::uuid as chosen union all
      select ${corrections.id} from ${corrections} where ${corrections.invoiceId} = ${invoices.id}) either on true
    left join ${corrections} on ${corrections.id} = either.chosen
    where ${or(
      and(sql`either.chosen is null`, inArray(invoices.id, chosen.invoices)),
      inArray(corrections.id, chosen.corrections),
    )}
    order by ${values.issuedOn}, ${corrections.id} is not null, coalesce(${corrections.id}, ${invoices.id})`;
  return {
    name: `invoices ${today}.csv`,
    type: "text/csv; charset=utf-8",
    content: encode(
      Array.map(ofBoth, (column) => wording.messages.report.column[column]),
      yield* tableOf(columnsOf("corrections", ofBoth), values, from),
      wording,
      yield* Modules.named,
    ),
  };
});

/** The same of the domains that staff have chosen, or of all that match. */
export const ofDomains = Effect.fn("Exports.ofDomains")(function* (
  { domains: chosen, ...filter }: DomainsInFile,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "domains", kind: "domains", columns: Struct.keys(kinds.domains), filters: [] },
    reader,
    inArray(domains.id, yield* DomainList.thoseThatMatch(filter)),
    ...(chosen === undefined ? [] : [inArray(domains.id, chosen)]),
  );
});

/** The same of the services that staff have chosen, or of all that match. */
export const ofServices = Effect.fn("Exports.ofServices")(function* (
  { services: chosen, ...filter }: ServicesInFile,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "services", kind: "services", columns: Struct.keys(kinds.services), filters: [] },
    reader,
    sql`${services.id} in ${yield* ServiceList.thoseThatMatch(filter)}`,
    ...(chosen === undefined ? [] : [inArray(services.id, chosen)]),
  );
});

/** The same of the invoices that match. */
export const ofInvoices = Effect.fn("Exports.ofInvoices")(function* (
  filter: InvoiceSumsFilter,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "invoices", kind: "invoices", columns: Struct.keys(kinds.invoices), filters: [] },
    reader,
    inArray(invoices.id, yield* InvoiceList.thoseThatMatch(filter)),
  );
});

/** The same of the payments and refunds that match. */
export const ofTransactions = Effect.fn("Exports.ofTransactions")(function* (
  filter: TransactionSumsFilter,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "payments", kind: "transactions", columns: Struct.keys(kinds.transactions), filters: [] },
    reader,
    inArray(transactions.id, yield* Transactions.thoseThatMatch(filter)),
  );
});

/** The same of the disputes that match. */
export const ofDisputes = Effect.fn("Exports.ofDisputes")(function* (
  filter: DisputeSelection,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "disputes", kind: "disputes", columns: Struct.keys(kinds.disputes), filters: [] },
    reader,
    inArray(disputes.id, yield* Disputes.thoseThatMatch(filter)),
  );
});

/** The same of the quotes that match. */
export const ofQuotes = Effect.fn("Exports.ofQuotes")(function* (
  filter: QuoteSelection,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "quotes", kind: "quotes", columns: Struct.keys(kinds.quotes), filters: [] },
    reader,
    inArray(quotes.id, yield* Quotes.thoseThatMatch(filter)),
  );
});

/** The same of the billable items that match. */
export const ofBillables = Effect.fn("Exports.ofBillables")(function* (
  filter: BillableSumsFilter,
  reader: Omit<Reads, "region">,
) {
  return yield* written(
    { name: "billable-items", kind: "billables", columns: Struct.keys(kinds.billables), filters: [] },
    reader,
    inArray(billables.id, yield* BillableList.thoseThatMatch(filter)),
  );
});
