/**
 * Offers work that is done later and outside of transactions, such as
 * speaking to a panel. A job offered in a transaction exists if, and only if,
 * that commits.
 */
import {
  Array,
  Context,
  type DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Record,
  Schedule,
  Schema,
  String,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { PersistedQueue } from "effect/persistence";
import { SqlClient } from "effect/sql";

import type { Brought } from "#domain/Affiliates";
import {
  type ApplicationId,
  type ActivityId,
  type AdminId,
  type ArrivalId,
  type ContractRefundId,
  type CreditEntryId,
  type CustomerId,
  type DeliveryId,
  type HookDeliveryId,
  type DomainId,
  type InvoiceId,
  type MailAccountId,
  MailId,
  type OccasionId,
  type OrderId,
  type PayMethodId,
  type PushBrowserId,
  type ServerId,
  type ServiceId,
  type SubmissionId,
  type TaxRecordId,
  type SettingsPlanId,
  type UpgradeId,
  type TrialId,
} from "#domain/Ids";
import { type DomainJob, Job, type Recipient, type ServiceJob } from "#domain/Job";
import { type Message, type NetworkMessage, noticeOf, type OpenMessage, type StaffMessage } from "#domain/Message";
import type { AuthorityName, GatewayName, Listener, ModuleName, RegistrarName } from "#domain/Modules";
import type { StaffNotice } from "#domain/Vocabulary";

import * as JobStore from "./JobStore.ts";
import { Occasion } from "./Occasion.ts";
import type { Sealed } from "./security/Sealed.ts";
import { Vault } from "./security/Vault.ts";

/**
 * Jobs of one lane do not wait for those of another: a mail does not wait until all domains are looked up, nor for a
 * program that does not answer, or a plugin that takes its time.
 */
export type Lane = "books" | "files" | "intake" | "mail" | "news" | "plugins" | "upkeep" | "work";

const laneOf = Job.match({
  Provision: (): Lane => "work",
  Registrar: ({ work }): Lane => (work === "sync" ? "upkeep" : "work"),
  Charge: (): Lane => "work",
  Book: (): Lane => "work",
  // An import can bring thousands of them.
  Adopt: (): Lane => "upkeep",
  Forget: (): Lane => "work",
  Mail: (): Lane => "mail",
  Tell: (): Lane => "news",
  TellApplication: (): Lane => "news",
  Hear: (): Lane => "plugins",
  TaxId: (): Lane => "work",
  TaxIds: (): Lane => "upkeep",
  TaxRates: (): Lane => "upkeep",
  Costs: (): Lane => "upkeep",
  Deliver: (): Lane => "work",
  Mailbox: (): Lane => "intake",
  File: (): Lane => "intake",
  Usage: (): Lane => "upkeep",
  Compare: (): Lane => "upkeep",
  EndTrial: (): Lane => "work",
  Publish: (): Lane => "work",
  PublishRules: (): Lane => "work",
  Leave: (): Lane => "work",
  EndSecondSteps: (): Lane => "work",
  DeliverReports: (): Lane => "files",
  HandOver: (): Lane => "work",
  Compensate: (): Lane => "work",
  Reimburse: (): Lane => "work",
  RefundCredit: (): Lane => "work",
  Assess: (): Lane => "work",
  Earn: (): Lane => "work",
  // Programs for accounting take few requests at once.
  Submit: (): Lane => "books",
  RecordTax: (): Lane => "books",
  Clear: (): Lane => "books",
  LookIntoInbox: (): Lane => "intake",
  TakeIn: (): Lane => "intake",
  Certify: (): Lane => "work",
  RenewForOther: (): Lane => "work",
  Push: (): Lane => "news",
  Daily: (): Lane => "upkeep",
  Look: (): Lane => "upkeep",
  WatchedNames: (): Lane => "upkeep",
  // Files take long to move, and nothing else waits for that.
  Move: (): Lane => "files",
  Backup: (): Lane => "files",
  Prune: (): Lane => "files",
});

/** So often a job is tried. */
export const maxAttempts = 8;

const laneQueue = (name: Lane) =>
  PersistedQueue.make({
    name,
    schema: JobStore.Stored,
    // One whose last try has ended wsctl comes once more, for a worker to give it up. The queue would tell nobody.
    maxAttempts: maxAttempts + 1,
    retrySchedule: Schedule.exponential("10 seconds", 3).pipe(
      Schedule.modifyDelay(({ duration }) => Effect.succeed(Duration.min(duration, Duration.hours(6)))),
    ),
  });

/** How long a job that can be done may wait until somebody has to look. */
const patience = Duration.minutes(10);

/** The jobs that are not done yet, and those that should be under way by now. */
export interface Backlog {
  readonly jobs: number;
  readonly late: { readonly jobs: number; readonly since: DateTime.Utc } | null;
}

const Counted = Schema.Tuple([
  Schema.Struct({ jobs: Schema.Int, late: Schema.Int, since: Schema.NullOr(Schema.DateTimeUtcFromMillis) }),
]);

const backlog = Effect.map(SqlClient.SqlClient, (sql) => {
  const then = sql`now() - ${Duration.toSeconds(patience)} * interval '1 second'`;
  const isLate = sql`visible_at < ${then} and (acquired_at is null or acquired_at < ${then})`;
  return sql`
    select count(*)::int as jobs, count(*) filter (where ${isLate})::int as late,
      floor(extract(epoch from min(visible_at) filter (where ${isLate}) at time zone current_setting('TimeZone')) * 1000)::float8 as since
    from jobs where state = 'pending'
  `.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Counted)),
    Effect.map(([{ jobs, late, since }]): Backlog => ({ jobs, late: since === null ? null : { jobs: late, since } })),
    Effect.orDie,
  );
});

const encodeKeys = Schema.encodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Boolean)));

/**
 * Forgets the jobs that name any of some keys, done or not: what is erased has
 * no copy left in them. A job that names none, such as one that has a processor
 * forget a payment method, still runs.
 */
const dropping = Effect.map(
  SqlClient.SqlClient,
  (sql) => (keys: ReadonlyArray<string>) =>
    encodeKeys(Record.fromIterableWith(keys, (key) => [key, true])).pipe(
      Effect.flatMap((set) => sql`delete from jobs where mentions(element::jsonb, ${set}::jsonb)`),
      Effect.asVoid,
      Effect.orDie,
    ),
);

const Element = Schema.fromJsonString(JobStore.Stored);

/** Has the jobs that name one record name another, which has taken its place. With `beside`, only those that name one of these too. */
const redirecting = Effect.map(SqlClient.SqlClient, (sql) =>
  Effect.fnUntraced(function* (from: string, to: string, beside?: string) {
    const found = yield* sql<{ sequence: string; element: string }>`
        select sequence, element from jobs where mentions(element::jsonb, jsonb_build_object(${from}::text, true))
          and (${beside ?? null}::jsonb is null or mentions(element::jsonb, ${beside ?? null}::jsonb))
      `;
    yield* Effect.forEach(found, ({ element, sequence }) =>
      Schema.decodeEffect(Element)(element).pipe(
        Effect.flatMap(({ occasion, ...entry }) =>
          Effect.map(JobStore.redirect(entry, from, to), (redirected) => ({ ...redirected, occasion })),
        ),
        Effect.flatMap(Schema.encodeEffect(Element)),
        Effect.flatMap((redirected) => sql`update jobs set element = ${redirected} where sequence = ${sequence}`),
      ),
    );
  }, Effect.orDie),
);

const following = ":next";

/** A job that is ordered while one with its ID is under way has the second of these names, or the first if that one has it. */
const namesOf = (id: string) => [id, `${id}${following}`] as const;
const plain = (name: string): string => String.replace(/:next$/, "")(name);

/**
 * Orders a job with an ID. As long as one with it waits, that is enough: it has seen nothing yet, and nobody takes it up
 * before this transaction is complete, so that it finds what is so then. One that is under way may have seen what was so
 * before. So another one follows it, and is held back until that one is done, as no two of them are done at once.
 */
const ordering = Effect.map(
  SqlClient.SqlClient,
  (sql) =>
    <E, R>(lane: Lane, id: string, add: (name: string) => Effect.Effect<unknown, E, R>) => {
      const own = sql`queue_name = ${lane} and state = 'pending' and id in ${sql.in(namesOf(id))}`;
      return Effect.gen(function* () {
        // Workers pass over what is locked.
        const waiting = yield* sql`select id from jobs where ${own} and acquired_at is null for share`;
        if (Array.isReadonlyArrayNonEmpty(waiting)) return true;
        const [busy] = yield* sql<{ id: string }>`select id from jobs where ${own}`;
        const [first, second] = namesOf(id);
        const name = busy?.id === first ? second : first;
        yield* add(name);
        if (busy !== undefined) {
          yield* sql`
            update jobs set visible_at = 'infinity'
            where queue_name = ${lane} and state = 'pending' and id = ${name} and acquired_at is null
          `;
        }
        // Somebody else may have added it at the same time, and it may be under way by now.
        return false;
      }).pipe(Effect.repeat({ until: (isWaiting) => isWaiting }), sql.withTransaction);
    },
);

/** Lets those jobs of a lane go that were held back for one that is done. */
const releasing = Effect.map(
  SqlClient.SqlClient,
  (sql) => (lane: Lane) =>
    sql`
      update jobs as held set visible_at = now()
      where queue_name = ${lane} and state = 'pending' and visible_at = 'infinity' and not exists (
        select from jobs as other
        where other.queue_name = held.queue_name and other.state = 'pending' and other.id <> held.id
          and other.id in (regexp_replace(held.id, ':next$', ''), held.id || ${following})
      )
    `.pipe(Effect.asVoid, Effect.orDie),
);

const encodeIds = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(Schema.String)));

/** A job whose turn is still to come. */
interface Due {
  readonly id: string;
  readonly at: DateTime.Utc;
}
const Dues = Schema.Array(Schema.Struct({ id: Schema.String, at: Schema.DateTimeUtcFromMillis }));

const looking = Effect.map(
  SqlClient.SqlClient,
  (sql) => (ids: ReadonlyArray<string>) =>
    encodeIds(ids).pipe(
      Effect.flatMap(
        (wanted) => sql`
          select id, floor(extract(epoch from visible_at at time zone current_setting('TimeZone')) * 1000)::float8 as at
          from jobs where state = 'pending' and visible_at > now() and visible_at < 'infinity'
            and id in (select json_array_elements_text(${wanted}::json))
        `,
      ),
      Effect.flatMap(Schema.decodeUnknownEffect(Dues)),
      Effect.map(Array.map((one) => ({ ...one, id: plain(one.id) }))),
      Effect.orDie,
    ),
);

/**
 * They have had their turn one after the other until now, as two with the same moment could come in any order, and one
 * whose moment is still to come would wait until the queue looks again.
 */
const hurrying = Effect.map(
  SqlClient.SqlClient,
  (sql) => (ids: ReadonlyArray<string>) =>
    encodeIds(ids).pipe(
      Effect.flatMap(
        (wanted) => sql`
          update jobs
          set visible_at = clock_timestamp() - (json_array_length(${wanted}::json) - place) * interval '1 millisecond'
          from json_array_elements_text(${wanted}::json) with ordinality as wanted (name, place)
          where id = name and state = 'pending' and acquired_at is null and visible_at < 'infinity'
        `,
      ),
      Effect.asVoid,
      Effect.orDie,
    ),
);

/** Takes a job back with which nobody has begun yet. */
const withdrawing = Effect.map(
  SqlClient.SqlClient,
  (sql) => (id: string) =>
    sql<{ element: string }>`
      delete from jobs where id = ${id} and state = 'pending' and attempts = 0 and acquired_at is null
      returning element
    `.pipe(
      Effect.flatMap(Effect.forEach(({ element }) => Schema.decodeEffect(Element)(element))),
      Effect.map(Array.head),
      Effect.orDie,
    ),
);

/** Which job of the queue it is, how often that was taken up, this time included, and on which occasion it was ordered. */
export interface Turn {
  readonly id: string;
  readonly attempt: number;
  readonly occasion: OccasionId | null;
}

/** What the queue hears of a job that is to be tried again. It keeps what it hears in the database, so it is not why. */
export class Unsettled extends Schema.TaggedError<Unsettled, { readonly brand: unique symbol }>()("Unsettled", {}) {
  override readonly message = "The log says why.";
}

/** By which name a job is found again, and after how long it is done. */
interface Named {
  readonly id: string;
  readonly delay?: Duration.Duration;
}

export class Jobs extends Context.Service<
  Jobs,
  {
    /**
     * Adds a job. One with an `id` is not added again as long as one with it waits, and never done beside another one. It
     * can wait for a moment first.
     */
    readonly offer: (job: Job, options?: Named) => Effect.Effect<void>;
    /** Takes back a job with an ID, unless somebody has begun with it. */
    readonly withdraw: (id: string) => Effect.Effect<Option.Option<Job>>;
    /** Adds a mail, and answers with the ID that it gets here. */
    readonly mail: (recipient: Recipient, message: Message) => Effect.Effect<MailId>;
    /** What is still to be done. */
    readonly backlog: Effect.Effect<Backlog>;
    /** When it is the turn of some jobs. One that is under way or done is left out. */
    readonly due: (ids: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<Due>>;
    /** Has some jobs done now that wait for their next try, in the order in which they are named. */
    readonly hurry: (ids: ReadonlyArray<string>) => Effect.Effect<void>;
    /** Forgets every job that names one of some keys, such as IDs of records or addresses. */
    readonly drop: (keys: ReadonlyArray<string>) => Effect.Effect<void>;
    /**
     * Has every job that names one record name another, which has taken its place. If there are some `beside` it, as an
     * object of their IDs, it is only those that name one of them too.
     */
    readonly redirect: (from: string, to: string, beside?: string) => Effect.Effect<void>;
    /** Waits for a job of a lane and runs it. */
    readonly take: (
      lane: Lane,
    ) => <A, R>(
      does: (job: Job, turn: Turn) => Effect.Effect<A, Unsettled, R>,
    ) => Effect.Effect<A, Unsettled | PersistedQueue.PersistedQueueError, R>;
  }
>()("wsctl/server/Jobs") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const vault = yield* Vault;
      const redirect = yield* redirecting;
      const order = yield* ordering;
      const release = yield* releasing;
      const look = yield* looking;
      const hurry = yield* hurrying;
      const withdraw = yield* withdrawing;
      const unsealed = (job: JobStore.Stored["job"]) => JobStore.open(job).pipe(Effect.provideService(Vault, vault));
      const { afterCommit } = yield* SqlClient.SqlClient;
      const queues = yield* Effect.all({
        books: laneQueue("books"),
        files: laneQueue("files"),
        intake: laneQueue("intake"),
        mail: laneQueue("mail"),
        news: laneQueue("news"),
        plugins: laneQueue("plugins"),
        upkeep: laneQueue("upkeep"),
        work: laneQueue("work"),
      });
      return yield* make({
        offer: Effect.fnUntraced(function* (job, options) {
          const sealed = yield* Effect.provideService(JobStore.seal(job), Vault, vault);
          const element = { ...sealed, occasion: yield* Occasion };
          const lane = laneOf(job);
          const queue = queues[lane];
          if (options === undefined) return yield* queue.offer(element);
          const { delay = Duration.zero, id: name } = options;
          yield* order(lane, name, (id) => queue.offer(element, { id, delay, deduplicate: "untilExecuted" }));
          // The one that is under way may be done before this is complete.
          return yield* afterCommit(release(lane));
        }, Effect.orDie),
        withdraw: (id) =>
          Effect.flatMap(
            withdraw(id),
            Option.match({
              onNone: () => Effect.succeedNone,
              onSome: ({ job }) => Effect.asSome(Effect.orDie(unsealed(job))),
            }),
          ),
        backlog: yield* backlog,
        due: (ids) => look(Array.flatMap(ids, namesOf)),
        hurry: (ids) => hurry(Array.flatMap(ids, namesOf)),
        drop: yield* dropping,
        redirect: (from, to, beside) => Effect.provideService(redirect(from, to, beside), Vault, vault),
        take: (lane) => (does) =>
          queues[lane]
            .take(({ job, occasion }, { attempts: attempt, id }) =>
              unsealed(job).pipe(
                Effect.catchTag("Refused", () =>
                  Effect.andThen(
                    Effect.logError("A job cannot be read, as the key that has sealed it is not in WSCTL_SECRET_KEY"),
                    new Unsettled(),
                  ),
                ),
                Effect.flatMap((opened) => does(opened, { id, attempt, occasion })),
              ),
            )
            .pipe(Effect.ensuring(release(lane))),
      });
    }),
  );
}

/** The jobs of a queue, which each mail enters with an ID of its own. */
export const make = (queue: Omit<Jobs["Service"], "mail">) =>
  Effect.map(SecureRandom.SecureRandom, (random) =>
    Jobs.of({
      ...queue,
      mail: (recipient, message) =>
        Effect.flatMap(random.uuidV7(), (uuid) => {
          const id = MailId.make(uuid);
          return Effect.as(queue.offer({ _tag: "Mail", id, recipient, message }), id);
        }),
    }),
  );

export const provision = (serviceId: ServiceId, work: Exclude<ServiceJob, "change">) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Provision", serviceId, work }, { id: `${work}:${serviceId}` }));

/** Tells the panel of a service about a change of plan. Each change is told, also if another one is on its way. */
export const changePlan = (serviceId: ServiceId, upgradeId: UpgradeId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Provision", serviceId, work: "change" }, { id: `change:${upgradeId}` }));

/** Has the panel of a service give its account the plan that the service has here. */
export const alignPlan = (serviceId: ServiceId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Provision", serviceId, work: "change" }, { id: `alignPlan:${serviceId}` }));

export const registrar = (domainId: DomainId, work: DomainJob) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Registrar", domainId, work }, { id: `${work}:${domainId}` }));

const telling = (deliveryId: HookDeliveryId) => `tell:${deliveryId}`;

export const tell = (deliveryId: HookDeliveryId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Tell", deliveryId }, { id: telling(deliveryId) }));

/** Has an application told whose sign-ins have ended. */
export const tellApplication = (applicationId: ApplicationId) =>
  Jobs.use((jobs) =>
    jobs.offer({ _tag: "TellApplication", applicationId }, { id: `tellApplication:${applicationId}` }),
  );

/** Sends some events now, one after the other, also those that wait for their next try. */
export const tellNow = Effect.fnUntraced(function* (deliveries: ReadonlyArray<HookDeliveryId>) {
  yield* Effect.forEach(deliveries, tell, { discard: true });
  const { hurry } = yield* Jobs;
  yield* hurry(Array.map(deliveries, telling));
});

/** When it is tried the next time to send some events. */
export const nextTries = Effect.fnUntraced(function* (deliveries: ReadonlyArray<HookDeliveryId>) {
  const { due } = yield* Jobs;
  const found = yield* due(Array.map(deliveries, telling));
  return (delivery: HookDeliveryId): DateTime.Utc | null =>
    Option.match(
      Array.findFirst(found, ({ id }) => id === telling(delivery)),
      { onNone: () => null, onSome: ({ at }) => at },
    );
});

/** Has a plugin or a connector hear of an activity. */
export const hear = (listener: Listener, event: string, activityId: ActivityId, customerId: CustomerId | null) =>
  Jobs.use((jobs) =>
    jobs.offer(
      { _tag: "Hear", listener, event, activityId, customerId },
      { id: `hear:${listener.as}:${listener.name}:${activityId}` },
    ),
  );

/** Charges an invoice. After payment methods that were declined for it today, it goes on with the next one. */
export const charge = (invoiceId: InvoiceId, declined: ReadonlyArray<PayMethodId> = []) =>
  Jobs.use((jobs) =>
    jobs.offer({ _tag: "Charge", invoiceId, declined }, { id: Array.join(["charge", invoiceId, ...declined], ":") }),
  );

/** Has a processor asked about a payment method that it has kept for another system. */
export const adopt = (method: Omit<Extract<Job, { readonly _tag: "Adopt" }>, "_tag">) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Adopt", ...method }, { id: `adopt:${method.payMethodId}` }));

/** Has the processor of a payment method that was removed here forget it too. The token goes along as it was sealed. */
export const forget = (method: {
  readonly gateway: GatewayName;
  readonly token: Sealed<"payment">;
  readonly digest: Uint8Array;
}) =>
  Jobs.use((jobs) =>
    jobs.offer(
      { _tag: "Forget", gateway: method.gateway, token: method.token },
      { id: `forget:${method.gateway}:${Base64Url.encode(method.digest)}` },
    ),
  );

/** Asks an authority about the number of a customer. */
export const askAuthority = (customerId: CustomerId, number: string) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "TaxId", customerId, number }, { id: `taxId:${customerId}:${number}` }));

/** Has a service for sales taxes told of a document that is noted for it. */
export const recordTax = (taxRecordId: TaxRecordId, invoiceId: InvoiceId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "RecordTax", taxRecordId, invoiceId }, { id: `recordTax:${taxRecordId}` }));

/** Has a national system for invoices told of all that waits for it. */
export const clear = (system: ModuleName) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Clear", system }, { id: `clear:${system}` }));

/** Has an access point or a national system asked what suppliers have sent. */
export const lookIntoInbox = (source: ModuleName) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "LookIntoInbox", source }, { id: `lookIntoInbox:${source}` }));

/** Has a document of a supplier taken in. */
export const takeIn = (arrivalId: ArrivalId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "TakeIn", arrivalId }, { id: `takeIn:${arrivalId}` }));

/** Has a program for accounting get a document of an invoice. */
export const submit = (submissionId: SubmissionId, invoiceId: InvoiceId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Submit", submissionId, invoiceId }, { id: `submit:${submissionId}` }));

/** Has a service asked how likely an order is a fraud. */
export const assessOrder = (orderId: OrderId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Assess", orderId }, { id: `assess:${orderId}` }));

/** Has a commission given that nobody can decide about now. */
export const earnLater = (earned: { readonly invoiceId: InvoiceId; readonly brought: Brought }) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Earn", ...earned }, { id: `earn:${earned.invoiceId}:${earned.brought.id}` }));

/** Asks an authority about every number that waits for an answer. */
export const askAuthorityAll = (authority: AuthorityName) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "TaxIds", authority }, { id: `taxIds:${authority}` }));

/** Has the panel of a server asked what its services use, unless that is about to happen already. */
export const askUsage = (serverId: ServerId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Usage", serverId }, { id: `usage:${serverId}` }));

/** Has the accounts of a server compared, unless that is about to happen already. */
export const askAccounts = (serverId: ServerId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Compare", serverId }, { id: `compare:${serverId}` }));

/** Has the account of a trial of a product deleted. */
export const endTrial = (trialId: TrialId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "EndTrial", trialId }, { id: `endTrial:${trialId}` }));

/** Has the work of a colleague who has left given to others. */
export const shutOut = (whom: Omit<Extract<Job, { _tag: "Leave" }>, "_tag">) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Leave", ...whom }));

export const endSecondSteps = (whose: Omit<Extract<Job, { _tag: "EndSecondSteps" }>, "_tag">) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "EndSecondSteps", ...whose }));

/** Has the files of what goes out regularly put on the server for them. */
export const deliverReports = (what: Omit<Extract<Job, { _tag: "DeliverReports" }>, "_tag">) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "DeliverReports", ...what }));

export const handOn = (work: Omit<Extract<Job, { _tag: "HandOver" }>, "_tag">) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "HandOver", ...work }));

/** Pays back what a customer has paid who has withdrawn from a contract. */
export const reimburse = (refundId: ContractRefundId, invoiceId: InvoiceId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Reimburse", refundId, invoiceId }, { id: `reimburse:${refundId}` }));

/** Pays back credit that was held for that. */
export const refundCredit = (entryId: CreditEntryId, invoiceId: InvoiceId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "RefundCredit", entryId, invoiceId }, { id: `refundCredit:${entryId}` }));

/** Has parts of a product published that were to be so by now. */
export const publishProduct = (due: Omit<Extract<Job, { _tag: "Publish" }>, "_tag">) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Publish", ...due }));

/** Has rules of the operator hold whose time has come. */
export const publishRules = (planId: SettingsPlanId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "PublishRules", planId }));

/** Has a registrar asked what extensions cost. */
export const askCosts = (name: RegistrarName) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Costs", registrar: name }, { id: `costs:${name}` }));

/** Has the tax rules follow the rates that are published. */
export const askTaxRates = Jobs.use((jobs) => jobs.offer({ _tag: "TaxRates" }, { id: "taxRates" }));

/** Has a delivery through Peppol go on, unless that is about to happen already. */
export const deliver = (deliveryId: DeliveryId, invoiceId: InvoiceId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Deliver", deliveryId, invoiceId }, { id: `deliver:${deliveryId}` }));

/** Reads a mailbox, unless that is about to happen already. */
export const readMailbox = (accountId: MailAccountId) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Mailbox", accountId }, { id: `mailbox:${accountId}` }));

/** Has a browser show what is new about the network. */
export const push = (browserId: PushBrowserId, message: NetworkMessage) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Push", browserId, message }));

/** Sends a message. One that lets its reader into an account can only go to one person, at a given address. */
export const mail: {
  (
    recipient: Extract<Recipient, { _tag: "Contact" | "Follower" | "Newcomer" | "Owner" | "Payer" | "PersonAt" }>,
    message: Message,
  ): Effect.Effect<MailId, never, Jobs>;
  (recipient: Recipient, message: OpenMessage): Effect.Effect<MailId, never, Jobs>;
} = (recipient: Recipient, message: Message) => Jobs.use((jobs) => jobs.mail(recipient, message));

export const mailCustomer = (id: CustomerId, message: OpenMessage) => mail({ _tag: "Customer", id }, message);
/** Sends a message under an ID that is kept elsewhere. Whoever has got the mail with it does not get it again. */
export const mailKept = (id: MailId, customerId: CustomerId, message: OpenMessage) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Mail", id, recipient: { _tag: "Customer", id: customerId }, message }));
/** Sends a message that waits for a moment first, in which it can be taken back. */
export const mailLater = (id: MailId, recipient: Recipient, message: OpenMessage, delay: Duration.Duration) =>
  Jobs.use((jobs) => jobs.offer({ _tag: "Mail", id, recipient, message }, { id, delay }));
/** Takes such a message back, unless it is on its way. */
export const recallMail = (id: MailId) => Jobs.use((jobs) => jobs.withdraw(id));
export const mailStaff = (message: StaffMessage) => mail({ _tag: "Staff", notice: noticeOf[message._tag] }, message);
/** Tells an administrator what concerns them, if they want to be told of such things. */
export const mailColleague = (id: AdminId, notice: StaffNotice, message: OpenMessage) =>
  mail({ _tag: "Colleague", id, notice }, message);
export const mailAdmin = (id: AdminId, message: OpenMessage) =>
  mail({ _tag: "Person", person: { _tag: "Admin", id } }, message);
