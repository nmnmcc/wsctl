/** Mails that go out by themselves some days before or after something. The daily work sends them. */
import {
  and,
  between,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  gte,
  inArray,
  isNull,
  lt,
  max,
  notExists,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { Array, DateTime, Effect, HashSet, Number as Num, Option, String, Struct } from "effect";

import { addDays, type CalendarDate } from "#domain/CalendarDate";
import type { MailingFilter } from "#domain/Campaigns";
import type { ServiceConditions } from "#domain/Conditions";
import {
  daysAhead,
  type FollowUpEntry,
  type FollowUpInput,
  type FollowUpMail,
  type FollowUpMailFilter,
  type FollowUpPlan,
  type FollowUpState,
  type FollowUpView,
  Moment,
  type Outlook,
  type PlannedMail,
  topics,
} from "#domain/FollowUps";
import { type CartId, type CustomerId, type FollowUpId, type InvoiceId, type MailId, ServiceId } from "#domain/Ids";
import { AccountMatter } from "#domain/Matter";
import type { About } from "#domain/Message";
import { oneMore, pageOf, size } from "#domain/Page";
import { variablesOf } from "#domain/Templates";
import { find as textOf } from "#domain/Translated";
import { LiveServiceStatus } from "#domain/Vocabulary";

import { actingAdmin } from "./Actor.ts";
import { ofCustomers, ofServices } from "./Conditions.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { mailKept } from "./Jobs.ts";
import { checkAll } from "./mail/Template.ts";
import { admit, isReader, isSought } from "./News.ts";
import { asked, audit, first, known, Office } from "./Operation.ts";
import * as Receipts from "./Receipts.ts";
import { ofService, serviceName } from "./Reference.ts";
import * as Senders from "./Senders.ts";

const { admins, carts, customers, followUpMails: mails, followUps, invoices, orders, services } = tables;

type FollowUp = typeof followUps.$inferSelect;

export const list = Effect.fn("FollowUps.list")(function* (filter: MailingFilter) {
  const { read } = yield* Database;
  const sent = read.$with("sent").as(
    read
      .select({ id: mails.followUpId, number: count(mails.sentAt).as("number"), last: max(mails.sentAt).as("last") })
      .from(mails)
      .groupBy(mails.followUpId),
  );
  const found = yield* read
    .with(sent)
    .select({
      id: followUps.id,
      name: followUps.name,
      enabled: followUps.enabled,
      conditions: followUps.conditions,
      kind: followUps.kind,
      by: admins.name,
      sent: sql`coalesce(${sent.number}, 0)`.mapWith(Number),
      lastSentAt: sql<DateTime.Utc | null>`${sent.last}`.mapWith(mails.sentAt),
    })
    .from(followUps)
    .leftJoin(sent, eq(sent.id, followUps.id))
    .leftJoin(admins, eq(admins.id, followUps.adminId))
    .where(isSought(followUps, filter))
    .orderBy(followUps.name, followUps.id);
  return Array.map(found, ({ conditions: { customers: whom, moment }, ...entry }): FollowUpEntry => ({
    ...entry,
    moment,
    conditions: whom,
  }));
});

/** What became of a mail whose turn has come. */
const stateOf = Effect.map(
  Receipts.outcomeOf(mails.mailId),
  (outcome) => sql<FollowUpState>`case when ${mails.passedOver} is not null then 'skipped' else ${outcome} end`,
);

const nothing: FollowUpView["progress"] = { ordered: 0, sent: 0, returned: 0, failed: 0, skipped: 0 };

export const find = Effect.fn("FollowUps.find")(function* (id: FollowUpId) {
  const { read } = yield* Database;
  const { admin, ...followUp } = yield* asked(
    read.query.followUps.findFirst({ where: { id }, with: { admin: { columns: { name: true } } } }),
  );
  const state = yield* stateOf;
  const isAnswered = yield* Receipts.isAnswered;
  const states = read.$with("states").as(
    read
      .select({ state: state.as("state"), isAnswered: sql`${isAnswered(mails.mailId)}`.as("is_answered") })
      .from(mails)
      .where(eq(mails.followUpId, id)),
  );
  const counted = yield* read
    .with(states)
    .select({
      state: states.state,
      number: count(),
      answered: sql`count(*) filter (where ${states.isAnswered})`.mapWith(Number),
    })
    .from(states)
    .groupBy(states.state);
  return {
    ...followUp,
    by: admin?.name ?? null,
    progress: Array.reduce(counted, nothing, (all, { number, state: became }): typeof nothing => ({
      ...all,
      [became]: number,
    })),
    answered: Num.sumAll(Array.map(counted, Struct.get("answered"))),
  } satisfies FollowUpView;
});

/** The ID with which what a mail goes out for begins. No two records have the same, so that it is that of a service or none. */
const namedIn = (event: string): ServiceId => ServiceId.make(String.takeLeft(36)(event));

/** What some services are called, as far as they are there. */
const servicesNamed = Effect.fnUntraced(function* (ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  const found = yield* read.query.services.findMany({ ...ofService, where: { id: { in: [...ids] } } });
  return (id: ServiceId | null) =>
    Option.getOrNull(
      Option.map(
        Array.findFirst(found, (service) => service.id === id),
        serviceName,
      ),
    );
});

/** The mails of one whose turn has come, or those of them of which something is true, the latest first. */
export const history = Effect.fn("FollowUps.history")(function* (
  id: FollowUpId,
  { before, limit, only, state: wanted }: FollowUpMailFilter,
) {
  const { read } = yield* Database;
  yield* asked(read.query.followUps.findFirst({ where: { id }, columns: { id: true } }));
  const state = yield* stateOf;
  const isAnswered = yield* Receipts.isAnswered;
  const page = pageOf(
    yield* read
      .select({
        ...Struct.pick(getTableColumns(mails), ["customerId", "dueOn", "event", "passedOver"]),
        id: mails.mailId,
        state,
      })
      .from(mails)
      .where(
        and(
          eq(mails.followUpId, id),
          before === undefined ? undefined : lt(mails.mailId, before),
          wanted === undefined ? undefined : eq(state, wanted),
          only === undefined ? undefined : isAnswered(mails.mailId),
        ),
      )
      .orderBy(desc(mails.mailId))
      .limit(oneMore({ limit })),
    { limit },
  );
  const ids = Array.map(page.entries, Struct.get("id"));
  const answerTo = yield* Receipts.answersTo(ids);
  const logOf = yield* Receipts.logsOf(ids);
  const nameOf = yield* Receipts.namesOf(Array.map(page.entries, Struct.get("customerId")));
  const serviceOf = yield* servicesNamed(Array.map(page.entries, ({ event }) => namedIn(event)));
  return {
    ...page,
    entries: Array.flatMap(page.entries, ({ customerId, dueOn: on, event, ...mail }): ReadonlyArray<FollowUpMail> =>
      Array.map(nameOf(customerId), (customer) => ({
        ...mail,
        ...logOf(mail.id),
        customer,
        on,
        service: serviceOf(namedIn(event)),
        answer: answerTo(mail.id),
      })),
    ),
  };
});

const saved = (name: string) => audit({ _tag: "RecordSaved", record: "followUp", name });

export const add = Effect.fn("FollowUps.add")(function* (input: FollowUpInput) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  yield* Senders.check(input.sender);
  yield* checkAll(input.draft, variablesOf(topics[input.conditions.moment._tag]));
  const { id } = yield* known(
    first(
      writer
        .insert(followUps)
        .values({ ...input, since: today, adminId: yield* actingAdmin })
        .returning({ id: followUps.id }),
    ),
  );
  yield* saved(input.name);
  return id;
});

/** One of them, which nobody else changes until the operation ends. */
const held = Effect.fnUntraced(function* (id: FollowUpId) {
  const writer = yield* Writer;
  return yield* asked(first(writer.select().from(followUps).where(eq(followUps.id, id)).for("update")));
});

/** Changes one. Once it is on again, it begins with this day, and does not make up for what was before. */
const change = Effect.fnUntraced(function* (
  { enabled, id, name, since }: FollowUp,
  values: Partial<FollowUpInput> & Pick<FollowUpInput, "enabled">,
) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  yield* writer
    .update(followUps)
    .set({ ...values, since: values.enabled && !enabled ? today : since })
    .where(eq(followUps.id, id));
  yield* saved(values.name ?? name);
});

export const edit = Effect.fn("FollowUps.edit")(function* (id: FollowUpId, input: FollowUpInput) {
  const followUp = yield* held(id);
  yield* Senders.check(input.sender, followUp.sender);
  yield* checkAll(input.draft, variablesOf(topics[input.conditions.moment._tag]));
  yield* change(followUp, input);
});

export const remove = Effect.fn("FollowUps.remove")(function* (id: FollowUpId) {
  const writer = yield* Writer;
  const { name } = yield* held(id);
  yield* writer.delete(followUps).where(eq(followUps.id, id));
  yield* audit({ _tag: "RecordDeleted", record: "followUp", name });
});

/** Turns one on or off, without anything else of it. */
export const turn = Effect.fn("FollowUps.turn")(function* (id: FollowUpId, enabled: boolean) {
  const followUp = yield* held(id);
  yield* change(followUp, { enabled });
});

/** What a mail is to go out for, to whom and when. What the mail is about is there, unless that is the customer. */
interface Occurrence {
  readonly customerId: CustomerId;
  readonly event: string;
  readonly on: CalendarDate;
  readonly serviceId: ServiceId | null;
  readonly invoiceId: InvoiceId | null;
  readonly cartId: CartId | null;
}

interface Asking extends Pick<FollowUp, "conditions" | "kind" | "since"> {
  /** What has gone out for one that is there does not go out again. */
  readonly id: FollowUpId | null;
}

/** The mails that are to go out until some days from now, unless they did, by what is known today. */
const comingUp = Effect.fnUntraced(function* ({ conditions, id, kind, since }: Asking, ahead: number) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const { customers: asking, moment } = conditions;
  /** Whether something is so many days before the day of its mail, or after it, and that comes while it is on. */
  const isIn = (day: SQLWrapper, shift: number) => between(day, addDays(since, shift), addDays(today, shift + ahead));
  const isFor = and(isReader(kind), yield* ofCustomers(asking));
  const isNew = (event: SQL) =>
    id === null
      ? undefined
      : notExists(
          read
            .select({ one: sql`1` })
            .from(mails)
            .where(and(eq(mails.followUpId, id), eq(mails.event, event))),
        );
  /** What each of them has. A day that was missed is made up for today. */
  const row = (
    event: SQL<string>,
    day: SQLWrapper,
    shift: number,
    {
      cartId = sql`null::uuid`,
      invoiceId = sql`null::uuid`,
      serviceId = sql`null::uuid`,
    }: Partial<Record<"cartId" | "invoiceId" | "serviceId", SQLWrapper>> = {},
  ) => ({
    customerId: customers.id,
    event: event.as("event"),
    on: sql<CalendarDate>`greatest(${day} - ${shift}::int, ${today}::date)`.mapWith(mails.dueOn).as("on"),
    serviceId: sql<ServiceId | null>`${serviceId}`.as("service_id"),
    invoiceId: sql<InvoiceId | null>`${invoiceId}`.as("invoice_id"),
    cartId: sql<CartId | null>`${cartId}`.as("cart_id"),
  });
  /** The day of an instant where the operator is. */
  const dayOf = (instant: SQLWrapper) =>
    sql`(${instant} at time zone ${DateTime.zoneToString(settings.timeZone)})::date`;
  const aboutService = Effect.fnUntraced(function* (
    event: SQL<string>,
    { day, isDue, shift }: { readonly day: SQLWrapper; readonly isDue: SQL | undefined; readonly shift: number },
    of: ServiceConditions,
  ) {
    const isMeant = yield* ofServices(of);
    return read
      .select(row(event, day, shift, { serviceId: services.id }))
      .from(customers)
      .innerJoin(services, eq(services.customerId, customers.id))
      .where(and(isDue, isIn(day, shift), isMeant, isFor, isNew(event)))
      .as("coming");
  });
  const aboutOrder = Effect.fnUntraced(function* (
    days: number,
    isDue: SQL | undefined,
    of: ServiceConditions,
    about: { readonly invoiceId?: SQLWrapper } = {},
  ) {
    const event = sql<string>`${orders.id}::text`;
    const isMeant = yield* ofServices(of);
    const having = read
      .select({ one: sql`1` })
      .from(services)
      .where(and(eq(services.orderId, orders.id), isMeant));
    return read
      .select(row(event, orders.placedOn, -days, about))
      .from(customers)
      .innerJoin(orders, eq(orders.customerId, customers.id))
      .leftJoin(invoices, eq(invoices.id, orders.invoiceId))
      .where(
        and(
          isDue,
          isIn(orders.placedOn, -days),
          // Nothing that is asked of services is true of an order without any as well.
          isMeant === undefined ? undefined : exists(having),
          isFor,
          isNew(event),
        ),
      )
      .as("coming");
  });
  return yield* Moment.match(moment, {
    Registered: ({ days }) => {
      const event = sql<string>`${customers.id}::text`;
      const registeredOn = dayOf(customers.createdAt);
      return Effect.succeed(
        read
          .select(row(event, registeredOn, -days))
          .from(customers)
          .where(and(isIn(registeredOn, -days), isFor, isNew(event)))
          .as("coming"),
      );
    },
    Ordered: ({ days, of }) => aboutOrder(days, eq(orders.status, "active"), of),
    Unpaid: ({ days, of }) =>
      aboutOrder(days, and(eq(orders.status, "pending"), eq(invoices.status, "unpaid"), isNull(invoices.hold)), of, {
        invoiceId: invoices.id,
      }),
    CartLeft: ({ days }) => {
      const event = sql<string>`${carts.id}::text`;
      const leftOn = dayOf(carts.changedAt);
      return Effect.succeed(
        read
          .select(row(event, leftOn, -days, { cartId: carts.id }))
          .from(customers)
          // The mails of an account go to its owner, who would find nothing in the cart of somebody else.
          .innerJoin(carts, and(eq(carts.customerId, customers.id), eq(carts.userId, customers.ownerId)))
          .where(and(isIn(leftOn, -days), isFor, isNew(event)))
          .as("coming"),
      );
    },
    Renewal: ({ days, of }) =>
      aboutService(
        sql<string>`${services.id} || ' ' || ${services.nextDue}`,
        {
          day: services.nextDue,
          shift: days,
          isDue: and(inArray(services.status, LiveServiceStatus.literals), gte(services.nextDue, today)),
        },
        of,
      ),
    Ended: ({ days, of }) =>
      aboutService(
        sql<string>`${services.id}::text`,
        { day: services.terminatedOn, shift: -days, isDue: inArray(services.status, ["terminated", "cancelled"]) },
        of,
      ),
  });
});

/** Everything that is to go out today. */
export const due = Effect.gen(function* () {
  const { read } = yield* Database;
  const active = yield* read.query.followUps.findMany({ where: { enabled: true }, orderBy: { id: "asc" } });
  return Array.flatten(
    yield* Effect.forEach(
      active,
      Effect.fnUntraced(function* (followUp) {
        const coming = yield* comingUp(followUp, 0);
        const found = yield* read.select().from(coming).orderBy(coming.customerId);
        return Array.map(found, (occurrence: Occurrence) => ({ ...occurrence, followUp }));
      }),
    ),
  );
}).pipe(Effect.withSpan("FollowUps.due"));

/** The next mails of one, and how many there are in all of the days ahead. */
const planOf = Effect.fnUntraced(function* (asking: Asking) {
  const { read } = yield* Database;
  const coming = yield* comingUp(asking, daysAhead);
  const found = yield* read.select().from(coming).orderBy(coming.on, coming.customerId, coming.event).limit(size);
  const nameOf = yield* Receipts.namesOf(Array.map(found, Struct.get("customerId")));
  const serviceOf = yield* servicesNamed(Array.flatMap(found, ({ serviceId }) => Array.fromNullishOr(serviceId)));
  return {
    mails: Array.flatMap(found, ({ customerId, event, on, serviceId }): ReadonlyArray<PlannedMail> =>
      Array.map(nameOf(customerId), (customer) => ({
        event,
        on,
        customer,
        service: serviceOf(serviceId),
      })),
    ),
    number: found.length < size ? found.length : yield* read.$count(coming),
  } satisfies FollowUpPlan;
});

/** Who gets one in the days ahead. As long as it is off, nobody does. */
export const plan = Effect.fn("FollowUps.plan")(function* (id: FollowUpId) {
  const { read } = yield* Database;
  const followUp = yield* asked(read.query.followUps.findFirst({ where: { id } }));
  return followUp.enabled ? yield* planOf(followUp) : ({ mails: [], number: 0 } satisfies FollowUpPlan);
});

/** Who would get one in the days ahead if it were on as it stands in a form. */
export const outlook = Effect.fn("FollowUps.outlook")(function* ({ id, ...asking }: Outlook) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const before = id === null ? null : yield* asked(read.query.followUps.findFirst({ where: { id } }));
  return yield* planOf({ ...asking, id, since: before?.enabled === true ? before.since : today });
});

/** Leaves out one of the mails that are planned. */
export const skip = Effect.fn("FollowUps.skip")(function* (id: FollowUpId, event: string) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const followUp = yield* held(id);
  const coming = yield* comingUp(followUp, daysAhead);
  const { customerId, on } = yield* asked(first(read.select().from(coming).where(eq(coming.event, event))));
  yield* writer.insert(mails).values({ followUpId: id, customerId, event, dueOn: on, passedOver: "staff" });
  yield* audit({ _tag: "RecordSaved", record: "followUp", name: followUp.name }, customerId);
});

/** Has one go out after all that staff have left out, unless its day has passed. */
export const restore = Effect.fn("FollowUps.restore")(function* (id: FollowUpId, mailId: MailId) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { name } = yield* held(id);
  const { customerId } = yield* asked(
    first(
      writer
        .delete(mails)
        .where(
          and(
            eq(mails.followUpId, id),
            eq(mails.mailId, mailId),
            eq(mails.passedOver, "staff"),
            gte(mails.dueOn, today),
          ),
        )
        .returning({ customerId: mails.customerId }),
    ),
  );
  yield* audit({ _tag: "RecordSaved", record: "followUp", name }, customerId);
});

/**
 * Sends one of them, and keeps in mind for what. Whoever wants one mail with news in a quarter and has had it does not get
 * this one later, when what it is about is long over.
 */
export const send = Effect.fn("FollowUps.send")(function* ({
  cartId,
  customerId,
  event,
  followUp,
  invoiceId,
  on: dueOn,
  serviceId,
}: Effect.Success<typeof due>[number]) {
  const writer = yield* Writer;
  const { now, settings } = yield* Office;
  const { draft, id, kind, sender, substitute } = followUp;
  const made = yield* writer
    .insert(mails)
    .values({ followUpId: id, customerId, event, dueOn, sentAt: now })
    .onConflictDoNothing()
    .returning({ mailId: mails.mailId });
  yield* Effect.forEach(
    made,
    Effect.fnUntraced(function* ({ mailId }) {
      const readers = yield* admit([customerId], kind);
      if (HashSet.isEmpty(readers)) {
        yield* writer.update(mails).set({ sentAt: null, passedOver: "news" }).where(eq(mails.mailId, mailId));
        return;
      }
      const matter =
        serviceId !== null
          ? AccountMatter.cases.Service.make({ id: serviceId })
          : invoiceId !== null
            ? AccountMatter.cases.Invoice.make({ id: invoiceId })
            : null;
      const about: About =
        matter ?? (cartId === null ? { _tag: "Customer", id: customerId } : { _tag: "Cart", id: cartId });
      const message = { _tag: "Custom", draft, about, templateId: null, sender, kind } as const;
      yield* mailKept(mailId, customerId, substitute === null ? message : { ...message, substitute });
      const subject = textOf(draft, [settings.language])?.text.subject ?? "";
      yield* audit({ _tag: "MessageSent", subject, purpose: about._tag, matter, customers: 1 }, customerId);
    }),
    { discard: true },
  );
});
