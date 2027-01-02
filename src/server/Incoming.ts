/** The log of the mails that came in, and what keeps those out that nobody wants. */
import { and, eq, getTableColumns, gt, inArray, isNotNull, lt, max, sql } from "drizzle-orm";
import {
  Array,
  DateTime,
  Duration,
  Effect,
  HashMap,
  Option,
  Order,
  pipe,
  Record,
  Stream,
  String,
  Struct,
} from "effect";

import {
  type DepartmentId,
  IncomingMailId,
  type MailAccountId,
  type MailFilterId,
  type MailId,
  type TicketId,
  type TicketReplyId,
} from "#domain/Ids";
import type { Findings, IncomingEntry, Stranger } from "#domain/Incoming";
import type { TimelineFilter } from "#domain/Logs";
import type { LogFilter, RecordId } from "#domain/Matter";
import { type InParts, oneMore, pageOf } from "#domain/Page";
import {
  filteredDays,
  type FilteredMail,
  type FilterMatches,
  type MailFilterInput,
  type MailFilterView,
} from "#domain/Support";
import type { Email } from "#domain/Text";
import { normalized } from "#domain/Unicode";
import type { IgnoredMail, MailFilterField, MailFilterOperator, MailOutcome, RefusedMail } from "#domain/Vocabulary";

import { actingAdmin } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, searchable, since } from "./database/Search.ts";
import { inLog } from "./Logs.ts";
import { Occasion } from "./Occasion.ts";
import { asked, audit, first, known, Office } from "./Operation.ts";
import { ofName } from "./Reference.ts";
import * as Sight from "./Sight.ts";

const { incomingMails, mailFilters, tickets } = tables;

/** What a mail says of itself, for the log. */
export interface Arrival {
  readonly sender: Email | null;
  readonly senderName: string;
  readonly recipient: Email | null;
  /** The department that it was written to, if it was one. */
  readonly departmentId: DepartmentId | null;
  readonly subject: string;
  readonly message: string;
  /** What the mail server of the operator has found out about the sender, if it notes anything. */
  readonly findings: Findings | null;
  /** The mail of wsctl that it answers, if it answers one. */
  readonly answers: MailId | null;
  /** The names of the files that came with it and were not kept. */
  readonly leftOut: ReadonlyArray<string>;
}

/** A filter, by what it looks for. */
export type Meant = Pick<typeof mailFilters.$inferSelect, "id" | "value">;

/** What became of it. */
export type Verdict =
  | {
      readonly outcome: "answered" | "held" | "opened";
      readonly ticketId: TicketId;
      readonly replyId: TicketReplyId;
    }
  | {
      readonly outcome: "ignored";
      readonly reason: IgnoredMail;
      /** The filter that kept it out, if one did. */
      readonly filter: Meant | null;
    }
  | { readonly outcome: "refused"; readonly reason: RefusedMail; readonly ticketId: TicketId | null };

/** Enters a mail in the log, with the mailbox that it was read from, if no program has brought it. Answers the ID of the entry. */
export const record = Effect.fn("Incoming.record")(function* (
  arrival: Arrival,
  verdict: Verdict,
  accountId: MailAccountId | null,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const filter = verdict.outcome === "ignored" ? verdict.filter : null;
  const { id } = yield* known(
    first(
      writer
        .insert(incomingMails)
        .values({
          ...arrival,
          ...verdict,
          filter: filter?.value ?? null,
          filterId: filter?.id ?? null,
          accountId,
          createdAt: now,
          occasion: yield* Occasion,
        })
        .returning({ id: incomingMails.id }),
    ),
  );
  return id;
});

/** How many mails of one sender are read, and in which time. Nobody writes more, but a program that answers itself does. */
const most = 10;
const within = Duration.minutes(15);

/** Whether someone has sent so much that no more of it is read for now. */
export const sendsMany = Effect.fnUntraced(function* (sender: Email) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const recent = yield* read.$count(
    incomingMails,
    and(
      eq(incomingMails.sender, sender),
      inArray(incomingMails.outcome, ["opened", "answered", "held"]),
      gt(incomingMails.createdAt, DateTime.subtractDuration(now, within)),
    ),
  );
  return recent >= most;
});

/** How many mails of a sender were refused within a day. */
export const refusedToday = Effect.fnUntraced(function* (sender: Email) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  return yield* read.$count(
    incomingMails,
    and(
      eq(incomingMails.sender, sender),
      eq(incomingMails.outcome, "refused"),
      gt(incomingMails.createdAt, DateTime.subtractDuration(now, Duration.days(1))),
    ),
  );
});

/** The form in which words are compared. */
const plain = (text: string): string => pipe(text, normalized("NFKC"), String.toLowerCase);

type Examined = Pick<Arrival, "message" | "subject"> & { readonly sender: Email };

const partOf: Readonly<Record<MailFilterField, (mail: Examined) => string>> = {
  sender: Struct.get("sender"),
  subject: Struct.get("subject"),
  text: Struct.get("message"),
};
const compare: Readonly<Record<MailFilterOperator, (part: string, value: string) => boolean>> = {
  is: (part, value) => part === value,
  domain: (part, value) => String.endsWith(`@${value}`)(part),
  contains: (part, value) => String.includes(value)(part),
  begins: (part, value) => String.startsWith(value)(part),
};

/** Whether a filter does not want a mail, whoever has sent it. */
const isMeant = ({ field, operator, value }: Pick<MailFilterInput, "field" | "operator" | "value">) => {
  const wanted = plain(value);
  return (mail: Examined) => compare[operator](plain(partOf[field](mail)), wanted);
};

/** The first filter that does not want a mail. Some let in what comes from a customer or a contact. */
export const filterFor = Effect.fnUntraced(function* (mail: Examined, isFromCustomer: boolean) {
  const { read } = yield* Database;
  const found = yield* read.query.mailFilters.findMany({ orderBy: { id: "asc" } });
  return Array.findFirst(found, (filter) => !(filter.sparesCustomers && isFromCustomer) && isMeant(filter)(mail));
});

const entry = {
  id: true,
  sender: true,
  senderName: true,
  recipient: true,
  subject: true,
  outcome: true,
  reason: true,
  createdAt: true,
} as const;
const ofTicket = { ticket: { columns: { id: true, number: true }, with: { customer: ofName } } } as const;

type Found = Omit<IncomingEntry, "customer" | "ticket"> & {
  readonly ticket: (NonNullable<IncomingEntry["ticket"]> & Pick<IncomingEntry, "customer">) | null;
};

const entryOf = <Mail extends Found>({ ticket, ...mail }: Mail) => ({
  ...mail,
  customer: ticket?.customer ?? null,
  ticket: ticket === null ? null : Struct.pick(ticket, ["id", "number"]),
});

/** What became of the mails that nobody gets to read. */
export const unread = ["ignored", "refused"] as const satisfies ReadonlyArray<MailOutcome>;

/** The mails that came in, the latest first. */
export const list = Effect.fn("Incoming.list")(function* (
  filter: LogFilter & Pick<TimelineFilter, "before" | "limit" | "mailAccountId" | "only">,
) {
  const { read } = yield* Database;
  const { before, mailAccountId, only } = filter;
  const isAsked = yield* inLog(filter);
  const isTheirs = yield* Sight.ofArrivals;
  const found = yield* read.query.incomingMails.findMany({
    where: {
      id: since(IncomingMailId, before),
      accountId: given(mailAccountId),
      outcome: given(only === undefined ? undefined : { in: [...unread] }),
      RAW: (kept) =>
        given(
          and(
            isTheirs(kept),
            isAsked(
              {
                createdAt: kept.createdAt,
                occasion: kept.occasion,
                names: sql`jsonb_build_array(${kept.ticketId})`,
                customerId: sql`(select ${tickets.customerId} from ${tickets} where ${tickets.id} = ${kept.ticketId})`,
              },
              searchable.incoming(kept),
            ),
          ),
        ),
    },
    columns: entry,
    with: ofTicket,
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  return pageOf(Array.map(found, entryOf), filter);
});

/** The accounts in which an address stands: that of the account, of its owner or of a contact. */
const accountsOf = Effect.fnUntraced(function* (email: Email) {
  const { read } = yield* Database;
  return yield* read.query.customers.findMany({
    ...ofName,
    where: { status: { ne: "closed" }, OR: [{ email }, { owner: { email } }, { contacts: { email } }] },
    orderBy: { id: "asc" },
    limit: 5,
  });
});

/** One of them with its whole text. */
export const view = Effect.fn("Incoming.view")(function* (id: RecordId) {
  const { read } = yield* Database;
  const isTheirs = yield* Sight.ofArrivals;
  const maySee = yield* Sight.ofMails;
  const { answers, occasion, ...found } = yield* asked(
    read.query.incomingMails.findFirst({
      where: { id: IncomingMailId.make(id), RAW: (kept) => given(isTheirs(kept)) },
      columns: { ...entry, answers: true, findings: true, message: true, filter: true, leftOut: true, occasion: true },
      with: ofTicket,
    }),
  );
  const answered =
    answers === null
      ? undefined
      : yield* read.query.emailLogs.findFirst({
          columns: { id: true, subject: true },
          where: { mailId: answers, RAW: (kept) => given(maySee(kept)) },
          orderBy: { id: "asc" },
        });
  const isUnread = Array.contains<MailOutcome>(unread, found.outcome);
  return {
    occasion,
    entry: {
      ...entryOf(found),
      answers: answered ?? null,
      accounts: isUnread && found.sender !== null ? yield* accountsOf(found.sender) : [],
    },
  };
});

/** Whose mails wait in a ticket, and what is known of them. */
export const strangers = Effect.fn("Incoming.strangers")(function* (ticketId: TicketId) {
  const { read } = yield* Database;
  const isTheirs = yield* Sight.ofArrivals;
  const waiting = yield* read.query.incomingMails.findMany({
    where: { ticketId, outcome: "held", RAW: (kept) => given(isTheirs(kept)) },
    columns: { id: true, replyId: true, sender: true, findings: true },
    orderBy: { id: "asc" },
  });
  return yield* Effect.forEach(
    Array.flatMap(waiting, ({ replyId, sender, ...mail }) =>
      replyId === null || sender === null ? [] : [{ ...mail, replyId, sender }],
    ),
    Effect.fnUntraced(function* ({ id, sender, ...mail }) {
      return {
        ...mail,
        id,
        sender,
        earlier: yield* read.$count(
          incomingMails,
          and(eq(incomingMails.sender, sender), lt(incomingMails.id, id), isTheirs(incomingMails)),
        ),
        accounts: yield* accountsOf(sender),
      } satisfies Stranger;
    }),
  );
});

/** A mail that nobody got to read, as it is taken up. Nobody else does so meanwhile. */
export const takeUp = Effect.fn("Incoming.takeUp")(function* (id: IncomingMailId) {
  const writer = yield* Writer;
  const isTheirs = yield* Sight.ofArrivals;
  return yield* asked(
    first(
      writer
        .select(Struct.pick(getTableColumns(incomingMails), ["message", "sender", "senderName", "subject"]))
        .from(incomingMails)
        .where(and(eq(incomingMails.id, id), inArray(incomingMails.outcome, [...unread]), isTheirs(incomingMails)))
        .for("update"),
    ),
  );
});

/** Says of such a mail that it has become a ticket after all. */
export const opened = Effect.fn("Incoming.opened")(function* (
  id: IncomingMailId,
  place: { readonly ticketId: TicketId; readonly replyId: TicketReplyId },
) {
  const writer = yield* Writer;
  yield* writer
    .update(incomingMails)
    .set({ ...place, outcome: "opened", reason: null, filter: null, filterId: null })
    .where(eq(incomingMails.id, id));
});

/** Since when it is told what filters keep out. */
const sinceThen = Effect.map(Office, ({ now }) => DateTime.subtract(now, { days: filteredDays }));

/** The filters, each with who has added it and what it has kept out. */
export const filters = Effect.gen(function* () {
  const { read } = yield* Database;
  const isTheirs = yield* Sight.ofArrivals;
  const from = yield* sinceThen;
  const { createdAt, filterId } = incomingMails;
  const kept = yield* read
    .select({
      filterId,
      latestAt: max(createdAt),
      count: sql`count(*) filter (where ${gt(createdAt, from)})`.mapWith(Number),
    })
    .from(incomingMails)
    .where(and(isNotNull(filterId), isTheirs(incomingMails)))
    .groupBy(filterId);
  const found = yield* read.query.mailFilters.findMany({
    columns: { adminId: false },
    with: { admin: { columns: { name: true } } },
    orderBy: { field: "asc", operator: "asc", value: "asc", id: "asc" },
  });
  return Array.map(found, ({ admin, ...filter }): MailFilterView => {
    const own = Array.findFirst(kept, (one) => one.filterId === filter.id);
    return {
      ...filter,
      admin: admin?.name ?? null,
      latestAt: Option.getOrNull(Option.flatMapNullishOr(own, Struct.get("latestAt"))),
      kept: Option.match(own, { onNone: () => 0, onSome: Struct.get("count") }),
    };
  });
}).pipe(Effect.withSpan("Incoming.filters"));

/** The accounts in which some addresses stand, by the address: that of the account, of its owner or of a contact. */
const accountsAmong = Effect.fnUntraced(function* (addresses: ReadonlyArray<Email>) {
  const { read } = yield* Database;
  const email = { in: Array.dedupe(addresses) };
  const mailed = { columns: { email: true } } as const;
  const found = yield* read.query.customers.findMany({
    columns: { ...ofName.columns, email: true },
    where: {
      status: { ne: "closed" },
      OR: [{ email }, { owner: { email } }, { contacts: { OR: [{ email }, { user: { email } }] } }],
    },
    with: { owner: mailed, contacts: { ...mailed, with: { user: mailed } } },
    orderBy: { id: "desc" },
  });
  // Of several accounts, that counts which has been there the longest.
  return HashMap.fromIterable(
    Array.flatMap(found, ({ contacts, email: own, owner, ...customer }) =>
      Array.map(
        [own, owner?.email, ...Array.flatMap(contacts, (contact) => [contact.email, contact.user?.email])],
        (address) => [address ?? null, customer] as const,
      ),
    ),
  );
});

/** The mails that filters have kept out, the latest first. */
export const filtered = Effect.fn("Incoming.filtered")(function* ({ before, limit }: InParts<IncomingMailId> = {}) {
  const { read } = yield* Database;
  const isTheirs = yield* Sight.ofArrivals;
  const page = pageOf(
    yield* read.query.incomingMails.findMany({
      columns: { id: true, subject: true, sender: true, filter: true, createdAt: true },
      where: { id: after(before), reason: "filtered", RAW: (kept) => given(isTheirs(kept)) },
      orderBy: { id: "desc" },
      limit: oneMore({ limit }),
    }),
    { limit },
  );
  const accounts = yield* accountsAmong(Array.flatMap(page.entries, ({ sender }) => (sender === null ? [] : [sender])));
  return {
    ...page,
    entries: Array.map(page.entries, ({ filter, sender, ...mail }): FilteredMail => ({
      ...mail,
      sender,
      filter: filter ?? "",
      customer: Option.getOrNull(HashMap.get(accounts, sender)),
    })),
  };
});

/** So many mails are read at a time. */
const several = 500;
/** So many different ones are named. */
const named = 5;

/** What a filter would have kept out lately, by the same rule by which it keeps mails out. */
export const matchesOf = Effect.fn("Incoming.matchesOf")(function* ({ sparesCustomers, ...filter }: MailFilterInput) {
  const { read } = yield* Database;
  const isTheirs = yield* Sight.ofArrivals;
  const from = yield* sinceThen;
  const isKept = isMeant(filter);
  const pages = Stream.paginate(undefined, (last: IncomingMailId | undefined) =>
    Effect.map(
      read.query.incomingMails.findMany({
        columns: { id: true, subject: true, sender: true },
        // The text is long, and only a filter for words in it looks at it.
        extras: { text: ({ message }) => (filter.field === "text" ? sql<string>`${message}` : sql<string>`''`) },
        where: {
          ...(last === undefined ? {} : { id: { gt: last } }),
          createdAt: { gt: from },
          sender: { isNotNull: true },
          RAW: (kept) => given(isTheirs(kept)),
        },
        orderBy: { id: "asc" },
        limit: several,
      }),
      (found) => [
        Array.flatMap(found, ({ sender, subject, text }) =>
          sender !== null && isKept({ message: text, sender, subject }) ? [{ sender, subject }] : [],
        ),
        found.length < several ? Option.none() : Option.map(Array.last(found), Struct.get("id")),
      ],
    ),
  );
  const meant = yield* Stream.runCollect(pages);
  const accounts = sparesCustomers ? yield* accountsAmong(Array.map(meant, Struct.get("sender"))) : HashMap.empty();
  const kept = Array.filter(meant, ({ sender }) => !HashMap.has(accounts, sender));
  const alike = pipe(
    Array.groupBy(kept, ({ sender, subject }) => `${sender} ${subject}`),
    Record.values,
    Array.map((mails) => ({ ...mails[0], count: mails.length })),
    Array.sortBy(Order.mapInput(Order.flip(Order.Number), (mail: { readonly count: number }) => mail.count)),
  );
  return { count: kept.length, mails: Array.take(alike, named) } satisfies FilterMatches;
});

/** Keeps such mails out from now on. */
export const addFilter = Effect.fn("Incoming.addFilter")(function* (filter: MailFilterInput) {
  const writer = yield* Writer;
  const value = filter.field === "sender" ? String.toLowerCase(filter.value) : filter.value;
  const { id } = yield* known(
    first(
      writer
        .insert(mailFilters)
        .values({ ...filter, value, adminId: yield* actingAdmin })
        .returning({ id: mailFilters.id }),
    ),
  );
  yield* audit({ _tag: "RecordSaved", record: "mailFilter", name: value });
  return id;
});

/** Ignores mail from an address from now on, unless that is so already. */
export const block = Effect.fn("Incoming.block")(function* (sender: Email) {
  const writer = yield* Writer;
  const added = yield* writer
    .insert(mailFilters)
    .values({
      field: "sender",
      operator: "is",
      value: String.toLowerCase(sender),
      sparesCustomers: false,
      adminId: yield* actingAdmin,
    })
    .onConflictDoNothing()
    .returning({ id: mailFilters.id });
  if (Array.isReadonlyArrayNonEmpty(added)) yield* audit({ _tag: "RecordSaved", record: "mailFilter", name: sender });
});

export const removeFilter = Effect.fn("Incoming.removeFilter")(function* (id: MailFilterId) {
  const writer = yield* Writer;
  const { value } = yield* asked(
    first(writer.delete(mailFilters).where(eq(mailFilters.id, id)).returning({ value: mailFilters.value })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "mailFilter", name: value });
});
