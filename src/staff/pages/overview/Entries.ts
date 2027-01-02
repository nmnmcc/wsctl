/** What waits, as people see it in the queue: what it is called, where it is dealt with, and how it stands. */
import { DateTime } from "effect";
import type { Html } from "effect/ui/html";

import { Day, Moment, Status } from "#components/Show";
import { DataRequestBadge, DisputeBadge, InvoiceBadge } from "#components/Status";
import type { Wording } from "#components/Words";
import { DataRequestId, DebitFileId, DisputeId, FailureId, PayoutRequestId, TaxReturnId, TodoId } from "#domain/Ids";
import { customerOf as customerIn } from "#domain/Search";
import { type Due, type QueueEntry, Waiting } from "#domain/Workbench";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { disputeReason } from "#localization/Disputed";
import { purchasesName } from "#localization/Purchases";
import { todoTitle } from "#localization/TodoTitle";

import { HitBadge, joined, shown } from "../../Hits.ts";
import { HolderLink, type Reader } from "../../Links.ts";
import { neededNames } from "../../Permissions.ts";
import { StaffRoute } from "../../routes.ts";
import { workName } from "../logs/TroubleText.ts";

interface Reads {
  readonly words: Wording;
  readonly texts: StaffTexts;
}

/** What an entry is called, and the page on which somebody does something about it. */
export const placeOf = (
  reads: Reads,
  { assignee, id, record, what }: QueueEntry,
): { readonly name: string; readonly href: string | null } => {
  const { texts, words } = reads;
  // Only what waits for a record that is gone has none, and that has a name of its own.
  const found = record === null ? { name: "–", href: null } : shown(words)(record);
  return Waiting.match(what, {
    Ticket: () => found,
    Order: () => found,
    Service: () => found,
    Cancellation: () => found,
    Invoice: () => found,
    Invoices: ({ count }) => ({
      name: texts.billing.invoices.count(words.format.count(count)),
      href: StaffRoute.Invoices.href({
        search: { status: "overdue", group: "customer", assignee: assignee?.id ?? "nobody" },
      }),
    }),
    Domain: () => ({ name: found.name, href: StaffRoute.DomainFindings.href() }),
    Dispute: ({ reference: name }) => ({
      name,
      href: StaffRoute.Dispute.href({ params: { id: DisputeId.make(id) } }),
    }),
    Payout: ({ amount }) => ({
      name: texts.billing.payouts.title(words.format.money(amount)),
      href: StaffRoute.PayoutRequest.href({ params: { id: PayoutRequestId.make(id) } }),
    }),
    DataRequest: ({ request }) => ({
      name: words.messages.vocabulary.dataRequestKind[request],
      href: StaffRoute.DataRequest.href({ params: { id: DataRequestId.make(id) } }),
    }),
    Quote: () => found,
    DebitFile: ({ name }) => ({ name, href: StaffRoute.DebitFile.href({ params: { id: DebitFileId.make(id) } }) }),
    TaxReturn: ({ name, span: { from } }) => ({
      name,
      href: StaffRoute.TaxReturns.href({ search: { open: TaxReturnId.make(id), from } }),
    }),
    Permission: ({ asker }) => ({ name: asker.name, href: StaffRoute.Admin.href({ params: { id: asker.id } }) }),
    Todo: ({ title }) => ({
      name: todoTitle(words, title),
      href: StaffRoute.Todo.href({ params: { id: TodoId.make(id) } }),
    }),
    Failure: ({ subject, task }) => ({
      name: workName(reads, { subject, task }),
      href: StaffRoute.Failure.href({ params: { id: FailureId.make(id) } }),
    }),
  });
};

/**
 * What there is to know of it besides its name, by which one sees whether it is urgent: what was ordered, how much is owed,
 * why a payment is disputed, or what a to-do is about.
 */
export const aboutOf = ({ texts, words }: Reads, { contents, record, what }: QueueEntry): string => {
  const { format, messages } = words;
  const inside = contents === null ? "" : purchasesName(words, contents);
  /** What tells the record from others of its name. */
  const about = record === null ? "" : shown(words)(record).about;
  const named = record === null || record._tag === "Customer" ? "" : shown(words)(record).name;
  return Waiting.match(what, {
    // Its name is what it is about already.
    Ticket: () => "",
    Order: () => joined(inside, record?._tag === "Order" ? format.money(record.total) : ""),
    Service: () => about,
    Cancellation: ({ reason }) => joined(about, reason),
    Invoice: ({ owed }) => joined(inside, format.money(owed)),
    Invoices: ({ total }) => format.money(total),
    Domain: () => about,
    Dispute: (dispute) => disputeReason(messages, dispute),
    Payout: () => "",
    DataRequest: () => "",
    Quote: () => about,
    DebitFile: ({ total }) => format.money(total),
    TaxReturn: ({ span }) => format.span(span),
    Permission: ({ needs }) => neededNames(texts, words, needs),
    Todo: ({ step }) => joined(named, step === null ? "" : texts.planning.todos.ownStep(step)),
    Failure: () => named,
  });
};

/** Whose it is. What is about a customer as a whole is theirs, too. */
export const customerOf = ({ texts, words }: Reads, { record, what }: QueueEntry): string | null =>
  Waiting.guards.Invoices(what)
    ? texts.overview.queue.customers(words.format.count(what.customers))
    : record === null
      ? null
      : customerIn(record);

/** The same with the way there. */
export const CustomerCell = <M>(h: Html.H<M>, reads: Reads, reader: Reader, entry: QueueEntry) =>
  entry.record === null || Waiting.guards.Invoices(entry.what)
    ? customerOf(reads, entry)
    : HolderLink(h, reads.words, reader, entry.record);

/** How it stands, as far as that says more than that it waits. */
export const stateOf = <M>(h: Html.H<M>, { texts, words }: Reads, { record, what }: QueueEntry) => {
  const own = () => (record === null ? null : HitBadge(h, { texts, words }, record));
  const overdue = () => Status(h, "bad", texts.billing.overdue);
  return Waiting.match(what, {
    Ticket: own,
    Order: ({ invoice }) => (invoice === null ? own() : InvoiceBadge(h, words, invoice)),
    Service: own,
    Cancellation: ({ cause }) => Status(h, "info", words.messages.vocabulary.endCause[cause]),
    Invoice: overdue,
    Invoices: overdue,
    Domain: own,
    Dispute: () => DisputeBadge(h, words, "answer"),
    Payout: ({ source }) => words.messages.vocabulary.payoutSource[source],
    DataRequest: () => DataRequestBadge(h, words, "waiting"),
    Quote: ({ wish }) => (wish === null ? null : words.messages.vocabulary.quoteWish[wish]),
    DebitFile: () => null,
    TaxReturn: () => null,
    Permission: () => null,
    Todo: () => texts.planning.todos.open,
    Failure: () => Status(h, "bad", words.messages.vocabulary.queueKind.Failure),
  });
};

/** Whether it should have been done. */
export const isLate = ({ openedAt, today }: Wording, due: Due): boolean =>
  due._tag === "Day" ? due.day < today : DateTime.isLessThan(due.at, openedAt);

/** Until when, in red once that is over. */
export const DueText = <M>(h: Html.H<M>, words: Wording, due: Due) =>
  h.span
    .class(isLate(words, due) && "late")
    .children(due._tag === "Day" ? Day(h, words, due.day) : Moment(h, words, due.at));
