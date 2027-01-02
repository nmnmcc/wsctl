/**
 * Everything that is kept about a customer, and as one JSON file. Each part is
 * some tables with all of their columns but secrets: what is sealed, and
 * whatever is named a password, a secret or a token, so that a column that is
 * added later is in the file unless it is one of those. What staff noted for
 * themselves is a part of its own, wherever they wrote it, and so is what the
 * pages of the customer keep from them: drafts, what a record says that they
 * are told otherwise, and what can tell of somebody else.
 */
import { type AnyColumn, getTableColumns, type SQL, sql, type Table } from "drizzle-orm";
import { Array, DateTime, Effect, Number, Record, Result, Schema, Stream, String } from "effect";

import type { Activity } from "#domain/Activity";
import type { DataPart } from "#domain/CustomerData";
import { HistoryKind } from "#domain/History";
import type { CustomerId } from "#domain/Ids";
import type { ProjectPart } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import { holderOf } from "./database/Holders.ts";
import * as tables from "./database/schema/index.ts";
import { Account, auditAccount, type KeptSettings, Office } from "./Operation.ts";

const {
  acceptances,
  activities,
  allocations,
  apiKeys,
  attachments,
  bankEntries,
  bankPayers,
  billables,
  cancelRequests,
  carts,
  codeLinks,
  contacts,
  contractWithdrawals,
  corrections,
  creditEntries,
  customerFiles,
  customerNotes,
  customers,
  dataRequests,
  debits,
  disputeFiles,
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
  mandates,
  methodLinks,
  licensePlaces,
  licenses,
  licenseUses,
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
export interface Source {
  readonly table: Table;
  readonly mine: SQL;
  /** The names of its columns that are told. Without that it is all but secrets and what staff noted there. */
  readonly told?: ReadonlyArray<string>;
  /** A row of it as an object, if not all that it says is about the customer. */
  readonly row?: SQL;
}

/** What staff write for themselves on records that their customer sees otherwise. */
const remarks: ReadonlyArray<AnyColumn> = [
  orders.labelId,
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

/**
 * Records that can say what their customer is never told. Those rows say it as the customer hears it, and what is true of
 * them is with what staff noted.
 */
const retold = (
  source: Source,
  { as, column, isUntold }: { readonly column: AnyColumn; readonly isUntold: SQL; readonly as: (row: SQL) => SQL },
): Readonly<Record<"shown" | "kept", Source>> => {
  const row = sql`to_jsonb(${source.table})`;
  return {
    shown: { ...source, row: sql`case when ${isUntold} then ${as(row)} else ${row} end` },
    kept: { ...source, mine: sql`${source.mine} and ${isUntold}`, told: ["id", column.name] },
  };
};

/** Of what was refused as a fraud its customer hears that it was cancelled, as with the order that it came with. */
const suspected = (source: Source, status: AnyColumn) =>
  retold(source, {
    column: status,
    isUntold: sql`${status} = 'fraud'`,
    as: (row) => sql`${row} || '{"status": "cancelled"}'::jsonb`,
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

/** What the log says of an order once a service has answered whether it is a fraud. */
const assessed: Activity["_tag"] = "OrderAssessed";

const sourcesOf = (id: CustomerId, { projects: areShown, projectsShown }: KeptSettings) => {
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
  // What staff have not sent, or have not decided on. A draft that was given up never gets a number.
  const isIssued = sql`${invoices.number} is not null`;
  const isOffered = sql`${quotes.stage} <> 'draft'`;
  const offered = (table: Table, quote: AnyColumn) =>
    apart(of(table, quote, quotesOf), sql`${quote} in (${quotesOf} and ${isOffered})`);
  const bills = {
    invoices: apart(own(invoices, invoices.customerId), isIssued),
    items: apart(
      of(invoiceItems, invoiceItems.invoiceId, invoicesOf),
      sql`${invoiceItems.invoiceId} in (${invoicesOf} and ${isIssued})`,
    ),
    billables: apart(own(billables, billables.customerId), sql`${billables.plan} ->> '_tag' is distinct from 'Held'`),
  };
  const offers = {
    quotes: apart(own(quotes, quotes.customerId), isOffered),
    items: offered(quoteItems, quoteItems.quoteId),
    changes: offered(quoteChanges, quoteChanges.quoteId),
    orders: offered(quoteOrders, quoteOrders.quoteId),
  };
  const suspects = {
    orders: suspected(own(orders, orders.customerId), orders.status),
    services: suspected(own(services, services.customerId), services.status),
    domains: suspected(own(domains, domains.customerId), domains.status),
  };
  // Customers read when something ends, and whether they wanted that. Why staff did, they read only in their words.
  const ends = {
    customer: retold(own(customers, customers.id), {
      column: customers.closing,
      isUntold: sql`${customers.closing} ->> 'cause' <> 'wish'`,
      as: (row) => sql`${row} #- '{closing,cause}'`,
    }),
    services: retold(of(cancelRequests, cancelRequests.serviceId, servicesOf), {
      column: cancelRequests.cause,
      isUntold: sql`${cancelRequests.cause} not in ('wish', 'contract_withdrawn')`,
      as: (row) => sql`${row} - 'cause'`,
    }),
  };
  // What the operator shows of all projects, if any are shown at all, or staff of this one.
  const usual = areShown ? projectsShown : null;
  const isPartShown = (project: AnyColumn, part: ProjectPart) =>
    sql`${usual !== null}::boolean and ${project} in
      (${projectsOf} and coalesce(${projects.shown} ? ${part}, ${Array.contains(usual ?? [], part)}::boolean))`;
  const plans = apart(own(projects, projects.customerId), sql`${usual !== null}::boolean`);
  const tasks = apart(
    of(projectTasks, projectTasks.projectId, projectsOf),
    isPartShown(projectTasks.projectId, "tasks"),
  );
  const said = apart(
    of(projectMessages, projectMessages.projectId, projectsOf),
    sql`${projectMessages.toCustomer} and ${isPartShown(projectMessages.projectId, "messages")}`,
  );
  // All but the files of the notes of staff.
  const handed = apart(
    of(projectFiles, projectFiles.projectId, projectsOf),
    sql`${isPartShown(projectFiles.projectId, "files")} and (${projectFiles.messageId} is null or ${projectFiles.messageId} in
      (select ${projectMessages.id} from ${projectMessages} where ${projectMessages.toCustomer}))`,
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
  const noted = apart(happened.kept, sql`${activities.activity} ->> '_tag' <> ${assessed}`);
  return {
    profile: {
      customer: ends.customer.shown,
      // The person who signs in as its owner. What they sign in with is sealed or named so, and stays out.
      owner: of(users, users.id, sql`select ${customers.ownerId} from ${customers} where ${customers.id} = ${id}`),
      contacts: own(contacts, contacts.customerId),
      // What programs may there, and who has let them.
      apiKeys: own(apiKeys, apiKeys.customerId),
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
      acceptedTerms: own(acceptances, acceptances.customerId),
    },
    orders: {
      orders: suspects.orders.shown,
      contractWithdrawals: own(contractWithdrawals, contractWithdrawals.customerId),
      stockWaits: own(stockWaits, stockWaits.customerId),
      carts: own(carts, carts.customerId),
    },
    services: {
      services: suspects.services.shown,
      cancelRequests: ends.services.shown,
      // Whom they have let into a control panel. What is in the links is not kept.
      passes: of(passes, passes.serviceId, servicesOf),
      licenses: of(licenses, licenses.serviceId, servicesOf),
      licensePlaces: of(licensePlaces, licensePlaces.serviceId, servicesOf),
      licenseUses: of(licenseUses, licenseUses.serviceId, servicesOf),
      billables: bills.billables.shown,
      fields: filled.services.shown,
    },
    domains: {
      domains: suspects.domains.shown,
      watchedNames: own(watchedNames, watchedNames.customerId),
      codeLinks: own(codeLinks, codeLinks.customerId),
      // Who was asked whether mail may be forwarded to them. What is in the links is not kept.
      forwardConsents: own(forwardConsents, forwardConsents.customerId),
    },
    billing: {
      invoices: bills.invoices.shown,
      invoiceItems: bills.items.shown,
      corrections: of(corrections, corrections.invoiceId, invoicesOf),
      quotes: offers.quotes.shown,
      quoteItems: offers.items.shown,
      quoteChanges: offers.changes.shown,
      // The names that it registers. What else it orders is sealed, and stays out.
      quoteOrders: offers.orders.shown,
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
      // What they have let be taken from their bank account, and what was. The number of the account is sealed, and stays out.
      mandates: own(mandates, mandates.customerId),
      debits: own(debits, debits.customerId),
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
      projects: plans.shown,
      tasks: tasks.shown,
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
      draftInvoices: bills.invoices.kept,
      draftInvoiceItems: bills.items.kept,
      draftBillables: bills.billables.kept,
      draftQuotes: offers.quotes.kept,
      draftQuoteItems: offers.items.kept,
      draftQuoteChanges: offers.changes.kept,
      draftQuoteOrders: offers.orders.kept,
      suspectedOrders: suspects.orders.kept,
      suspectedServices: suspects.services.kept,
      suspectedDomains: suspects.domains.kept,
      closing: ends.customer.kept,
      cancelRequests: ends.services.kept,
      projects: plans.kept,
      projectTasks: tasks.kept,
      projectMessages: said.kept,
      projectFiles: handed.kept,
      mails: mails.kept,
      activities: noted.shown,
      orders: remarksOn(orders, orders.customerId, id),
      tickets: remarksOn(tickets, tickets.customerId, id),
      services: remarksOn(services, services.customerId, id),
      domains: remarksOn(domains, domains.customerId, id),
      quotes: remarksOn(quotes, quotes.customerId, id),
      billables: remarksOn(billables, billables.customerId, id),
      transactions: remarksOn(transactions, transactions.customerId, id),
      creditEntries: remarksOn(creditEntries, creditEntries.customerId, id),
      disputes: remarksOn(disputes, disputes.customerId, id),
      disputeFiles: of(
        disputeFiles,
        disputeFiles.disputeId,
        sql`select ${disputes.id} from ${disputes} where ${disputes.customerId} = ${id}`,
      ),
    },
    assessments: {
      orderAssessments: of(orderAssessments, orderAssessments.orderId, ordersOf),
      activities: noted.kept,
    },
  } satisfies Readonly<Record<DataPart, Readonly<Record<string, Source>>>>;
};

/** Where everything is that is kept about the customer, and which rows of it are theirs. */
export const sources = Effect.gen(function* () {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  return sourcesOf(customer.id, settings);
});

/** What each part is about. The rest of it says more of these, so they alone tell how much there is. */
const mainOf = ({
  activity,
  assessments,
  billing,
  domains: names,
  mails,
  notes,
  orders: ordered,
  profile,
  projects: planned,
  services: running,
  support,
}: Effect.Success<typeof sources>): Readonly<Record<DataPart, ReadonlyArray<Source>>> => ({
  profile: [profile.customer, profile.contacts],
  orders: [ordered.orders],
  services: [running.services],
  domains: [names.domains],
  billing: [billing.invoices, billing.corrections, billing.quotes, billing.transactions],
  support: [support.tickets],
  projects: [planned.projects],
  mails: [mails.mails],
  activity: [activity.activities],
  notes: Record.values(notes),
  assessments: [assessments.orderAssessments],
});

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

/** How much there is of each part. */
export const counts = Effect.gen(function* () {
  const { read } = yield* Database;
  const main = mainOf(yield* sources);
  return yield* Effect.all(
    Record.map(main, (each) =>
      Effect.map(
        Effect.forEach(each, ({ mine, table }) => read.$count(sql`${table}`, mine)),
        Number.sumAll,
      ),
    ),
  );
}).pipe(Effect.withSpan("CustomerData.counts"));

/** Writes into the log who takes which parts. The file is named after whom it is about. */
export const taken = Effect.fn("CustomerData.taken")(function* (parts: ReadonlyArray<DataPart>) {
  const { customer } = yield* Account;
  const { today } = yield* Office;
  yield* auditAccount({ _tag: "CustomerDataExported", parts });
  return `${String.replace(/[^\p{L}\p{M}\p{N}._]+/gu, "-")(customer.name)}-${today}`;
});

/** Some parts of what is kept about the customer, with all that is known of each record. */
export const file = Effect.fn("CustomerData.file")(function* (parts: ReadonlyArray<DataPart>) {
  const { customer } = yield* Account;
  const { now } = yield* Office;
  const named = yield* taken(parts);
  const kept: Readonly<Record<DataPart, Readonly<Record<string, Source>>>> = yield* sources;
  const written = yield* Effect.forEach(parts, (part) =>
    Effect.map(
      Effect.forEach(Record.toEntries(kept[part]), ([name, source]) =>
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
    name: `${named}.json`,
    type: "application/json",
    content: new TextEncoder().encode(content),
  };
});
