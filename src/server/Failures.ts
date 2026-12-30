/** What wsctl could not do and staff have to look at: they are told by mail, and have it done again or do without. */
import { and, eq, sql, type SQLWrapper } from "drizzle-orm";
import { Array, DateTime, Effect, Option, String, Struct } from "effect";

import { type DomainId, FailureId, type ServerId, type ServiceId, type SubmissionId } from "#domain/Ids";
import { isBeginning, matterOf, type Job, type Task, taskOf } from "#domain/Job";
import type {
  AwaitedRetry,
  FailureEntry,
  FailureFilter,
  FailureView,
  JobAttempt,
  RetriedEntry,
  RetryInput,
} from "#domain/Logs";
import type { Matter, RecordId } from "#domain/Matter";
import type { GatewayName } from "#domain/Modules";
import { MoneyMoved } from "#domain/MoneyMoved";
import { pageOf, size } from "#domain/Page";
import type { FailedSetup } from "#domain/Services";
import { Trouble } from "#domain/Trouble";

import { Actor, system } from "./Actor.ts";
import * as Attempts from "./Attempts.ts";
import { Database, Writer } from "./database/Database.ts";
import { holderOf } from "./database/Holders.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, joined, naming } from "./database/Search.ts";
import { Jobs, mailStaff } from "./Jobs.ts";
import * as JobStore from "./JobStore.ts";
import { balanceOf } from "./Ledger.ts";
import { inLog, ofCall } from "./Logs.ts";
import { following, Occasion } from "./Occasion.ts";
import { asked, audit, first } from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";
import { ofName, ofOrder } from "./Reference.ts";

const { attempts, customers, failures, moduleLogs, services } = tables;

const nameOfPayment = (gateway: string, reference: string) => `${gateway}/Paid/${reference}`;

/** What tells money that has moved from any other. A dispute moves some each time that it is decided. */
const nameOfMoved = (gateway: GatewayName, event: MoneyMoved) =>
  MoneyMoved.match(event, {
    Paid: ({ reference }) => nameOfPayment(gateway, reference),
    Refunded: ({ reference }) => `${gateway}/Refunded/${reference}`,
    Disputed: ({ reference, state }) => `${gateway}/Disputed/${state}/${reference}`,
  });

/** Whether a payment has arrived that is not booked. */
export const isUnbooked = Effect.fn("Failures.isUnbooked")(function* (gateway: string, reference: string) {
  const { read } = yield* Database;
  return (yield* read.$count(failures, eq(failures.moved, nameOfPayment(gateway, reference)))) > 0;
});

/** Whose account it is that a job is about, as the job names the service or the invoice alone. */
const accountOf = Effect.fnUntraced(function* ({ id }: Matter) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ id: customers.id })
    .from(customers)
    .where(sql`${customers.id} = ${holderOf(sql`${id}::uuid`)}`);
  return Array.map(found, Struct.get("id"));
});

/** The order that a job sets something up for. What becomes of that later is nothing of its order any more. */
const orderFor = Effect.fnUntraced(function* (task: Task, matter: Matter) {
  if (!isBeginning(task)) return [];
  const { order } = yield* askedFor(matter);
  return order === null ? [] : [order.id];
});

/** How the last try of a job went on, and what came before it. */
interface Tried {
  /** How many milliseconds the last one took. */
  readonly took: number;
  readonly earlier: ReadonlyArray<JobAttempt>;
}

/**
 * Writes down a job that came to nothing, and what it was about in a word that staff know it by. Answers with its ID, or
 * with nothing if it is about money that is written down already.
 */
export const record = Effect.fn("Failures.record")(function* (
  job: Job,
  subject: string,
  trouble: Trouble,
  tried?: Tried,
) {
  const writer = yield* Writer;
  const { job: sealed, names } = yield* JobStore.seal(job);
  const matter = matterOf(job);
  const task = taskOf(job);
  const moved = job._tag === "Book" ? nameOfMoved(job.gateway, job.event) : null;
  const account = matter === null ? [] : yield* accountOf(matter);
  const written = yield* first(
    writer
      .insert(failures)
      .values({
        job: sealed,
        names: Array.union(names, [...account, ...(matter === null ? [] : yield* orderFor(task, matter))]),
        task,
        matter,
        subject,
        moved,
        trouble,
        ...tried,
        occasion: yield* Occasion,
      })
      .onConflictDoNothing({ target: failures.moved })
      .returning({ id: failures.id }),
  );
  if (written === undefined) return undefined;
  const { id } = written;
  // A mail about mail that cannot be sent would not be sent either.
  if (job._tag !== "Mail") yield* mailStaff({ _tag: "StaffFailure", failureId: id });
  // Neither would whoever cannot be told of an event be told of that. It is wsctl that gives up, whoever began it.
  if (job._tag !== "Tell" && job._tag !== "Hear") {
    yield* Effect.provideService(
      audit({ _tag: "JobFailed", failureId: id, task, subject, matter }, account[0] ?? null),
      Actor,
      system,
    );
  }
  return id;
});

const shown = {
  columns: { id: true, task: true, subject: true, matter: true, trouble: true, createdAt: true },
  extras: { tries: ({ earlier }: typeof failures) => sql<number>`jsonb_array_length(${earlier}) + 1` },
} as const;

/** What could not be done for some records, the latest first. Reading it never opens a sealed job. */
export const about = Effect.fn("Failures.about")(function* (ids: ReadonlyArray<string>) {
  const { read } = yield* Database;
  const found: ReadonlyArray<FailureEntry> = yield* read.query.failures.findMany({
    ...shown,
    where: { RAW: ({ names }) => naming(names, ids) },
    orderBy: { id: "desc" },
  });
  return found;
});

const ofServer = { columns: { id: true, name: true, hostname: true } } as const;
const nowhere = { order: null, server: null, username: null, domain: null, amount: null };

/** What a job was to do for a record, as that is now. */
const askedFor = Effect.fnUntraced(function* (matter: Matter) {
  const { query } = (yield* Database).read;
  if (matter._tag === "Service") {
    const service = yield* query.services.findFirst({
      columns: { username: true, domain: true },
      with: { order: ofOrder, server: ofServer },
      where: { id: matter.id },
    });
    return service === undefined
      ? nowhere
      : { ...nowhere, ...service, username: service.username === "" ? null : service.username };
  }
  if (matter._tag === "Domain") {
    const found = yield* query.domains.findFirst({
      columns: { name: true },
      with: { order: ofOrder },
      where: { id: matter.id },
    });
    return found === undefined ? nowhere : { ...nowhere, order: found.order, domain: found.name };
  }
  if (matter._tag === "Server") {
    const server = yield* query.servers.findFirst({ ...ofServer, where: { id: matter.id } });
    return { ...nowhere, server: server ?? null };
  }
  if (matter._tag === "Invoice") {
    const invoice = yield* query.invoices.findFirst({
      columns: { payable: true, paid: true, credit: true },
      with: { customer: { columns: {}, with: { money: { columns: { code: true, decimals: true } } } } },
      where: { id: matter.id },
    });
    return invoice === undefined
      ? nowhere
      : { ...nowhere, amount: { amount: balanceOf(invoice), currency: invoice.customer.money } };
  }
  return nowhere;
});

/** Whose accounts some jobs are about, by the IDs of the records that they were to be done for. */
const customersOf = Effect.fnUntraced(function* (ids: ReadonlyArray<string>) {
  const { read } = yield* Database;
  const owned = yield* read
    .select({ id: sql<string>`matter`, customerId: customers.id })
    .from(customers)
    .innerJoin(sql`unnest(${sql.param([...ids])}::uuid[]) as matter`, eq(customers.id, holderOf(sql`matter`)));
  const found = yield* read.query.customers.findMany({
    ...ofName,
    where: { id: { in: Array.map(owned, Struct.get("customerId")) } },
  });
  return (matter: Matter | null) =>
    Array.findFirst(owned, ({ id }) => id === matter?.id).pipe(
      Option.flatMap(({ customerId }) => Array.findFirst(found, ({ id }) => id === customerId)),
      Option.getOrNull,
    );
});

/** The same as `list`, each with whose account it is about, for the list of all logs. */
export const logged = Effect.fn("Failures.logged")(function* (filter: FailureFilter) {
  const { entries, isLast } = yield* list(filter);
  const customerOf = yield* customersOf(Array.flatMap(entries, ({ matter }) => (matter === null ? [] : [matter.id])));
  return { entries: Array.map(entries, (failure) => ({ ...failure, customer: customerOf(failure.matter) })), isLast };
});

/** One of them, for the page of an entry of any log. */
export const one = Effect.fn("Failures.one")(function* (id: RecordId) {
  const { read } = yield* Database;
  const { occasion, ...found } = yield* asked(
    read.query.failures.findFirst({
      ...shown,
      columns: { ...shown.columns, occasion: true },
      where: { id: FailureId.make(id) },
    }),
  );
  const { matter } = found;
  const customerOf = yield* customersOf(matter === null ? [] : [matter.id]);
  return { occasion, entry: { ...found, customer: customerOf(matter) } };
});

/** A job that was given up, with each time that it was tried. */
export const view = Effect.fn("Failures.view")(function* (id: FailureId) {
  const { read } = yield* Database;
  const { earlier, took, ...failure } = yield* asked(
    read.query.failures.findFirst({
      ...shown,
      columns: { ...shown.columns, earlier: true, took: true },
      where: { id },
    }),
  );
  const { createdAt, matter, trouble } = failure;
  const customerOf = yield* customersOf(matter === null ? [] : [matter.id]);
  // Without an answer of another system there is none to show.
  const call =
    matter === null || trouble._tag !== "Elsewhere"
      ? undefined
      : yield* read.query.moduleLogs.findFirst({
          ...ofCall,
          columns: { ...ofCall.columns, request: true, response: true },
          where: { failed: true, createdAt: { lte: createdAt }, RAW: ({ names }) => naming(names, [matter.id]) },
          orderBy: { id: "desc" },
        });
  return {
    ...failure,
    ...(matter === null ? nowhere : yield* askedFor(matter)),
    customer: customerOf(matter),
    attempts: [{ at: createdAt, took, trouble }, ...Array.reverse(earlier)],
    call: call ?? null,
  } satisfies FailureView;
});

/** What came to nothing: it was given up, or is tried again. */
type Unfinished = Pick<typeof attempts | typeof failures, "matter" | "task">;

/** Whether something that came to nothing is the setting up of a service. */
const isSetup = ({ matter, task }: Unfinished, id: SQLWrapper | ServiceId) =>
  sql`(${matter} ->> 'id' = ${id}::text and ${task} in ('"create"'::jsonb, '"createSilently"'::jsonb))`;

/** The same of a domain that was to be registered or to come from another registrar. */
const isRegistration = ({ matter, task }: Unfinished, id: SQLWrapper | DomainId) =>
  sql`(${matter} ->> 'id' = ${id}::text and ${task} in ('"register"'::jsonb, '"transfer"'::jsonb))`;

/** Whether something that came to nothing would have got a customer something that they wait for. */
export const isMissed = ({ task }: Unfinished) =>
  sql`${task} in ('"create"'::jsonb, '"createSilently"'::jsonb, '"register"'::jsonb, '"transfer"'::jsonb)`;

/** Whether a service could not be set up so far, be it that it is tried again by itself or was given up. */
export const isUnmade = (id: SQLWrapper) =>
  sql`(exists (select from ${failures} where ${isSetup(failures, id)})
    or exists (select from ${attempts} where ${isSetup(attempts, id)}))`;

/** Whether a service waits because of that, for a query that says it beside its status. */
export const hasFailed = ({ id, status }: { readonly id: SQLWrapper; readonly status: SQLWrapper }) =>
  sql<boolean>`(${status} = 'pending' and ${isUnmade(id)})`;

/** The same of a domain that did not come so far. */
export const isAwaited = (id: SQLWrapper) =>
  sql`(exists (select from ${failures} where ${isRegistration(failures, id)})
    or exists (select from ${attempts} where ${isRegistration(attempts, id)}))`;

/** So many attempts are shown with a service. The log of calls has all of them. */
const shownAttempts = 5;

/** The setting up of a service that was given up, the latest one. */
const givenUp = Effect.fnUntraced(function* (id: ServiceId) {
  const { read } = yield* Database;
  return yield* read.query.failures.findFirst({
    columns: { task: true, trouble: true, createdAt: true },
    where: { RAW: (each) => isSetup(each, id) },
    orderBy: { id: "desc" },
  });
});

/** Whether it was given up to set up a service. Until then it mostly works the next time, and its customer hears nothing. */
export const isGivenUp = (id: ServiceId) => Effect.map(givenUp(id), (failure) => failure !== undefined);

/** The setting up of a service that came to nothing so far and is tried again, with when that is. */
const goingOn = Effect.fnUntraced(function* (id: ServiceId) {
  const { read } = yield* Database;
  const { due } = yield* Jobs;
  const found = yield* read.query.attempts.findFirst({
    columns: { jobId: true, task: true, made: true },
    where: { RAW: (each) => isSetup(each, id) },
  });
  const last = found?.made.at(-1);
  if (found === undefined || last === undefined) return undefined;
  const [next] = yield* due([found.jobId]);
  return { task: found.task, trouble: last.trouble, createdAt: last.at, next };
});

/**
 * Why a service is not set up although that was tried, how the last attempts went, and when the next one is. Nothing, if it
 * was not tried, or somebody has had it done again or does without it.
 */
export const setupOf = Effect.fn("Failures.setupOf")(function* (id: ServiceId) {
  const { read } = yield* Database;
  const { panel: panels } = yield* Registry;
  const again = yield* goingOn(id);
  const failure = again ?? (yield* givenUp(id));
  if (failure === undefined) return null;
  const isAttempt = ({ action, failed, names }: Pick<typeof moduleLogs, "action" | "failed" | "names">) =>
    sql`(${naming(names, [id])} and ${failed} and ${action} = 'create')`;
  const count = yield* read.$count(moduleLogs, isAttempt(moduleLogs));
  const found = yield* read.query.moduleLogs.findMany({
    columns: { id: true, matters: true, response: true, took: true, createdAt: true },
    where: { RAW: isAttempt },
    orderBy: { id: "desc" },
    limit: shownAttempts,
  });
  const servers = yield* read.query.servers.findMany({
    columns: { id: true, name: true, hostname: true, port: true, module: true },
    where: {
      id: {
        in: Array.flatMap(found, ({ matters }) =>
          Array.flatMap(matters, (matter) => (matter._tag === "Server" ? [matter.id] : [])),
        ),
      },
    },
  });
  const latest = Array.map(found, ({ matters, response, ...attempt }) => ({
    ...attempt,
    server: Array.findFirst(servers, (server) => Array.some(matters, (matter) => matter.id === server.id)).pipe(
      Option.map(({ module, port, ...server }) => ({
        ...server,
        port: port ?? panels.get(module)?.nature.port ?? null,
      })),
      Option.getOrNull,
    ),
    detail: String.replace(/^[A-Z][a-z]+: /, "")(response),
  }));
  // Somebody may have tried it by hand after the job was given up.
  const last = Array.findFirst(latest, ({ createdAt }) => DateTime.isGreaterThan(createdAt, failure.createdAt)).pipe(
    Option.getOrUndefined,
  );
  return {
    trouble: last === undefined ? failure.trouble : Trouble.cases.Elsewhere.make({ detail: last.detail }),
    triedAt: (last ?? failure).createdAt,
    attempts: count,
    latest,
    nextAt: again?.next?.at ?? null,
    isWelcomed: failure.task !== "createSilently",
  } satisfies FailedSetup;
});

/** Whether a service that could not be set up was to be set up without a mail to the customer. */
export const isSilent = Effect.fn("Failures.isSilent")(function* (id: ServiceId) {
  const failure = (yield* goingOn(id)) ?? (yield* givenUp(id));
  return failure?.task === "createSilently";
});

/** Forgets that services could not be set up, as they do not wait for it any more. */
export const settleSetup = Effect.fn("Failures.settleSetup")(function* (ids: ReadonlyArray<ServiceId>) {
  const writer = yield* Writer;
  yield* Effect.forEach(
    ids,
    (id) =>
      Effect.andThen(
        writer.delete(failures).where(isSetup(failures, id)),
        writer.delete(attempts).where(isSetup(attempts, id)),
      ),
    { discard: true },
  );
});

/** Forgets that a domain did not come, as it is on its way now or here. */
export const settleRegistration = Effect.fn("Failures.settleRegistration")(function* (id: DomainId) {
  const writer = yield* Writer;
  yield* writer.delete(failures).where(isRegistration(failures, id));
});

/** Forgets that programs for accounting did not get some documents, as they are to get them once more. */
export const settleFor = Effect.fn("Failures.settleFor")(function* (ids: ReadonlyArray<SubmissionId>) {
  const writer = yield* Writer;
  yield* writer.delete(failures).where(naming(failures.names, ids));
});

/** Forgets that a task of wsctl itself came to nothing, as it has been done since. */
export const settle = Effect.fn("Failures.settle")(function* (task: Task) {
  const writer = yield* Writer;
  yield* writer.delete(failures).where(eq(failures.task, task));
});

/** Whether a job is for a service at a server, or asks the server itself. */
const isFor = (matter: SQLWrapper, serverId: ServerId) =>
  sql`(${matter} ->> 'id' = ${serverId}::text or exists (
    select from ${services} where ${services.id}::text = ${matter} ->> 'id' and ${services.serverId} = ${serverId}))`;

/** How much was given up of what a server was to do. */
export const countAt = Effect.fn("Failures.countAt")(function* (id: ServerId) {
  const { read } = yield* Database;
  return yield* read.$count(failures, isFor(failures.matter, id));
});

/** What was given up at some time of what a server was to do, the latest first. */
export const givenUpAt = Effect.fn("Failures.givenUpAt")(function* (
  serverId: ServerId,
  createdAt: { readonly gte: DateTime.Utc; readonly lte?: DateTime.Utc },
  limit: number,
) {
  const { read } = yield* Database;
  const found: ReadonlyArray<FailureEntry> = yield* read.query.failures.findMany({
    ...shown,
    where: { createdAt, RAW: ({ matter }) => isFor(matter, serverId) },
    orderBy: { id: "desc" },
    limit,
  });
  return found;
});

/** How a job stands that did not succeed so far. */
const retriedFrom = ({ jobId: id, made, matter, subject, task }: typeof attempts.$inferSelect) =>
  Array.map(Array.takeRight(made, 1), ({ at: lastAt, trouble }): RetriedEntry => ({
    id,
    task,
    matter,
    subject,
    trouble,
    tries: made.length,
    lastAt,
  }));

/** What a server has not done yet and is asked again, what has failed last first. */
export const retriedAt = Effect.fn("Failures.retriedAt")(function* (serverId: ServerId, limit: number) {
  const { read } = yield* Database;
  const found = yield* read
    .select()
    .from(attempts)
    .where(isFor(attempts.matter, serverId))
    .orderBy(sql`${attempts.made} -> -1 ->> 'at' desc`)
    .limit(limit);
  return Array.flatMap(found, retriedFrom);
});

/** What could not be done so far for some records and is tried again by itself, with when that is. */
export const retriedAbout = Effect.fn("Failures.retriedAbout")(function* (ids: ReadonlyArray<string>) {
  const { read } = yield* Database;
  const { due } = yield* Jobs;
  const found = yield* read.query.attempts.findMany({ where: { RAW: ({ names }) => naming(names, ids) } });
  const turns = yield* due(Array.map(found, Struct.get("jobId")));
  return Array.map(Array.flatMap(found, retriedFrom), (entry): AwaitedRetry => ({
    ...entry,
    nextAt: Array.findFirst(turns, ({ id }) => id === entry.id).pipe(Option.map(Struct.get("at")), Option.getOrNull),
  }));
});

/** The jobs that were given up, the latest first. */
export const list = Effect.fn("Failures.list")(function* (filter: FailureFilter) {
  const { read } = yield* Database;
  const { serverId } = filter;
  const isMeant = yield* inLog(filter);
  const found = yield* read.query.failures.findMany({
    ...shown,
    where: {
      id: after(filter.before),
      RAW: (failure) =>
        given(
          and(
            isMeant(
              {
                createdAt: failure.createdAt,
                occasion: failure.occasion,
                names: failure.names,
                customerId: holderOf(sql`(${failure.matter} ->> 'id')::uuid`),
              },
              joined(failure.subject),
            ),
            serverId === undefined ? undefined : isFor(failure.matter, serverId),
          ),
        ),
    },
    orderBy: { id: "desc" },
    limit: size + 1,
  });
  return pageOf<FailureEntry>(found);
});

/** Takes a job off the list. */
const take = Effect.fnUntraced(function* (id: FailureId) {
  const writer = yield* Writer;
  return yield* asked(first(writer.delete(failures).where(eq(failures.id, id)).returning()));
});

/** Has a job done again that was given up. If it comes to nothing once more, staff see the tries before that as well. */
export const retry = Effect.fn("Failures.retry")(function* (id: FailureId) {
  const jobs = yield* Jobs;
  const taken = yield* take(id);
  const { createdAt: at, earlier, job: sealed, matter, names, occasion, task, subject, took, trouble } = taken;
  const job = yield* JobStore.open(sealed);
  yield* Attempts.add(Attempts.again(id), { matter, names, subject, task }, [...earlier, { at, took, trouble }]);
  // It goes on with what the job was ordered for.
  yield* following(occasion)(
    Effect.gen(function* () {
      yield* jobs.offer(job, { id: Attempts.again(id) });
      yield* audit({ _tag: "JobRetried", task, subject, matter });
    }),
  );
});

/** The same with all of them or with some, as after a server was away for an hour. */
export const retryAll = Effect.fn("Failures.retryAll")(function* ({ ids }: RetryInput) {
  const { read } = yield* Database;
  const found = yield* read.query.failures.findMany({
    columns: { id: true },
    where: { id: given(ids === undefined ? undefined : { in: [...ids] }) },
    orderBy: { id: "asc" },
  });
  yield* Effect.forEach(found, ({ id }) => retry(id), { discard: true });
});

/**
 * Has everything tried again now that could not be done so far for some records, be it that wsctl has given it up or waits
 * for its next try. Answers whether there was anything.
 */
export const retryAbout = Effect.fn("Failures.retryAbout")(function* (ids: ReadonlyArray<string>) {
  const { hurry } = yield* Jobs;
  const over = yield* about(ids);
  const waiting = yield* retriedAbout(ids);
  yield* Effect.forEach(over, ({ id }) => retry(id), { discard: true });
  yield* hurry(Array.map(waiting, Struct.get("id")));
  yield* Effect.forEach(waiting, ({ matter, subject, task }) => audit({ _tag: "JobRetried", task, subject, matter }), {
    discard: true,
  });
  return over.length + waiting.length > 0;
});

/**
 * Does without a job that was given up. What it left to the staff about a domain stays there, since the customer has paid for
 * it.
 */
export const dismiss = Effect.fn("Failures.dismiss")(function* (id: FailureId) {
  const { matter, task, subject } = yield* take(id);
  yield* audit({ _tag: "JobDismissed", task, subject, matter });
});
