/**
 * Everything that is kept about a customer, as one JSON file. Each part is
 * some tables with all of their columns but secrets: what is sealed, and
 * whatever is named a password, a secret or a token, so that a column that is
 * added later is in the file unless it is one of those. What staff noted for
 * themselves is a part of its own, wherever they wrote it, and so is what the
 * pages of the customer keep from them of a record that they see otherwise,
 * as that can tell of somebody else.
 */
import { type AnyColumn, getTableColumns, type SQL, sql, type Table } from "drizzle-orm";
import { Array, DateTime, Effect, Number, Record, Result, Schema, Stream, String } from "effect";

import type { DataPart } from "#domain/CustomerData";
import { HistoryKind } from "#domain/History";
import type { CustomerId } from "#domain/Ids";

import { Database } from "./database/Database.ts";
import { holderOf } from "./database/Holders.ts";
import * as tables from "./database/schema/index.ts";
import { Account, auditAccount, Office } from "./Operation.ts";

const {
  activities,
  allocations,
  attachments,
  bankEntries,
  bankPayers,
  billables,
  cancelRequests,
  contacts,
  contractWithdrawals,
  corrections,
  creditEntries,
  customerFiles,
  customerNotes,
  customers,
  dataRequests,
  disputes,
  domains,
  errands,
  emailLogs,
  fields,
  fieldValues,
  formerAccounts,
  forwardConsents,
  invoiceItems,
  invoices,
  jointPayments,
  mergers,
  orderAssessments,
  orders,
  methodLinks,
  passes,
  paymentLinks,
  payMethods,
  payoutRequests,
  receiptAddresses,
  products,
  projectFiles,
  projectMessages,
  projects,
  projectTasks,
  quoteFiles,
  quoteChanges,
  quoteOrders,
  quoteItems,
  quoteMessages,
  quotes,
  services,
  staffNotes,
  staffNoteVersions,
  stockWaits,
  taxIdChecks,
  ticketReplies,
  tickets,
  todos,
  transactions,
  users,
  watchedNames,
} = tables;

/** A table of a part, and which of its rows are the customer's. */
interface Source {
  readonly table: Table;
  readonly mine: SQL;
  /** The names of its columns that are told. Without that it is all but secrets and what staff noted there. */
  readonly told?: ReadonlyArray<string>;
  /** A row of it as an object, if not all that it says is about the customer. */
  readonly row?: SQL;
}

/** What staff write for themselves on records that their customer sees otherwise. */
const remarks: ReadonlyArray<AnyColumn> = [
  services.notes,
  services.suspensionRemark,
  domains.notes,
  quotes.staffNotes,
  tickets.tags,
  billables.note,
  transactions.note,
  creditEntries.cause,
  disputes.evidence,
];
const isRemark = (column: AnyColumn) => Array.contains(remarks, column);

const isSecret = (key: string, column: AnyColumn) =>
  column.getSQLType() === "bytea" || /password|secret|token/i.test(key);

/** The names of the columns of a table that are told of it, where nothing else is said. */
const plainOf = (table: Table) =>
  Array.filterMap(Record.toEntries(getTableColumns(table)), ([key, column]) =>
    isSecret(key, column) || isRemark(column) ? Result.failVoid : Result.succeed(column.name),
  );

/** The rows of a table that belong to some rows of another. */
const of = (table: Table, parent: AnyColumn, rows: SQL) => ({ table, mine: sql`${parent} in (${rows})` });

/**
 * The rows of a table of which the customer reads only some on their own pages: those, and the others, which are with
 * what staff noted. Each row is among the ones or the others, so none is told twice and none is lost.
 */
const apart = (source: Source, isShown: SQL): Readonly<Record<"shown" | "kept", Source>> => ({
  shown: { ...source, mine: sql`${source.mine} and (${isShown}) is true` },
  kept: { ...source, mine: sql`${source.mine} and (${isShown}) is not true` },
});

/** What staff noted on some records: which it is, and what they wrote. Those without a word are left out. */
const remarksOn = (table: Table, customer: AnyColumn, id: CustomerId): Source => {
  const columns = Array.filter(Record.values(getTableColumns(table)), isRemark);
  const written = Array.map(
    columns,
    (column) => sql`coalesce(to_jsonb(${column}) not in ('""'::jsonb, '[]'::jsonb), false)`,
  );
  return {
    table,
    mine: sql`${customer} = ${id} and (${sql.join(written, sql` or `)})`,
    told: ["id", ...Array.map(columns, ({ name }) => name)],
  };
};

const sourcesOf = (id: CustomerId): Readonly<Record<DataPart, Readonly<Record<string, Source>>>> => {
  const own = (table: Table, customer: AnyColumn) => ({ table, mine: sql`${customer} = ${id}` });
  const invoicesOf = sql`select ${invoices.id} from ${invoices} where ${invoices.customerId} = ${id}`;
  const quotesOf = sql`select ${quotes.id} from ${quotes} where ${quotes.customerId} = ${id}`;
  const projectsOf = sql`select ${projects.id} from ${projects} where ${projects.customerId} = ${id}`;
  const ordersOf = sql`select ${orders.id} from ${orders} where ${orders.customerId} = ${id}`;
  const servicesOf = sql`select ${services.id} from ${services} where ${services.customerId} = ${id}`;
  const ticketsOf = sql`select ${tickets.id} from ${tickets} where ${tickets.customerId} = ${id}`;
  const isAbout = (about: AnyColumn) => sql`${holderOf(sql`(${about} ->> 'id')::uuid`)} = ${id}`;
  // Neither notes among staff nor mails of somebody who has no part in the ticket, which wait for staff to let them in.
  const isShared = sql`not ${ticketReplies.internal} and not ${ticketReplies.held}`;
  const replies = apart(of(ticketReplies, ticketReplies.ticketId, ticketsOf), isShared);
  const attached = apart(
    of(
      attachments,
      attachments.replyId,
      sql`select ${ticketReplies.id} from ${ticketReplies} where ${ticketReplies.ticketId} in (${ticketsOf})`,
    ),
    sql`${attachments.replyId} in (select ${ticketReplies.id} from ${ticketReplies} where ${isShared})`,
  );
  const files = apart(own(customerFiles, customerFiles.customerId), sql`${customerFiles.standing} <> 'internal'`);
  // Fields that only staff see, as are all of a product that is ordered with another one.
  const isAsked = sql`exists (select from ${fields} left join ${products} on ${products.id} = ${fields.productId}
    where ${fields.id} = ${fieldValues.fieldId} and not ${fields.staffOnly}
      and (${fields.of} <> 'product' or ${products.groupId} is not null))`;
  const filled = {
    customer: apart(own(fieldValues, fieldValues.customerId), isAsked),
    services: apart(of(fieldValues, fieldValues.serviceId, servicesOf), isAsked),
    tickets: apart(of(fieldValues, fieldValues.ticketId, ticketsOf), isAsked),
  };
  const said = apart(of(projectMessages, projectMessages.projectId, projectsOf), sql`${projectMessages.toCustomer}`);
  // All but the files of the notes of staff.
  const handed = apart(
    of(projectFiles, projectFiles.projectId, projectsOf),
    sql`${projectFiles.messageId} is null or ${projectFiles.messageId} in
      (select ${projectMessages.id} from ${projectMessages} where ${projectMessages.toCustomer})`,
  );
  // Those that went to someone of the account. Others went to staff, or to somebody else about the account.
  const mails = apart(own(emailLogs, emailLogs.customerId), sql`${emailLogs.isOwn} and ${emailLogs.kind} <> 'staff'`);
  const happened = apart(
    {
      ...own(activities, activities.customerId),
      // From where staff did something is about them, and not about the customer.
      row: sql`to_jsonb(${activities}) - case when ${activities.actor} = 'admin' then 'ip' else '' end`,
    },
    // What customers are told of on their pages. The rest of the log is written for staff, and names whom it has to.
    sql`${activities.activity} ->> '_tag' = any(${sql.param([...HistoryKind.literals])}::text[])`,
  );
  return {
    profile: {
      customer: own(customers, customers.id),
      // The person who signs in as its owner. What they sign in with is sealed or named so, and stays out.
      owner: of(users, users.id, sql`select ${customers.ownerId} from ${customers} where ${customers.id} = ${id}`),
      contacts: own(contacts, contacts.customerId),
      payMethods: own(payMethods, payMethods.customerId),
      taxIdChecks: own(taxIdChecks, taxIdChecks.customerId),
      // What files are called and how large they are, as with tickets.
      files: files.shown,
      // What is filled into custom fields. Passwords are sealed, and stay out.
      fields: filled.customer.shown,
      // What another account said that has become part of this one, as long as it can be had back.
      mergers: own(mergers, mergers.customerId),
      formerAccounts: own(formerAccounts, formerAccounts.customerId),
      dataRequests: own(dataRequests, dataRequests.customerId),
    },
    orders: {
      orders: own(orders, orders.customerId),
      contractWithdrawals: own(contractWithdrawals, contractWithdrawals.customerId),
      stockWaits: own(stockWaits, stockWaits.customerId),
    },
    services: {
      services: own(services, services.customerId),
      cancelRequests: of(cancelRequests, cancelRequests.serviceId, servicesOf),
      // Whom they have let into a control panel. What is in the links is not kept.
      passes: of(passes, passes.serviceId, servicesOf),
      billables: own(billables, billables.customerId),
      fields: filled.services.shown,
    },
    domains: {
      domains: own(domains, domains.customerId),
      watchedNames: own(watchedNames, watchedNames.customerId),
      // Who was asked whether mail may be forwarded to them. What is in the links is not kept.
      forwardConsents: own(forwardConsents, forwardConsents.customerId),
    },
    billing: {
      invoices: own(invoices, invoices.customerId),
      invoiceItems: of(invoiceItems, invoiceItems.invoiceId, invoicesOf),
      corrections: of(corrections, corrections.invoiceId, invoicesOf),
      quotes: own(quotes, quotes.customerId),
      quoteItems: of(quoteItems, quoteItems.quoteId, quotesOf),
      quoteChanges: of(quoteChanges, quoteChanges.quoteId, quotesOf),
      // The names that it registers. What else it orders is sealed, and stays out.
      quoteOrders: of(quoteOrders, quoteOrders.quoteId, quotesOf),
      quoteMessages: of(quoteMessages, quoteMessages.quoteId, quotesOf),
      quoteFiles: of(
        quoteFiles,
        quoteFiles.messageId,
        sql`select ${quoteMessages.id} from ${quoteMessages} where ${quoteMessages.quoteId} in (${quotesOf})`,
      ),
      transactions: own(transactions, transactions.customerId),
      allocations: of(allocations, allocations.invoiceId, invoicesOf),
      jointPayments: own(jointPayments, jointPayments.customerId),
      paymentLinks: of(
        paymentLinks,
        paymentLinks.jointPaymentId,
        sql`select ${jointPayments.id} from ${jointPayments} where ${jointPayments.customerId} = ${id}`,
      ),
      methodLinks: own(methodLinks, methodLinks.customerId),
      receiptAddresses: own(receiptAddresses, receiptAddresses.customerId),
      creditEntries: own(creditEntries, creditEntries.customerId),
      payoutRequests: own(payoutRequests, payoutRequests.customerId),
      disputes: own(disputes, disputes.customerId),
      // What their bank has told with the money, and by what their payments are known.
      bankEntries: of(
        bankEntries,
        bankEntries.transactionId,
        sql`select ${transactions.id} from ${transactions} where ${transactions.customerId} = ${id}`,
      ),
      bankPayers: own(bankPayers, bankPayers.customerId),
    },
    support: {
      tickets: own(tickets, tickets.customerId),
      replies: replies.shown,
      fields: filled.tickets.shown,
      // What files are called and how large they are. The files themselves are not in it.
      attachments: attached.shown,
    },
    projects: {
      projects: own(projects, projects.customerId),
      tasks: of(projectTasks, projectTasks.projectId, projectsOf),
      messages: said.shown,
      files: handed.shown,
    },
    mails: { mails: mails.shown },
    activity: {
      activities: happened.shown,
      // When staff were in the account in the place of its customer.
      errands: own(errands, errands.customerId),
    },
    notes: {
      customerNotes: own(customerNotes, customerNotes.customerId),
      // What a note about one of their records has said, too.
      staffNotes: of(
        staffNoteVersions,
        staffNoteVersions.noteId,
        sql`select ${staffNotes.id} from ${staffNotes} where ${isAbout(staffNotes.about)}`,
      ),
      todos: { table: todos, mine: isAbout(todos.about) },
      replies: replies.kept,
      attachments: attached.kept,
      files: files.kept,
      customerFields: filled.customer.kept,
      serviceFields: filled.services.kept,
      ticketFields: filled.tickets.kept,
      projectMessages: said.kept,
      projectFiles: handed.kept,
      mails: mails.kept,
      activities: happened.kept,
      tickets: remarksOn(tickets, tickets.customerId, id),
      services: remarksOn(services, services.customerId, id),
      domains: remarksOn(domains, domains.customerId, id),
      quotes: remarksOn(quotes, quotes.customerId, id),
      billables: remarksOn(billables, billables.customerId, id),
      transactions: remarksOn(transactions, transactions.customerId, id),
      creditEntries: remarksOn(creditEntries, creditEntries.customerId, id),
      disputes: remarksOn(disputes, disputes.customerId, id),
      // How likely a service took a fraud to be.
      orderAssessments: of(orderAssessments, orderAssessments.orderId, ordersOf),
    },
  };
};

const Rows = Schema.Struct({ rows: Schema.Array(Schema.Unknown) });

const decodeRows = Schema.decodeUnknownEffect(Rows);

/** The rows of a table that are the customer's, each as an object of its columns. */
const rowsOf = Effect.fnUntraced(function* ({ mine, row, table, told = plainOf(table) }: Source) {
  const { stream } = yield* Database;
  const [found] = yield* Stream.runCollect(
    stream(sql`select coalesce(jsonb_agg((select jsonb_object_agg(key, value) from jsonb_each(${row ?? sql`to_jsonb(${table})`})
      where key = any(${sql.param([...told])}::text[]))), '[]'::jsonb) as rows
      from ${table} where ${mine}`),
  );
  return (yield* Effect.orDie(decodeRows(found))).rows;
});

/** How much staff noted about the customer for themselves. */
export const noted = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const counts = yield* Effect.forEach(Record.values(sourcesOf(customer.id).notes), ({ mine, table }) =>
    read.$count(sql`${table}`, mine),
  );
  return Number.sumAll(counts);
}).pipe(Effect.withSpan("CustomerData.noted"));

/** Some parts of what is kept about the customer as a file. Who asked for it is in the log. */
export const file = Effect.fn("CustomerData.file")(function* (parts: ReadonlyArray<DataPart>) {
  const { customer } = yield* Account;
  const { now, today } = yield* Office;
  yield* auditAccount({ _tag: "CustomerDataExported", parts });
  const sources = sourcesOf(customer.id);
  const written = yield* Effect.forEach(parts, (part) =>
    Effect.map(
      Effect.forEach(Record.toEntries(sources[part]), ([name, source]) =>
        Effect.map(rowsOf(source), (rows) => [name, rows] as const),
      ),
      (each) => [part, Record.fromEntries(each)] as const,
    ),
  );
  const content = yield* Effect.orDie(
    Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))({
      customer: customer.id,
      written: DateTime.formatIso(now),
      parts: Record.fromEntries(written),
    }),
  );
  return {
    name: `${String.replace(/[^\p{L}\p{M}\p{N}._]+/gu, "-")(customer.name)}-${today}.json`,
    type: "application/json",
    content: new TextEncoder().encode(content),
  };
});
