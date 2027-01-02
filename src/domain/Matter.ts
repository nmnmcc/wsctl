/** What something is about: the record behind an entry of a log, a call to another system, a job, a mail or a to-do. */
import { Array, Option, Record, Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import {
  BillableId,
  CustomerId,
  DomainId,
  ExpenseId,
  InvoiceId,
  MailAccountId,
  OccasionId,
  OrderId,
  ProjectId,
  QuoteId,
  ServerId,
  ServiceId,
  TicketId,
  TransactionId,
} from "./Ids.ts";
import { OptionalLine } from "./Text.ts";

export const matters = {
  /** A customer, and all that they have. */
  Customer: { id: CustomerId },
  Service: { id: ServiceId },
  Domain: { id: DomainId },
  Invoice: { id: InvoiceId },
  Order: { id: OrderId },
  Quote: { id: QuoteId },
  Ticket: { id: TicketId },
  Project: { id: ProjectId },
  Payment: { id: TransactionId },
  /** Work or anything else that staff want to be paid for. */
  Billable: { id: BillableId },
  /** What the operator itself has paid. */
  Expense: { id: ExpenseId },
  Server: { id: ServerId },
  MailAccount: { id: MailAccountId },
};

/** A record that something is about. */
export const Matter = Schema.TaggedUnion(matters);
export type Matter = typeof Matter.Type;

/** What an account has: one of the things that a mail to its people can be about. */
export const AccountMatter = Schema.TaggedUnion(
  Struct.pick(matters, ["Service", "Domain", "Invoice", "Order", "Quote", "Ticket", "Project"]),
);
export type AccountMatter = typeof AccountMatter.Type;

/** The records that have a page of their own, where it is read what happened to them. */
export const Related = Schema.TaggedUnion(Struct.omit(matters, ["MailAccount"]));
export type Related = typeof Related.Type;

/** By what the entry of a log, a mail or a job names each of them. */
const names = {
  serviceId: "Service",
  domainId: "Domain",
  invoiceId: "Invoice",
  orderId: "Order",
  quoteId: "Quote",
  ticketId: "Ticket",
  projectId: "Project",
  billableId: "Billable",
  expenseId: "Expense",
  transactionId: "Payment",
  serverId: "Server",
} as const satisfies Readonly<Record<string, Exclude<Related["_tag"], "Customer">>>;

/** The records that something names, in the order above. */
export const relatedIn = (said: Readonly<Record<string, unknown>>): ReadonlyArray<Related> =>
  Array.flatMap(Record.toEntries(names), ([key, _tag]) =>
    Option.toArray(Schema.decodeUnknownOption(Related)({ _tag, id: said[key] })),
  );

/** Those of which staff can say that they watch them. Whoever watches a ticket or a project gets mails about it as well. */
export const Watchable = Schema.TaggedUnion(
  Struct.pick(matters, ["Customer", "Service", "Domain", "Invoice", "Order", "Quote"]),
);
export type Watchable = typeof Watchable.Type;

export const RelatedKind = Schema.Literals(Struct.keys(Related.cases));
export type RelatedKind = typeof RelatedKind.Type;

/** The ID of any record. No two records of wsctl have the same one, whatever they are. */
export const RecordId = Schema.String.check(Schema.isUUID(7));
export type RecordId = typeof RecordId.Type;

/** What can be asked of every log. */
export const LogFilter = Schema.Struct({
  /** Only what is about the record with this ID, whatever kind of record it is. Of a service, a domain or an order its invoices are part. */
  about: Schema.optionalKey(RecordId),
  /** Only what follows from one request, or from one thing that wsctl did by itself. */
  occasion: Schema.optionalKey(OccasionId),
  /** Each of these words has to be in the entry, or in the name of its customer: a number, an address, a code. */
  search: Schema.optionalKey(OptionalLine),
  /** The first and the last day, on the clocks of the operator. */
  from: Schema.optionalKey(CalendarDate),
  until: Schema.optionalKey(CalendarDate),
});
export type LogFilter = typeof LogFilter.Type;
