/**
 * What customers want to have done with everything that is kept about them, and what staff answer to that by a day. What
 * customers see of themselves they load at once, without a request. That their data are to be erased is said by the
 * account alone, which has a day for it, so a request never says something else than what is about to happen.
 */
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Predicate, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import { ClockTime, momentAt } from "#domain/ClockTime";
import { type DataPart, nothingKept, openParts } from "#domain/CustomerData";
import {
  type DataAnswer,
  type DataRequestFilter,
  DataRequestKind,
  type DataRequestView,
  type DataSending,
  type DataSurvey,
  type DataWish,
  type ErasureGround,
  type ErasureRefusal,
  type GivenCopy,
  lastDayOf,
  loadableUntil,
  type OwnData,
  type OwnDataRequest,
  type OwnFileQuery,
  type Postponement,
  stateOf,
  type Telling,
} from "#domain/DataRequests";
import { NotFound } from "#domain/Errors";
import type { DataRequestId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import { OpenDomainStatus, OpenServiceStatus } from "#domain/Vocabulary";

import { actingAdmin } from "./Actor.ts";
import * as CustomerData from "./CustomerData.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given } from "./database/Search.ts";
import * as Erasure from "./Erasure.ts";
import { mailCustomer, mailStaff } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { requireProvenActor } from "./Logins.ts";
import { Account, asked, auditAccount, first, ofAccount, Office, withAccount } from "./Operation.ts";
import { ofDispute } from "./Reference.ts";

const { customers, dataRequests } = tables;

type Stored = typeof dataRequests.$inferSelect;
type Holder = Pick<typeof customers.$inferSelect, "closing" | "status">;

/** What is told of a request to everybody who sees it. */
const entryOf = (
  { answer, answeredAt, createdAt, dueOn, id, kind, postponedFor, words }: Stored,
  { closing, status }: Holder,
): OwnDataRequest => {
  const erasesOn = kind === "erasure" && answer === null ? (closing?.erasesOn ?? null) : null;
  return {
    id,
    kind,
    words,
    state: stateOf({ kind, answer, erasesOn, isErased: status === "erased" }),
    askedAt: createdAt,
    dueOn,
    postponedFor,
    erasesOn,
    answered: answer === null || answeredAt === null ? null : { at: answeredAt, answer },
  };
};

/** Those that wait for somebody of the staff. The account says whether an erasure is on its way or done. */
export const isOpen = and(
  isNull(dataRequests.answer),
  sql`exists (select from ${customers} where ${and(
    eq(customers.id, dataRequests.customerId),
    ne(customers.status, "erased"),
    or(ne(dataRequests.kind, "erasure"), sql`${customers.closing} ->> 'erasesOn' is null`),
  )})`,
);

/** The copy that staff have given out with a request, as long as it can be loaded. */
const copyOf =
  (now: DateTime.Utc) =>
  ({ answer, answeredAt, id }: Pick<Stored, "answer" | "answeredAt" | "id">): Option.Option<GivenCopy> => {
    if (answer?._tag !== "Told" || answeredAt === null || Array.isReadonlyArrayEmpty(answer.parts))
      return Option.none();
    const until = loadableUntil(answeredAt, answer);
    return DateTime.isGreaterThan(until, now) ? Option.some({ id, parts: answer.parts, until }) : Option.none();
  };

/** What the customer can do about what is kept, and what they have asked for. */
export const own = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { now, settings } = yield* Office;
  const found = yield* read.query.dataRequests.findMany({
    where: { customerId: customer.id },
    orderBy: { createdAt: "desc", id: "desc" },
  });
  return {
    days: settings.answerDataWithin,
    open: Array.filter(
      DataRequestKind.literals,
      (kind) => !Array.some(found, (request) => request.kind === kind && request.answer === null),
    ),
    requests: Array.map(found, (request) => entryOf(request, customer)),
    copies: Array.getSomes(Array.map(found, copyOf(now))),
  } satisfies OwnData;
}).pipe(Effect.withSpan("DataRequests.own"));

/**
 * Makes a file for the customer of what is kept about them: of all that they can load anyway, or of a copy that staff
 * have given out. Whoever has got into the account of somebody else wants nothing more than that, so its owner gets a
 * mail about it.
 */
export const load = Effect.fn("DataRequests.load")(function* <A, E, R>(
  { request }: OwnFileQuery,
  make: (parts: ReadonlyArray<DataPart>) => Effect.Effect<A, E, R>,
) {
  yield* requireProvenActor;
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { now } = yield* Office;
  yield* Limits.allow(["data", customer.id], { limit: 10, window: "1 day" });
  const parts =
    request === undefined
      ? openParts
      : yield* read.query.dataRequests
          .findFirst({ where: { id: request, customerId: customer.id } })
          .pipe(
            asked,
            Effect.map(copyOf(now)),
            Effect.flatMap(
              Option.match({ onNone: () => new NotFound(), onSome: ({ parts: released }) => Effect.succeed(released) }),
            ),
          );
  yield* mailCustomer(customer.id, { _tag: "DataLoaded", customerId: customer.id, at: now });
  return yield* make(parts);
});

/** Asks staff for something, unless that waits already. Answers with the request that was made for it. */
export const askOnce = Effect.fn("DataRequests.askOnce")(function* ({ kind, words }: DataWish) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { now, settings, today } = yield* Office;
  const dueOn = CalendarDate.addDays(today, settings.answerDataWithin);
  const made = yield* first(
    writer
      .insert(dataRequests)
      .values({ customerId: customer.id, kind, words, dueOn, createdAt: now })
      .onConflictDoNothing()
      .returning({ id: dataRequests.id }),
  );
  if (made === undefined) return Option.none();
  yield* mailCustomer(customer.id, { _tag: "DataRequested", dataRequestId: made.id });
  // Staff may have chosen the day of the erasure before. Whoever asks for one hears it, as nobody can tell them afterwards.
  if (kind === "erasure" && customer.closing?.erasesOn != null) {
    yield* mailCustomer(customer.id, { _tag: "ErasurePlanned", customerId: customer.id });
  }
  yield* mailStaff({ _tag: "StaffDataRequest", dataRequestId: made.id });
  yield* auditAccount({ _tag: "DataRequested", kind, dueOn });
  return Option.some(made.id);
});

/** Asks staff for something. Nobody asks for the same twice while it waits. */
export const ask = Effect.fn("DataRequests.ask")(function* (wish: DataWish) {
  yield* requireProvenActor;
  const { customer } = yield* Account;
  yield* Limits.allow(["dataRequest", customer.id], { limit: 10, window: "1 day" });
  return yield* Option.match(yield* askOnce(wish), {
    onNone: () => refuse("data_request_waiting"),
    onSome: Effect.succeed,
  });
});

/** Whether the customer has asked for their data to be erased, and nobody has declined that. */
export const isErasureAsked = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.dataRequests.findFirst({
    where: { customerId: customer.id, kind: "erasure", answer: { isNull: true } },
    columns: { id: true },
  });
  return found !== undefined;
}).pipe(Effect.withSpan("DataRequests.isErasureAsked"));

/** A request of the account that waits for an answer. */
const waiting = Effect.fnUntraced(function* (id: DataRequestId, kind?: DataRequestKind) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const found = yield* asked(
    writer.query.dataRequests.findFirst({ where: { id, customerId: customer.id, kind: given(kind) } }),
  );
  return entryOf(found, customer).state === "waiting" ? found : yield* refuse("data_request_over");
});

const close = Effect.fnUntraced(function* (id: DataRequestId, answer: DataAnswer) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer
    .update(dataRequests)
    .set({ answer, answeredAt: now, adminId: yield* actingAdmin })
    .where(eq(dataRequests.id, id));
});

/** Takes back what the customer has asked for, as long as nobody has answered. */
export const withdraw = Effect.fn("DataRequests.withdraw")(function* (id: DataRequestId) {
  const { customerId, kind } = yield* waiting(id);
  yield* close(id, { _tag: "Withdrawn" });
  yield* mailCustomer(customerId, { _tag: "DataRequestWithdrawn", dataRequestId: id });
  return yield* auditAccount({ _tag: "DataRequestWithdrawn", kind });
});

/** Answers a request with what staff say, and with a copy if they give one out. */
const answer = Effect.fnUntraced(function* (id: DataRequestId, telling: Telling) {
  const { customer } = yield* Account;
  const { now, settings } = yield* Office;
  yield* close(id, { _tag: "Told", ...telling });
  yield* mailCustomer(customer.id, { _tag: "DataTold", dataRequestId: id });
  if (Array.isReadonlyArrayEmpty(telling.parts)) return;
  const until = CalendarDate.ofInstant(DateTime.setZone(loadableUntil(now, telling), settings.timeZone));
  yield* auditAccount({ _tag: "CustomerDataSent", parts: telling.parts, until });
});

/** Tells the customer what they wanted to know. */
export const tell = Effect.fn("DataRequests.tell")(function* (id: DataRequestId, telling: Telling) {
  const { kind } = yield* waiting(id, "access");
  yield* answer(id, telling);
  return yield* auditAccount({ _tag: "DataRequestAnswered", kind, isGranted: true });
});

/** Gives a copy to a customer who has asked for it elsewhere. That they did is kept with the day, and with this answer. */
export const send = Effect.fn("DataRequests.send")(function* ({ askedOn, ...telling }: DataSending) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { now, settings, today } = yield* Office;
  if (customer.status === "closed") return yield* refuse("account_closed");
  if (askedOn > today) return yield* refuse("data_asked_in_future");
  const made = yield* first(
    writer
      .insert(dataRequests)
      .values({
        customerId: customer.id,
        kind: "access",
        words: "",
        dueOn: CalendarDate.addDays(askedOn, settings.answerDataWithin),
        // Nobody noted the hour. At noon it is the same day for almost everybody who reads it elsewhere.
        createdAt:
          askedOn === today ? now : DateTime.toUtc(momentAt(askedOn, ClockTime.make("12:00"), settings.timeZone)),
      })
      .onConflictDoNothing()
      .returning({ id: dataRequests.id }),
  );
  if (made === undefined) return yield* refuse("data_request_waiting");
  yield* answer(made.id, telling);
  return made.id;
});

/** What staff know before they give out a copy. */
export const survey = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const found = yield* read.query.dataRequests.findFirst({
    where: { customerId: customer.id, kind: "access", answer: { isNull: true } },
    columns: { id: true },
  });
  return {
    counts: yield* CustomerData.counts,
    days: settings.answerDataWithin,
    email: customer.email,
    waiting: found?.id ?? null,
  } satisfies DataSurvey;
}).pipe(Effect.withSpan("DataRequests.survey"));

/** Says to the customer why nothing is erased now. */
export const decline = Effect.fn("DataRequests.decline")(function* (id: DataRequestId, refusal: ErasureRefusal) {
  const { customerId, kind } = yield* waiting(id, "erasure");
  yield* close(id, { _tag: "Declined", ...refusal });
  yield* mailCustomer(customerId, { _tag: "ErasureDeclined", dataRequestId: id });
  return yield* auditAccount({ _tag: "DataRequestAnswered", kind, isGranted: false });
});

/** To which day the answer to what was asked then can be put off. */
const latestOf = Effect.fnUntraced(function* (askedAt: DateTime.Utc) {
  const { settings } = yield* Office;
  return lastDayOf(CalendarDate.ofInstant(DateTime.setZone(askedAt, settings.timeZone)), settings.answerDataWithin);
});

/** Takes longer for the answer, and says so to the customer with the reason. */
export const postpone = Effect.fn("DataRequests.postpone")(function* (
  id: DataRequestId,
  { reason, until }: Postponement,
) {
  const writer = yield* Writer;
  const { createdAt, customerId, dueOn, kind } = yield* waiting(id);
  const latest = yield* latestOf(createdAt);
  if (until <= dueOn || until > latest) return yield* refuse("data_request_day");
  yield* writer.update(dataRequests).set({ dueOn: until, postponedFor: reason }).where(eq(dataRequests.id, id));
  yield* mailCustomer(customerId, { _tag: "DataRequestPostponed", dataRequestId: id });
  return yield* auditAccount({ _tag: "DataRequestPostponed", kind, until });
});

/** What of the account speaks against erasing it now. */
const grounds = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const customerId = customer.id;
  const columns = { id: true } as const;
  const running = yield* Effect.all([
    read.query.services.findFirst({ where: { customerId, status: { in: [...OpenServiceStatus.literals] } }, columns }),
    read.query.domains.findFirst({ where: { customerId, status: { in: [...OpenDomainStatus.literals] } }, columns }),
    read.query.orders.findFirst({ where: { customerId, status: "pending" }, columns }),
  ]);
  const owed = yield* Effect.all([
    read.query.invoices.findFirst({ where: { customerId, status: "unpaid" }, columns }),
    read.query.disputes.findFirst({ where: { customerId, ...ofDispute.where }, columns }),
    read.query.payoutRequests.findFirst({ where: { customerId, ...Erasure.isWaiting }, columns }),
  ]);
  const isAny = Array.some(Predicate.isNotUndefined);
  return [
    ...(isAny(running) ? ["contract" as const] : []),
    ...(isAny(owed) ? ["claims" as const] : []),
  ] satisfies ReadonlyArray<ErasureGround>;
});

/** One request, with what staff have to know before they answer it. */
export const view = Effect.fn("DataRequests.view")(function* (id: DataRequestId) {
  const { read } = yield* Database;
  const { admin, customer, ...found } = yield* asked(
    read.query.dataRequests.findFirst({
      where: { id },
      with: { customer: { columns: { id: true, name: true, closing: true, status: true } }, admin: true },
    }),
  );
  const isErased = customer.status === "erased";
  const about = isErased
    ? { grounds: [], counts: nothingKept }
    : yield* ofAccount(customer.id)(Effect.all({ grounds, counts: CustomerData.counts }));
  return {
    ...entryOf(found, customer),
    customer: Struct.pick(customer, ["id", "name"]),
    isClosed: customer.status === "closed",
    answeredBy: admin?.name ?? null,
    latest: yield* latestOf(found.createdAt),
    ...about,
  } satisfies DataRequestView;
});

/** The requests of all customers, the latest first. */
export const list = Effect.fn("DataRequests.list")(function* ({
  before,
  customerId,
  kind,
  limit,
  state,
}: DataRequestFilter) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ request: dataRequests, customer: Struct.pick(customers, ["id", "name", "closing", "status"]) })
    .from(dataRequests)
    .innerJoin(customers, eq(customers.id, dataRequests.customerId))
    .where(
      and(
        kind === undefined ? undefined : eq(dataRequests.kind, kind),
        customerId === undefined ? undefined : eq(dataRequests.customerId, customerId),
        state === undefined ? undefined : state === "open" ? isOpen : sql`not (${isOpen})`,
        before === undefined ? undefined : sql`${dataRequests.id} < ${before}`,
      ),
    )
    .orderBy(sql`${dataRequests.id} desc`)
    .limit(oneMore({ limit }));
  return pageOf(
    Array.map(found, ({ customer, request }) => ({
      ...Struct.pick(entryOf(request, customer), ["id", "kind", "state", "askedAt", "dueOn"]),
      customer: Struct.pick(customer, ["id", "name"]),
    })),
    { limit },
  );
});

/** Runs an effect on the locked account whose request it is. */
export const withOwnerOf =
  (id: DataRequestId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { customerId } = yield* asked(
        writer.query.dataRequests.findFirst({ where: { id }, columns: { customerId: true } }),
      );
      return yield* withAccount(customerId)(effect);
    });
