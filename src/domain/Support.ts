/** Conversations with customers and guests, and the departments that hold them. */
import {
  Array,
  DateTime,
  Duration,
  Function,
  Option,
  pipe,
  Record,
  Schema,
  SchemaTransformation,
  String,
  Struct,
} from "effect";

import { Activity } from "./Activity.ts";
import { orAllBut } from "./AllBut.ts";
import { TicketPlanView } from "./Automation.ts";
import { CalendarDate, Year } from "./CalendarDate.ts";
import { Answers, AskedField, FieldKey, FilledField } from "./CustomFields.ts";
import { DraftSave } from "./Drafts.ts";
import { FeeEntry } from "./Fees.ts";
import { Doer } from "./History.ts";
import {
  ActivityId,
  AdminId,
  ArticleId,
  AttachmentId,
  CannedFileId,
  CannedReplyId,
  ContactId,
  CustomerId,
  DepartmentId,
  FieldId,
  IncomingMailId,
  InvoiceId,
  MailFilterId,
  NetworkIssueId,
  ServiceId,
  TicketId,
  TicketReplyId,
  UserId,
} from "./Ids.ts";
import { Language } from "./Language.ts";
import { inParts } from "./Page.ts";
import { FilledPart } from "./Placeholders.ts";
import { expects, fitting } from "./Problem.ts";
import { CustomerName, InvoiceMention, InvoiceName, ServiceName } from "./Reference.ts";
import { Kept, ReplyTargets } from "./ReplyTimes.ts";
import { Scan } from "./StoredFile.ts";
import { Body, Email, Line, Notes, OptionalLine, Tag, Tags } from "./Text.ts";
import { ListConditions } from "./TicketConditions.ts";
import { TicketStatus, TicketStatusId } from "./TicketStatus.ts";
import { FoundText, TranslatedBody, TranslatedLine, TranslatedNotes } from "./Translated.ts";
import {
  ActorKind,
  Closers,
  MailFilterField,
  MailFilterOperator,
  Notation,
  Priority,
  ReplyAuthor,
  TicketMeaning,
  StaffSource,
  TicketSource,
} from "./Vocabulary.ts";

/** Characters that nobody takes for one another. */
export const numberAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const numberLength = 8;

/** Begins the subject of each mail about a ticket, so that an answer to it finds the ticket again. */
export const ticketTag = (number: string): string => `[#${number}]`;

const number = "[A-Z0-9](?:[A-Z0-9-]{0,18}[A-Z0-9])?";
const tag = `\\[#(${number})\\]`;

/** By what people name a ticket, in mails and in links. */
export const TicketNumber = Schema.String.check(
  Schema.isPattern(new RegExp(`^${number}$`), expects("ticket_number")),
).pipe(Schema.brand("TicketNumber"));
export type TicketNumber = typeof TicketNumber.Type;

/** A ticket as another record names it. */
export const TicketName = Schema.Struct({ id: TicketId, number: TicketNumber, subject: Schema.String });

/** What a pattern for the numbers of tickets can have besides letters, digits and hyphens. */
export interface NumberParts {
  readonly year: string;
  readonly month: string;
  readonly day: string;
  /** It counts up. */
  readonly number: string;
  /** Nobody can guess it. */
  readonly code: string;
}

/**
 * Makes the number of a ticket.
 *
 * **Example** (A number that tells the year)
 *
 * ```ts
 * import { strictEqual } from "node:assert/strict";
 *
 * import { numberFrom } from "#domain/Support";
 *
 * const parts = { year: "2026", month: "04", day: "01", number: "17", code: "K7M2XQ4T" };
 *
 * strictEqual(numberFrom("HELP-{{year}}-{{number}}", parts), "HELP-2026-17");
 * ```
 */
export const numberFrom = (pattern: string, parts: NumberParts): string =>
  Array.reduce(Record.toEntries(parts), pattern, (text, [name, part]) =>
    pipe(String.split(text, `{{${name}}}`), Array.join(part)),
  );

/** The number of a ticket that is made on a day. */
export const numberOn = (pattern: string, day: CalendarDate, other: Pick<NumberParts, "code" | "number">): string => {
  const [year, month = "", dayOfMonth = ""] = String.split(day, "-");
  return numberFrom(pattern, { ...other, year, month, day: dayOfMonth });
};

const longest: NumberParts = { year: "2026", month: "12", day: "31", number: "999999", code: "ABCDEFGH" };

/** How the numbers of tickets are made. Something in them has to be different each time. */
export const NumberPattern = Schema.String.check(
  Schema.makeFilter(
    (pattern) =>
      (String.includes("{{number}}")(pattern) || String.includes("{{code}}")(pattern)) &&
      Schema.is(TicketNumber)(numberFrom(pattern, longest)),
    expects("number_pattern"),
  ),
);

/** The number of the ticket that a mail with this subject answers. */
export const taggedNumber = (subject: string): Option.Option<TicketNumber> =>
  Option.flatMap(String.match(new RegExp(tag))(subject), ([, found]) =>
    Schema.decodeUnknownOption(TicketNumber)(found),
  );

/** A subject without the numbers of tickets, such as those of somebody else. */
export const withoutTags = (subject: string): string =>
  String.trim(String.replaceAll(new RegExp(`${tag}\\s*`, "g"), "")(subject));

/** How many files a message can have. */
export const maxAttachments = 10;

const subject = {
  departmentId: DepartmentId,
  subject: Line,
  message: Body,
  priority: Priority,
  /** The answers to the custom fields of the department. */
  answers: Answers,
};

/** How many people can get copies of a ticket. */
export const maxCopies = 20;

/** Who gets a copy of each answer and may answer by mail. */
const Copies = Schema.Array(Email).check(
  Schema.isMaxLength(maxCopies),
  Schema.makeFilter((copies) => new Set(copies).size === copies.length, expects("unique")),
);

/** Who has named somebody who gets copies: a mail that went to them as well, the customer, or staff. */
export const CopySource = Schema.Literals(["mail", "customer", "staff"]);
export type CopySource = typeof CopySource.Type;

/** Who gets copies, as a ticket keeps it. */
export const CopyRecord = Schema.Struct({ email: Email, source: CopySource });
export type CopyRecord = typeof CopyRecord.Type;

/** A question of a customer. */
export const TicketInput = Schema.Struct({
  ...subject,
  /** The service it is about. */
  serviceId: Schema.NullOr(ServiceId),
  copies: Schema.optionalKey(Copies),
});
export type TicketInput = typeof TicketInput.Type;

/** A question of someone without an account. They are not asked how urgent it is, as staff decide that. */
export const GuestTicketInput = Schema.Struct({
  ...Struct.omit(subject, ["priority"]),
  name: Line,
  email: Email,
  /** The language they read wsctl in. */
  language: Language,
});
export type GuestTicketInput = typeof GuestTicketInput.Type;

/** A number as somebody copies it out of a mail, with small letters too. */
const CopiedNumber = Schema.String.pipe(
  Schema.decodeTo(
    TicketNumber,
    SchemaTransformation.transform<string, string>({
      decode: (text) => String.toUpperCase(String.trim(text)),
      encode: Function.identity,
    }),
  ),
);

/** Asks for the links to tickets that somebody has opened without an account. */
export const GuestLinksInput = Schema.Struct({
  email: Email,
  /** The ticket. Without one it is every one that is not closed. */
  number: Schema.NullOr(CopiedNumber),
});
export type GuestLinksInput = typeof GuestLinksInput.Type;

/** The canned replies that were put into a message, which counts how often each is used. */
const canned = Schema.optionalKey(Schema.Array(CannedReplyId).check(Schema.isMaxLength(20), Schema.isUnique()));

/** Files of canned replies that go along, by the IDs that these have there. */
const cannedFiles = Schema.optionalKey(
  Schema.Array(CannedFileId).check(Schema.isMaxLength(maxAttachments), Schema.isUnique()),
);

/** A note to colleagues, which only staff see. */
const note = Schema.optionalKey(Notes);

/** What staff can say at once of a ticket that they open for somebody. */
const byStaff = {
  cannedFiles,
  assigneeId: Schema.optionalKey(Schema.NullOr(AdminId)),
  tags: Schema.optionalKey(Tags),
  source: Schema.optionalKey(StaffSource),
  /** Only staff see the message, and nobody gets a mail, such as for what was said on the telephone. */
  internal: Schema.optionalKey(Schema.Boolean),
  note,
  canned,
};

/** A question that staff ask a customer, or what they write down for one. */
export const TicketForCustomerInput = Schema.Struct({
  ...TicketInput.fields,
  ...byStaff,
  /** The invoice of the customer that it is about. */
  invoiceId: Schema.optionalKey(Schema.NullOr(InvoiceId)),
  /** The contact who asks for the customer. Without one it is the owner of the account. */
  contactId: Schema.optionalKey(Schema.NullOr(ContactId)),
});
export type TicketForCustomerInput = typeof TicketForCustomerInput.Type;

/** A question that staff ask someone without an account. */
export const TicketForGuestInput = Schema.Struct({
  ...GuestTicketInput.fields,
  priority: Priority,
  copies: Schema.optionalKey(Copies),
  ...byStaff,
});
export type TicketForGuestInput = typeof TicketForGuestInput.Type;

/** Where staff find a new ticket. The key of a guest is not theirs, as whoever has it writes as the guest. */
export const MadeTicket = Schema.Struct({ id: TicketId, number: TicketNumber });
export type MadeTicket = typeof MadeTicket.Type;

/** Where those who have opened a ticket find it. A guest needs its key as well. */
export const OpenedTicket = Schema.Struct({
  ...MadeTicket.fields,
  key: Schema.NullOr(Schema.Redacted(Schema.String)),
});
export type OpenedTicket = typeof OpenedTicket.Type;

export const ReplyInput = Schema.Struct({ message: Body });
export type ReplyInput = typeof ReplyInput.Type;

/** What is filled in for the custom fields of a ticket afterwards. What is left out stays as it is. */
export const TicketFieldsInput = Schema.Struct({ answers: Answers });
export type TicketFieldsInput = typeof TicketFieldsInput.Type;

/**
 * The last thing that had happened to the ticket when someone looked at it. If
 * it is told, and somebody else has done something since, nothing happens but
 * a refusal. What they did themselves since then does not count.
 */
const seen = Schema.optionalKey(Schema.NullOr(ActivityId));

/** What staff write. */
export const StaffReplyInput = Schema.Struct({
  ...ReplyInput.fields,
  seen,
  /** A note that only staff see. */
  internal: Schema.optionalKey(Schema.Boolean),
  /** What becomes of the ticket. Left out, an answer makes it answered and a note changes nothing. */
  status: Schema.optionalKey(TicketStatusId),
  /** Who takes care of the ticket from then on. Left out, whoever answers a ticket gets it if it is nobody's. */
  assigneeId: Schema.optionalKey(Schema.NullOr(AdminId)),
  note,
  canned,
  cannedFiles,
  /** The drafts of whoever writes it that it consists of. Nothing is left in them then, unless they were changed since. */
  takesIn: Schema.optionalKey(DraftSave.fields.takesIn),
});
export type StaffReplyInput = typeof StaffReplyInput.Type;

/** Who else gets the answers in a ticket. It replaces those who got them so far. */
export const CopiesInput = Schema.Struct({ copies: Copies });
export type CopiesInput = typeof CopiesInput.Type;

/** How a ticket is filed. */
export const TicketFiling = Schema.Struct({
  subject: Line,
  /** The service of the customer that it is about. */
  serviceId: Schema.NullOr(ServiceId),
  /** The invoice of the customer that it is about. */
  invoiceId: Schema.NullOr(InvoiceId),
  departmentId: DepartmentId,
  status: TicketStatusId,
  priority: Priority,
  assigneeId: Schema.NullOr(AdminId),
  /** Whether it stands at the top of the list. */
  pinned: Schema.Boolean,
  /** Words by which staff find it again. */
  tags: Tags,
  /** Who may close it, unless it is as the department says. */
  closedBy: Schema.NullOr(Closers),
  copies: Copies,
});
export type TicketFiling = typeof TicketFiling.Type;

/** What staff change of that. What is left out stays as it is. */
export const TicketEdit = TicketFiling.mapFields(Struct.map(Schema.optionalKey));
export type TicketEdit = typeof TicketEdit.Type;

export const TicketEditInput = Schema.Struct({ ...TicketEdit.fields, seen });
export type TicketEditInput = typeof TicketEditInput.Type;

/** The customer to whom a ticket is given, and the contact who asks for them. */
export const TicketOwner = Schema.Struct({ customerId: CustomerId, contactId: Schema.NullOr(ContactId) });
export type TicketOwner = typeof TicketOwner.Type;

/** Who has to do with a ticket. It replaces what was so far. */
export const TicketPeople = Schema.Struct({
  /** Whose ticket it is from now on. Whoever had it has no way into it any more. Left out, it stays theirs. */
  owner: Schema.optionalKey(TicketOwner),
  copies: Copies,
  /** The staff who get a mail about everything that happens to it. */
  watchers: Schema.Array(AdminId).check(Schema.isMaxLength(500), Schema.isUnique()),
  closedBy: TicketFiling.fields.closedBy,
  seen,
});
export type TicketPeople = typeof TicketPeople.Type;

/** Who takes care of a ticket from now on. When it is to be answered stays as it was. */
export const TicketHandover = Schema.Struct({
  ...Struct.pick(TicketFiling.fields, ["assigneeId", "departmentId"]),
  /** What whoever takes it has to know, which only staff see. It may be empty. */
  note: Notes,
  /** Whether whoever hands it over gets a mail about everything that happens to it. */
  watches: Schema.Boolean,
  seen,
});
export type TicketHandover = typeof TicketHandover.Type;

/** As many tickets are on a page of the list. */
const most = Schema.isMaxLength(50);
const some = Schema.Array(TicketId).check(most, Schema.isUnique());

/** Tickets that are about the same. */
export const TicketMerger = Schema.Struct({
  tickets: some.check(Schema.isMinLength(2)),
  /** The one of them that takes in the others. It is the oldest if nothing is said. */
  into: Schema.optionalKey(TicketId),
});
export type TicketMerger = typeof TicketMerger.Type;

/** For how many days a ticket that has become a part of another one can be made one of its own again. */
export const separableFor = 30;

/** A ticket that has become a part of another one. Its number leads there. */
export const FormerTicket = Schema.Struct({
  id: TicketId,
  number: TicketNumber,
  /** Until when it can be made a ticket of its own again, and what it was about, as long as that is possible. */
  separable: Schema.NullOr(Schema.Struct({ subject: Schema.String, until: CalendarDate })),
});
export type FormerTicket = typeof FormerTicket.Type;

export const SomeTickets = Schema.Struct({ tickets: some.check(Schema.isNonEmpty()) });
export type SomeTickets = typeof SomeTickets.Type;

/** Some tickets to delete. */
export const TicketRemoval = Schema.Struct({
  ...SomeTickets.fields,
  /** Whether mail from whoever asked there is ignored from now on, as it was unwanted. */
  block: Schema.Boolean,
});
export type TicketRemoval = typeof TicketRemoval.Type;

/** What is changed in some tickets at once. What is left out stays as it is in each of them. */
export const TicketsEdit = Schema.Struct({
  ...SomeTickets.fields,
  ...Struct.pick(TicketEdit.fields, ["status", "pinned"]),
  /** Words that each of them gets besides its own, as far as there is room. */
  tagged: Schema.optionalKey(Tags),
  /** Words that each of them loses. */
  untagged: Schema.optionalKey(Tags),
});
export type TicketsEdit = typeof TicketsEdit.Type;

/** A ticket as somebody has seen it, by when somebody had written there last. */
export const SeenTicket = Schema.Struct({ id: TicketId, lastReplyAt: Schema.DateTimeUtc });
export type SeenTicket = typeof SeenTicket.Type;

/** The same answer to some tickets. Nobody gets any of them by that. */
export const TicketsAnswer = Schema.Struct({
  /** Where somebody has written since, there is no answer, as it may be wrong by now. */
  tickets: Schema.Array(SeenTicket).check(
    most,
    Schema.isNonEmpty(),
    Schema.makeFilter(
      (tickets) => Array.dedupeWith(tickets, (one, other) => one.id === other.id).length === tickets.length,
      expects("unique"),
    ),
  ),
  /** Everyone gets it in their language, or in that of the operator if it is not written in theirs. */
  message: TranslatedBody,
  /** What becomes of them. */
  status: TicketStatusId,
});
export type TicketsAnswer = typeof TicketsAnswer.Type;

/** Who takes care of some tickets from now on. */
export const TicketsHandover = Schema.Struct({
  ...SomeTickets.fields,
  ...Struct.pick(TicketHandover.fields, ["assigneeId", "departmentId", "note"]),
});
export type TicketsHandover = typeof TicketsHandover.Type;

/** Messages of a ticket that are about something else, and the ticket that they become. */
export const TicketSplit = Schema.Struct({
  replies: Schema.Array(TicketReplyId).check(Schema.isMinLength(1)),
  departmentId: DepartmentId,
  /** Who takes care of the new ticket. */
  assigneeId: Schema.NullOr(AdminId),
  /** The service that it is about. */
  serviceId: Schema.NullOr(ServiceId),
  subject: Line,
  priority: Priority,
  /** Whether a mail with the new number goes to the side that asked. */
  tells: Schema.Boolean,
});
export type TicketSplit = typeof TicketSplit.Type;

/** What of that decides how both tickets stand afterwards. */
export const SplitQuestion = Schema.Struct(Struct.pick(TicketSplit.fields, ["departmentId", "priority", "replies"]));
export type SplitQuestion = typeof SplitQuestion.Type;

const TicketPart = Schema.Struct({
  /** How many messages it has, with the notes. */
  messages: Schema.Int,
  status: TicketStatus,
  /** Until when somebody is to be answered there, if that is said. */
  dueAt: Schema.NullOr(Schema.DateTimeUtc),
});

/** The ticket that some messages are taken from, and the one that they become. */
export const SplitTickets = Schema.Struct({ left: TicketPart, made: TicketPart });
export type SplitTickets = typeof SplitTickets.Type;

/** How good the help was, from very bad to very good. */
export const Rating = Schema.Literals([1, 2, 3, 4, 5]);
export type Rating = typeof Rating.Type;

/** What whoever asked says about the help that they got. What is left out stays as it was said before. */
export const OpinionInput = Schema.Struct({
  /** How good the help of some of those was who have answered. */
  scores: Schema.optionalKey(
    Schema.Array(Schema.Struct({ adminId: AdminId, score: Rating })).check(
      Schema.isMaxLength(100),
      Schema.makeFilter(
        (scores) => Array.dedupeWith(scores, (one, other) => one.adminId === other.adminId).length === scores.length,
        expects("unique"),
      ),
    ),
  ),
  comment: Schema.optionalKey(Notes),
});
export type OpinionInput = typeof OpinionInput.Type;

/** What was said about everybody who has answered, if anything, and about the help as a whole. */
export const OpinionView = Schema.Struct({
  scores: Schema.Array(Schema.Struct({ adminId: AdminId, name: Schema.String, score: Schema.NullOr(Rating) })),
  comment: Schema.String,
});
export type OpinionView = typeof OpinionView.Type;

/** A line in the list of a customer's tickets. */
export const TicketEntry = Schema.Struct({
  id: TicketId,
  number: TicketNumber,
  subject: Schema.String,
  department: TranslatedLine,
  status: TicketStatus,
  priority: Priority,
  lastReplyAt: Schema.DateTimeUtc,
  /** Until when staff are to answer, if somebody waits for that. Whoever asked sees it if the operator lets them. */
  dueAt: Schema.NullOr(Schema.DateTimeUtc),
  /** The name of who takes care of it. */
  assignee: Schema.NullOr(Schema.String),
  /** When it is closed unless somebody writes before. */
  closesAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type TicketEntry = typeof TicketEntry.Type;

/** A line in the list of a customer's own tickets. */
export const OwnTicketEntry = Schema.Struct({
  ...TicketEntry.fields,
  service: Schema.NullOr(ServiceName),
  /** How good the help was, as the customer has said, on average if several people helped. */
  rating: Schema.NullOr(Rating),
});
export type OwnTicketEntry = typeof OwnTicketEntry.Type;

/**
 * What a ticket is to whoever asked: the next word is `yours`, it is with
 * staff as long as the ticket is `open`, and nobody has to say any more once it
 * is `closed`.
 */
export const TicketTurn = Schema.Literals(["yours", "open", "closed"]);
export type TicketTurn = typeof TicketTurn.Type;

/** One that staff have put off is with them. */
const turns: Readonly<Record<TicketMeaning, TicketTurn>> = {
  resting: "yours",
  waiting: "open",
  held: "open",
  done: "closed",
};

/** Whose turn it is, whatever the operator calls the status. */
export const turnOf = ({ meaning }: Pick<TicketStatus, "meaning">): TicketTurn => turns[meaning];

export const meaningsOfTurn = (turn: TicketTurn): ReadonlyArray<TicketMeaning> =>
  Array.filter(TicketMeaning.literals, (meaning) => turns[meaning] === turn);

/** Or every ticket in which somebody still has to say something. */
export const TicketTurns = Schema.Union([TicketTurn, Schema.Literal("pending")]);
export type TicketTurns = typeof TicketTurns.Type;

const ownSearch = {
  /** Words from a subject or from the messages, or a number. */
  search: Schema.optionalKey(OptionalLine),
  department: Schema.optionalKey(DepartmentId),
  /** The service that they are about. */
  service: Schema.optionalKey(ServiceId),
  /** The year in which somebody has written in them last. */
  year: Schema.optionalKey(Year),
};

/** Which of their tickets customers look at. */
export const OwnTicketFilter = Schema.Struct({
  ...ownSearch,
  turn: Schema.optionalKey(TicketTurns),
  ...inParts(TicketId),
});
export type OwnTicketFilter = typeof OwnTicketFilter.Type;

/** What the tickets have in common that are counted. */
export const OwnTicketSearch = Schema.Struct(ownSearch);
export type OwnTicketSearch = typeof OwnTicketSearch.Type;

/** How many tickets of a customer there are, and by what their list can be narrowed down. */
export const OwnTicketSummary = Schema.Struct({
  /** Only those that are looked for are counted. */
  counts: Schema.Struct({ yours: Schema.Int, open: Schema.Int, closed: Schema.Int }),
  /** The departments that have a ticket of the customer. */
  departments: Schema.Array(Schema.Struct({ id: DepartmentId, name: TranslatedLine })),
  /** The services that a ticket is about. */
  services: Schema.Array(ServiceName),
  /** The years in which somebody has written in a ticket last, the latest first. */
  years: Schema.Array(Year),
});
export type OwnTicketSummary = typeof OwnTicketSummary.Type;

export const AttachmentView = Schema.Struct({ id: AttachmentId, name: Schema.String, size: Schema.Int, scan: Scan });

/** A message as the other side sees it. Of staff it tells the name and nothing else. */
export const ReplyView = Schema.Struct({
  id: TicketReplyId,
  author: ReplyAuthor,
  /** Is not known if the account of the author does not exist any more. */
  name: Schema.NullOr(Schema.String),
  message: Schema.String,
  notation: Notation,
  /** What whoever asked says of an answer. */
  isUseful: Schema.NullOr(Schema.Boolean),
  createdAt: Schema.DateTimeUtc,
  /** When staff changed what it says. */
  editedAt: Schema.NullOr(Schema.DateTimeUtc),
  attachments: Schema.Array(AttachmentView),
});
export type ReplyView = typeof ReplyView.Type;

/** Whether messages stand with the latest one first, as an operator can have it. */
export const isLatestFirst = (replies: ReadonlyArray<{ readonly id: string }>): boolean =>
  Option.exists(Option.all([Array.head(replies), Array.last(replies)]), ([first, last]) => first.id > last.id);

/** A custom field of a department for staff, who name it by its ID in rules and plans. */
export const DepartmentField = Schema.Struct({ ...AskedField.fields, id: FieldId });
export type DepartmentField = typeof DepartmentField.Type;

/** The same with what a ticket has of it. Fields that it kept from two departments can have the same key. */
export const TicketField = Schema.Struct({ ...FilledField.fields, id: FieldId });
export type TicketField = typeof TicketField.Type;

/** What a ticket has of custom fields. */
const filled = <Field extends Schema.Top>(field: Field) => ({
  /** Those of its department, as they are asked of whoever reads them. */
  fields: Schema.Array(field),
  /** What was filled in while it was in other departments, which nobody is asked any more. */
  keptFields: Schema.Array(field),
});

/** What became of a ticket. Of what staff do among themselves, whoever asked is not told. */
export const TicketStep = Schema.TaggedUnion({
  Opened: {},
  /** It is in another department now. */
  Moved: { department: TranslatedLine },
  /** Somebody takes care of it now. */
  Assigned: { name: Schema.String },
  /** Other tickets have become a part of it. */
  Merged: { numbers: Schema.Array(Schema.String) },
  /** It and another one, which had become one, are two again. */
  Separated: { number: Schema.String },

  /** Some of its messages are a ticket of their own now. */
  Split: { number: Schema.String },
  Closed: {},
  Reopened: {},
});
export type TicketStep = typeof TicketStep.Type;

/** The same with who did it and when. */
export const TicketMark = Schema.Struct({ by: Doer, step: TicketStep, createdAt: Schema.DateTimeUtc });
export type TicketMark = typeof TicketMark.Type;

/** Who gets a copy of each answer, with the name if it is a contact of the account. */
export const TicketCopy = Schema.Struct({
  email: Email,
  name: Schema.NullOr(Schema.String),
  /** A contact of the account, or else who has named them. */
  source: Schema.Literals(["contact", ...CopySource.literals]),
});
export type TicketCopy = typeof TicketCopy.Type;

/** A ticket with its messages, for whoever opened it. */
export const TicketView = Schema.Struct({
  ...TicketEntry.fields,
  ...filled(FilledField),
  service: Schema.NullOr(ServiceName),
  /** For how many minutes staff should have answered by now. */
  overdue: Schema.NullOr(Schema.Int),
  /** The address of a guest, to which the answers go. */
  guestEmail: Schema.NullOr(Email),
  /** The invoices that it is about: those that the customer says are wrong, and the one that staff have named. */
  invoices: Schema.Array(InvoiceMention),
  /** The numbers of the tickets that have become a part of this one. They lead to it. */
  formerNumbers: Schema.Array(TicketNumber),
  /** Who else gets a copy of each answer and may answer by mail. */
  copies: Schema.Array(TicketCopy),
  replies: Schema.Array(ReplyView),
  /** What became of it, the latest first. */
  marks: Schema.Array(TicketMark),
  /** Whether whoever reads this can close it. */
  isClosable: Schema.Boolean,
  /** Paid work that staff have proposed in it, the oldest first. */
  fees: Schema.Array(FeeEntry),
  /** What they have said about the help that they got, or could say now that it is closed. */
  opinion: Schema.NullOr(OpinionView),
});
export type TicketView = typeof TicketView.Type;

/** Who asks. */
export const Requester = Schema.TaggedUnion({
  Customer: {
    id: CustomerId,
    name: Schema.String,
    email: Email,
    /** The contact who opened the ticket for the customer. */
    contact: Schema.NullOr(Schema.Struct({ id: ContactId, name: Schema.String, email: Email })),
  },
  Guest: { name: Schema.String, email: Email },
});
export type Requester = typeof Requester.Type;

/** Someone who works on tickets. */
export const Colleague = Schema.Struct({ id: AdminId, name: Schema.String });
export type Colleague = typeof Colleague.Type;

/** The same with the departments whose tickets they see. Without any, they see all. */
export const ColleagueView = Schema.Struct({ ...Colleague.fields, departmentIds: Schema.Array(DepartmentId) });
export type ColleagueView = typeof ColleagueView.Type;

/** A line in the list of tickets that staff work on. */
export const StaffTicketEntry = Schema.Struct({
  ...TicketEntry.fields,
  departmentId: DepartmentId,
  requester: Requester,
  /** The language to answer in. */
  language: Language,
  assignee: Schema.NullOr(Colleague),
  pinned: Schema.Boolean,
  tags: Schema.Array(Tag),
  /** Whether something was written there since the one who asks has had it open, and it is not done yet. */
  isNew: Schema.Boolean,
  /** Since when somebody waits for staff, as the queue counts it. Nothing while staff wait themselves, or it is done. */
  waitsSince: Schema.NullOr(Schema.DateTimeUtc),
});
export type StaffTicketEntry = typeof StaffTicketEntry.Type;

export const StaffReplyView = Schema.Struct({
  ...ReplyView.fields,
  internal: Schema.Boolean,
  /** It came by mail from someone who has no part in the ticket, and only staff see it until they let it in. */
  held: Schema.Boolean,
  /** The address of its sender, if they are not the one who asked. */
  sender: Schema.NullOr(Email),
  /** The whole mail, if it came as one. */
  mail: Schema.NullOr(IncomingMailId),
});
export type StaffReplyView = typeof StaffReplyView.Type;

/** Something that happened to a ticket. */
export const TicketEvent = Schema.Struct({
  id: ActivityId,
  actor: ActorKind,
  /** The administrator, the customer or the contact who acted. */
  name: Schema.NullOr(Schema.String),
  /** Whether it was whoever looks. */
  isOwn: Schema.Boolean,
  activity: Activity,
  createdAt: Schema.DateTimeUtc,
});
export type TicketEvent = typeof TicketEvent.Type;

/** How many of the last events a ticket is shown with. */
export const mostEvents = 50;

export const StaffFieldsInput = Schema.Struct({ ...TicketFieldsInput.fields, seen });
export type StaffFieldsInput = typeof StaffFieldsInput.Type;

export const StaffTicketView = Schema.Struct({
  ...Struct.omit(StaffTicketEntry.fields, ["isNew", "waitsSince"]),
  ...filled(TicketField),
  /** How it came. */
  source: TicketSource,
  departmentId: DepartmentId,
  copies: Schema.Array(Email),
  closedBy: Schema.NullOr(Closers),
  createdAt: Schema.DateTimeUtc,
  /** Since when it is done, if it is. */
  closedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** When whoever asked said how good the help was. */
  ratedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** The day on which it is deleted unless somebody writes before, if the operator does not keep old ones for good. */
  removedOn: Schema.NullOr(CalendarDate),
  /** Who asks for the customer, if they sign in. */
  userId: Schema.NullOr(UserId),
  service: Schema.NullOr(ServiceName),
  /** The invoices that it is about: those that the customer says are wrong, and the one that staff have named. */
  invoices: Schema.Array(InvoiceName),
  /** The one of them that staff have named. */
  invoiceId: Schema.NullOr(InvoiceId),
  /** The tickets that have become a part of it. */
  former: Schema.Array(FormerTicket),

  replies: Schema.Array(StaffReplyView),
  /** Who gets a mail about everything that happens to it. */
  watchers: Schema.Array(Colleague),
  /** What the requester has said about the help that they got. */
  opinion: Schema.NullOr(OpinionView),
  /** Paid work that was proposed to the customer, the oldest first. */
  fees: Schema.Array(FeeEntry),
  /** What happened to it, the latest first. */
  events: Schema.Array(TicketEvent),
  /** What is to happen to it later, or was. */
  plans: Schema.Array(TicketPlanView),
});
export type StaffTicketView = typeof StaffTicketView.Type;

/** What staff have told whoever asked first, if they have answered. */
export const firstAnswer = <A extends Pick<StaffReplyView, "author" | "createdAt" | "internal">>(
  replies: ReadonlyArray<A>,
): Option.Option<A> =>
  Array.head(
    Array.sortWith(
      Array.filter(replies, ({ author, internal }) => author === "staff" && !internal),
      ({ createdAt }) => createdAt,
      DateTime.Order,
    ),
  );

/** From when on a ticket is deleted, as nobody has written in it for so many days. Only those that are closed are. */
export const removalOf = (
  { lastReplyAt, status }: Pick<TicketEntry, "lastReplyAt" | "status">,
  after: number | null,
): DateTime.Utc | null =>
  after === null || status.id !== "closed" ? null : DateTime.addDuration(lastReplyAt, Duration.days(after));

/**
 * By what tickets can stand in order: the last message, or how important they are. Without either, open ones stand as
 * they are to be answered, and all others by the last message.
 */
export const TicketOrder = Schema.Literals(["lastReply", "priority"]);
export type TicketOrder = typeof TicketOrder.Type;

export const TicketFilter = Schema.Struct({
  /** Part of a subject, a name or an address, or a number. */
  search: Schema.optionalKey(OptionalLine),
  /**
   * `pending` stands for every ticket that is not done, `waiting` for those where the next word is with the staff, and
   * `resting` for those where it is with whoever has asked.
   */
  status: Schema.optionalKey(
    orAllBut(Schema.Union([Schema.Literals(["pending", "waiting", "resting"]), TicketStatusId])),
  ),
  departmentId: Schema.optionalKey(orAllBut(DepartmentId)),
  customerId: Schema.optionalKey(CustomerId),
  /** Who takes care of it, or `nobody`. */
  assigneeId: Schema.optionalKey(orAllBut(Schema.Union([Schema.Literal("nobody"), AdminId]))),
  /**
   * A network issue that can be why somebody asked: they did while it lasted, about a service on its server, or without
   * saying about which although they have one there.
   */
  issueId: Schema.optionalKey(NetworkIssueId),
  tag: Schema.optionalKey(orAllBut(Tag)),
  order: Schema.optionalKey(TicketOrder),
  /** What a rule can ask of tickets as well, as JSON. */
  conditions: Schema.optionalKey(Schema.fromJsonString(ListConditions)),
  ...inParts(TicketId),
});
export type TicketFilter = typeof TicketFilter.Type;

/** How many tickets that are not done somebody sees. */
export const TicketCounts = Schema.Struct({
  /** The next word is with the staff. */
  waiting: Schema.Int,
  /** They take care of them. */
  mine: Schema.Int,
  /** Nobody does. */
  unassigned: Schema.Int,
  /** The next word is with whoever has asked. */
  resting: Schema.Int,
  all: Schema.Int,
});
export type TicketCounts = typeof TicketCounts.Type;

/** How many words the list of tickets offers to choose by. */
export const mostTags = 200;

/** A department that someone can write to, with the custom fields that it asks them. */
export const DepartmentChoice = Schema.Struct({
  id: DepartmentId,
  name: TranslatedLine,
  description: TranslatedNotes,
  fields: Schema.Array(AskedField),
  /** Until when the first answer comes to what is asked now, by how urgent it is, if the operator says so. */
  answersBy: Schema.NullOr(
    Schema.Struct({
      high: Schema.NullOr(Schema.DateTimeUtc),
      medium: Schema.NullOr(Schema.DateTimeUtc),
      low: Schema.NullOr(Schema.DateTimeUtc),
    }),
  ),
});

export const DepartmentInput = Schema.Struct({
  name: TranslatedLine,
  /** Mail to this address becomes a ticket, and answers come from it. */
  email: Schema.NullOr(Email),
  /** Mail to these addresses becomes a ticket as well. */
  aliases: Schema.Array(Email).check(Schema.isMaxLength(20), Schema.isUnique()),
  description: TranslatedNotes,
  /** Takes no tickets of guests. */
  customersOnly: Schema.Boolean,
  /** Whether a mail that answers no ticket opens one. Without it, new tickets come from the pages. */
  opensByMail: Schema.Boolean,
  /** Is not offered to anyone, but takes mail. */
  hidden: Schema.Boolean,
  /** Whether whoever opens a ticket gets a mail that says so. */
  confirms: Schema.Boolean,
  closedBy: Closers,
  /** Whether whoever asked is asked for an opinion once their ticket is closed. */
  asksOpinion: Schema.Boolean,
  /** Within which time its tickets are answered. What is left open is as it is for all departments. */
  targets: ReplyTargets,
  /**
   * After how many hours a ticket is closed whose requester does not answer. Without a number, it is as the settings say
   * for all departments.
   */
  closesAfter: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8760 }))),
});
export type DepartmentInput = typeof DepartmentInput.Type;

export const DepartmentView = Schema.Struct({
  ...DepartmentInput.fields,
  id: DepartmentId,
  staff: Schema.Array(Colleague),
  /** Its custom fields, as staff fill them in. */
  fields: Schema.Array(DepartmentField),
});
export type DepartmentView = typeof DepartmentView.Type;

/** How a department did in the last 30 days. */
export const DepartmentFigures = Schema.Struct({
  /** How many tickets were opened. */
  opened: Schema.Int,
  /** How many answers were due, and how many of them came in time. */
  kept: Kept,
  /** After how many minutes the first answer came, on average. */
  firstReply: Schema.NullOr(Schema.Int),
  /** What those who asked gave the staff on average, from 1 to 5. */
  score: Schema.NullOr(Schema.Finite),
});
export type DepartmentFigures = typeof DepartmentFigures.Type;

export const DepartmentDetail = Schema.Struct({ ...DepartmentView.fields, lately: DepartmentFigures });
export type DepartmentDetail = typeof DepartmentDetail.Type;

/** How many tickets of a department are not closed. */
export const DepartmentCount = Schema.Struct({ id: DepartmentId, open: Schema.Int });
export type DepartmentCount = typeof DepartmentCount.Type;

/** An administrator with the departments whose tickets they see. Whoever has none sees all tickets. */
export const DepartmentMember = Schema.Struct({
  id: AdminId,
  name: Schema.String,
  /** Whether they have not joined yet. */
  isInvited: Schema.Boolean,
  departments: Schema.Array(DepartmentId),
  /** How many tickets that are not closed they take care of. */
  open: Schema.Int,
});
export type DepartmentMember = typeof DepartmentMember.Type;

/** The custom fields that one of these departments asks. None are asked before one is chosen. */
export const askedBy = <Field>(
  departments: ReadonlyArray<{ readonly id: DepartmentId; readonly fields: ReadonlyArray<Field> }>,
  id: string | null,
): ReadonlyArray<Field> =>
  Option.match(
    Array.findFirst(departments, (department) => department.id === id),
    { onNone: Array.empty, onSome: ({ fields }) => fields },
  );

/** What becomes of a mail that waits in a ticket. */
export const Admission = Schema.Struct({
  /** Its sender gets copies from now on, and has a part in the ticket. */
  copies: Schema.Boolean,
});
export type Admission = typeof Admission.Type;

/** How each part of a mail can be compared. Nobody writes a whole text of a mail that they do not want. */
export const filterOperators: Readonly<Record<MailFilterField, Array.NonEmptyReadonlyArray<MailFilterOperator>>> = {
  sender: ["is", "domain", "contains", "begins"],
  subject: ["contains", "begins", "is"],
  text: ["contains", "begins"],
};

const isEmail = Schema.is(Email);
const isDomain = Schema.is(Schema.String.check(Schema.isPattern(/^[^\s@.]+(\.[^\s@.]+)+$/)));

interface Compared {
  readonly field: MailFilterField;
  readonly operator: MailFilterOperator;
  readonly value: string;
}

/** Mails that nobody wants: those of an address or of everyone at a domain, and those with some words. */
export const MailFilterInput = Schema.Struct({
  field: MailFilterField,
  /** Only the address of a sender has a `domain`, and a text is never compared as a whole. */
  operator: MailFilterOperator,
  /** Capital and small letters are the same. */
  value: Line,
  /** What comes from the address of a customer or of a contact is let in all the same. */
  sparesCustomers: Schema.Boolean,
}).check(
  fitting<Compared>("operator", "choice", ({ field, operator }) => Array.contains(filterOperators[field], operator)),
  fitting<Compared>(
    "value",
    "email",
    ({ field, operator, value }) => !(field === "sender" && operator === "is") || isEmail(value),
  ),
  fitting<Compared>("value", "host", ({ operator, value }) => operator !== "domain" || isDomain(value)),
);
export type MailFilterInput = typeof MailFilterInput.Type;

/** For how many days it is told what a filter keeps out, or would have kept out. */
export const filteredDays = 30;

export const MailFilterView = Schema.Struct({
  ...MailFilterInput.fields,
  id: MailFilterId,
  /** Who has added it, as long as they are there. */
  admin: Schema.NullOr(Schema.String),
  /** When the latest mail came that it has kept out, as far as the log goes back. */
  latestAt: Schema.NullOr(Schema.DateTimeUtc),
  /** How many it has kept out in the last 30 days. */
  kept: Schema.Int,
});
export type MailFilterView = typeof MailFilterView.Type;

/** A mail that a filter has kept out. */
export const FilteredMail = Schema.Struct({
  id: IncomingMailId,
  subject: Schema.String,
  sender: Schema.NullOr(Email),
  /** The first account in which the address of the sender stands. */
  customer: Schema.NullOr(CustomerName),
  /** The address or the words for which it was kept out. */
  filter: Schema.String,
  createdAt: Schema.DateTimeUtc,
});
export type FilteredMail = typeof FilteredMail.Type;

/** What a filter would have kept out in the last 30 days, had it been there. */
export const FilterMatches = Schema.Struct({
  count: Schema.Int,
  /** Mails of one sender with the same subject are one, and only those are named of which there were most. */
  mails: Schema.Array(Schema.Struct({ subject: Schema.String, sender: Email, count: Schema.Int })),
});
export type FilterMatches = typeof FilterMatches.Type;

/** An answer that staff can insert, in the language of whoever asks. */
export const CannedReplyInput = Schema.Struct({
  /** Those of one category stand together. There are as many as there are words for them. */
  category: OptionalLine,
  name: Line,
  message: TranslatedBody,
});
export type CannedReplyInput = typeof CannedReplyInput.Type;

/** A file that goes along with every answer into which a canned reply is put. */
export const CannedFile = Schema.Struct({ id: CannedFileId, name: Schema.String, size: Schema.Int });
export type CannedFile = typeof CannedFile.Type;

/** A canned reply as it is from now on. Files that are to go along besides come with it. */
export const CannedReplyEdit = Schema.Struct({
  ...CannedReplyInput.fields,
  /** Those of its files that stay. */
  files: Schema.Array(CannedFileId).check(Schema.isMaxLength(maxAttachments)),
});
export type CannedReplyEdit = typeof CannedReplyEdit.Type;

/** Over how many days the uses of a canned reply are counted. */
export const usesDays = 30;

export const CannedReplyView = Schema.Struct({
  ...CannedReplyInput.fields,
  id: CannedReplyId,
  files: Schema.Array(CannedFile),
  /** In how many messages of the last 30 days it was put. */
  uses: Schema.Int,
  /** In how many of them its text was changed before they were sent. */
  rewrites: Schema.Int,
  /** When it was changed last, and the name of who did. Nothing for one that is older than that is written down. */
  changed: Schema.NullOr(Schema.Struct({ at: Schema.DateTimeUtc, by: Schema.NullOr(Schema.String) })),
});
export type CannedReplyView = typeof CannedReplyView.Type;

/** What somebody looks for among the texts that can go into an answer. */
export const ReadyFilter = Schema.Struct({
  /** Words from a name, a category or the text. Without any, it is all canned replies and the articles that are read most. */
  search: Schema.optionalKey(OptionalLine.check(Schema.isMaxLength(100))),
});
export type ReadyFilter = typeof ReadyFilter.Type;

/** A ticket that staff are about to open for a customer, or for somebody without an account, as far as they have said. */
export const TicketToBe = Schema.Struct({
  departmentId: Schema.optionalKey(DepartmentId),
  customerId: Schema.optionalKey(CustomerId),
  /** The contact who asks for the customer. Without one it is the owner of the account. */
  contactId: Schema.optionalKey(ContactId),
  /** The service of the customer that it is about. */
  serviceId: Schema.optionalKey(ServiceId),
  /** The invoice of the customer that it is about. */
  invoiceId: Schema.optionalKey(InvoiceId),
  /** What somebody without an account is called, and the language in which they read wsctl. */
  name: Schema.optionalKey(OptionalLine),
  language: Schema.optionalKey(Language),
});
export type TicketToBe = typeof TicketToBe.Type;

export const ReadyFilterFor = Schema.Struct({ ...ReadyFilter.fields, ...TicketToBe.fields });
export type ReadyFilterFor = typeof ReadyFilterFor.Type;

/** What can go into an answer in a ticket, in the language of whoever asked. */
export const ReadyTexts = Schema.Struct({
  replies: Schema.Array(
    Schema.Struct({
      ...Struct.pick(CannedReplyInput.fields, ["category", "name"]),
      id: CannedReplyId,
      language: Language,
      /**
       * Its text, with what the placeholders stand for in this ticket. Together the parts are what to send once nothing in
       * them is a gap any more: an answer with a placeholder for which there is nothing is refused.
       */
      parts: Schema.Array(FilledPart),
      /** What goes along with it. An answer names them in `cannedFiles`. */
      files: Schema.Array(CannedFile),
    }),
  ),
  /** Articles of the help that whoever asked can open. */
  articles: Schema.Array(
    Schema.Struct({
      id: ArticleId,
      title: FoundText,
      /** The outermost of the sections that it is in. */
      category: FoundText,
      /** How it begins, without marks. */
      beginning: Schema.String,
      /** The link to it, as it goes into the answer. */
      link: Schema.String,
    }),
  ),
});
export type ReadyTexts = typeof ReadyTexts.Type;

/** A custom field whose value a placeholder puts into what staff write, such as `{{fields.server_name}}`. */
export const FieldPlaceholder = Schema.Struct({ key: FieldKey, name: TranslatedLine });
export type FieldPlaceholder = typeof FieldPlaceholder.Type;
