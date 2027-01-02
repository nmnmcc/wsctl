/**
 * What the database is asked for each report. It computes them, so that they
 * are quick however much there is. Days and months are those of the operator.
 */
import { and, type AnyColumn, eq, inArray, lt, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Array, Option, Result, Struct } from "effect";

import type { Defence } from "#domain/Blocks";
import * as CalendarDate from "#domain/CalendarDate";
import { monthsOf, Recurring } from "#domain/Cycle";
import { type Language, OwnLanguage } from "#domain/Language";
import type { RelatedKind } from "#domain/Matter";
import * as Rate from "#domain/Rate";
import { Age, type ColumnName, type ReportName, type ReportScope } from "#domain/Reports";
import { LiveDomainStatus, LiveServiceStatus, OpenCustomerStatus, RunningServiceStatus } from "#domain/Vocabulary";

import { cameIn, isOwnCredit } from "./Books.ts";
import * as tables from "./database/schema/index.ts";
import { within } from "./database/Search.ts";
import { priceOn } from "./IncludedDomains.ts";
import { countryOf } from "./NetworkCountries.ts";
import type { Relieved } from "./Taxes.ts";
import { converted, ownCurrency, worth, worths } from "./Worths.ts";

const {
  activities,
  admins,
  affiliates,
  affiliateVisits,
  allocations,
  cancelRequests,
  commissions,
  corrections,
  creditEntries,
  creditedItems,
  currencies,
  customerGroups,
  customers,
  departments,
  domainExtras,
  tlds,
  domainNotices,
  domains,
  emailLogs,
  expenses,
  fieldValues,
  fields,
  hostedLooks,
  invoiceItems,
  invoices,
  looks,
  monthlyFigures,
  orders,
  payMethods,
  payouts,
  products,
  projectStatuses,
  projectTasks,
  projects,
  promotions,
  referrals,
  servers,
  services,
  ticketOpinions,
  ticketReplies,
  ticketScores,
  ticketStatuses,
  tickets,
  timeEntries,
  transactions,
  turnedAway,
  upgrades,
  usageDays,
} = tables;

/** A table whose records belong to customers. */
type Owned = typeof invoices | typeof orders | typeof projects | typeof services | typeof tickets;

/** What a report is about. */
export interface Question {
  readonly from: CalendarDate.CalendarDate;
  readonly until: CalendarDate.CalendarDate;
  readonly today: CalendarDate.CalendarDate;
  /** The time zone of the operator. */
  readonly zone: string;
  readonly areDomainsTaxed: boolean;
  /** The language of the operator. */
  readonly language: Language;
  /** Who does not pay the taxes that prices contain, if anyone is asked what they pay. */
  readonly relieved: ReadonlyArray<Relieved>;
  /** The part of the business that it is about. */
  readonly scope: ReportScope;
}

export interface Query<Name extends ReportName> {
  /** Tables to begin with, for `with`. */
  readonly given?: SQL;
  readonly columns: Readonly<Record<ColumnName<Name>, SQLWrapper>>;
  /** Where the rows come from, how they are grouped, and their order. */
  readonly from: SQL;
}

export const dayOf = (moment: SQLWrapper, { zone }: Pick<Question, "zone">) =>
  sql`(${moment} at time zone ${zone})::date`;
const monthOf = (moment: SQLWrapper, { zone }: Question) =>
  sql`date_trunc('month', ${moment} at time zone ${zone})::date`;

/** Every month of the period, so that those without any entry are not missing. */
const months = ({ from, until }: Question) =>
  sql`months as (
    select generate_series(
      date_trunc('month', ${from}::date::timestamp), ${until}::date::timestamp, interval '1 month'
    )::date as month
  )`;

/** An amount in the currency of the row. Nothing at all is zero. */
export const money = (amount: SQL) =>
  sql`jsonb_build_object(
    'amount', coalesce(${amount}, 0)::bigint,
    'currency', jsonb_build_object('code', ${currencies.code}, 'decimals', ${currencies.decimals})
  )`;

/** What a record is called, and the record itself, so that a page leads to it. Without a name there is none. */
const named = (kind: RelatedKind, id: SQLWrapper, name: SQLWrapper) =>
  sql`case when ${name} is not null then jsonb_build_object(
    'name', ${name},
    'about', case when ${id} is not null then jsonb_build_object('_tag', ${kind}::text, 'id', ${id}) end
  ) end`;

/** How often each defence has turned somebody away. A puzzle can be asked for on one day and solved on the next. */
const timesOf = (by: Defence) =>
  sql`greatest(0, coalesce(sum(${turnedAway.times}) filter (where ${turnedAway.by} = ${by}), 0))`;
const defences = { failedSignIns: timesOf("sign_in"), blocked: timesOf("block"), unsolved: timesOf("captcha") };
const attempts = sql`${defences.failedSignIns} + ${defences.blocked} + ${defences.unsolved}`;

const turnedWithin = ({ from, until }: Question) => sql`${turnedAway.day} between ${from} and ${until}`;

/** The country of each network from which somebody was turned away. */
const placed = (question: Question) => sql`placed as (
  select each.network, ${countryOf(sql`each.network`)} as country
  from (select distinct ${turnedAway.network} from ${turnedAway} where ${turnedWithin(question)}) as each
)`;
const fromPlaces = (question: Question) => sql`from (
    select ${turnedAway}.*, coalesce(${turnedAway.country}, placed.country) as place
    from ${turnedAway} left join placed on placed.network = ${turnedAway.network} where ${turnedWithin(question)}
  ) as ${turnedAway}`;

const theCustomer = named("Customer", customers.id, customers.name);
/** Whoever has written a ticket, who may be nobody that has an account. */
const theWriter = named("Customer", customers.id, sql`coalesce(${customers.name}, ${tickets.guestName})`);

/**
 * The payments of the period, and what was paid back, as negative amounts.
 * Those that an earlier system has booked are in its reports.
 * What takes a payment out of the books makes less of what came in, and is
 * none that went back. There is one payment less only if it takes out all of it.
 */
const movements = (question: Question) => {
  const struck = alias(transactions, "struck");
  const undone = alias(transactions, "undone");
  return sql`movements as (
    select date_trunc('month', ${transactions.paidOn})::date as month, ${customers.currency} as currency,
      ${customers.id} as customer_id, ${transactions.gateway} as gateway,
      ${transactions.amount} as amount, ${transactions.fee} as fee, ${transactions.paidOn} as day,
      ${cameIn(transactions)} as is_income,
      case when ${struck.id} is null then 1
        when abs(${transactions.amount}) < abs(${struck.amount}) then 0
        when ${undone.id} is null then -1 else 1 end as count
    from ${transactions}
    join ${customers} on ${customers.id} = ${transactions.customerId}
    left join ${transactions} as ${undone} on ${undone.id} = ${transactions.restoreOf}
    left join ${transactions} as ${struck} on ${struck.id} = coalesce(${transactions.strikeOf}, ${undone.strikeOf})
    where not ${transactions.isPast} and ${transactions.paidOn} between ${question.from} and ${question.until}
  )`;
};

const isWhole = ({ scope }: Question) => Array.isReadonlyArrayEmpty(Struct.keys(scope));

/**
 * The same with what the operator itself has paid, which is of no customer. A part of the business has nothing of that,
 * as nobody knows for whom it was.
 */
const cashflow = (question: Question) => sql`${movements(question)}, cashflow as (
    select month, currency, amount, fee, day, is_income, count, 0 as spent from movements
    union all
    select date_trunc('month', ${expenses.paidOn})::date, ${expenses.currency}, 0, 0, ${expenses.paidOn}, null, 0,
      ${expenses.amount}
    from ${expenses}
    where ${isWhole(question)} and ${expenses.paidOn} between ${question.from} and ${question.until}
  )`;

const flows = {
  payments: sql`coalesce(sum(movements.count) filter (where movements.is_income), 0)`,
  received: money(sql`sum(movements.amount) filter (where movements.is_income)`),
  refunded: money(sql`-sum(movements.amount) filter (where not movements.is_income)`),
  fees: money(sql`sum(movements.fee)`),
  net: money(sql`sum(movements.amount - movements.fee)`),
};

/** What the operator itself has paid, and what is left after that. Nothing is said of it for a part of the business. */
const spent = (question: Question) =>
  isWhole(question)
    ? {
        expenses: money(sql`sum(movements.spent)`),
        afterExpenses: money(sql`sum(movements.amount - movements.fee - movements.spent)`),
      }
    : { expenses: sql`null`, afterExpenses: sql`null` };

const moneyInOwn = (amount: SQL) =>
  sql`jsonb_build_object('amount', coalesce(${amount}, 0)::bigint, 'currency', ${ownCurrency})`;

/** The same movements in the currency of the operator, by the rates of their days, and how many were in another one. */
export const incomeAsWhole = (question: Question) => {
  const amount = converted(sql`movements.amount`);
  const fee = converted(sql`movements.fee`);
  const spending = converted(sql`movements.spent`);
  return {
    given: sql`${cashflow(question)}, worths as (${worths(sql`select day, currency from cashflow`, question.zone)})`,
    columns: {
      received: moneyInOwn(sql`sum(${amount}) filter (where movements.is_income)`),
      refunded: moneyInOwn(sql`-sum(${amount}) filter (where not movements.is_income)`),
      fees: moneyInOwn(sql`sum(${fee})`),
      net: moneyInOwn(sql`sum(${amount} - ${fee})`),
      expenses: moneyInOwn(sql`sum(${spending})`),
      afterExpenses: moneyInOwn(sql`sum(${amount} - ${fee} - ${spending})`),
      foreign: sql`count(*) filter (where not its.is_default)`,
      foreignPayments: sql`count(*) filter (where not its.is_default and movements.is_income is not null)`,
    },
    from: sql`from cashflow as movements
      join worths using (day, currency)
      join ${currencies} as its on its.code = movements.currency`,
  };
};

/**
 * The lines of what was paid in the period. What a debit note added or a
 * credit note took back counts on its own day, but not before the invoice was
 * paid. So what was reported for a month stays true whatever comes later.
 * What an earlier system has settled is in its reports, but not what corrects it here.
 */
const entries = (question: Question) => {
  const on = sql`greatest(${invoices.paidOn}, ${corrections.issuedOn})`;
  const isMeant = sql`${invoices.paidOn} is not null and ${on} between ${question.from} and ${question.until}`;
  const month = sql`date_trunc('month', ${on})::date`;
  return sql`entries as (
    select ${invoiceItems.id} as item_id, ${invoiceItems.invoiceId} as invoice_id, ${corrections.id} as correction_id,
      ${invoiceItems.amount} as amount, ${invoiceItems.taxable} as taxable, ${on} as day, ${month} as month
    from ${invoiceItems}
    join ${invoices} on ${invoices.id} = ${invoiceItems.invoiceId}
    left join ${corrections} on ${corrections.id} = ${invoiceItems.correctionId}
    where ${isMeant} and (${invoices.past} is distinct from 'settled' or ${corrections.id} is not null)
    union all
    select ${invoiceItems.id}, ${invoiceItems.invoiceId}, ${corrections.id},
      -${creditedItems.amount}, ${invoiceItems.taxable}, ${on}, ${month}
    from ${creditedItems}
    join ${corrections} on ${corrections.id} = ${creditedItems.correctionId}
    join ${invoiceItems} on ${invoiceItems.id} = ${creditedItems.itemId}
    join ${invoices} on ${invoices.id} = ${corrections.invoiceId}
    where ${isMeant}
  )`;
};

const currency = currencies.code;

/**
 * A part, as a rate of the whole, to a tenth of a percent. Of nothing, or of what nobody knows, there is no share, and
 * a loss is none.
 */
const shareOf = (part: SQLWrapper, whole: SQLWrapper) =>
  sql`case when ${part} >= 0 and ${whole} > 0 then round((${part} * ${Rate.whole}::float8 / ${whole})::numeric, -2)::bigint end`;

/** Whether something is taxed, and the tax class that it is of. */
type Taxed = Readonly<Record<"taxable" | "taxClassId", SQLWrapper>>;

/** What a customer pays of a price, by whether they are one of those who do not pay the taxes in it. */
const paidBy = ({ customers: ids, share }: Relieved) =>
  sql`case when ${customers.id} = any(${sql.param(ids)}::uuid[]) then ${share}::float8 else 1 end`;

/** The same by what is priced, as other taxes may be in what is of a class. */
const shareFor = ({ taxable, taxClassId }: Taxed, relieved: ReadonlyArray<Relieved>) => {
  const [ofClasses, usual] = Array.partition(relieved, (one) =>
    one.taxClassId === null ? Result.fail(one) : Result.succeed(one),
  );
  return sql`case when not ${taxable} then 1 ${sql.join(
    Array.map(ofClasses, (one) => sql`when ${taxClassId} = ${one.taxClassId}::uuid then ${paidBy(one)}`),
    sql` `,
  )} else ${Option.match(Array.head(usual), { onNone: () => sql`1`, onSome: paidBy })} end`;
};

/** What a customer pays of what was agreed, after the discount of their group and without taxes that they do not pay. */
const due = (agreed: SQLWrapper, taxed: Taxed, relieved: ReadonlyArray<Relieved>) =>
  sql`(${agreed} - round(${agreed}::numeric * coalesce(${customerGroups.discount}, 0) / ${Rate.whole}::int))
    * ${shareFor(taxed, relieved)}`;

/** What domains are taxed as: all or none are taxed, each as its extension is. */
const domainTaxed = ({ areDomainsTaxed }: Question): Taxed => ({
  taxable: sql`${areDomainsTaxed}::boolean`,
  taxClassId: sql`(select ${tlds.taxClassId} from ${tlds} where ${tlds.tld} = ${domains.extension})`,
});

/** A name in the language of the operator, or else in any other. By that they know a tax in whatever language it was written. */
const ownName = (name: SQL, { language }: Question) =>
  sql`coalesce(${sql.join(
    Array.map([language, ...OwnLanguage.literals], (each) => sql`${name} ->> ${each}::text`),
    sql`, `,
  )}, (select min(value) from jsonb_each_text(${name})))`;

/** What the newest of some invoices has. Whoever has renamed something since wants to read the newer name. */
const newest = (value: SQL) => sql`(array_agg(${value} order by charged.invoice_id desc))[1]`;

/**
 * The taxes on the invoices that were paid in the period, and on what corrected
 * a paid invoice in it, each with the amount that it was charged on. A credit
 * note takes its taxes back.
 */
const charged = (question: Question) => sql`${entries(question)},
  papers as (
    select distinct day, month, invoice_id, correction_id from entries
  ),
  charged as (
    select papers.day, papers.month, ${customers.currency} as currency, papers.invoice_id, ${customers.id} as customer_id,
      coalesce(${corrections.number}, ${invoices.number}) as document,
      ${invoices.reverseCharge} as reverse_charge, ${invoices.buyer} as buyer, ${invoices.buyer} ->> 'country' as country,
      upper(regexp_replace(${invoices.buyer} ->> 'taxId', '[^[:alnum:]+*]', '', 'g')) as number,
      tax.charge -> 'name' as name, ${ownName(sql`tax.charge -> 'name'`, question)} as own_name,
      (tax.charge ->> 'rate')::bigint as rate, direction.sign * (tax.charge ->> 'amount')::bigint as amount,
      direction.sign * (tax.charge ->> 'base')::bigint as base
    from papers
    join ${invoices} on ${invoices.id} = papers.invoice_id
    join ${customers} on ${customers.id} = ${invoices.customerId}
    left join ${corrections} on ${corrections.id} = papers.correction_id
    cross join lateral (
      select case ${corrections.kind} when 'credit_note' then -1 else 1 end as sign
    ) as direction
    cross join lateral jsonb_array_elements(coalesce(${corrections.charges}, ${invoices.charges})) as tax (charge)
    where tax.charge -> 'name' <> '{}'
  )`;

/** What was charged in each month, by country, tax and rate, for the returns that the operator files. */
export const taxesByMonth = (question: Question) => sql`with ${charged(question)}
  select jsonb_build_object(
    'month', charged.month,
    'isReversed', charged.reverse_charge,
    'country', charged.country,
    'called', charged.own_name,
    'tax', ${newest(sql`charged.name`)},
    'rate', charged.rate,
    'documents', count(distinct charged.document),
    'base', ${money(sql`sum(charged.base)`)},
    'charged', ${money(sql`sum(charged.amount)`)}
  ) as figure
  from charged
  join ${currencies} on ${currencies.code} = charged.currency
  group by charged.month, charged.reverse_charge, charged.country, charged.own_name, charged.rate, ${currencies.code}
  order by charged.country, charged.rate desc, ${currencies.code}, charged.own_name, charged.month`;

const theirTaxes = {
  invoices: sql`count(distinct charged.invoice_id)`,
  base: money(sql`sum(charged.base)`),
  charged: money(sql`sum(charged.amount)`),
};

const theirGroup = sql`left join ${customerGroups} on ${customerGroups.id} = ${customers.groupId}`;

/** What something that recurs costs in a month. */
export const monthly = (
  { cycle, recurringAmount }: Readonly<Record<"cycle" | "recurringAmount", SQLWrapper>>,
  taxed: Taxed,
  { relieved }: Pick<Question, "relieved">,
) =>
  sql`${due(recurringAmount, taxed, relieved)} / case ${cycle} ${sql.join(
    Array.map(Recurring.literals, (each) => sql`when ${each} then ${monthsOf(each)}::int`),
    sql` `,
  )} end`;

/** Whether a service is a product by itself or belongs to another one. */
const sourceOf = ({ parentId }: Readonly<Record<"parentId", AnyColumn>>) =>
  sql`case when ${parentId} is null then 'product' else 'addon' end`;

/** What a service is called, and what it is taxed as: after its product, or as staff have written it. */
export const itemName = sql`coalesce(${products.name}, ${services.custom} -> 'name')`;
export const itemTaxed: Taxed = {
  taxable: sql`coalesce(${products.taxable}, (${services.custom} ->> 'taxable')::boolean)`,
  taxClassId: sql`coalesce(${products.taxClassId}, ${services.taxClassId})`,
};

export const isRecurring = ({ cycle, status }: Readonly<Record<"cycle" | "status", AnyColumn>>) =>
  and(eq(status, "active"), inArray(cycle, Recurring.literals));

/** How long a billing cycle is. */
const every = (cycle: AnyColumn) =>
  sql`make_interval(months => case ${cycle} ${sql.join(
    Array.map(Recurring.literals, (each) => sql`when ${each} then ${monthsOf(each)}::int`),
    sql` `,
  )} end)`;

/** Whether the end of a service that was asked for comes on a day or before. */
const isOver = (service: AnyColumn, day: SQL) =>
  sql`exists (select from ${cancelRequests}
    where ${cancelRequests.serviceId} = ${service} and not ${cancelRequests.done} and ${cancelRequests.endsOn} <= ${day})`;

/** The days on which something is due again, from its next due date until a day. */
const renewing = (nextDue: AnyColumn, step: SQL, until: SQL) =>
  sql`cross join lateral generate_series(${nextDue}::timestamp, ${until}::timestamp, ${step}) as renewal (day)`;

/** The same month a year later. */
const later = (month: SQL) => sql`(${month} + interval '1 year')::date`;

/** The same question about the year before. */
const yearBefore = (question: Question): Question => ({
  ...question,
  from: CalendarDate.addYears(question.from, -1),
  until: CalendarDate.addYears(question.until, -1),
});

/** How many of the tickets are not done. */
/** Half of the first replies came sooner. */
const firstReplyHours = sql`round((percentile_cont(0.5) within group (
  order by extract(epoch from answers.first_at - ${tickets.createdAt})
) / 3600)::numeric, 1)`;
const rating = sql`round(sum(opinion.points)::numeric / nullif(sum(opinion.scores), 0), 1)`;

/** The tickets of some days, with what became of each. */
const ticketsOf = (question: Question) => sql`from ${tickets}
  join ${departments} on ${departments.id} = ${tickets.departmentId}
  join ${ticketStatuses} on ${ticketStatuses.id} = ${tickets.status}
  cross join lateral (
    select min(${ticketReplies.createdAt}) as first_at, count(${ticketReplies.isUseful}) as judged,
      count(*) filter (where ${ticketReplies.isUseful}) as useful
    from ${ticketReplies}
    where ${ticketReplies.ticketId} = ${tickets.id}
      and ${ticketReplies.author} = 'staff' and not ${ticketReplies.internal}
  ) as answers
  cross join lateral (
    select sum(${ticketScores.score}) as points, count(*) as scores
    from ${ticketScores}
    where ${ticketScores.ticketId} = ${tickets.id}
  ) as opinion
  where ${within(tickets.createdAt, question)}`;

/** The same of all departments together, in one row. */
export const supportAsWhole = (question: Question) => ({
  columns: {
    tickets: sql`count(*)`,
    stillOpen,
    firstReplyHours,
    rating,
    opinions: sql`coalesce(sum(opinion.scores), 0)`,
  },
  from: ticketsOf(question),
});

const stillOpen = sql`count(*) filter (where ${ticketStatuses.meaning} <> 'done')`;

/** Hours of time that has ended. */
const hoursOf = (isCounted: SQL = sql`true`) =>
  sql`round(coalesce(sum(${timeEntries.minutes}) filter (where ${isCounted}), 0) / 60.0, 2)`;

/** A month as long as months are on average, in days. */
const daysInMonth = sql`30.4375`;

/**
 * An answer to the field that asks customers where they found the operator, as
 * the report of origins counts it. A value that is not kept is no answer, and
 * a choice that is gone since is known by its value.
 */
const originOf = (shape: SQL, value: AnyColumn) => {
  const text = sql`${value} #>> '{}'`;
  return sql`case
    when ${value} is null then jsonb_build_object('_tag', 'None')
    when ${shape} ->> '_tag' = 'Choice' then jsonb_build_object('_tag', 'Chosen', 'value', ${text}, 'text', coalesce(
      (select choice -> 'text' from jsonb_array_elements(${shape} -> 'choices') as choice where choice ->> 'value' = ${text}),
      '{}'::jsonb))
    when ${shape} ->> '_tag' = 'Country' then jsonb_build_object('_tag', 'Country', 'country', ${text})
    when ${shape} ->> '_tag' = 'Tick' then jsonb_build_object('_tag', 'Ticked')
    else jsonb_build_object('_tag', 'Written', 'text', ${text})
  end`;
};

/** What is still to be paid of an invoice. */
export const outstanding = sql`${invoices.payable} - ${invoices.paid} - ${invoices.credit}`;

/** By how many days an invoice is overdue. */
export const lateBy = (today: CalendarDate.CalendarDate) => sql`${today}::date - ${invoices.dueOn}`;

/** All that is unpaid in one row, in the currency of the operator by the rates of now. */
export const agingAsWhole = ({ today }: Pick<Question, "today">) => {
  const isLate = sql`${lateBy(today)} > 0`;
  const inOwn = (sum: SQL) =>
    moneyInOwn(sql`round(${sum} * 10::float8 ^ (select own.decimals from ${currencies} as own where own.is_default))`);
  const each = sql`sum(${worth(outstanding)})`;
  return {
    columns: {
      unpaid: inOwn(each),
      invoices: sql`count(*)`,
      overdue: inOwn(sql`${each} filter (where ${isLate})`),
      overdueInvoices: sql`count(*) filter (where ${isLate})`,
      overdueCustomers: sql`count(distinct ${invoices.customerId}) filter (where ${isLate})`,
      customers: sql`count(distinct ${invoices.customerId})`,
      longest: sql`max(${lateBy(today)}) filter (where ${isLate})`,
      latest: sql`(array_agg(coalesce(${invoices.number}, ${invoices.proforma}) order by ${invoices.dueOn}, ${invoices.id})
        filter (where ${isLate}))[1]`,
    },
    from: sql`from ${invoices}
      join ${customers} on ${customers.id} = ${invoices.customerId}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      where ${invoices.status} = 'unpaid'`,
  };
};

/**
 * What ended in the period, and what will end, as that was asked for. The end
 * of an add-on is that of the service that it is for. What ended without
 * anybody asking for it was not paid, if the days that were paid for were over,
 * and otherwise nobody said why.
 */
const leaves = (question: Question) => {
  const isMeant = (ending: SQLWrapper) =>
    question.until < question.today
      ? sql`${ending} between ${question.from} and ${question.until}`
      : sql`${ending} >= ${question.from}`;
  return sql`leaves as (
    select ${services.customerId} as customer_id, ${named("Service", services.id, itemName)} as item,
      ${sourceOf(services)} as source, ${itemName} as product, ${services.registeredOn} as started, asked.day as requested,
      coalesce(${services.terminatedOn}, asked.ends_on) as ending,
      coalesce(asked.cause::text, case when ${services.nextDue} < ${services.terminatedOn} then 'unpaid' else 'other' end) as cause,
      nullif(asked.reason, '') as reason, ${services.terminatedOn} is not null as is_ended,
      case when ${inArray(services.cycle, Recurring.literals)} then ${monthly(services, itemTaxed, question)} end as amount
    from ${services}
    left join ${products} on ${products.id} = ${services.productId}
    join ${customers} on ${customers.id} = ${services.customerId}
    ${theirGroup}
    left join lateral (
      select ${dayOf(cancelRequests.createdAt, question)} as day, ${cancelRequests.endsOn} as ends_on,
        ${cancelRequests.cause} as cause, ${cancelRequests.reason} as reason
      from ${cancelRequests}
      where ${cancelRequests.serviceId} in (${services.id}, ${services.parentId}) and ${cancelRequests.withdrawnOn} is null
      order by ${cancelRequests.serviceId} = ${services.id} desc, ${cancelRequests.id} desc
      limit 1
    ) as asked on true
    where ${inArray(services.status, ["terminated", "cancelled"])}
        and ${services.terminatedOn} between ${question.from} and ${question.until}
      or ${inArray(services.status, LiveServiceStatus.literals)} and ${isMeant(sql`asked.ends_on`)}
    union all
    select ${domains.customerId}, ${named("Domain", domains.id, domains.name)}, 'domain', to_jsonb(${domains.extension}),
      ${domains.registeredOn}, null,
      ${domains.endedOn}, ${domains.status}::text, null, true,
      ${due(priceOn(domains.nextInvoice), domainTaxed(question), question.relieved)} / (12 * ${domains.years})
    from ${domains}
    join ${customers} on ${customers.id} = ${domains.customerId}
    ${theirGroup}
    where ${inArray(domains.status, ["expired", "cancelled", "transferred_away"])}
      and ${domains.endedOn} between ${question.from} and ${question.until}
  )`;
};

/** Whether a month is in the period, for which a day of it is enough. */
const isIn = (month: SQLWrapper, { from, until }: Question) =>
  sql`${month} between date_trunc('month', ${from}::date)::date and ${until}`;

/** What is overdue today, in the currency of whoever owes it. */
export const overdueOf = ({ today }: Pick<Question, "today">) =>
  sql`overdue as (
    select ${customers.currency} as currency, ${outstanding} as amount
    from ${invoices}
    join ${customers} on ${customers.id} = ${invoices.customerId}
    where ${invoices.status} = 'unpaid' and ${lateBy(today)} > 0
  )`;

/** What some amounts come to in the currency of the row. */
export const sumIn = (rows: SQL) =>
  sql`coalesce((select round(sum(amount)) from ${rows} and currency = ${currencies.code}), 0)`;

/** All that customers pay again and again, with what it costs in a month. */
const linesOf = (question: Question) =>
  sql`lines as (
    select ${sourceOf(services)} as source, ${itemName} as name,
      ${customers.currency} as currency, ${monthly(services, itemTaxed, question)} as amount
    from ${services}
    left join ${products} on ${products.id} = ${services.productId}
    join ${customers} on ${customers.id} = ${services.customerId}
    ${theirGroup}
    where ${isRecurring(services)}
    union all
    select 'domain', to_jsonb(${domains.extension}), ${customers.currency},
      ${due(priceOn(domains.nextInvoice), domainTaxed(question), question.relieved)} / (12 * ${domains.years}) + coalesce((
        select sum(${due(domainExtras.recurringAmount, domainTaxed(question), question.relieved)}) / 12
        from ${domainExtras}
        where ${domainExtras.domainId} = ${domains.id} and ${domainExtras.status} = 'active' and ${domainExtras.endsOn} is null
      ), 0)
    from ${domains}
    join ${customers} on ${customers.id} = ${domains.customerId}
    ${theirGroup}
    where ${domains.status} = 'active' and ${domains.autoRenew}
  )`;

/**
 * A figure at the end of each month, and for the month that goes on as it is at this moment, with the amounts of
 * `now`. A currency of which nothing is left is still there if it once had something.
 */
const monthByMonth = (question: Question, kept: AnyColumn, now: SQL) => {
  const thisMonth = sql`${CalendarDate.startOfMonth(question.today)}::date`;
  return sql`figures (month, currency, amount) as (
    select ${monthlyFigures.month}, ${monthlyFigures.currency}, ${kept}
    from ${monthlyFigures}
    where ${isIn(monthlyFigures.month, question)} and ${monthlyFigures.month} < ${thisMonth} and ${kept} is not null
    union all
    select ${thisMonth}, ${currencies.code}, ${sumIn(sql`${now} where true`)}
    from ${currencies}
    where ${isIn(thisMonth, question)} and (
      exists (select from ${now} where currency = ${currencies.code})
      or exists (select from ${monthlyFigures} where ${monthlyFigures.currency} = ${currencies.code} and ${kept} is not null)
    )
  )`;
};
const ofFigures = sql`from figures join ${currencies} on ${currencies.code} = figures.currency
  order by figures.month, ${currencies.code}`;

/** By how much another plan makes what a service costs in a month more, or less. */
const changeOf = (question: Question) => {
  const { cycle, previousAmount, previousCycle, recurringAmount } = upgrades;
  const before = monthly({ cycle: previousCycle, recurringAmount: previousAmount }, itemTaxed, question);
  return sql`coalesce(${monthly({ cycle, recurringAmount }, itemTaxed, question)}, 0) - coalesce(${before}, 0)`;
};

/**
 * What is on each server, and what it brings in a month, if it runs. An add-on
 * in the account of its service counts for the server of that service.
 */
const hosted = (question: Question) =>
  sql`hosted as (
    select coalesce(
        ${services.serverId},
        (select parent.server_id from ${services} as parent where parent.id = ${services.parentId})
      ) as server_id,
      ${itemName} as product, ${services.status} as status,
      case when ${isRecurring(services)} then ${worth(monthly(services, itemTaxed, question))} end as worth
    from ${services}
    left join ${products} on ${products.id} = ${services.productId}
    join ${customers} on ${customers.id} = ${services.customerId}
    ${theirGroup}
    join ${currencies} on ${currencies.code} = ${customers.currency}
    where ${inArray(services.status, LiveServiceStatus.literals)}
  )`;

const queries: { readonly [Name in ReportName]: (question: Question) => Query<Name> } = {
  income: (question) => ({
    given: sql`${months(question)}, ${cashflow(question)}`,
    columns: { month: sql`month`, currency, ...flows, ...spent(question) },
    from: sql`from months
      cross join (select distinct currency from cashflow) as used
      join ${currencies} on ${currencies.code} = used.currency
      left join cashflow as movements using (month, currency)
      group by month, ${currencies.code}
      order by month, ${currencies.code}`,
  }),
  gateways: (question) => ({
    given: movements(question),
    columns: { gateway: sql`movements.gateway`, currency, ...flows },
    from: sql`from movements
      join ${currencies} on ${currencies.code} = movements.currency
      group by movements.gateway, ${currencies.code}
      order by ${currencies.code}, sum(movements.amount) desc, movements.gateway`,
  }),
  payments: (question) => ({
    given: sql`worths as (${worths(
      sql`select ${transactions.paidOn} as day, ${customers.currency} as currency
        from ${transactions}
        join ${customers} on ${customers.id} = ${transactions.customerId}
        where not ${transactions.isPast} and ${transactions.paidOn} between ${question.from} and ${question.until}`,
      question.zone,
    )})`,
    columns: {
      customer: theCustomer,
      day: transactions.paidOn,
      invoice: sql`(
        select case when count(*) > 0 then jsonb_build_object(
          'name', string_agg(coalesce(${invoices.number}, ${invoices.proforma}), ', ' order by ${invoices.id}),
          'about', case when count(*) = 1 then jsonb_build_object('_tag', 'Invoice', 'id', (array_agg(${invoices.id}))[1]) end
        ) end
        from ${allocations}
        join ${invoices} on ${invoices.id} = ${allocations.invoiceId}
        where ${allocations.transactionId} = ${transactions.id} and coalesce(${invoices.number}, ${invoices.proforma}) is not null
      )`,
      gateway: transactions.gateway,
      currency,
      received: money(sql`${transactions.amount}`),
      fees: money(sql`${transactions.fee}`),
      net: money(sql`${transactions.amount} - ${transactions.fee}`),
      converted: sql`case when not ${currencies.isDefault} then ${moneyInOwn(converted(sql`${transactions.amount}`))} end`,
    },
    from: sql`from ${transactions}
      join ${customers} on ${customers.id} = ${transactions.customerId}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      join worths on worths.day = ${transactions.paidOn} and worths.currency = ${customers.currency}
      where not ${transactions.isPast} and ${transactions.paidOn} between ${question.from} and ${question.until}
      order by ${transactions.paidOn} desc, ${transactions.id} desc`,
  }),
  products: (question) => ({
    given: sql`${entries(question)},
      sold as (
        select ${products.id}::text as product_id, coalesce(${products.name}, ${services.ordered} -> 'product', ${itemName}) as name,
          ${customers.currency} as currency, count(*) as sold, count(*) filter (where ${inArray(services.status, RunningServiceStatus.literals)}) as active,
          sum(${services.firstAmount}) as amount
        from ${services}
        join ${customers} on ${customers.id} = ${services.customerId}
        -- What it has become since was not sold.
        left join ${products} on ${products.id} = coalesce((${services.ordered} ->> 'productId')::uuid, ${services.productId})
        where ${services.status} <> 'fraud' and ${within(services.createdAt, question)}
        group by 1, 2, 3
      ),
      invoiced as (
        select ${products.id}::text as product_id, coalesce(${products.name}, ${invoiceItems.about} -> 'product') as name,
          ${customers.currency} as currency, sum(entries.amount) as amount
        from entries
        join ${invoiceItems} on ${invoiceItems.id} = entries.item_id
        join ${invoices} on ${invoices.id} = ${invoiceItems.invoiceId}
        join ${customers} on ${customers.id} = ${invoices.customerId}
        left join ${products} on ${products.id} = (${invoiceItems.about} ->> 'productId')::uuid
        where ${invoiceItems.about} is not null
        group by 1, 2, 3
      )`,
    columns: {
      product: sql`name`,
      currency,
      sold: sql`coalesce(sold.sold, 0)`,
      stillActive: sql`coalesce(sold.active, 0)`,
      firstAmounts: money(sql`sold.amount`),
      invoiced: money(sql`invoiced.amount`),
    },
    from: sql`from sold
      full join invoiced using (product_id, name, currency)
      join ${currencies} on ${currencies.code} = currency
      order by ${currencies.code}, coalesce(invoiced.amount, 0) desc, product_id, name`,
  }),
  recurring: (question) => ({
    given: linesOf(question),
    columns: {
      source: sql`lines.source`,
      product: sql`lines.name`,
      currency,
      active: sql`count(*)`,
      monthly: money(sql`round(sum(lines.amount))`),
      share: shareOf(sql`sum(lines.amount)`, sql`sum(sum(lines.amount)) over (partition by ${currencies.code})`),
    },
    from: sql`from lines
      join ${currencies} on ${currencies.code} = lines.currency
      group by lines.source, lines.name, ${currencies.code}
      order by ${currencies.code}, sum(lines.amount) desc, lines.name`,
  }),
  recurring_months: (question) => ({
    given: sql`${linesOf(question)}, ${monthByMonth(question, monthlyFigures.recurring, sql`lines`)}`,
    columns: { month: sql`figures.month`, currency, monthly: money(sql`figures.amount`) },
    from: ofFigures,
  }),
  recurring_changes: (question) => {
    const isInPeriod = (day: AnyColumn) => sql`${day} between ${question.from} and ${question.until}`;
    const begun = {
      cycle: sql`coalesce(first.cycle, ${services.cycle})`,
      recurringAmount: sql`coalesce(first.amount, ${services.recurringAmount})`,
    };
    return {
      given: sql`${leaves(question)},
        moves (movement, source, name, currency, amount) as (
          select 'new', ${sourceOf(services)}, ${itemName}, ${customers.currency}, ${monthly(begun, itemTaxed, question)}
          from ${services}
          -- What it has become since is told by the changes of its plan.
          left join lateral (
            select ${upgrades.previousProductId} as product_id, ${upgrades.previousCycle} as cycle, ${upgrades.previousAmount} as amount
            from ${upgrades}
            where ${upgrades.serviceId} = ${services.id} and ${upgrades.appliedOn} is not null
            order by ${upgrades.appliedOn}, ${upgrades.id}
            limit 1
          ) as first on true
          left join ${products} on ${products.id} = coalesce(first.product_id, ${services.productId})
          join ${customers} on ${customers.id} = ${services.customerId}
          ${theirGroup}
          where ${isInPeriod(services.registeredOn)}
            and (${inArray(services.status, LiveServiceStatus.literals)} or ${services.terminatedOn} is not null)
          union all
          select 'new', 'domain', to_jsonb(${domains.extension}), ${customers.currency},
            ${due(priceOn(domains.nextInvoice), domainTaxed(question), question.relieved)} / (12 * ${domains.years})
          from ${domains}
          join ${customers} on ${customers.id} = ${domains.customerId}
          ${theirGroup}
          where ${isInPeriod(domains.registeredOn)}
            and (${inArray(domains.status, LiveDomainStatus.literals)} and ${domains.autoRenew} or ${domains.endedOn} is not null)
          union all
          select 'changed', ${sourceOf(services)}, ${products.name}, ${customers.currency}, ${changeOf(question)}
          from ${upgrades}
          join ${services} on ${services.id} = ${upgrades.serviceId}
          join ${products} on ${products.id} = ${upgrades.productId}
          join ${customers} on ${customers.id} = ${services.customerId}
          ${theirGroup}
          where ${isInPeriod(upgrades.appliedOn)}
          union all
          select 'ended', leaves.source, leaves.product, ${customers.currency}, -leaves.amount
          from leaves
          join ${customers} on ${customers.id} = leaves.customer_id
          where leaves.is_ended
        )`,
      columns: {
        movement: sql`moves.movement`,
        source: sql`moves.source`,
        product: sql`moves.name`,
        currency,
        items: sql`count(*)`,
        difference: money(sql`round(sum(moves.amount))`),
      },
      from: sql`from moves
        join ${currencies} on ${currencies.code} = moves.currency
        -- What is paid once changes nothing.
        where moves.amount is not null
        group by moves.movement, moves.source, moves.name, ${currencies.code}
        order by ${currencies.code}, array_position(array['new', 'changed', 'ended'], moves.movement),
          abs(sum(moves.amount)) desc, moves.name`,
    };
  },
  recurring_planned: (question) => ({
    given: sql`${leaves(question)},
      planned (customer_id, item, awaited, day, amount) as (
        select ${services.customerId}, ${named("Service", services.id, itemName)},
          case when ${invoices.status} = 'unpaid' then 'payment' when ${orders.status} = 'pending' then 'review' else 'setup' end,
          null::date, ${monthly(services, itemTaxed, question)}
        from ${services}
        left join ${products} on ${products.id} = ${services.productId}
        join ${customers} on ${customers.id} = ${services.customerId}
        ${theirGroup}
        left join ${orders} on ${orders.id} = ${services.orderId}
        left join ${invoices} on ${invoices.id} = ${orders.invoiceId}
        where ${services.status} = 'pending' and ${inArray(services.cycle, Recurring.literals)}
        union all
        select ${services.customerId}, ${named("Service", services.id, products.name)},
          case ${upgrades.starts} when 'renewal' then 'renewal' else 'payment' end, ${upgrades.startsOn}, ${changeOf(question)}
        from ${upgrades}
        join ${services} on ${services.id} = ${upgrades.serviceId}
        join ${products} on ${products.id} = ${upgrades.productId}
        join ${customers} on ${customers.id} = ${services.customerId}
        ${theirGroup}
        where ${upgrades.appliedOn} is null and ${upgrades.withdrawnOn} is null
          and ${inArray(services.status, LiveServiceStatus.literals)}
          -- One whose invoice was cancelled comes no more.
          and (${upgrades.starts} = 'renewal' or exists (
            select from ${invoiceItems}
            join ${invoices} on ${invoices.id} = ${invoiceItems.invoiceId}
            where ${invoiceItems.upgradeId} = ${upgrades.id} and ${invoiceItems.standing} = 'billed' and ${invoices.status} = 'unpaid'
          ))
        union all
        select leaves.customer_id, leaves.item, 'end', leaves.ending, -leaves.amount
        from leaves
        where not leaves.is_ended and leaves.amount is not null
      )`,
    columns: {
      customer: theCustomer,
      item: sql`planned.item`,
      awaited: sql`planned.awaited`,
      ending: sql`planned.day`,
      currency,
      difference: money(sql`round(planned.amount)`),
    },
    from: sql`from planned
      join ${customers} on ${customers.id} = planned.customer_id
      join ${currencies} on ${currencies.code} = ${customers.currency}
      order by planned.day nulls first, ${customers.id}, planned.item -> 'about' ->> 'id'`,
  }),
  forecast: (question) => {
    const start = sql`date_trunc('month', ${question.today}::date)::date`;
    const until = sql`(${start} + interval '12 months' - interval '1 day')::date`;
    return {
      given: sql`renewals as (
        select date_trunc('month', renewal.day)::date as month, ${customers.currency} as currency,
          ${due(services.recurringAmount, itemTaxed, question.relieved)} as amount
        from ${services}
        left join ${products} on ${products.id} = ${services.productId}
        join ${customers} on ${customers.id} = ${services.customerId}
        ${theirGroup}
        ${renewing(services.nextDue, every(services.cycle), until)}
        -- An add-on ends with the service that it is for.
        where ${isRecurring(services)}
          and not ${isOver(services.id, sql`renewal.day`)} and not ${isOver(services.parentId, sql`renewal.day`)}
          and (${services.completesOn} is null or renewal.day < ${services.completesOn})
          and (${services.endsOn} is null or renewal.day < ${services.endsOn})
        union all
        select date_trunc('month', renewal.day)::date, ${customers.currency},
          ${due(priceOn(sql`renewal.day`), domainTaxed(question), question.relieved)}
        from ${domains}
        join ${customers} on ${customers.id} = ${domains.customerId}
        ${theirGroup}
        ${renewing(domains.nextDue, sql`make_interval(years => ${domains.years})`, until)}
        where ${domains.status} = 'active' and ${domains.autoRenew}
      )`,
      columns: {
        month: sql`renewals.month`,
        currency,
        renewals: sql`count(*)`,
        expected: money(sql`round(sum(renewals.amount))`),
      },
      // What was due before this month is owed already, and among the unpaid invoices.
      from: sql`from renewals
        join ${currencies} on ${currencies.code} = renewals.currency
        where renewals.month >= ${start}
        group by renewals.month, ${currencies.code}
        order by renewals.month, ${currencies.code}`,
    };
  },
  renewals_received: (question) => ({
    // A renewal is billed from the day on which it is due. What an order has begun with is none.
    given: sql`paid as (
      select date_trunc('month', ${invoiceItems.periodStart})::date as month, ${customers.currency} as currency,
        sum(${invoiceItems.amount} - ${invoiceItems.credited}) as amount
      from ${invoiceItems}
      join ${invoices} on ${invoices.id} = ${invoiceItems.invoiceId}
      join ${customers} on ${customers.id} = ${invoices.customerId}
      where ${invoices.paidOn} is not null and ${invoiceItems.standing} = 'billed' and not ${invoiceItems.moves}
        and ${inArray(invoiceItems.kind, ["service", "promo", "domain_renew", "domain_extra"])}
        and ${invoiceItems.periodStart} >= date_trunc('month', ${question.from}::date)
        and not exists (select from ${orders} where ${orders.invoiceId} = ${invoices.id})
      group by 1, 2
    )`,
    columns: {
      month: monthlyFigures.month,
      currency,
      expected: money(sql`${monthlyFigures.expected}`),
      received: money(sql`paid.amount`),
      share: shareOf(sql`coalesce(paid.amount, 0)`, monthlyFigures.expected),
    },
    from: sql`from ${monthlyFigures}
      join ${currencies} on ${currencies.code} = ${monthlyFigures.currency}
      left join paid on paid.month = ${monthlyFigures.month} and paid.currency = ${currencies.code}
      where ${isIn(monthlyFigures.month, question)} and ${monthlyFigures.expected} is not null
      order by ${monthlyFigures.month}, ${currencies.code}`,
  }),
  year_on_year: (question) => {
    const before = yearBefore(question);
    const paidMonth = sql`date_trunc('month', ${transactions.paidOn})::date`;
    const theirs = (table: typeof transactions | typeof orders) =>
      sql`join ${customers} on ${customers.id} = ${table.customerId}`;
    return {
      given: sql`${months(question)},
        facts (month, currency, net, net_before, joined, joined_before, placed, placed_before) as (
          select ${paidMonth}, ${customers.currency}, ${transactions.amount} - ${transactions.fee}, 0, 0, 0, 0, 0
          from ${transactions} ${theirs(transactions)}
          where not ${transactions.isPast} and ${transactions.paidOn} between ${question.from} and ${question.until}
          union all
          select ${later(paidMonth)}, ${customers.currency}, 0, ${transactions.amount} - ${transactions.fee}, 0, 0, 0, 0
          from ${transactions} ${theirs(transactions)}
          where not ${transactions.isPast} and ${transactions.paidOn} between ${before.from} and ${before.until}
          union all
          select ${monthOf(customers.createdAt, question)}, ${customers.currency}, 0, 0, 1, 0, 0, 0
          from ${customers} where ${within(customers.createdAt, question)}
          union all
          select ${later(monthOf(customers.createdAt, question))}, ${customers.currency}, 0, 0, 0, 1, 0, 0
          from ${customers} where ${within(customers.createdAt, before)}
          union all
          select ${monthOf(orders.createdAt, question)}, ${customers.currency}, 0, 0, 0, 0, 1, 0
          from ${orders} ${theirs(orders)} where ${within(orders.createdAt, question)}
          union all
          select ${later(monthOf(orders.createdAt, question))}, ${customers.currency}, 0, 0, 0, 0, 0, 1
          from ${orders} ${theirs(orders)} where ${within(orders.createdAt, before)}
        )`,
      columns: {
        month: sql`month`,
        currency,
        net: money(sql`sum(facts.net)`),
        netYearBefore: money(sql`sum(facts.net_before)`),
        newCustomers: sql`coalesce(sum(facts.joined), 0)`,
        newCustomersYearBefore: sql`coalesce(sum(facts.joined_before), 0)`,
        orders: sql`coalesce(sum(facts.placed), 0)`,
        ordersYearBefore: sql`coalesce(sum(facts.placed_before), 0)`,
      },
      from: sql`from months
        cross join (select distinct currency from facts) as used
        join ${currencies} on ${currencies.code} = used.currency
        left join facts using (month, currency)
        group by month, ${currencies.code}
        order by month, ${currencies.code}`,
    };
  },
  taxes: (question) => ({
    given: charged(question),
    columns: {
      month: sql`charged.month`,
      tax: newest(sql`charged.name`),
      rate: sql`charged.rate`,
      currency,
      ...theirTaxes,
    },
    from: sql`from charged
      join ${currencies} on ${currencies.code} = charged.currency
      group by charged.month, charged.own_name, charged.rate, ${currencies.code}
      order by charged.month, charged.own_name, charged.rate, ${currencies.code}`,
  }),
  tax_by_country: (question) => ({
    given: charged(question),
    columns: { country: sql`charged.country`, rate: sql`charged.rate`, currency, ...theirTaxes },
    from: sql`from charged
      join ${currencies} on ${currencies.code} = charged.currency
      where not charged.reverse_charge
      group by charged.country, charged.rate, ${currencies.code}
      order by charged.country, charged.rate desc, ${currencies.code}`,
  }),
  reverse_charge: (question) => ({
    given: charged(question),
    columns: {
      customer: named(
        "Customer",
        sql`charged.customer_id`,
        newest(sql`coalesce(nullif(charged.buyer ->> 'company', ''), charged.buyer ->> 'name')`),
      ),
      vatNumber: sql`charged.number`,
      country: sql`charged.country`,
      currency,
      ...Struct.pick(theirTaxes, ["invoices", "base"]),
    },
    from: sql`from charged
      join ${currencies} on ${currencies.code} = charged.currency
      where charged.reverse_charge
      group by charged.customer_id, charged.number, charged.country, ${currencies.code}
      order by charged.number, charged.country, ${currencies.code}`,
  }),
  tax_documents: (question) => ({
    given: charged(question),
    columns: {
      document: named("Invoice", sql`charged.invoice_id`, sql`charged.document`),
      customer: theCustomer,
      day: sql`charged.day`,
      country: sql`charged.country`,
      rate: sql`charged.rate`,
      currency,
      base: money(sql`charged.base`),
      charged: money(sql`charged.amount`),
    },
    from: sql`from charged
      join ${customers} on ${customers.id} = charged.customer_id
      join ${currencies} on ${currencies.code} = charged.currency
      order by charged.day desc, charged.invoice_id desc, charged.document, charged.rate desc`,
  }),
  debtors: ({ today }) => {
    const between = (from: number, until: number) =>
      money(sql`sum(${outstanding}) filter (where ${lateBy(today)} between ${from}::int and ${until}::int)`);
    return {
      columns: {
        customer: theCustomer,
        currency,
        notDue: money(sql`sum(${outstanding}) filter (where ${lateBy(today)} <= 0)`),
        upTo30: between(1, 30),
        upTo60: between(31, 60),
        upTo90: between(61, 90),
        over90: money(sql`sum(${outstanding}) filter (where ${lateBy(today)} > 90)`),
        outstanding: money(sql`sum(${outstanding})`),
      },
      from: sql`from ${invoices}
        join ${customers} on ${customers.id} = ${invoices.customerId}
        join ${currencies} on ${currencies.code} = ${customers.currency}
        where ${invoices.status} = 'unpaid'
        group by ${customers.id}, ${customers.name}, ${currencies.code}
        order by ${worth(sql`sum(${outstanding})`)} desc, ${customers.id}`,
    };
  },
  unpaid_invoices: ({ today, zone }) => ({
    columns: {
      invoice: named("Invoice", invoices.id, sql`coalesce(${invoices.number}, ${invoices.proforma})`),
      customer: theCustomer,
      dueOn: invoices.dueOn,
      daysLate: sql`case when ${lateBy(today)} > 0 then ${lateBy(today)} end`,
      notices: invoices.overdueNotices,
      remindedOn: sql`(
        select ${dayOf(sql`max(${emailLogs.sentAt})`, { zone })} from ${emailLogs}
        where ${emailLogs.customerId} = ${invoices.customerId}
          and ${inArray(emailLogs.message, ["InvoiceReminder", "PaymentReminder", "InvoiceOverdue"])}
          and ${emailLogs.names} ? ${invoices.id}::text
      )`,
      currency,
      outstanding: money(outstanding),
      // The rules of the daily work say it, which are no query (see `withNext` in Reports.ts).
      nextOn: sql`null`,
      nextStep: sql`null`,
    },
    from: sql`from ${invoices}
      join ${customers} on ${customers.id} = ${invoices.customerId}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      where ${invoices.status} = 'unpaid'
      order by ${invoices.dueOn}, ${invoices.id}`,
  }),
  aging: ({ today }) => ({
    given: sql`ages (place, age) as (values ${sql.join(
      Array.map(Age.literals, (age, place) => sql`(${place}::int, ${age}::text)`),
      sql`, `,
    )}),
      unpaid as (
        select case when days <= 0 then 0 when days <= 90 then (days + 29) / 30 else 4 end as place, currency, amount
        from (
          select ${lateBy(today)} as days, ${customers.currency} as currency, ${outstanding} as amount
          from ${invoices}
          join ${customers} on ${customers.id} = ${invoices.customerId}
          where ${invoices.status} = 'unpaid'
        ) as open
      )`,
    columns: {
      age: sql`ages.age`,
      currency,
      invoices: sql`count(unpaid.amount)`,
      outstanding: money(sql`sum(unpaid.amount)`),
    },
    from: sql`from ages
      cross join (select distinct currency from unpaid) as used
      join ${currencies} on ${currencies.code} = used.currency
      left join unpaid using (place, currency)
      group by place, ages.age, ${currencies.code}
      order by place, ${currencies.code}`,
  }),
  overdue_months: (question) => ({
    given: sql`${overdueOf(question)}, ${monthByMonth(question, monthlyFigures.overdue, sql`overdue`)}`,
    columns: { month: sql`figures.month`, currency, overdue: money(sql`figures.amount`) },
    from: ofFigures,
  }),
  customers: (question) => ({
    given: sql`${months(question)},
      joined as (
        select ${monthOf(customers.createdAt, question)} as month, count(*) as customers,
          count(*) filter (where exists (
            select from ${services} where ${services.customerId} = ${customers.id} and ${inArray(services.status, RunningServiceStatus.literals)}
          )) as served
        from ${customers}
        where ${within(customers.createdAt, question)}
        group by 1
      ),
      placed as (
        select ${monthOf(orders.createdAt, question)} as month, count(*) as orders
        from ${orders}
        where ${within(orders.createdAt, question)}
        group by 1
      )`,
    columns: {
      month: sql`month`,
      newCustomers: sql`coalesce(joined.customers, 0)`,
      withService: sql`coalesce(joined.served, 0)`,
      orders: sql`coalesce(placed.orders, 0)`,
    },
    from: sql`from months left join joined using (month) left join placed using (month) order by month`,
  }),
  countries: () => {
    const country = sql`${customers.address} ->> 'country'`;
    return {
      given: sql`running as (
        select ${services.customerId} as customer_id, count(*) as services
        from ${services}
        where ${services.parentId} is null and ${inArray(services.status, RunningServiceStatus.literals)}
        group by 1
      )`,
      columns: {
        country,
        customers: sql`count(*)`,
        withService: sql`count(running.customer_id)`,
        services: sql`coalesce(sum(running.services), 0)`,
      },
      from: sql`from ${customers}
        left join running on running.customer_id = ${customers.id}
        where ${inArray(customers.status, OpenCustomerStatus.literals)}
        group by ${country} order by count(running.customer_id) desc, count(*) desc, ${country} nulls last`,
    };
  },
  origins: (question) => ({
    given: sql`asked as (select ${fields.id} as id, ${fields.shape} as shape from ${fields} where ${fields.origin}),
      answered as (
        select ${monthOf(customers.createdAt, question)} as month, ${originOf(sql`asked.shape`, fieldValues.value)} as origin
        from ${customers}
        cross join asked
        left join ${fieldValues} on ${fieldValues.fieldId} = asked.id and ${fieldValues.customerId} = ${customers.id}
        where ${within(customers.createdAt, question)} and ${customers.status} <> 'erased'
      )`,
    columns: { month: sql`month`, origin: sql`origin`, customers: sql`count(*)` },
    from: sql`from answered group by month, origin
      order by month, origin ->> '_tag' = 'None', count(*) desc, origin::text`,
  }),
  lifetimes: () => ({
    given: sql`lives (source, name, cycle, is_live, began, ended) as (
      select ${sourceOf(services)}, ${itemName},
        to_jsonb(${services.cycle}), ${inArray(services.status, LiveServiceStatus.literals)},
        ${services.registeredOn}, ${services.terminatedOn}
      from ${services}
      left join ${products} on ${products.id} = ${services.productId}
      where ${inArray(services.status, LiveServiceStatus.literals)}
        or ${inArray(services.status, ["terminated", "cancelled"])} and ${services.terminatedOn} is not null
      union all
      select 'domain', to_jsonb(${domains.extension}), to_jsonb(${domains.years}),
        ${inArray(domains.status, LiveDomainStatus.literals)}, ${domains.registeredOn},
        least(${domains.endedOn}, ${domains.expiresOn})
      from ${domains}
      where ${inArray(domains.status, LiveDomainStatus.literals)}
        or ${inArray(domains.status, ["expired", "cancelled", "transferred_away"])} and ${domains.endedOn} is not null
    ),
    lived as (
      select *, greatest(lives.ended - lives.began, 0) / ${daysInMonth} as months from lives
    )`,
    columns: {
      source: sql`lived.source`,
      product: sql`lived.name`,
      cycle: sql`lived.cycle`,
      live: sql`count(*) filter (where lived.is_live)`,
      ended: sql`count(*) filter (where not lived.is_live)`,
      averageMonths: sql`round(avg(lived.months) filter (where not lived.is_live), 1)`,
      medianMonths: sql`round((percentile_cont(0.5) within group (order by lived.months)
        filter (where not lived.is_live))::numeric, 1)`,
    },
    from: sql`from lived group by lived.source, lived.name, lived.cycle
      order by array_position(array['product', 'addon', 'domain'], lived.source), count(*) desc, lived.name::text,
        lived.cycle::text`,
  }),
  top_customers: (question) => ({
    given: movements(question),
    columns: {
      customer: theCustomer,
      email: customers.email,
      currency,
      payments: flows.payments,
      net: money(sql`sum(movements.amount)`),
    },
    from: sql`from movements
      join ${customers} on ${customers.id} = movements.customer_id
      join ${currencies} on ${currencies.code} = movements.currency
      group by ${customers.id}, ${customers.name}, ${customers.email}, ${currencies.code}
      order by ${worth(sql`sum(movements.amount)`)} desc, ${customers.id}
      limit 100`,
  }),
  credit: () => ({
    columns: { customer: theCustomer, email: customers.email, currency, credit: money(sql`${customers.credit}`) },
    from: sql`from ${customers}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      where ${customers.credit} > 0
      order by ${worth(sql`${customers.credit}`)} desc, ${customers.id}`,
  }),
  promotions: (question) => ({
    columns: {
      code: promotions.code,
      currency,
      orders: sql`count(*)`,
      ordered: money(sql`sum(${orders.total})`),
    },
    from: sql`from ${orders}
      join ${promotions} on ${promotions.id} = ${orders.promotionId}
      join ${customers} on ${customers.id} = ${orders.customerId}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      where ${orders.status} in ('pending', 'active') and ${within(orders.createdAt, question)}
      group by ${promotions.id}, ${currencies.code}
      order by count(*) desc, ${promotions.code}, ${currencies.code}`,
  }),
  affiliates: () => ({
    columns: {
      customer: theCustomer,
      email: customers.email,
      currency,
      visitors: sql`(select coalesce(sum(${affiliateVisits.visitors}), 0) from ${affiliateVisits}
        where ${affiliateVisits.affiliateId} = ${affiliates.id})`,
      // What is added to a service was not brought by itself.
      referrals: sql`(select count(*) from ${referrals} left join ${services} on ${services.id} = ${referrals.serviceId}
        where ${referrals.affiliateId} = ${affiliates.id} and ${services.parentId} is null)`,
      earned: money(sql`earned.amount`),
      paidOut: money(
        sql`(select sum(${payouts.amount}) from ${payouts} where ${payouts.affiliateId} = ${affiliates.id})`,
      ),
    },
    from: sql`from ${affiliates}
      join ${customers} on ${customers.id} = ${affiliates.customerId}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      cross join lateral (
        select coalesce(sum(${commissions.amount}), 0) as amount
        from ${commissions}
        where ${commissions.affiliateId} = ${affiliates.id} and not ${commissions.reversed}
      ) as earned
      order by ${worth(sql`earned.amount`)} desc, ${affiliates.id}`,
  }),
  leaving: (question) => ({
    given: leaves(question),
    columns: {
      customer: theCustomer,
      item: sql`leaves.item`,
      startedOn: sql`leaves.started`,
      requestedOn: sql`leaves.requested`,
      ending: sql`leaves.ending`,
      cause: sql`leaves.cause`,
      reason: sql`leaves.reason`,
      isEnded: sql`leaves.is_ended`,
      currency,
      monthly: sql`case when leaves.amount is not null then ${money(sql`round(leaves.amount)`)} end`,
    },
    from: sql`from leaves
      join ${customers} on ${customers.id} = leaves.customer_id
      join ${currencies} on ${currencies.code} = ${customers.currency}
      order by leaves.ending desc, ${customers.id}, leaves.item -> 'about' ->> 'id'`,
  }),
  expiring: (question) => {
    const { today } = question;
    /** The invoice for the renewal, as long as it is not paid. */
    const owed = sql`(
      select ${named("Invoice", invoices.id, invoices.number)}
      from ${invoiceItems}
      join ${invoices} on ${invoices.id} = ${invoiceItems.invoiceId}
      where ${invoiceItems.domainId} = ${domains.id} and ${invoiceItems.standing} = 'billed' and ${invoices.status} = 'unpaid'
      order by ${invoices.id} desc
      limit 1
    )`;
    const cardEnds = sql`(to_date(${payMethods.expires}, 'YYYY-MM') + interval '1 month' - interval '1 day')::date`;
    return {
      given: sql`ends as (
        select ${named("Domain", domains.id, domains.name)} as item, ${domains.customerId} as customer_id, 'domain' as kind,
          ${domains.expiresOn} as day, ${domains.autoRenew} as renews, owed.invoice,
          (select ${dayOf(sql`max(${domainNotices.createdAt})`, question)} from ${domainNotices}
            where ${domainNotices.domainId} = ${domains.id} and ${domainNotices.expiresOn} = ${domains.expiresOn}) as told
        from ${domains}
        cross join lateral (select ${owed} as invoice) as owed
        where ${and(
          inArray(domains.status, LiveDomainStatus.literals),
          lt(domains.expiresOn, CalendarDate.addDays(today, 31)),
        )} and (not ${domains.autoRenew} or owed.invoice is not null)
        union all
        select jsonb_build_object('name', ${payMethods.label}, 'about', null), ${payMethods.customerId}, 'card', ${cardEnds}, null, null, null
        from ${payMethods}
        where ${payMethods.expires} is not null and ${cardEnds} < ${CalendarDate.addMonths(today, 2, 1)}
      )`,
      columns: {
        item: sql`ends.item`,
        customer: theCustomer,
        kind: sql`ends.kind`,
        expiresOn: sql`ends.day`,
        autoRenew: sql`ends.renews`,
        invoice: sql`ends.invoice`,
        toldOn: sql`ends.told`,
      },
      from: sql`from ends
        join ${customers} on ${customers.id} = ends.customer_id
        where ${inArray(customers.status, OpenCustomerStatus.literals)}
        order by ends.day, ends.item ->> 'name', ${customers.id}`,
    };
  },
  causes: (question) => ({
    given: leaves(question),
    columns: { cause: sql`leaves.cause`, items: sql`count(*)` },
    from: sql`from leaves group by leaves.cause order by leaves.cause is null, count(*) desc, leaves.cause`,
  }),
  churn: (question) => {
    const isInMonth = sql`lives.ended < months.month + interval '1 month'`;
    return {
      given: sql`${months(question)},
        lives (began, ended) as (
          select ${services.registeredOn}, ${services.terminatedOn}
          from ${services}
          where ${services.parentId} is null and (${inArray(services.status, LiveServiceStatus.literals)}
            or ${inArray(services.status, ["terminated", "cancelled"])} and ${services.terminatedOn} is not null)
          union all
          select ${domains.registeredOn}, ${domains.endedOn}
          from ${domains}
          where ${inArray(domains.status, LiveDomainStatus.literals)}
            or ${inArray(domains.status, ["expired", "cancelled", "transferred_away"])} and ${domains.endedOn} is not null
        )`,
      columns: {
        month: sql`months.month`,
        atStart: sql`count(lives.began)`,
        ended: sql`count(*) filter (where ${isInMonth})`,
        share: shareOf(sql`count(*) filter (where ${isInMonth})`, sql`count(lives.began)`),
      },
      from: sql`from months
        left join lives on lives.began < months.month and (lives.ended is null or lives.ended >= months.month)
        group by months.month
        order by months.month`,
    };
  },
  domains: ({ today }) => ({
    columns: {
      domain: domains.name,
      customer: theCustomer,
      registrar: domains.registrar,
      expiresOn: domains.expiresOn,
      autoRenew: domains.autoRenew,
    },
    from: sql`from ${domains}
      join ${customers} on ${customers.id} = ${domains.customerId}
      where ${and(
        inArray(domains.status, LiveDomainStatus.literals),
        lt(domains.expiresOn, CalendarDate.addDays(today, 60)),
      )}
      order by ${domains.expiresOn}, ${domains.name}`,
  }),
  daily: (question) => ({
    given: sql`days as (
        select generate_series(${question.from}::date, ${question.until}::date, interval '1 day')::date as day
      ),
      events (day, kind) as (
        select ${dayOf(orders.createdAt, question)}, 'placed' from ${orders} where ${within(orders.createdAt, question)}
        union all
        select ${dayOf(activities.createdAt, question)}, 'accepted' from ${activities}
        where ${activities.activity} ->> '_tag' = 'OrderAccepted' and ${within(activities.createdAt, question)}
        union all
        select ${invoices.issuedOn}, 'issued' from ${invoices}
        where ${invoices.status} <> 'draft' and ${invoices.past} is null
          and ${invoices.issuedOn} between ${question.from} and ${question.until}
        union all
        select ${invoices.paidOn}, 'paid' from ${invoices}
        where ${invoices.past} is distinct from 'settled' and ${invoices.paidOn} between ${question.from} and ${question.until}
        union all
        select ${dayOf(tickets.createdAt, question)}, 'opened' from ${tickets} where ${within(tickets.createdAt, question)}
        union all
        select answered.day, 'answered' from (
          select distinct ${dayOf(ticketReplies.createdAt, question)} as day, ${ticketReplies.ticketId}
          from ${ticketReplies}
          where ${ticketReplies.author} = 'staff' and not ${ticketReplies.internal}
            and ${within(ticketReplies.createdAt, question)}
        ) as answered
        union all
        select ${dayOf(cancelRequests.createdAt, question)}, 'cancellation' from ${cancelRequests}
        where ${within(cancelRequests.createdAt, question)} and ${cancelRequests.withdrawnOn} is null
      )`,
    columns: {
      day: sql`day`,
      newOrders: sql`count(*) filter (where events.kind = 'placed')`,
      acceptedOrders: sql`count(*) filter (where events.kind = 'accepted')`,
      invoicesIssued: sql`count(*) filter (where events.kind = 'issued')`,
      invoicesPaid: sql`count(*) filter (where events.kind = 'paid')`,
      ticketsOpened: sql`count(*) filter (where events.kind = 'opened')`,
      ticketsAnswered: sql`count(*) filter (where events.kind = 'answered')`,
      cancellations: sql`count(*) filter (where events.kind = 'cancellation')`,
    },
    from: sql`from days left join events using (day) group by day order by day`,
  }),
  domain_notices: (question) => ({
    columns: {
      domain: domains.name,
      customer: theCustomer,
      expiresOn: domainNotices.expiresOn,
      daysFromExpiry: domainNotices.days,
      recipient: emailLogs.recipient,
      sentOn: dayOf(emailLogs.sentAt, question),
    },
    from: sql`from ${domainNotices}
      join ${domains} on ${domains.id} = ${domainNotices.domainId}
      join ${customers} on ${customers.id} = ${domains.customerId}
      left join ${emailLogs} on ${emailLogs.mailId} = ${domainNotices.mailId}
      where ${within(domainNotices.createdAt, question)}
      order by ${domainNotices.id}, ${emailLogs.recipient}`,
  }),
  suspended: () => ({
    columns: {
      since: services.suspendedOn,
      customer: theCustomer,
      product: itemName,
      domain: services.domain,
      reason: services.suspension,
    },
    from: sql`from ${services}
      join ${customers} on ${customers.id} = ${services.customerId}
      left join ${products} on ${products.id} = ${services.productId}
      where ${services.status} = 'suspended'
      order by ${services.suspendedOn} nulls first, ${services.id}`,
  }),
  credit_given: (question) => ({
    columns: {
      day: dayOf(creditEntries.createdAt, question),
      customer: theCustomer,
      reason: creditEntries.reason,
      currency,
      amount: money(sql`${creditEntries.amount}`),
    },
    from: sql`from ${creditEntries}
      join ${customers} on ${customers.id} = ${creditEntries.customerId}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      where ${creditEntries.amount} > 0 and ${isOwnCredit} and ${within(creditEntries.createdAt, question)}
      order by ${creditEntries.createdAt}, ${creditEntries.id}`,
  }),
  hosted_domains: (question) => ({
    columns: {
      domain: hostedLooks.domain,
      customer: theCustomer,
      server: named("Server", servers.id, servers.name),
      leading: hostedLooks.leading,
      addresses: sql`array_to_string(array(select jsonb_array_elements_text(${looks.addresses})), ' ')`,
      certificate: looks.certificateState,
      issuer: sql`${looks.certificate}->>'issuer'`,
      validUntil: dayOf(sql`(${looks.certificate}->>'validUntil')::timestamptz`, question),
      checkedOn: dayOf(looks.checkedAt, question),
    },
    // What leads elsewhere comes first, then the certificates that need care.
    from: sql`from ${hostedLooks}
      join ${looks} on ${looks.name} = ${hostedLooks.domain}
      join ${services} on ${services.id} = ${hostedLooks.serviceId}
      join ${customers} on ${customers.id} = ${services.customerId}
      left join ${servers} on ${servers.id} = ${services.serverId}
      order by ${hostedLooks.leading} = 'here', ${looks.certificateState} = 'valid', ${hostedLooks.domain}`,
  }),
  /**
   * The services of each server, and what they bring in a month against what
   * it costs, in the currency of the operator. How many it needs to earn that
   * is told by what each brings on average, as it has them now.
   */
  servers: (question) => {
    const running = sql`count(*) filter (where ${inArray(services.status, RunningServiceStatus.literals)})`;
    const income = sql`(coalesce(income.worth, 0) * 10::float8 ^ ${currencies.decimals})`;
    const cost = servers.monthlyCost;
    const margin = sql`(round(${income}) - ${cost})`;
    const ifCostly = (value: SQL) => sql`case when ${cost} is not null then ${value} end`;
    return {
      given: sql`${hosted(question)},
        income as (select server_id, sum(worth) as worth from hosted group by server_id)`,
      columns: {
        server: named("Server", servers.id, servers.name),
        module: servers.module,
        active: running,
        suspended: sql`count(*) filter (where ${services.status} = 'suspended')`,
        pending: sql`count(*) filter (where ${services.status} = 'pending')`,
        limit: servers.maxAccounts,
        income: money(sql`round(${income})`),
        cost: ifCostly(money(sql`${cost}`)),
        margin: ifCostly(money(margin)),
        marginShare: shareOf(margin, income),
        breakEven: sql`ceil((${cost} * ${running} / nullif(${income}, 0))::numeric)`,
        marginFull: sql`case when ${servers.maxAccounts} is not null and ${running} > 0 then ${ifCostly(
          money(sql`round(${income} / nullif(${running}, 0) * ${servers.maxAccounts}) - ${cost}`),
        )} end`,
      },
      from: sql`from ${servers}
        join ${currencies} on ${currencies.isDefault}
        left join ${services} on ${services.serverId} = ${servers.id}
        left join income on income.server_id = ${servers.id}
        group by ${servers.id}, ${currencies.code}, income.worth
        order by ${servers.name}, ${servers.id}`,
    };
  },
  server_products: (question) => ({
    given: hosted(question),
    columns: {
      server: named("Server", servers.id, servers.name),
      product: sql`hosted.product`,
      active: sql`count(*) filter (where hosted.status in ${RunningServiceStatus.literals})`,
      suspended: sql`count(*) filter (where hosted.status = 'suspended')`,
      income: money(sql`round(sum(hosted.worth) * 10::float8 ^ ${currencies.decimals})`),
    },
    from: sql`from hosted
      join ${servers} on ${servers.id} = hosted.server_id
      join ${currencies} on ${currencies.isDefault}
      group by ${servers.id}, hosted.product, ${currencies.code}
      order by ${servers.name}, ${servers.id}, sum(hosted.worth) desc nulls last, hosted.product`,
  }),
  /** What each running service used when it was last asked, in the last week, the fullest first. */
  usage: ({ today }) => ({
    given: sql`latest as (
      select distinct on (${usageDays.serviceId}) ${usageDays.serviceId}, ${usageDays.day},
        max(${usageDays.amount}) filter (where ${usageDays.metric} = 'disk') as disk_megabytes,
        max(${usageDays.quota}) filter (where ${usageDays.metric} = 'disk') as disk_limit,
        max(${usageDays.counter}) filter (where ${usageDays.metric} = 'traffic') as traffic_megabytes,
        max(${usageDays.quota}) filter (where ${usageDays.metric} = 'traffic') as traffic_limit
      from ${usageDays}
      where ${usageDays.day} >= ${CalendarDate.addDays(today, -7)}
      group by ${usageDays.serviceId}, ${usageDays.day}
      order by ${usageDays.serviceId}, ${usageDays.day} desc
    )`,
    columns: {
      customer: theCustomer,
      product: products.name,
      domain: services.domain,
      server: named("Server", servers.id, servers.name),
      day: sql`latest.day`,
      disk: sql`latest.disk_megabytes`,
      diskShare: shareOf(sql`latest.disk_megabytes`, sql`latest.disk_limit`),
      traffic: sql`latest.traffic_megabytes`,
      trafficShare: shareOf(sql`latest.traffic_megabytes`, sql`latest.traffic_limit`),
    },
    from: sql`from latest
      join ${services} on ${services.id} = latest.service_id
      join ${customers} on ${customers.id} = ${services.customerId}
      join ${products} on ${products.id} = ${services.productId}
      left join ${servers} on ${servers.id} = ${services.serverId}
      where ${inArray(services.status, RunningServiceStatus.literals)}
      order by greatest(
        ${shareOf(sql`latest.disk_megabytes`, sql`latest.disk_limit`)},
        ${shareOf(sql`latest.traffic_megabytes`, sql`latest.traffic_limit`)}
      ) desc nulls last, latest.disk_megabytes desc nulls last, ${services.id}`,
  }),
  support: (question) => ({
    columns: {
      department: departments.name,
      tickets: sql`count(*)`,
      stillOpen,
      firstReplyHours,
      useful: shareOf(sql`sum(answers.useful)`, sql`sum(answers.judged)`),
      rating,
    },
    from: sql`${ticketsOf(question)}
      group by ${departments.id}
      order by ${departments.position}, ${departments.id}`,
  }),
  reply_days: (question) => ({
    given: sql`written as (
      select extract(isodow from ${tickets.createdAt} at time zone ${question.zone})::int as weekday,
        extract(epoch from (
          select min(${ticketReplies.createdAt}) from ${ticketReplies}
          where ${ticketReplies.ticketId} = ${tickets.id}
            and ${ticketReplies.author} = 'staff' and not ${ticketReplies.internal}
        ) - ${tickets.createdAt}) as waited
      from ${tickets}
      where ${within(tickets.createdAt, question)}
    )`,
    columns: {
      weekday: sql`weekday`,
      tickets: sql`count(written.weekday)`,
      firstReplyHours: sql`round((percentile_cont(0.5) within group (order by written.waited) / 3600)::numeric, 1)`,
    },
    from: sql`from generate_series(1, 7) as days (weekday) left join written using (weekday) group by weekday order by weekday`,
  }),
  tags: (question) => ({
    columns: { tag: sql`tag`, tickets: sql`count(*)`, stillOpen },
    from: sql`from ${tickets}
      join ${ticketStatuses} on ${ticketStatuses.id} = ${tickets.status}
      cross join lateral jsonb_array_elements_text(${tickets.tags}) as tag
      where ${within(tickets.createdAt, question)}
      group by tag
      order by count(*) desc, tag`,
  }),
  answers: (question) => ({
    columns: {
      month: sql`answered.month`,
      administrator: admins.name,
      answers: sql`count(*)`,
      tickets: sql`count(distinct answered.ticket_id)`,
    },
    from: sql`from (
        select ${monthOf(ticketReplies.createdAt, question)} as month, ${ticketReplies.adminId} as admin_id,
          ${ticketReplies.ticketId} as ticket_id
        from ${ticketReplies}
        where ${ticketReplies.author} = 'staff' and not ${ticketReplies.internal}
          and ${within(ticketReplies.createdAt, question)}
      ) as answered
      join ${admins} on ${admins.id} = answered.admin_id
      group by answered.month, ${admins.id}
      order by answered.month, count(*) desc, ${admins.id}`,
  }),
  scores: (question) => ({
    columns: {
      administrator: admins.name,
      opinions: sql`count(*)`,
      rating: sql`round(avg(${ticketScores.score}), 1)`,
    },
    from: sql`from ${ticketScores}
      join ${ticketOpinions} on ${ticketOpinions.ticketId} = ${ticketScores.ticketId}
      join ${admins} on ${admins.id} = ${ticketScores.adminId}
      where ${within(ticketOpinions.createdAt, question)}
      group by ${admins.id}
      order by avg(${ticketScores.score}) desc, count(*) desc, ${admins.id}`,
  }),
  opinions: (question) => ({
    columns: {
      givenOn: dayOf(ticketOpinions.createdAt, question),
      ticket: named("Ticket", tickets.id, tickets.number),
      customer: theWriter,
      rating: sql`(select round(avg(${ticketScores.score}), 1) from ${ticketScores}
        where ${ticketScores.ticketId} = ${tickets.id})`,
      comment: ticketOpinions.comment,
    },
    from: sql`from ${ticketOpinions}
      join ${tickets} on ${tickets.id} = ${ticketOpinions.ticketId}
      left join ${customers} on ${customers.id} = ${tickets.customerId}
      where ${within(ticketOpinions.createdAt, question)}
      order by ${ticketOpinions.createdAt} desc, ${tickets.id}`,
  }),
  turned_away: ({ from, until }) => ({
    given: sql`days as (select generate_series(${from}::date, ${until}::date, interval '1 day')::date as day)`,
    columns: { day: sql`days.day`, ...defences, attempts },
    from: sql`from days left join ${turnedAway} on ${turnedAway.day} = days.day group by days.day order by days.day`,
  }),
  turned_away_countries: (question) => ({
    given: placed(question),
    columns: {
      country: sql`place`,
      networks: sql`count(distinct ${turnedAway.network}) filter (where ${turnedAway.times} > 0)`,
      attempts,
      ...defences,
    },
    from: sql`${fromPlaces(question)} group by place having ${attempts} > 0 order by ${attempts} desc, place nulls last`,
  }),
  turned_away_networks: (question) => ({
    given: placed(question),
    columns: {
      network: turnedAway.network,
      country: sql`place`,
      attempts,
      ...defences,
      lastOn: sql`max(${turnedAway.day})`,
    },
    from: sql`${fromPlaces(question)} group by ${turnedAway.network}, place having ${attempts} > 0 order by ${attempts} desc, ${turnedAway.network} nulls last`,
  }),
  low_scores: (question) => ({
    columns: {
      givenOn: dayOf(ticketOpinions.createdAt, question),
      ticket: named("Ticket", tickets.id, tickets.number),
      customer: theWriter,
      administrator: admins.name,
      score: ticketScores.score,
      comment: ticketOpinions.comment,
      answer: sql`answered.message`,
    },
    from: sql`from ${ticketScores}
      join ${ticketOpinions} on ${ticketOpinions.ticketId} = ${ticketScores.ticketId}
      join ${tickets} on ${tickets.id} = ${ticketScores.ticketId}
      left join ${customers} on ${customers.id} = ${tickets.customerId}
      join ${admins} on ${admins.id} = ${ticketScores.adminId}
      left join lateral (
        select ${ticketReplies.message} as message
        from ${ticketReplies}
        where ${ticketReplies.ticketId} = ${ticketScores.ticketId} and ${ticketReplies.adminId} = ${ticketScores.adminId}
          and ${ticketReplies.author} = 'staff' and not ${ticketReplies.internal}
          and ${ticketReplies.createdAt} <= ${ticketOpinions.createdAt}
        order by ${ticketReplies.createdAt} desc, ${ticketReplies.id} desc
        limit 1
      ) as answered on true
      where ${ticketScores.score} <= 2 and ${within(ticketOpinions.createdAt, question)}
      order by ${ticketOpinions.createdAt} desc, ${tickets.id}, ${admins.id}`,
  }),
  projects: (question) => ({
    columns: {
      project: named("Project", projects.id, projects.title),
      customer: theCustomer,
      responsible: admins.name,
      createdOn: dayOf(projects.createdAt, question),
      dueOn: projects.dueOn,
      isDone: sql`${projectStatuses.meaning} = 'done'`,
      tasks: sql`(select count(*) from ${projectTasks} where ${projectTasks.projectId} = ${projects.id})`,
      tasksDone: sql`(select count(*) from ${projectTasks}
        where ${projectTasks.projectId} = ${projects.id} and ${projectTasks.doneAt} is not null)`,
      hours: sql`(select ${hoursOf()} from ${timeEntries} where ${timeEntries.projectId} = ${projects.id})`,
    },
    from: sql`from ${projects}
      join ${projectStatuses} on ${projectStatuses.id} = ${projects.status}
      left join ${customers} on ${customers.id} = ${projects.customerId}
      left join ${admins} on ${admins.id} = ${projects.assigneeId}
      where ${within(projects.createdAt, question)}
      order by ${projects.createdAt} desc, ${projects.id}`,
  }),
  project_time: (question) => ({
    columns: {
      administrator: admins.name,
      project: named("Project", projects.id, projects.title),
      hours: hoursOf(),
      billedHours: hoursOf(sql`${timeEntries.billableId} is not null`),
    },
    from: sql`from ${timeEntries}
      join ${projects} on ${projects.id} = ${timeEntries.projectId}
      left join ${admins} on ${admins.id} = ${timeEntries.adminId}
      where ${timeEntries.minutes} is not null and ${timeEntries.workedOn} between ${question.from} and ${question.until}
      group by ${admins.id}, ${projects.id}, ${projects.title}
      order by ${admins.name}, ${admins.id}, ${hoursOf()} desc, ${projects.id}`,
  }),
  project_money: (question) => ({
    // Each billable item of time or a price belongs to one project.
    given: sql`${entries(question)},
      billed as (
        select ${timeEntries.billableId} as billable_id, ${timeEntries.projectId} as project_id
        from ${timeEntries}
        where ${timeEntries.billableId} is not null
        union
        select ${projects.billableId}, ${projects.id} from ${projects} where ${projects.billableId} is not null
      )`,
    columns: {
      project: named("Project", projects.id, projects.title),
      customer: theCustomer,
      currency,
      invoices: sql`count(distinct entries.invoice_id)`,
      paid: money(sql`sum(entries.amount)`),
    },
    from: sql`from entries
      join ${invoiceItems} on ${invoiceItems.id} = entries.item_id
      join billed on billed.billable_id = ${invoiceItems.billableId}
      join ${projects} on ${projects.id} = billed.project_id
      join ${customers} on ${customers.id} = ${projects.customerId}
      join ${currencies} on ${currencies.code} = ${customers.currency}
      group by ${projects.id}, ${projects.title}, ${customers.id}, ${customers.name}, ${currencies.code}
      order by ${currencies.code}, sum(entries.amount) desc, ${projects.id}`,
  }),
};

/**
 * What stands for the tables in a question about a part of the business: each has the name of its table, which every query
 * after it finds instead. So no query has to know of what it is asked, and a new one cannot forget it. Only those that
 * group by a record have to name all that they say of it, as the database knows a key only of a table.
 */
const standIns = ({ scope: { country, group, product, server } }: Question): ReadonlyArray<SQL> => {
  const isOfCustomers = country !== undefined || group !== undefined;
  const isOfServices = product !== undefined || server !== undefined;
  const instead = (table: typeof customers | typeof domains | Owned, condition: SQL | undefined) =>
    sql`${table} as not materialized (select * from ${table} where ${condition})`;
  const ofThem = ({ customerId }: Readonly<Record<"customerId", AnyColumn>>) =>
    isOfCustomers ? sql`${customerId} in (select ${customers.id} from ${customers})` : undefined;
  return [
    ...(isOfCustomers
      ? [
          instead(
            customers,
            and(
              group === undefined ? undefined : eq(customers.groupId, group),
              country === undefined ? undefined : sql`${customers.address} ->> 'country' = ${country}`,
            ),
          ),
          ...Array.map([orders, invoices, tickets, projects], (table) => instead(table, ofThem(table))),
        ]
      : []),
    ...(isOfCustomers || isOfServices
      ? [
          instead(
            services,
            and(
              ofThem(services),
              product === undefined ? undefined : eq(services.productId, product),
              server === undefined
                ? undefined
                : sql`coalesce(${services.serverId}, (
                    select parent.server_id from ${services} as parent where parent.id = ${services.parentId}
                  )) = ${server}`,
            ),
          ),
          instead(domains, isOfServices ? sql`false` : ofThem(domains)),
        ]
      : []),
  ];
};

/** What the database is asked for a report. */
export const queryOf = <Name extends ReportName>(name: Name, question: Question): Query<Name> => {
  const { given, ...query } = queries[name](question);
  const all = [...standIns(question), ...Array.fromNullishOr(given)];
  return Array.isReadonlyArrayNonEmpty(all) ? { ...query, given: sql.join(all, sql`, `) } : query;
};
