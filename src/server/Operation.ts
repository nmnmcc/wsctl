/**
 * One operation of the business: a transaction, the rules of the operator as
 * they are when it begins, and who performs it.
 *
 * Locks are taken in one order, so that no two operations wait for each
 * other: a customer, a promotion, products, servers, the invoice counter.
 * Whatever belongs to a customer is changed under the lock of the customer,
 * which makes changes to one account happen one after the other. A change
 * requires `Account`, and only `withAccount` provides it.
 */
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import {
  Array,
  Context,
  Data,
  DateTime,
  Deferred,
  Effect,
  Equal,
  MutableRef,
  Option,
  Predicate,
  Ref,
  Schema,
  Struct,
} from "effect";

import type { Activity } from "#domain/Activity";
import { Address } from "#domain/Address";
import type * as Amount from "#domain/Amount";
import { type CalendarDate, ofInstant } from "#domain/CalendarDate";
import { Forbidden, isRefused, NotFound, reasonOf, Refused } from "#domain/Errors";
import { type ActivityId, type CustomerId, HookId, type UserId } from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import type { Money } from "#domain/Money";
import type { Person } from "#domain/Person";
import { Registrant } from "#domain/Registrant";
import { companyCountry, setting, Settings } from "#domain/Settings";
import { expected, type Line, type Policy } from "#domain/Tax";
import type { Email } from "#domain/Text";
import type { CustomerStatus } from "#domain/Vocabulary";

import { actingAdmin, Actor, type ActorKind, columns } from "./Actor.ts";
import { apart, beyond, remembering } from "./database/Changes.ts";
import { Database, explain, type Failure, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import type { Assessed, Question } from "./modules/TaxService.ts";
import { following, Occasion } from "./Occasion.ts";
import { KeptArea, KeptCountry, KeptOpenCountry } from "./Places.ts";
import * as Sent from "./Sent.ts";
import { wordingFor } from "./Wording.ts";

/** An address as it was saved, with an area of its country. */
const KeptAddress = Address.mapFields(Struct.assign({ country: KeptCountry, area: KeptArea }));

/** The address of the company, in a country where it can be. */
const KeptCompanyAddress = KeptAddress.mapFields(Struct.assign({ country: KeptOpenCountry }));

/** The rules as they are kept, which `Settings` saves only with addresses that it has looked at. */
export const KeptSettings = Settings.mapFields(
  Struct.assign({
    companyAddress: setting(Schema.NullOr(KeptCompanyAddress), null),
    companyAddressAbroad: setting(Schema.NullOr(KeptCompanyAddress), null),
    domainContact: setting(Schema.NullOr(Registrant.to.mapFields(Struct.assign({ address: KeptAddress }))), null),
  }),
);
export type KeptSettings = typeof KeptSettings.Type;

/** The rules of the operator and the day, as they were when the operation began. */
export class Office extends Context.Service<
  Office,
  { readonly settings: KeptSettings; readonly today: CalendarDate; readonly now: DateTime.Utc }
>()("wsctl/server/Office") {}

/** Where the rules of the operator are stored. */
export const settingsKey = "settings";

/** The rules as `decodeSettings` reads them. */
export const storedSettings = { text: sql<string>`${tables.settings.value}::text` };

const SettingsText = Schema.fromJsonString(KeptSettings);

/** Every operation reads the rules, and they seldom change. So what the last text said is not found out again. */
const decoded = MutableRef.make<{ readonly text: string | null; readonly settings: KeptSettings } | null>(null);

export const decodeSettings = Effect.fnUntraced(function* (stored: ReadonlyArray<{ readonly text: string }>) {
  const text = Option.getOrNull(Option.map(Array.head(stored), Struct.get("text")));
  const before = MutableRef.get(decoded);
  if (before !== null && before.text === text) return before.settings;
  const settings =
    text === null ? yield* Schema.decodeEffect(KeptSettings)({}) : yield* Schema.decodeEffect(SettingsText)(text);
  MutableRef.set(decoded, { text, settings });
  return settings;
}, Effect.orDie);

/** The rules as they were read last, for whoever has to do without the database, or nothing if nobody has read any. */
export const lastRules = Effect.sync(() => MutableRef.get(decoded)?.settings ?? null);

const officeOf = (settings: KeptSettings) =>
  Effect.map(DateTime.now, (now) =>
    Office.of({ settings, now, today: ofInstant(DateTime.setZone(now, settings.timeZone)) }),
  );

const rules = remembering<KeptSettings>()(
  settingsKey,
  Database.use(({ read }) =>
    read
      .select(storedSettings)
      .from(tables.settings)
      .where(eq(tables.settings.key, settingsKey))
      .pipe(Effect.orDie, Effect.flatMap(decodeSettings)),
  ),
);

/** Rules that somebody would like to have. */
const Supposed = Context.Reference<KeptSettings | null>("wsctl/server/Supposed", { defaultValue: () => null });

/** The rules and the day for someone who only reads. */
export const office = Effect.flatMap(
  Effect.filterOrElse(Supposed, Predicate.isNotNull, () => rules),
  officeOf,
);

/**
 * Has someone who only reads find these rules instead of those that hold. What they see is for nobody else. Operations
 * go by the rules that hold, whoever begins them.
 */
export const supposing =
  (settings: KeptSettings) =>
  <A, E, R>(seeing: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    apart(Effect.provideService(seeing, Supposed, settings));

/** Something that the log got, with the hooks that wait for such events, if any do. */
export interface News {
  readonly id: ActivityId;
  readonly activity: Activity;
  readonly customerId: CustomerId | null;
  /** The person it concerns, who signs in. */
  readonly userId: UserId | null;
  readonly actor: ActorKind;
  readonly hooks: ReadonlyArray<HookId>;
}

/** What an operation has done so far, of which hooks and plugins may be told. */
export class Newsdesk extends Context.Service<Newsdesk, Ref.Ref<ReadonlyArray<News>>>()("wsctl/server/Newsdesk") {}

/** Has others told of what happened, in the same transaction. */
export class Herald extends Context.Service<
  Herald,
  { readonly tell: (news: News) => Effect.Effect<void, Failure, Writer | Office> }
>()("wsctl/server/Herald") {}

/** Where nothing really happens, nobody hears of it. */
export const unheard = Herald.of({ tell: () => Effect.void });

interface Claimed {
  /** Is done at the beginning of the transaction. */
  readonly begun: Effect.Effect<void, Failure, Writer>;
  /** Is done once the transaction is over and everything is changed. */
  readonly ended: Effect.Effect<void>;
}

export const unclaimed: Claimed = { begun: Effect.void, ended: Effect.void };

/**
 * What belongs to the changes of a call besides, for whoever makes sure that nothing is changed twice, or once somebody else
 * has changed it.
 */
export const Claim = Context.Reference<Claimed>("wsctl/server/Claim", { defaultValue: () => unclaimed });

/** What a service has said of the taxes on a document. Nothing if none knows them, or did not answer in time. */
type Answer = (Assessed & { readonly service: ModuleName }) | null;

/** Asks the service for the country in which something is sold. */
export class Inquirer extends Context.Service<
  Inquirer,
  { readonly ask: (question: Question) => Effect.Effect<Answer> }
>()("wsctl/server/Inquirer") {}

/** Where nothing is really sold, nobody is asked. */
export const incurious = Inquirer.of({ ask: () => Effect.succeed(null) });

/** What was asked while something was done or read, and what was answered before it began. */
export class Answers extends Context.Service<
  Answers,
  {
    readonly known: ReadonlyArray<{ readonly question: Question; readonly answer: Answer }>;
    readonly open: Ref.Ref<ReadonlyArray<Question>>;
  }
>()("wsctl/server/Answers") {}

/** What a service says. If nobody has asked it yet, that is done, and whatever asks here begins anew with the answer. */
export const answerTo = Effect.fnUntraced(function* (question: Question) {
  const { known, open } = yield* Answers;
  const found = Array.findFirst(known, (one) => Equal.equals(one.question, question));
  if (Option.isNone(found)) yield* Ref.update(open, Array.append(question));
  return Option.match(found, { onNone: () => null, onSome: Struct.get("answer") });
});

/** Something was made without answers that it needs. */
class Unanswered extends Data.TaggedError("Unanswered")<{ readonly questions: ReadonlyArray<Question> }> {}
const isUnanswered = (error: unknown): error is Unanswered => error instanceof Unanswered;

/** So often new questions may come up with the answers to others. What is open then goes without an answer. */
const mostRounds = 5;

/**
 * Makes something, and has it made anew as long as it asks something that nobody was asked before. Nobody is asked while
 * it is made, which would hold up everybody else who waits for the same account. So what `making` completes fails as soon
 * as it is over, whatever came of it without the answers, and has to leave nothing behind then.
 */
const answering = <A, E, R>(
  making: (
    complete: <B, E2, R2>(effect: Effect.Effect<B, E2, R2>) => Effect.Effect<B, E2 | Unanswered, Exclude<R2, Answers>>,
  ) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const { ask } = yield* Inquirer;
    const answers = yield* Ref.make<{ readonly known: Answers["Service"]["known"]; readonly rounds: number }>({
      known: [],
      rounds: 0,
    });
    const learn = Effect.fnUntraced(function* ({ questions }: Unanswered) {
      yield* beyond;
      const learnt = yield* Effect.forEach(
        Array.dedupeWith(questions, Equal.equals),
        (question) => Effect.map(ask(question), (answer) => ({ question, answer })),
        { concurrency: "unbounded" },
      );
      yield* Ref.update(answers, ({ known, rounds }) => ({ known: [...known, ...learnt], rounds: rounds + 1 }));
    });
    return yield* making((effect) =>
      Effect.gen(function* () {
        const { known, rounds } = yield* Ref.get(answers);
        const open = yield* Ref.make<ReadonlyArray<Question>>([]);
        const made = yield* Effect.exit(Effect.provideService(effect, Answers, { known, open }));
        const questions = yield* Ref.get(open);
        if (rounds < mostRounds && Array.isReadonlyArrayNonEmpty(questions))
          return yield* new Unanswered({ questions });
        return yield* made;
      }),
    ).pipe(
      Effect.tapError((error) => (isUnanswered(error) ? learn(error) : Effect.void)),
      Effect.retry({ while: isUnanswered }),
      Effect.catchIf(isUnanswered, Effect.die),
    );
  });

/**
 * Runs an effect in a transaction. When it ends and everything is as it will be, others are told of what it did. If a
 * service has to be asked first what the taxes on something are, all of it is undone and done anew.
 */
export const operation = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  answering((complete) =>
    Effect.gen(function* () {
      const { transaction } = yield* Database;
      const { tell } = yield* Herald;
      const occasion = yield* Occasion;
      const { begun, ended } = yield* Claim;
      return yield* transaction(
        Effect.gen(function* () {
          yield* begun;
          const desk = yield* Ref.make<ReadonlyArray<News>>([]);
          const result = yield* effect.pipe(
            Effect.provideService(Newsdesk, desk),
            Effect.provideService(Claim, unclaimed),
            complete,
          );
          yield* Effect.forEach(yield* Ref.get(desk), tell, { discard: true });
          return result;
        }).pipe(Effect.provideService(Office, yield* Effect.flatMap(rules, officeOf)), following(occasion)),
      ).pipe(Effect.tap(ended));
    }),
  );

/** Ends the transaction, so that nothing of it stays. */
class Undone extends Data.TaggedError("Undone") {}

/**
 * Does something as an operation does and then takes all of it back, so that what would come of it is known and nobody has to
 * write down a second time what follows from what. What the rules forbid is refused here too. Nobody hears of it.
 */
export const rehearsal = Effect.fn("rehearsal")(function* <A, E, R>(effect: Effect.Effect<A, E, R>) {
  const seen = yield* Deferred.make<A>();
  const { hold } = yield* Database;
  yield* operation(
    Effect.gen(function* () {
      const result = yield* effect;
      yield* hold;
      yield* Deferred.succeed(seen, result);
      return yield* new Undone();
    }),
  ).pipe(
    Effect.provideService(Herald, unheard),
    Effect.catchTag("Undone", () => Effect.void),
  );
  return yield* Deferred.await(seen);
});

/**
 * Runs an effect that only reads, with the rules of the operator as they are now. What a service has said of taxes is in no
 * answer that is given again.
 */
export const inquiry = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  answering((complete) =>
    Effect.gen(function* () {
      return yield* Effect.provideService(complete(effect), Office, yield* office).pipe(Effect.catch(explain));
    }),
  );

/** The first row of a query, if it has one. */
export const first = <A, E, R>(query: Effect.Effect<ReadonlyArray<A>, E, R>): Effect.Effect<A | undefined, E, R> =>
  Effect.map(query, (rows) => rows[0]);

/** Nothing has one of these IDs, which whoever sent it finds in the part of it that is named. */
export const unfound = (...ids: ReadonlyArray<string>): Effect.Effect<never, NotFound> =>
  Effect.flatMap(Sent.partOf(ids), (part) => Effect.fail(new NotFound(part)));

/** Refuses a record that is to refer to another one which is not there. */
export const referringTo = (id: string): Effect.Effect<never, Refused> =>
  Effect.flatMap(Sent.partOf([id]), (part) => Effect.fail(new Refused({ rule: "reference_missing", ...part })));

/** What a query finds for someone who asked for it by its ID. */
export const asked = <A, E, R>(query: Effect.Effect<A | undefined, E, R>): Effect.Effect<A, E | NotFound, R> =>
  Effect.flatMap(Sent.lookingFor(query), ([found, ids]) =>
    found === undefined ? unfound(...ids) : Effect.succeed(found),
  );

/** One of the records that were found, for someone who asked for it by its ID. */
export const among = <A extends { readonly id: string }>(
  records: ReadonlyArray<A>,
  id: A["id"],
): Effect.Effect<A, NotFound> =>
  Option.match(
    Array.findFirst(records, (record) => record.id === id),
    { onNone: () => unfound(id), onSome: Effect.succeed },
  );

/** Each of these IDs has to be among those that are there. */
export const requireAll = <A extends string>(
  ids: ReadonlyArray<A>,
  there: ReadonlyArray<A>,
): Effect.Effect<void, NotFound> =>
  Option.match(
    Array.findFirst(ids, (id) => !Array.contains(there, id)),
    { onNone: () => Effect.void, onSome: (id) => unfound(id) },
  );

/** Says which part of what was sent it is that is refused, so that people find what they have to change. */
export const inPart =
  (place: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | Refused, R> =>
    Effect.mapError(effect, (error) =>
      isRefused(error)
        ? new Refused({ ...reasonOf(error), part: error.part === undefined ? place : `${place}.${error.part}` })
        : error,
    );

/** Refuses what was sent under a name that nobody knows there, and says which names are known. */
export const requireKnown = (
  sent: Readonly<Record<string, unknown>>,
  known: ReadonlyArray<string>,
  place: string,
): Effect.Effect<void, Refused> =>
  Option.match(
    Array.findFirst(Struct.keys(sent), (name) => !Array.contains(known, name)),
    {
      onNone: () => Effect.void,
      onSome: (name) =>
        Effect.fail(new Refused({ rule: "field_unknown", detail: name, part: `${place}.${name}`, known })),
    },
  );

/** What a query finds because another record refers to it, or because it was just written. */
export const known = <A, E, R>(query: Effect.Effect<A | undefined, E, R>): Effect.Effect<A, E, R> =>
  Effect.filterOrElse(query, Predicate.isNotUndefined, () => Effect.die(new NotFound()));

type Stored = typeof tables.customers.$inferSelect;

/** A customer that is there. An erased account is no customer, and what it keeps belongs to the books. */
export type Customer = Omit<Stored, "email" | "ownerId" | "status"> & {
  readonly email: Email;
  readonly ownerId: UserId;
  readonly status: CustomerStatus;
};

/** The customer of an account, unless it was erased. */
export const customerOf = ({ email, ownerId, status, ...rest }: Stored): Customer | undefined =>
  email === null || ownerId === null || status === "erased" ? undefined : { ...rest, email, ownerId, status };

/** The customer of an account, which is not there once it was erased. */
export const present = (stored: Stored) => asked(Effect.succeed(customerOf(stored)));

/** The customer whose record the operation has locked, as it was then. */
export class Account extends Context.Service<
  Account,
  { readonly customer: Customer; readonly currency: typeof tables.currencies.$inferSelect }
>()("wsctl/server/Account") {}

/**
 * Locks the accounts of several customers, in the same order whoever needs them, so that no two operations wait for each
 * other. An operation on more than one account does this first.
 */
export const lockAccounts = Effect.fnUntraced(function* (ids: ReadonlyArray<CustomerId>) {
  const writer = yield* Writer;
  const { customers } = tables;
  return yield* writer
    .select()
    .from(customers)
    .where(inArray(customers.id, [...ids]))
    .orderBy(customers.id)
    .for("update");
});

/** Runs an effect on the locked account of a customer. */
export const withAccount =
  (id: CustomerId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E | NotFound | Failure, Writer | Exclude<R, Account>> =>
    Effect.gen(function* () {
      const writer = yield* Writer;
      const customer = yield* present(
        yield* asked(first(writer.select().from(tables.customers).where(eq(tables.customers.id, id)).for("update"))),
      );
      const currency = yield* known(writer.query.currencies.findFirst({ where: { code: customer.currency } }));
      return yield* Effect.provideService(effect, Account, { customer, currency });
    });

const accounts = remembering<Account["Service"], Failure | NotFound>();

/** Runs an effect that only reads on the account of a customer, without locking it. */
export const ofAccount =
  (id: CustomerId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const { read } = yield* Database;
      const account = accounts(
        id,
        Effect.flatMap(
          asked(read.query.customers.findFirst({ where: { id }, with: { money: true } })),
          ({ money, ...stored }) => Effect.map(present(stored), (customer) => ({ customer, currency: money })),
        ),
      );
      return yield* Effect.provideServiceEffect(effect, Account, account);
    });

const HookIds = Schema.Array(HookId);

type Concerned = Pick<typeof tables.activities.$inferInsert, "customerId" | "userId">;

/** Writes into the log what the operation does, and whom it concerns. Answers what others are to be told of it. */
const enter = Effect.fn("audit")(function* (activity: Activity, concerned: Concerned, hook?: HookId) {
  const writer = yield* Writer;
  // Such calls are refused before they come here. Were one forgotten, nothing would be changed all the same.
  const actor = yield* Actor.pipe(
    Effect.filterOrFail(
      (one) => one._tag !== "Admin" || one.errand?.mayChange !== false,
      () => new Forbidden({ why: "looks_only" }),
    ),
    Effect.orDie,
  );
  const { activities, hooks } = tables;
  const waiting = writer
    .select({ ids: sql`coalesce(jsonb_agg(${hooks.id}), '[]')` })
    .from(hooks)
    .where(
      or(
        and(hooks.enabled, sql`${hooks.events} ? ${activity._tag}`),
        hook === undefined ? undefined : eq(hooks.id, hook),
      ),
    );
  const { id, ids } = yield* known(
    first(
      writer
        .insert(activities)
        .values({ ...columns(actor), ...concerned, activity, occasion: yield* Occasion })
        .returning({ id: activities.id, ids: sql`(${waiting})` }),
    ),
  );
  const found = yield* Effect.orDie(Schema.decodeUnknownEffect(HookIds)(ids));
  const { customerId = null, userId = null } = concerned;
  return { id, activity, customerId, userId, actor, hooks: found } satisfies News;
});

/**
 * Writes into the log what the operation does, and whom it concerns. The
 * hooks that wait for that get to know of it, `hook` whatever it waits for,
 * and the plugins that listen for it.
 */
const note = Effect.fnUntraced(function* (activity: Activity, concerned: Concerned, hook?: HookId) {
  const news = yield* enter(activity, concerned, hook);
  yield* Ref.update(yield* Newsdesk, Array.append(news));
  return news.id;
});

/** Writes into the log what the operation does, and whose account it concerns. A hook that is named is told of it. */
export const audit = (activity: Activity, customerId: CustomerId | null = null, hook?: HookId) =>
  Effect.asVoid(note(activity, { customerId }, hook));

/** The same of what the operation is about to delete. Others are told of it as it still is, since nothing is left at the end. */
export const auditDeletion = Effect.fnUntraced(function* (activity: Activity, customerId: CustomerId | null) {
  const { tell } = yield* Herald;
  yield* tell(yield* enter(activity, { customerId }));
});

/** The same for whoever has more to say of the entry than the log does, such as to whom something was given by it. */
export const audited = (activity: Activity, customerId: CustomerId | null = null) => note(activity, { customerId });

/**
 * Writes into the log that an administrator works on something, and then not again for some minutes. A draft that saves
 * itself whenever nobody types would hide there whatever else happens. What has an ID is the same thing under another
 * name too, as that may be what is being typed.
 */
export const auditWork = Effect.fn("auditWork")(function* (activity: Activity, customerId: CustomerId | null = null) {
  const writer = yield* Writer;
  const actorId = yield* actingAdmin;
  const { activities } = tables;
  const given = sql`${sql.param(activity, activities.activity)}::jsonb`;
  const isSame = sql`${activities.activity} - 'name' = ${given} - 'name'
    and (${activities.names} <> '[]' or ${activities.activity} = ${given})`;
  const isSaid =
    actorId !== null &&
    (yield* writer.$count(
      activities,
      and(eq(activities.actorId, actorId), gt(activities.createdAt, sql`now() - interval '10 minutes'`), isSame),
    )) > 0;
  if (!isSaid) yield* audit(activity, customerId);
});

/** Writes into the log what the operation does about someone who signs in, and in which account they are. */
export const auditPerson = (person: Person, activity: Activity, customerId: CustomerId | null = null) =>
  Effect.asVoid(note(activity, { customerId, userId: person._tag === "User" ? person.id : null }));

/** Writes into the log what the operation does to the account. */
export const auditAccount = (activity: Activity) =>
  Effect.flatMap(Account, ({ customer }) => audit(activity, customer.id));

/** How to speak to the customer. */
export const accountWording = Effect.gen(function* () {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  return yield* wordingFor({ ...customer, region: customer.address?.country ?? null }, settings);
});

/** The operator's own language, for names that the log keeps. */
export const officeWording = Effect.flatMap(Office, ({ settings }) =>
  wordingFor({ language: settings.language, region: companyCountry(settings), timeZone: null }, settings),
);

/** An amount in the currency of the account. */
export const accountMoney = (amount: Amount.Amount) =>
  Effect.map(Account, ({ currency: { code, decimals } }): Money => ({ amount, currency: { code, decimals } }));

/** What the account will have to pay for some lines, without asking a service for the taxes on them. */
export const expectedOf = (policy: Policy, lines: ReadonlyArray<Line>) =>
  Effect.map(Account, ({ currency: { code, decimals } }) => expected(policy, lines, { code, decimals }));

/**
 * What comes of something that may fail without harm to what is done beside it. What went wrong is in the log of the
 * program. Whoever is stopped comes to no handler, so an interruption that one sees is a failure as any other: what a
 * driver or a plugin gives has interrupted itself.
 */
export const unlessItFails = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  problem: string,
): Effect.Effect<Option.Option<A>, never, R> =>
  effect.pipe(
    Effect.asSome,
    Effect.catchCause((cause) => Effect.as(Effect.logError(problem, cause), Option.none())),
  );

/** Lets something that is done again and again fail without harm to what is done beside it. */
export const onItsOwn = <A, E, R>(effect: Effect.Effect<A, E, R>, problem: string): Effect.Effect<void, never, R> =>
  Effect.asVoid(unlessItFails(effect, problem));
