/** What waits for somebody, as a file for their spreadsheet. */
import { Array, Effect, Stream, String } from "effect";

import type { Money } from "#domain/Money";
import { Cell } from "#domain/Reports";
import { customerOf } from "#domain/Search";
import { companyCountry } from "#domain/Settings";
import { type Due, type QueueEntry, type QueueInFile, Waiting } from "#domain/Workbench";
import { disputeReason } from "#localization/Disputed";
import { purchasesName } from "#localization/Purchases";
import { troubleText } from "#localization/Refusals";
import { todoTitle } from "#localization/TodoTitle";

import { encode } from "./Csv.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import { type Reads, type Wording, wordingFor } from "./Wording.ts";
import * as Workbench from "./Workbench.ts";

const columns = [
  "source",
  "subject",
  "contents",
  "customer",
  "amount",
  "currency",
  "reason",
  "administrator",
  "dueOn",
  "since",
] as const;

const nothing = Cell.cases.Nothing.make({});
const text = (value: string | null | undefined): Cell =>
  value === null || value === undefined || value === "" ? nothing : Cell.cases.Text.make({ value });

interface Said {
  /** What it is called. */
  readonly subject: string;
  /** What tells it from others of that name. */
  readonly contents?: string;
  readonly amount?: Money | undefined;
  /** What somebody wants, or what went wrong. */
  readonly reason?: string;
}

/** What there is to know of something that waits before anyone opens it. */
const saidOf = (wording: Wording, { contents, record, what }: QueueEntry): Said => {
  const { format, messages, translate } = wording;
  const { vocabulary } = messages;
  const subject = record === null ? "" : Workbench.nameIn(wording, record);
  const bought = contents === null ? "" : purchasesName(wording, contents);
  // A service without a domain is called by its product already.
  const plan = record?._tag === "Service" && record.service.domain !== null ? translate(record.service.product) : "";
  return Waiting.match(what, {
    Ticket: () => ({ subject, contents: record?._tag === "Ticket" ? record.subject : "" }),
    Order: () => ({ subject, contents: bought, amount: record?._tag === "Order" ? record.total : undefined }),
    Service: () => ({ subject, contents: plan }),
    Cancellation: ({ reason }) => ({ subject, contents: plan, reason }),
    Invoice: ({ owed }) => ({ subject, contents: bought, amount: owed }),
    Invoices: ({ total }) => ({ subject, amount: total }),
    Domain: () => ({ subject }),
    Dispute: (dispute) => ({
      subject: dispute.reference,
      amount: record?._tag === "Payment" ? record.amount : undefined,
      reason: disputeReason(messages, dispute),
    }),
    Payout: ({ amount, source }) => ({ subject: vocabulary.payoutSource[source], amount }),
    DataRequest: ({ request }) => ({ subject: vocabulary.dataRequestKind[request] }),
    Quote: ({ wish }) => ({
      subject,
      contents: record?._tag === "Quote" ? record.subject : "",
      reason: wish === null ? "" : vocabulary.quoteWish[wish],
    }),
    DebitFile: ({ name, total }) => ({ subject: name, amount: total }),
    TaxReturn: ({ name, span }) => ({ subject: name, contents: format.span(span) }),
    Permission: ({ asker }) => ({ subject: asker.name }),
    Todo: ({ title }) => ({ subject: todoTitle(wording, title), contents: subject }),
    Failure: ({ subject: about, task, trouble }) => ({
      subject: vocabulary.task[task],
      // Of a mail that is only the name by which wsctl knows its kind.
      contents: task === "mail" ? subject : about,
      reason: troubleText(trouble, messages),
    }),
  });
};

/** Until when, as a spreadsheet reads it. A moment keeps its hour. */
const dueCell = ({ format }: Wording, due: Due | null): Cell =>
  due === null
    ? nothing
    : due._tag === "Day"
      ? Cell.cases.Day.make({ value: due.day })
      : text(String.replace("T", " ")(format.localTime(due.at)));

const rowOf =
  (wording: Wording) =>
  (entry: QueueEntry): ReadonlyArray<Cell> => {
    const { assignee, due, record, since, what } = entry;
    const { amount, contents, reason, subject } = saidOf(wording, entry);
    return [
      text(wording.messages.vocabulary.queueKind[Waiting.guards.Invoices(what) ? "Invoice" : what._tag]),
      text(subject),
      text(contents),
      text(record === null ? null : customerOf(record)),
      amount === undefined ? nothing : Cell.cases.Money.make({ value: amount }),
      text(amount?.currency.code),
      text(reason),
      text(assignee?.name),
      dueCell(wording, due),
      Cell.cases.Day.make({ value: wording.format.dayOf(since) }),
    ];
  };

/** All that waits for whoever asks and matches, each invoice by itself, in the order of the list. */
export const of = Effect.fn("WorkbenchFile.of")(function* (
  selection: QueueInFile,
  { language, timeZone }: Omit<Reads, "region">,
) {
  const { settings, today } = yield* Office;
  const wording = yield* wordingFor({ language, timeZone, region: companyCountry(settings) }, settings);
  const {
    format,
    messages: { report },
  } = wording;
  return {
    name: `to-do ${today}.csv`,
    type: "text/csv; charset=utf-8",
    content: encode(
      Array.map(columns, (column) =>
        column === "dueOn" ? report.inZone(report.column.dueOn, format.zone) : report.column[column],
      ),
      Stream.map(yield* Workbench.everything(selection), rowOf(wording)),
      wording,
      yield* Modules.named,
    ),
  };
});
