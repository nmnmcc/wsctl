/**
 * What waits for the staff, of every kind, in one list: tickets, orders,
 * services to set up, invoices that are late, and whatever else somebody has
 * to look at. What waits is read from the records themselves, so nothing has
 * to be put into the list or taken from it.
 */
import { and, eq, inArray, isNotNull, isNull, lt, not, or, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { Array, DateTime, Effect, HashMap, Option, Predicate, Schema, Stream, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { addDays, CalendarDate } from "#domain/CalendarDate";
import { reach } from "#domain/DueBy";
import { NotFound } from "#domain/Errors";
import { type AdminId, TicketId, TodoId } from "#domain/Ids";
import { Matter, RecordId, Related } from "#domain/Matter";
import { oneMore } from "#domain/Page";
import { grants } from "#domain/Permission";
import { Hit } from "#domain/Search";
import { mostAtOnce } from "#domain/Several";
import { Colleague } from "#domain/Support";
import { QueueKind, type QueueLook } from "#domain/Vocabulary";
import {
  type Assigning,
  Due,
  needsOfWaiting,
  type Planning,
  QueueCounts,
  type QueueCountsFilter,
  type QueueEntry,
  type QueueFilter,
  QueueOrder,
  type QueueInFile,
  type QueueSelection,
  Waiting,
} from "#domain/Workbench";

import * as Ahead from "./Ahead.ts";
import * as Colleagues from "./Colleagues.ts";
import * as Currencies from "./Currencies.ts";
import { Database, Writer } from "./database/Database.ts";
import { holderOf } from "./database/Holders.ts";
import { narrowed } from "./database/Narrowed.ts";
import { ordered } from "./database/Ordered.ts";
import * as tables from "./database/schema/index.ts";
import { folded, matching, searchable } from "./database/Search.ts";
import * as DataRequests from "./DataRequests.ts";
import { inEuros } from "./Debits.ts";
import * as Described from "./Described.ts";
import { isMissed } from "./Failures.ts";
import * as Filing from "./Filing.ts";
import * as Givings from "./Givings.ts";
import * as InvoiceList from "./InvoiceList.ts";
import { asked, audit, audited, Office, officeWording, operation } from "./Operation.ts";
import * as Orders from "./Orders.ts";
import { isToCheck } from "./OrderStates.ts";
import * as ReplyTimes from "./ReplyTimes.ts";
import * as Search from "./Search.ts";
import * as Several from "./Several.ts";
import { self } from "./Staff.ts";
import * as Support from "./Support.ts";
import * as TaxReturns from "./TaxReturns.ts";
import * as Todos from "./Todos.ts";
import type { Wording } from "./Wording.ts";

const {
  admins,
  assignments,
  cancelRequests,
  currencies,
  customers,
  dataRequests,
  debitFiles,
  debits,
  disputes,
  domainFindings,
  domains,
  failures,
  invoices,
  orders,
  payoutRequests,
  products,
  quoteMessages,
  quotes,
  services,
  taxReturns,
  tickets,
  ticketStatuses,
  todos,
  transactions,
} = tables;

const nothing = sql`null`;

/** Where one kind of what waits is, and what the list says of it. */
interface Source {
  readonly id: SQLWrapper;
  /** The tables that it is read from. */
  readonly from: SQL;
  /** Which of their rows wait. */
  readonly where: SQL | undefined;
  /** What it is about. */
  readonly about: SQL;
  readonly customerId: SQLWrapper;
  /** What it is found by, besides by its customer. */
  readonly text: SQL;
  readonly since: SQLWrapper;
  /** Who looks after it, where that is not among the assignments. */
  readonly assigneeId?: SQLWrapper;
  /** The day until which it has to be done, or the moment, unless staff want to have it done on another day. */
  readonly day?: SQLWrapper;
  readonly at?: SQLWrapper;
  /** What is owed, in the currency of the operator. */
  readonly worth?: SQL;
  /** What has to be known of it besides, as names and values. */
  readonly said?: SQL;
}

const related = (kind: Related["_tag"], id: SQLWrapper) => sql`jsonb_build_object('_tag', ${kind}::text, 'id', ${id})`;

const owed = sql`(${invoices.payable} - ${invoices.paid} - ${invoices.credit})`;

/** The currency of the customer whose it is, as an amount names it. */
const currencyOfCustomer = sql`(select jsonb_build_object('code', ${currencies.code}, 'decimals', ${currencies.decimals})
  from ${currencies} where ${currencies.code} = ${customers.currency})`;

/** Which tickets and to-dos someone sees. Whoever may see the other kinds sees all of them. */
interface Sight {
  readonly ticket: SQL | undefined;
  readonly todo: SQL | undefined;
  /** What of a to-do they have to do, if that is not all of it. */
  readonly step: SQL;
}

/** The moment at which a day is over, where the operator is. */
const endIn = (zone: DateTime.TimeZone) => (day: SQLWrapper) =>
  sql`((${day} + 1)::timestamp at time zone ${DateTime.zoneToString(zone)})`;

/** Where each kind of what waits is. */
const sources = Effect.fnUntraced(function* (seen: Sight) {
  const { currency: euro } = inEuros(Amount.zero);
  const { settings, today } = yield* Office;
  const filings = yield* TaxReturns.waiting;
  const endOf = endIn(settings.timeZone);
  return {
    Ticket: {
      id: tickets.id,
      from: sql`${tickets} join ${ticketStatuses} on ${ticketStatuses.id} = ${tickets.status}`,
      where: and(eq(ticketStatuses.meaning, "waiting"), seen.ticket),
      about: related("Ticket", tickets.id),
      customerId: tickets.customerId,
      text: searchable.ticket(tickets),
      since: settings.keepPlaceInQueue ? tickets.queuedAt : tickets.lastReplyAt,
      at: ReplyTimes.dueOf(tickets),
      assigneeId: tickets.assigneeId,
    },
    Order: {
      id: orders.id,
      from: sql`${orders} left join ${invoices} on ${invoices.id} = ${orders.invoiceId}`,
      where: isToCheck,
      about: related("Order", orders.id),
      customerId: orders.customerId,
      text: searchable.order(orders),
      since: orders.createdAt,
      // One that is paid has nobody to wait for.
      day: sql`case when ${invoices.status} = 'unpaid' then ${invoices.dueOn} end`,
      said: sql`'invoice', case when ${invoices.id} is not null then jsonb_build_object(
        'id', ${invoices.id}, 'number', ${invoices.number}, 'status', ${invoices.status},
        'dueOn', ${invoices.dueOn}, 'hold', ${invoices.hold} ->> '_tag') end`,
    },
    Service: {
      id: services.id,
      from: sql`${services}
        left join ${orders} on ${orders.id} = ${services.orderId}
        left join ${invoices} on ${invoices.id} = ${orders.invoiceId}
        left join ${products} on ${products.id} = ${services.productId}`,
      where: and(
        eq(services.status, "pending"),
        // Of what waits for a look at its order, or for its payment, nobody has to set anything up, unless the staff
        // were asked to already.
        or(
          isNotNull(services.leftToStaffAt),
          and(
            sql`${orders.status} is distinct from 'pending'`,
            sql`not coalesce(coalesce(${services.setup}, ${products.setup}) = 'payment' and ${invoices.status} <> 'paid', false)`,
          ),
        ),
        // What went wrong is in the list by itself.
        sql`not exists (select from ${failures} where ${failures.names} ? ${services.id}::text)`,
      ),
      about: related("Service", services.id),
      customerId: services.customerId,
      text: searchable.service(services),
      since: sql`coalesce(${services.leftToStaffAt}, ${services.createdAt})`,
    },
    Cancellation: {
      id: cancelRequests.id,
      from: sql`${cancelRequests} join ${services} on ${services.id} = ${cancelRequests.serviceId}`,
      where: eq(cancelRequests.done, false),
      about: related("Service", services.id),
      customerId: services.customerId,
      text: searchable.service(services),
      since: cancelRequests.createdAt,
      day: cancelRequests.endsOn,
      said: sql`'cause', ${cancelRequests.cause}, 'reason', ${cancelRequests.reason}`,
    },
    Invoice: {
      id: invoices.id,
      from: sql`${invoices}`,
      where: and(eq(invoices.status, "unpaid"), lt(invoices.dueOn, today)),
      about: related("Invoice", invoices.id),
      customerId: invoices.customerId,
      text: searchable.invoice(invoices),
      since: invoices.createdAt,
      day: invoices.dueOn,
      said: sql`'owed', jsonb_build_object('amount', ${owed}, 'currency', ${currencyOfCustomer})`,
      worth: sql`(select ${owed} / 10 ^ ${currencies.decimals} / ${currencies.rate}
        from ${currencies} where ${currencies.code} = ${customers.currency})`,
    },
    Domain: {
      id: domainFindings.id,
      from: sql`${domainFindings} join ${domains} on ${domains.id} = ${domainFindings.domainId}`,
      where: isNull(domainFindings.side),
      about: related("Domain", domains.id),
      customerId: domains.customerId,
      text: searchable.domain(domains),
      since: domainFindings.foundAt,
    },
    Dispute: {
      id: disputes.id,
      from: sql`${disputes} join ${transactions} on ${transactions.id} = ${disputes.transactionId}`,
      where: eq(disputes.state, "answer"),
      about: related("Payment", transactions.id),
      customerId: disputes.customerId,
      // Some know it by the payment that it is about.
      text: sql`${searchable.dispute(disputes)} || ' ' || ${searchable.transaction(transactions)}`,
      since: disputes.createdAt,
      at: disputes.dueBy,
      said: sql`'reference', ${disputes.reference}, 'reason', ${disputes.reason}, 'cause', ${disputes.cause}`,
    },
    Payout: {
      id: payoutRequests.id,
      from: sql`${payoutRequests}`,
      where: isNull(payoutRequests.outcome),
      about: related("Customer", payoutRequests.customerId),
      customerId: payoutRequests.customerId,
      text: folded(sql`${payoutRequests.account} ->> 'holder'`),
      since: payoutRequests.createdAt,
      said: sql`'source', ${payoutRequests.source},
        'amount', jsonb_build_object('amount', ${payoutRequests.amount}, 'currency', ${currencyOfCustomer})`,
    },
    DataRequest: {
      id: dataRequests.id,
      // Whether an erasure is on its way is said by the account of its customer.
      from: sql`${dataRequests}`,
      where: DataRequests.isOpen,
      about: related("Customer", dataRequests.customerId),
      customerId: dataRequests.customerId,
      text: folded(dataRequests.words),
      since: dataRequests.createdAt,
      day: dataRequests.dueOn,
      said: sql`'request', ${dataRequests.kind}`,
    },
    Quote: {
      id: quotes.id,
      from: sql`${quotes}`,
      where: isNotNull(quotes.askedAt),
      about: related("Quote", quotes.id),
      customerId: quotes.customerId,
      text: searchable.quote(quotes),
      since: quotes.askedAt,
      said: sql`'wish', (select ${quoteMessages.wish} -> '_tag' from ${quoteMessages}
        where ${quoteMessages.quoteId} = ${quotes.id} order by ${quoteMessages.id} desc limit 1)`,
    },
    DebitFile: {
      id: debitFiles.id,
      from: sql`${debitFiles}`,
      where: isNull(debitFiles.handedInAt),
      about: nothing,
      customerId: nothing,
      text: folded(debitFiles.name),
      since: debitFiles.madeAt,
      day: debitFiles.handInBy,
      said: sql`'name', ${debitFiles.name},
        'count', (select count(*) from ${debits} where ${debits.fileId} = ${debitFiles.id}),
        'total', jsonb_build_object(
          'amount', (select sum(${debits.amount}) from ${debits} where ${debits.fileId} = ${debitFiles.id}),
          'currency', jsonb_build_object('code', ${euro.code}::text, 'decimals', ${euro.decimals}::int)
        )`,
    },
    TaxReturn: {
      id: taxReturns.id,
      from: sql`${taxReturns} join unnest(
        ${sql.param(Array.map(filings, ({ id }) => id))}::uuid[],
        ${sql.param(Array.map(filings, ({ span }) => span.from))}::date[],
        ${sql.param(Array.map(filings, ({ span }) => span.until))}::date[],
        ${sql.param(Array.map(filings, ({ dueOn }) => dueOn))}::date[]
      ) as filings (id, begins_on, ends_on, due_on) on filings.id = ${taxReturns.id}`,
      where: undefined,
      about: nothing,
      customerId: nothing,
      text: folded(taxReturns.name),
      since: endOf(sql`filings.ends_on`),
      day: sql`filings.due_on`,
      said: sql`'name', ${taxReturns.name},
        'span', jsonb_build_object('from', filings.begins_on, 'until', filings.ends_on)`,
    },
    Permission: {
      id: admins.id,
      from: sql`${admins}`,
      where: isNotNull(admins.request),
      about: nothing,
      customerId: nothing,
      text: folded(admins.name),
      since: sql`(${admins.request} ->> 'askedAt')::timestamptz`,
      said: sql`'asker', jsonb_build_object('id', ${admins.id}, 'name', ${admins.name}),
        'needs', ${admins.request} -> 'needs'`,
    },
    Todo: {
      id: todos.id,
      from: sql`${todos}`,
      where: and(isNull(todos.doneAt), seen.todo),
      about: sql`${todos.about}`,
      customerId: holderOf(sql`(${todos.about} ->> 'id')::uuid`),
      text: searchable.todo(todos),
      since: todos.createdAt,
      assigneeId: todos.assigneeId,
      day: todos.dueOn,
      said: sql`'title', ${Todos.titleIn(todos)}, 'step', ${seen.step}`,
    },
    Failure: {
      id: failures.id,
      from: sql`${failures}`,
      where: undefined,
      about: sql`${failures.matter}`,
      customerId: holderOf(sql`(${failures.matter} ->> 'id')::uuid`),
      text: folded(failures.subject),
      since: failures.createdAt,
      // The customer waits for it already.
      at: sql`case when ${isMissed(failures)} then ${failures.createdAt} end`,
      said: sql`'task', ${failures.task}, 'subject', ${failures.subject}, 'trouble', ${failures.trouble}`,
    },
  } satisfies Record<QueueKind, Source>;
});

type Self = Effect.Success<typeof self>;

/** Whether someone may see a kind of what waits. */
const maySee = ({ permissions }: Self, kind: QueueKind) =>
  needsOfWaiting[kind] === "any" || grants(permissions, needsOfWaiting[kind]);

/** The kinds that wait for someone. */
const kindsFor = (who: Self, only?: QueueKind) =>
  Array.filter(
    only === undefined ? QueueKind.literals : [only],
    (kind) => maySee(who, kind) && !Array.contains(who.leavesOut, kind),
  );

interface Wanted extends QueueCountsFilter {
  readonly kinds: ReadonlyArray<QueueKind>;
  /** Only what has one of these IDs. */
  readonly ids?: ReadonlyArray<string>;
}

/** All that waits of some kinds, as a table with the name `waiting`. */
const waiting = Effect.fnUntraced(function* ({ assignee, due, groupId, ids, kinds, search }: Wanted) {
  const { now, settings, today } = yield* Office;
  const { id: me } = yield* self;
  const all: Readonly<Record<QueueKind, Source>> = yield* sources({
    ticket: yield* Support.isSeen,
    todo: (yield* Todos.seeing)(todos),
    step: Todos.stepFor(todos, me),
  });
  const zone = DateTime.zoneToString(settings.timeZone);
  const endOf = endIn(settings.timeZone);
  const rows = Array.map(kinds, (kind) => {
    const source = all[kind];
    const { assigneeId = assignments.assigneeId, at = nothing, day = nothing, id, said, worth = nothing } = source;
    const isOf = (who: AdminId) => (kind === "Todo" ? Todos.isOf(todos, who) : sql`${assigneeId} = ${who}`);
    const isNobodys = sql`${assigneeId} is null`;
    // What others want to have by a moment does not wait for the day that staff have set.
    const moment = sql`case when ${assignments.dueOn} is null
      or (${at}::timestamptz at time zone ${zone})::date <= ${assignments.dueOn} then ${at}::timestamptz end`;
    return sql`select ${kind}::text as kind, ${id} as id, ${source.about} as about, ${customers.id} as customer_id,
        ${assigneeId} as assignee_id, ${source.since} as since, ${worth}::numeric as worth, ${moment} as at,
        case when (${moment}) is null then coalesce(${assignments.dueOn}, ${day}::date) end as day,
        ${kind === "Todo" ? todos.dueOn : assignments.dueOn} as planned,
        jsonb_build_object('_tag', ${kind}::text${said === undefined ? sql`` : sql`, ${said}`}) as what
      from ${source.from}
        left join ${assignments} on ${assignments.id} = ${id}
        left join ${customers} on ${customers.id} = ${source.customerId}
      where ${and(
        source.where ?? sql`true`,
        ids === undefined ? undefined : inArray(id, ids),
        narrowed(groupId, (one) => eq(customers.groupId, one)),
        narrowed(assignee, (one) =>
          one === "mine" ? or(isOf(me), isNobodys) : one === "nobody" ? isNobodys : isOf(one),
        ),
        or(matching(search, source.text), matching(search, searchable.customer(customers))),
      )}`;
  });
  const isDue = narrowed(due, (one) =>
    one === "late"
      ? sql`due <= ${DateTime.formatIso(now)}::timestamptz`
      : sql`due <= ${endOf(sql`${addDays(today, reach[one])}::date`)}`,
  );
  return sql`waiting as (
    select * from (
      select *, coalesce(at, ${endOf(sql`day`)}) as due from (${sql.join(rows, sql` union all `)}) as each_kind
    ) as dated where ${isDue ?? sql`true`}
  )`;
});

/**
 * The invoices as one entry for each administrator who looks after some, as there can be more of them than of all else. All
 * of them are late, so that it is due once something comes of that: when staff want it done, or when a service is suspended.
 */
const gathered = Effect.gen(function* () {
  const { code, decimals, rate } = yield* Currencies.standard;
  const { settings } = yield* Office;
  const stops = yield* Ahead.suspensionsAhead();
  const endOf = endIn(settings.timeZone);
  return sql`
    select id, about, assignee_id, at, day, planned, due, since, what from waiting where kind <> 'Invoice'
    union all
    -- A single one is there as itself.
    select first, case when count = 1 then about end, assignee_id, null, day, case when count = 1 then planned end,
      ${endOf(sql`day`)}, since,
      case when count = 1 then what else jsonb_build_object(
        '_tag', 'Invoices', 'count', count, 'customers', customers, 'each', each,
        'total', jsonb_build_object(
          'amount', round(worth * ${rate}::numeric * 10 ^ ${decimals}::int),
          'currency', jsonb_build_object('code', ${code}::text, 'decimals', ${decimals}::int))) end
    from (
      select (array_agg(waiting.id order by due, waiting.id))[1] as first, (array_agg(about))[1] as about, assignee_id,
        (array_agg(what))[1] as what, count(*) as count, count(distinct customer_id) as customers, sum(worth) as worth,
        min(planned) as planned, min(since) as since,
        case when count(*) = 1 then min(day) else coalesce(least(min(planned), min(stops.day_of_stop)), min(day)) end as day,
        case when count(*) <= ${mostAtOnce}
          then jsonb_agg(jsonb_build_object('id', waiting.id, 'planned', planned) order by due, waiting.id) end as each
      from waiting left join unnest(
        ${sql.param(Array.map(stops, ({ id }) => id))}::uuid[],
        ${sql.param(Array.map(stops, ({ on }) => on))}::date[]
      ) as stops (invoice_id, day_of_stop) on stops.invoice_id = waiting.id
      where kind = 'Invoice' group by assignee_id
    ) as late`;
});

/** What is due comes first, and then the rest by its age. No day until which something is due is that far away. */
const place = sql`coalesce(extract(epoch from due), 1e11 + extract(epoch from since))`;

const fields = {
  id: RecordId,
  what: Schema.toCodecJson(Waiting),
  about: Schema.NullOr(Matter),
  assignee: Schema.NullOr(Colleague),
  at: Schema.NullOr(Schema.DateTimeUtcFromString),
  day: Schema.NullOr(CalendarDate),
  planned: Schema.NullOr(CalendarDate),
  since: Schema.DateTimeUtcFromString,
};
const Waits = Schema.Struct(fields);
const decodeWaits = Schema.decodeUnknownEffect(Schema.Struct({ entry: Waits }));
const Row = Schema.Struct({ ...fields, place: Schema.String });
const decodeRow = Schema.decodeUnknownEffect(Schema.Struct({ entry: Row }));

/** An entry of a table such as `waiting`, and what has to be known of it besides. */
const entryOf = (besides?: SQL) => sql`jsonb_build_object(
  'id', id, 'what', what, 'about', about, 'at', at, 'day', day, 'planned', planned, 'since', since,
  'assignee', (select jsonb_build_object('id', ${admins.id}, 'name', ${admins.name})
    from ${admins} where ${admins.id} = assignee_id)${besides === undefined ? sql`` : sql`, ${besides}`}) as entry`;

const isRelated = Schema.is(Related);

/** Something that waits although the record is gone that it is about, or is not for everybody who sees it. */
const isLoose = Waiting.isAnyOf([
  "Todo",
  "Failure",
  "Invoices",
  "Payout",
  "DataRequest",
  "Permission",
  "DebitFile",
  "TaxReturn",
]);

const rowsOf = Effect.fnUntraced(function* (
  wanted: Wanted,
  part: Pick<QueueFilter, "before" | "limit" | "order"> = {},
) {
  const { stream } = yield* Database;
  const order = ordered(QueueOrder, part, sql`id`, { due: place });
  const rows = yield* Stream.runCollect(
    stream(sql`with ${yield* waiting(wanted)}
      select ${entryOf(sql`'place', ${order.place}`)}
      from (${wanted.kinds.length > 1 ? yield* gathered : sql`select * from waiting`}) as entries
      where ${order.where ?? sql`true`} order by ${sql.join(order.orderBy, sql`, `)} limit ${oneMore(part)}`),
  );
  return order.partOf(
    yield* Effect.orDie(Effect.forEach(rows, (row) => Effect.map(decodeRow(row), Struct.get("entry")))),
  );
});

/** The records that some entries are about, as far as the one who asks may see them. */
export const recordsOf = (entries: ReadonlyArray<Pick<typeof Row.Type, "about">>) =>
  Search.shownAll(Array.flatMap(entries, ({ about }) => (about !== null && isRelated(about) ? [about] : [])));

/** Some entries with their records. What is about a record that is not there for the one who asks is missing, unless it is told of all the same. */
const withRecords = Effect.fnUntraced(function* (entries: ReadonlyArray<typeof Waits.Type>) {
  const records = yield* recordsOf(entries);
  const found = Array.fromIterable(HashMap.values(records));
  const inOrders = yield* Orders.contentsIn(
    Array.flatMap(found, (record) => (record._tag === "Order" ? [record.order.id] : [])),
  );
  const inInvoices = yield* InvoiceList.contentsIn(
    Array.flatMap(found, (record) => (record._tag === "Invoice" ? [record.invoice.id] : [])),
  );
  const contentsOf = (record: Hit | null) =>
    record?._tag === "Order"
      ? Option.getOrNull(Option.map(HashMap.get(inOrders, record.order.id), ({ about }) => about))
      : record?._tag === "Invoice"
        ? Option.getOrNull(HashMap.get(inInvoices, record.invoice.id))
        : null;
  return Array.map(entries, ({ about, at, day, ...entry }): Option.Option<QueueEntry> => {
    const record = about === null ? null : Option.getOrNull(HashMap.get(records, about.id));
    if (record === null && !isLoose(entry.what)) return Option.none();
    const due = at === null ? (day === null ? null : Due.cases.Day.make({ day })) : Due.cases.Moment.make({ at });
    return Option.some({ ...entry, record, contents: contentsOf(record), due });
  });
});

/** What waits for the one who asks: what is due first, and then what waits longest. */
export const list = Effect.fn("Workbench.list")(function* (filter: QueueFilter) {
  const kinds = kindsFor(yield* self, filter.kind);
  if (Array.isReadonlyArrayEmpty(kinds)) return { entries: [], next: null };
  const wanted = Struct.omit(filter, ["before", "kind", "limit", "order"]);
  const { entries, next } = yield* rowsOf({ ...wanted, kinds }, filter);
  return {
    entries: Array.getSomes(yield* withRecords(entries)),
    next,
  };
});

/** Everything that waits for the one who asks and matches, each invoice by itself, in the order of the list. */
export const everything = Effect.fn("Workbench.everything")(function* ({ entries, kind, ...filter }: QueueInFile) {
  const { stream } = yield* Database;
  const kinds = kindsFor(yield* self, kind);
  if (Array.isReadonlyArrayEmpty(kinds)) return Stream.empty;
  const context = yield* Effect.context<Effect.Services<ReturnType<typeof withRecords>>>();
  return stream(sql`with ${yield* waiting({ ...filter, kinds, ...(entries === undefined ? {} : { ids: entries }) })}
    select ${entryOf()} from waiting order by ${place}, id`).pipe(
    Stream.mapEffect((row) => Effect.map(Effect.orDie(decodeWaits(row)), Struct.get("entry"))),
    Stream.grouped(100),
    Stream.mapEffect((some) => Effect.map(withRecords(some), Array.getSomes)),
    Stream.flattenIterable,
    Stream.provideContext(context),
  );
});

const Dated = Schema.Struct({ ...fields, on: CalendarDate, count: Schema.Int });
const decodeDated = Schema.decodeUnknownEffect(Schema.Struct({ entry: Dated }));

/**
 * Late invoices are as many as there are customers who forget them, and what ends is ended by the daily work. Tax returns
 * are due although their period still runs, and nothing waits yet.
 */
const isPlanned = Predicate.not(Schema.is(QueueKind.pick(["Invoice", "Cancellation", "TaxReturn"])));

/** What the one who asks has to have done by each of some days, that with the first moment first, and how much of it. */
export const byDay = Effect.fn("Workbench.byDay")(function* ({
  each,
  from,
  to,
}: {
  readonly from: CalendarDate;
  readonly to: CalendarDate;
  /** So many of each day are told at most. */
  readonly each: number;
}) {
  const { stream } = yield* Database;
  const { settings } = yield* Office;
  const kinds = Array.filter(kindsFor(yield* self), isPlanned);
  const zone = DateTime.zoneToString(settings.timeZone);
  const rows = yield* Stream.runCollect(
    stream(sql`with ${yield* waiting({ kinds })}
      select ${entryOf(sql`'on', "on", 'count', count`)}
      from (
        select *, (count(*) over (partition by "on"))::int as count,
          row_number() over (partition by "on" order by due, id) as place
        from (select *, coalesce(day, (at at time zone ${zone})::date) as "on" from waiting) as dated
        where "on" between ${from} and ${to}
      ) as placed
      where place <= ${each} order by "on", place`),
  );
  const found = yield* Effect.orDie(Effect.forEach(rows, (row) => Effect.map(decodeDated(row), Struct.get("entry"))));
  const entries = yield* withRecords(Array.map(found, Struct.omit(["count", "on"])));
  const dated = Array.zip(found, entries);
  if (!Array.isReadonlyArrayNonEmpty(dated)) return [];
  return Array.map(
    Array.groupWith(dated, ([one], [other]) => one.on === other.on),
    (group) => {
      const [{ count, on }] = Array.headNonEmpty(group);
      return { day: on, count, entries: Array.getSomes(Array.map(group, ([, entry]) => entry)) };
    },
  );
});

/** How much of each kind waits for the one who asks. */
export const counts = Effect.fn("Workbench.counts")(function* (filter: QueueCountsFilter) {
  const { stream } = yield* Database;
  const kinds = kindsFor(yield* self);
  if (Array.isReadonlyArrayEmpty(kinds)) return [];
  const rows = yield* Stream.runCollect(
    stream(sql`with ${yield* waiting({ ...filter, kinds })}
      select kind, count(*)::int as count, (case when kind = 'Invoice'
        then count(distinct assignee_id) + max((assignee_id is null)::int) else count(*) end)::int as entries
      from waiting group by kind`),
  );
  const found = yield* Effect.orDie(Schema.decodeUnknownEffect(QueueCounts.fields.waiting)(rows));
  return Array.map(kinds, (kind) =>
    Option.getOrElse(
      Array.findFirst(found, (one) => one.kind === kind),
      () => ({ kind, count: 0, entries: 0 }),
    ),
  );
});

/** What a record is called by whoever has it in a list or in the log. */
export const nameIn = ({ translate }: Pick<Wording, "translate">, record: Hit): string =>
  Hit.match(record, {
    Customer: ({ customer }) => customer.name,
    Contact: ({ name }) => name,
    Service: ({ service: { domain, product } }) => domain ?? translate(product),
    Domain: ({ name }) => name,
    Invoice: ({ invoice }) => invoice.number ?? "",
    Order: ({ order }) => order.number,
    Quote: ({ number }) => number,
    Ticket: ({ number }) => number,
    Project: ({ title }) => title,
    Server: ({ name }) => name,
    Payment: ({ reference }) => reference,
    Billable: ({ description }) => description,
    Expense: ({ description }) => description,
    Dispute: ({ reference }) => reference,
    Card: ({ label }) => label,
    Mistake: ({ trace }) => trace,
    Article: ({ title }) => translate(title),
  });

/** What a record is called in the log. */
export const nameOf = (record: Hit) => Effect.map(officeWording, (wording) => nameIn(wording, record));

const Match = Schema.Struct({ id: RecordId, about: Schema.NullOr(Matter), title: Schema.NullOr(Schema.String) });
const decodeMatches = Schema.decodeUnknownEffect(Schema.Array(Match));

/** What waits for the one who asks and matches, each by itself, that with the latest ID first. */
export const matches = Effect.fn("Workbench.matches")(function* ({ kind, ...filter }: QueueSelection, most: number) {
  const { stream } = yield* Database;
  const kinds = kindsFor(yield* self, kind);
  if (Array.isReadonlyArrayEmpty(kinds)) return [];
  const rows = yield* Stream.runCollect(
    stream(sql`with ${yield* waiting({ ...filter, kinds })}
      select id, about, coalesce(what ->> 'title', what ->> 'subject', what ->> 'name', what ->> 'reference', what #>> '{asker,name}') as title from waiting
      order by id desc limit ${most}`),
  );
  return yield* Effect.orDie(decodeMatches(rows));
});

type Entry = Assigning["entries"][number];

/** Which of some things still wait for the staff. */
export const waitingAmong = Effect.fn("Workbench.waitingAmong")(function* (entries: ReadonlyArray<Entry>) {
  const sees = yield* self;
  const [kinds, ids] = [Array.dedupe(Array.map(entries, Struct.get("kind"))), Array.map(entries, Struct.get("id"))];
  const seen = Array.filter(kinds, (kind) => maySee(sees, kind));
  if (Array.isReadonlyArrayEmpty(seen)) return [];
  const { entries: rows } = yield* rowsOf({ kinds: seen, ids });
  return Array.map(rows, Struct.get("id"));
});

/** Something that waits, as the log names it, and who looks after it. It is not there for whoever may not see it, and once it is done. */
const standing = Effect.fnUntraced(function* ({ id, kind }: Entry) {
  // What a colleague leaves out may still be given to another by them.
  if (!maySee(yield* self, kind)) return yield* new NotFound();
  const { entries } = yield* rowsOf({ kinds: [kind], ids: [id] });
  const row = yield* asked(Effect.succeed(entries[0]));
  const { about, assignee, what } = row;
  const record = Array.head(Array.fromIterable(HashMap.values(yield* recordsOf([row]))));
  const subject = Waiting.guards.Failure(what)
    ? what.subject
    : Waiting.guards.Permission(what)
      ? what.asker.name
      : Waiting.guards.TaxReturn(what) || Waiting.guards.DebitFile(what)
        ? what.name
        : Waiting.guards.Dispute(what)
          ? what.reference
          : yield* Option.match(record, { onNone: () => Effect.succeed(""), onSome: nameOf });
  return { assignee, work: { kind, about, subject } };
});

/** Says something about who looks after what, or until when. */
const say = Effect.fnUntraced(function* (
  { id, kind }: Entry,
  said: Partial<Pick<typeof assignments.$inferInsert, "assigneeId" | "dueOn">>,
) {
  const writer = yield* Writer;
  yield* writer
    .insert(assignments)
    .values({ id, kind, ...said })
    .onConflictDoUpdate({ target: assignments.id, set: said });
});

/** Gives something else than a ticket or a to-do to someone, or to nobody. */
const give = Effect.fnUntraced(function* (entry: Entry, assigneeId: AdminId | null) {
  const { assignee, work } = yield* standing(entry);
  if ((assignee?.id ?? null) === assigneeId) return;
  const to = assigneeId === null ? null : yield* Colleagues.requireAble(assigneeId, entry.kind);
  yield* say(entry, { assigneeId });
  const activityId = yield* audited({
    _tag: "WorkAssigned",
    ...work,
    entryId: entry.id,
    from: Described.colleague(assignee),
    to: Described.colleague(to),
  });
  if (assigneeId !== null) {
    yield* Givings.tell({ to: assigneeId, by: activityId }, { _tag: "StaffWork", activityId, kind: entry.kind });
  }
});

/** Gives something that waits to an administrator, or to nobody. */
export const hand = Effect.fn("Workbench.hand")(function* ({ id, kind }: Entry, assigneeId: AdminId | null) {
  if (kind === "Ticket") yield* Filing.edit(TicketId.make(id), { assigneeId });
  else if (kind === "Todo") yield* Todos.give(TodoId.make(id), assigneeId);
  else yield* give({ id, kind }, assigneeId);
});

/** Does so with some of what waits. What does not wait any more is not missed. */
export const assign = Effect.fn("Workbench.assign")(({ assigneeId, entries }: Assigning) =>
  Several.each(entries, (entry) => operation(hand(entry, assigneeId))),
);

/** Gives what waits and somebody had who has left to another, as far as that one may see it, and the rest to nobody. */
export const passOn = Effect.fn("Workbench.passOn")(function* (from: AdminId, to: AdminId | null) {
  const writer = yield* Writer;
  yield* Effect.forEach(
    QueueKind.literals,
    Effect.fnUntraced(function* (kind) {
      yield* writer
        .update(assignments)
        .set({ assigneeId: yield* Colleagues.still(to, kind) })
        .where(and(eq(assignments.assigneeId, from), eq(assignments.kind, kind)));
    }),
    { discard: true },
  );
});

const plan = Effect.fnUntraced(function* (entry: Entry, dueOn: CalendarDate | null) {
  const { work } = yield* standing(entry);
  yield* say(entry, { dueOn });
  yield* audit({ _tag: "WorkScheduled", ...work, dueOn });
});

/** Says until when some of what waits has to be done. */
export const schedule = Effect.fn("Workbench.schedule")(({ dueOn, entries }: Planning) =>
  Several.each(entries, ({ id, kind }) =>
    kind === "Todo" ? operation(Todos.schedule(TodoId.make(id), dueOn)) : operation(plan({ id, kind }, dueOn)),
  ),
);

/** Keeps how the one who asks goes through what waits. */
export const lookAt = Effect.fn("Workbench.lookAt")(function* (queueLook: QueueLook) {
  const writer = yield* Writer;
  const { id } = yield* self;
  yield* writer.update(admins).set({ queueLook }).where(eq(admins.id, id));
});

/** What was said of something that still waits. */
export const standsYet = Effect.gen(function* () {
  const all: Readonly<Record<QueueKind, Source>> = yield* sources({
    ticket: undefined,
    todo: undefined,
    step: nothing,
  });
  const ids = Array.map(QueueKind.literals, (kind) => {
    const { from, id, where } = all[kind];
    return sql`select ${id} from ${from} where ${where ?? sql`true`}`;
  });
  return sql`${assignments.id} in (${sql.join(ids, sql` union all `)})`;
});

/** What was said of something that does not wait any more. */
export const settled = Effect.map(standsYet, (stands) => not(stands));
