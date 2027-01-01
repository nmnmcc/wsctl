/**
 * Has mailing lists elsewhere have on them whoever wants every mail with news, and ends the consent here of whoever leaves
 * there. Nothing is told when something happens: from time to time the accounts are compared with what a program knows, and
 * whatever is different is told. So nothing is missed, whatever has changed them.
 */
import { and, eq, inArray, isNotNull, ne, notExists, notInArray, type SQL, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Equal, Option, Result, Schema, Stream, Struct } from "effect";

import { type ListStanding, mostRefusals, Subscriber } from "#domain/MailingLists";
import type { ModuleName } from "#domain/Modules";
import { grants } from "#domain/Permission";
import { Email } from "#domain/Text";
import { LiveServiceStatus } from "#domain/Vocabulary";

import * as Accounts from "./Accounts.ts";
import { Actor, system } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { exclusively } from "./Lease.ts";
import { refuse } from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import type { Known, MailingList } from "./modules/MailingList.ts";
import { isModuleError, type ModuleError } from "./modules/ModuleError.ts";
import { isReader } from "./News.ts";
import { audit, inquiry, lockAccounts, Office, onItsOwn, operation, withAccount } from "./Operation.ts";
import { self } from "./Staff.ts";
import { converted, ownCurrency, worths } from "./Worths.ts";

const {
  activities,
  customerGroups,
  customers,
  listSubscribers,
  mailingLists,
  orders,
  products,
  services,
  transactions,
} = tables;

/** So often each list is compared. */
const pause = { minutes: 15 };

/** Who has left is asked from a while before the last time on, as no two clocks are alike. */
const overlap = { hours: 1 };

/** So many are told of at once. The others wait for the next minute. */
const atOnce = 200;

type Row = typeof listSubscribers.$inferSelect;

/** Somebody whom a program knows. */
const knownIn = ({ reference, told }: Row): Known | null =>
  reference === null || told === null ? null : { reference, told };

/** Tables for `with`, of which `wanted` has what is told of each address that gets every mail with news, or of one alone. */
const wanting = Effect.fnUntraced(function* (email: Email | null) {
  const { settings } = yield* Office;
  const zone = DateTime.zoneToString(settings.timeZone);
  const isMeant = and(
    isReader("news"),
    eq(customers.marketing, "all"),
    email === null ? undefined : eq(customers.email, email),
  );
  const product = sql`coalesce(${products.name} ->> ${settings.language}, (
    select said.value from jsonb_each_text(${products.name}) as said order by said.key <> 'en', said.key limit 1
  ))`;
  return sql`theirs as materialized (
      select ${customers.id} as id, ${customers.email} as email, ${customers.name} as name,
        ${customers.company} as company, ${customers.language} as language, ${customers.address} ->> 'country' as country,
        ${customerGroups.name} as group_name, ${customers.currency} as currency,
        (${customers.createdAt} at time zone ${zone})::date as since
      from ${customers}
      left join ${customerGroups} on ${customerGroups.id} = ${customers.groupId}
      where ${isMeant}
    ),
    worths as (${worths(
      sql`select ${transactions.paidOn} as day, theirs.currency
        from theirs join ${transactions} on ${transactions.customerId} = theirs.id`,
      zone,
    )}),
    income as (
      select theirs.email, sum(${converted(sql`${transactions.amount}`)})::bigint as amount
      from theirs
      join ${transactions} on ${transactions.customerId} = theirs.id
      join worths on worths.day = ${transactions.paidOn} and worths.currency = theirs.currency
      group by theirs.email
    ),
    bought as (
      select theirs.email, count(*) as count, max(${orders.placedOn}) as last
      from theirs
      join ${orders} on ${orders.customerId} = theirs.id and ${eq(orders.status, "active")}
      group by theirs.email
    ),
    used as (
      select theirs.email, jsonb_agg(distinct ${product}) as names
      from theirs
      join ${services} on ${services.customerId} = theirs.id and ${services.parentId} is null
        and ${services.status} = any(${sql.param([...LiveServiceStatus.literals])}::service_status[])
      join ${products} on ${products.id} = ${services.productId}
      group by theirs.email
    ),
    wanted as (
      select distinct on (theirs.email) theirs.email, jsonb_build_object(
        'id', theirs.id, 'email', theirs.email, 'name', theirs.name, 'company', theirs.company,
        'language', theirs.language, 'country', theirs.country, 'group', theirs.group_name,
        'products', coalesce(used.names, '[]'), 'orders', coalesce(bought.count, 0), 'lastOrderOn', bought.last,
        'customerSince', min(theirs.since) over (partition by theirs.email),
        'paid', jsonb_build_object('amount', coalesce(income.amount, 0), 'currency', ${ownCurrency})
      ) as card
      from theirs
      left join used on used.email = theirs.email
      left join bought on bought.email = theirs.email
      left join income on income.email = theirs.email
      order by theirs.email, theirs.id
    )`;
});

const rowsOf = Effect.fnUntraced(function* (query: SQL) {
  const { stream } = yield* Database;
  return yield* Stream.runCollect(stream(query));
});

const decodeCards = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ card: Schema.toCodecJson(Subscriber) })));

/** What is told of an address, if it gets every mail with news. */
const subscriberAt = Effect.fnUntraced(function* (email: Email) {
  const rows = yield* rowsOf(sql`with ${yield* wanting(email)} select card from wanted`);
  const cards = yield* Effect.orDie(decodeCards(rows));
  return Option.getOrNull(Option.map(Array.head(cards), Struct.get("card")));
});

const decodeAddresses = Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ email: Email })));

/**
 * The addresses of which a program has to be told something. What it did not take is not told again as it is, and taking
 * somebody off is, as they want no more mails from there. An address that nobody has any more is deleted there.
 */
const openIn = Effect.fnUntraced(function* (service: ModuleName) {
  const rows = yield* rowsOf(sql`with ${yield* wanting(null)},
    known as (select * from ${listSubscribers} where ${listSubscribers.service} = ${service})
    select coalesce(wanted.email, known.email) as email
    from wanted
    full join known on known.email = wanted.email
    where case
      when known.email is null then true
      when wanted.email is null then known.is_on or known.reference is null
        or not exists (select from ${customers} where ${customers.email} = known.email)
      else known.refused is distinct from wanted.card
        and (not known.is_on or known.trouble is not null or known.told is distinct from wanted.card)
    end
    -- One that always fails does not stand in the way of the others.
    order by random()
    limit ${atOnce}`);
  return Array.map(yield* Effect.orDie(decodeAddresses(rows)), Struct.get("email"));
});

/** What a program is to be told of an address, by how things are now. */
type Task =
  /** The row is the one of the person, who may have had another address. */
  | { readonly _tag: "Put"; readonly subscriber: Subscriber; readonly row: Row | undefined }
  | { readonly _tag: "Leave"; readonly row: Row; readonly known: Known }
  | { readonly _tag: "Forget"; readonly row: Row };

/** Whether a program knows somebody as they are, or did not take them so. */
const isTold = ({ isOn, refused, told, trouble }: Row, subscriber: Subscriber): boolean =>
  Equal.equals(refused, subscriber) || (isOn && trouble === null && Equal.equals(told, subscriber));

const taskFor = Effect.fnUntraced(function* (service: ModuleName, email: Email) {
  const { read } = yield* Database;
  const rowAt = (address: Email) => read.query.listSubscribers.findFirst({ where: { service, email: address } });
  const row = yield* rowAt(email);
  const subscriber = yield* subscriberAt(email);
  if (row === undefined) {
    if (subscriber === null) return null;
    // Whoever has another address now is the same person there, unless somebody else has the former one.
    const [former] = yield* read
      .select()
      .from(listSubscribers)
      .where(
        and(
          eq(listSubscribers.service, service),
          sql`${listSubscribers.told} ->> 'id' = ${subscriber.id}`,
          notExists(read.select().from(customers).where(eq(customers.email, listSubscribers.email))),
        ),
      )
      .limit(1);
    return { _tag: "Put", row: former, subscriber } satisfies Task;
  }
  if (subscriber !== null) return isTold(row, subscriber) ? null : ({ _tag: "Put", row, subscriber } satisfies Task);
  const known = knownIn(row);
  if (known === null) return { _tag: "Forget", row } satisfies Task;
  if ((yield* read.$count(customers, eq(customers.email, email))) > 0) {
    return row.isOn ? ({ _tag: "Leave", row, known } satisfies Task) : null;
  }
  const holder = yield* read.query.customers.findFirst({ where: { id: known.told.id }, columns: { email: true } });
  // Whoever was erased has no address any more.
  const address = holder?.email ?? null;
  const moved = address === null || (yield* rowAt(address)) !== undefined ? null : yield* subscriberAt(address);
  return moved === null
    ? ({ _tag: "Forget", row } satisfies Task)
    : ({ _tag: "Put", row, subscriber: moved } satisfies Task);
});

/** Whether somebody with an address has agreed to get news since a moment. */
const hasAgreedSince = Effect.fnUntraced(function* (email: Email, moment: DateTime.Utc) {
  const { read } = yield* Database;
  const [agreed] = yield* read
    .select({ id: activities.id })
    .from(activities)
    .innerJoin(customers, eq(customers.id, activities.customerId))
    .where(
      and(
        eq(customers.email, email),
        sql`${activities.activity} ->> '_tag' = 'ConsentGiven'`,
        sql`${activities.createdAt} > ${DateTime.formatIso(moment)}::timestamptz`,
      ),
    )
    .limit(1);
  return agreed !== undefined;
});

/** Ends the consent of every account with an address, as whoever reads it has left a list elsewhere. */
const endConsent = Effect.fnUntraced(function* (email: Email, list: string) {
  const writer = yield* Writer;
  const theirs = yield* writer
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.email, email), ne(customers.marketing, "none")));
  const locked = yield* lockAccounts(Array.map(theirs, Struct.get("id")));
  yield* Effect.forEach(locked, ({ id }) => withAccount(id)(Accounts.chooseNews("none", { list })), { discard: true });
});

const isRow = ({ email, service }: Pick<Row, "email" | "service">) =>
  and(eq(listSubscribers.service, service), eq(listSubscribers.email, email));

/** Now, by the clock of the log, as a consent in there is compared with when somebody has left. */
const loggedNow = sql`now()`;

/** Writes down what a program knows of somebody, in place of what it knew before. */
const replace = Effect.fnUntraced(function* (
  former: Row | undefined,
  row: Omit<Row, "leftAt"> & { readonly leftAt: Row["leftAt"] | SQL },
) {
  const writer = yield* Writer;
  if (former !== undefined) yield* writer.delete(listSubscribers).where(isRow(former));
  yield* writer.insert(listSubscribers).values(row);
});

const note = (former: Row | undefined, row: Row) => operation(replace(former, row));

const drop = (row: Row) => operation(Writer.use((writer) => writer.delete(listSubscribers).where(isRow(row))));

/** What a program has answered, or what it says against it. If it was not reached, nobody else needs to be told of now. */
const answered = <A, E, R>(call: Effect.Effect<A, E | ModuleError, R>) =>
  call.pipe(
    Effect.map((answer): Result.Result<A, string> => Result.succeed(answer)),
    Effect.catchIf(isModuleError, (error) =>
      error.reason === "Unreachable" ? Effect.fail(error) : Effect.succeed(Result.fail(error.detail)),
    ),
  );

/** A list that is being compared. */
interface Open {
  readonly service: ModuleName;
  /** What staff call the program. */
  readonly label: string;
  readonly program: MailingList;
}

/** Tells a program of a customer. */
const tell = <A, R>(
  { service }: Open,
  action: string,
  { email, id }: Subscriber,
  call: Effect.Effect<A, ModuleError, R>,
) => answered(call.pipe(Modules.logged(service, action, email, { customerId: id, matters: [] })));

/** Has a program let go of somebody. The log does not say who that was, as they may be forgotten here by now. */
const letGo = <R>({ service }: Open, action: string, { reference }: Known, call: Effect.Effect<void, ModuleError, R>) =>
  answered(call.pipe(Modules.logged(service, action, reference, Modules.nothing)));

const forget = Effect.fnUntraced(function* (list: Open, row: Row) {
  const known = knownIn(row);
  if (known === null) return yield* drop(row);
  const gone = yield* letGo(list, "forget", known, list.program.forget(known.reference));
  return Result.isSuccess(gone) ? yield* drop(row) : yield* note(row, { ...row, trouble: gone.failure });
});

const leave = Effect.fnUntraced(function* (list: Open, row: Row, known: Known) {
  const off = yield* letGo(list, "leave", known, list.program.leave(known.reference));
  yield* note(row, Result.isSuccess(off) ? { ...row, isOn: false, trouble: null } : { ...row, trouble: off.failure });
});

const put = Effect.fnUntraced(function* (list: Open, subscriber: Subscriber, former: Row | undefined) {
  const { label, program, service } = list;
  const { email } = subscriber;
  // Whoever has left there comes back only if they have agreed here since, and not with an account that has their address.
  if (former !== undefined && former.leftAt !== null && !(yield* inquiry(hasAgreedSince(email, former.leftAt)))) {
    return yield* operation(endConsent(email, label));
  }
  const known = former === undefined ? null : knownIn(former);
  const refusedWith = (trouble: string) =>
    note(former, {
      service,
      email,
      reference: known?.reference ?? null,
      told: known?.told ?? null,
      isOn: former?.isOn ?? false,
      leftAt: former?.leftAt ?? null,
      refused: subscriber,
      trouble,
    });
  const there = yield* tell(list, "put", subscriber, program.put(subscriber, known));
  if (Result.isFailure(there)) {
    // Somebody there may have the new address already. So they are made anew with it, the next time.
    return former !== undefined && former.email !== email
      ? yield* forget(list, former)
      : yield* refusedWith(there.failure);
  }
  const { leftAt, reference } = there.success;
  const told = { service, email, reference, told: subscriber, refused: null, trouble: null };
  if (leftAt === null) return yield* note(former, { ...told, isOn: true, leftAt: null });
  // Whoever was taken off from here has not left by themselves.
  const isBack = (known !== null && former?.isOn === false) || (yield* inquiry(hasAgreedSince(email, leftAt)));
  if (!isBack) {
    return yield* operation(
      Effect.gen(function* () {
        yield* replace(former, { ...told, isOn: false, leftAt: loggedNow });
        yield* endConsent(email, label);
      }),
    );
  }
  const back = yield* tell(list, "rejoin", subscriber, program.rejoin(reference));
  return Result.isSuccess(back)
    ? yield* note(former, { ...told, isOn: true, leftAt: null })
    : yield* refusedWith(back.failure);
});

const settle = Effect.fnUntraced(function* (list: Open, email: Email) {
  const task = yield* inquiry(taskFor(list.service, email));
  if (task?._tag === "Put") yield* put(list, task.subscriber, task.row);
  if (task?._tag === "Leave") yield* leave(list, task.row, task.known);
  if (task?._tag === "Forget") yield* forget(list, task.row);
});

const change = (service: ModuleName, what: Partial<typeof mailingLists.$inferInsert>) =>
  Writer.use((writer) => writer.update(mailingLists).set(what).where(eq(mailingLists.service, service)));

/** Says when a list is compared the next time, whatever comes of it this time. */
const postpone = Effect.fnUntraced(function* (service: ModuleName) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const nextAt = DateTime.addDuration(now, pause);
  yield* writer
    .insert(mailingLists)
    .values({ service, nextAt })
    .onConflictDoUpdate({ target: mailingLists.service, set: { nextAt } });
});

/** Begins to compare a list, and answers since when it is not known who has left there. Of another list nothing is known. */
const begin = Effect.fnUntraced(function* (service: ModuleName, list: string) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const before = yield* writer.query.mailingLists.findFirst({ where: { service } });
  if (before?.list === list) return { since: before.comparedAt ?? now, now };
  yield* writer.delete(listSubscribers).where(eq(listSubscribers.service, service));
  yield* change(service, { list, comparedAt: null });
  return { since: now, now };
});

/** Notes that some have left there, and ends their consent here. */
const noteLeft = Effect.fnUntraced(function* ({ label, service }: Open, references: ReadonlyArray<string>) {
  const { read } = yield* Database;
  yield* Effect.forEach(
    Array.chunksOf(references, 1000),
    Effect.fnUntraced(function* (some) {
      const theirs = and(eq(listSubscribers.service, service), inArray(listSubscribers.reference, some));
      const rows = yield* read.select().from(listSubscribers).where(and(theirs, listSubscribers.isOn));
      yield* Effect.forEach(
        rows,
        (row) =>
          operation(
            Effect.gen(function* () {
              yield* replace(row, { ...row, isOn: false, leftAt: loggedNow });
              yield* endConsent(row.email, label);
            }),
          ),
        { discard: true },
      );
    }),
    { discard: true },
  );
});

/** Notes that a program kept its list from being compared, by the clock of the log, as its calls say how it does too. */
const noteStop = (service: ModuleName, trouble: string) =>
  Writer.use((writer) =>
    writer.update(mailingLists).set({ stoppedAt: loggedNow, trouble }).where(eq(mailingLists.service, service)),
  );

/** What keeps a list from being compared, and since when, if that was so the last time. */
export const stopOf = Effect.fn("MailingLists.stopOf")(function* (service: ModuleName) {
  const { read } = yield* Database;
  const list = yield* read.query.mailingLists.findFirst({ where: { service } });
  const { stoppedAt = null, trouble = null } = list ?? {};
  return stoppedAt === null ? null : { at: stoppedAt, trouble };
});

/**
 * Compares the accounts with what a program knows. First it is asked who has left, so that nobody is told of who has. What it
 * refuses after that is about somebody, and not about the key or the list.
 */
const compare = Effect.fn("MailingLists.compare")(function* (service: ModuleName) {
  const program = yield* Modules.chosen("mailingList", service);
  const label = yield* Modules.nameOf(service);
  const list: Open = { service, program, label };
  const which = yield* program.list.pipe(Modules.logged(service, "list", label, Modules.nothing));
  const { now, since } = yield* operation(begin(service, which));
  const left = yield* program
    .left(DateTime.subtractDuration(since, overlap))
    .pipe(Modules.logged(service, "left", which, Modules.nothing));
  yield* noteLeft(list, left);
  const open = yield* inquiry(openIn(service));
  if (Array.isReadonlyArrayNonEmpty(open)) {
    yield* program.prepare.pipe(Modules.logged(service, "prepare", which, Modules.nothing));
    yield* Effect.forEach(open, (email) => settle(list, email), { discard: true });
  }
  const isMore = open.length === atOnce;
  yield* operation(
    change(service, { comparedAt: now, stoppedAt: null, trouble: null, ...(isMore ? { nextAt: now } : {}) }),
  );
});

/** Compares every list that is in use and whose time has come. */
export const run = Effect.gen(function* () {
  const { read } = yield* Database;
  const due = yield* inquiry(
    Effect.gen(function* () {
      const { now } = yield* Office;
      const waiting = yield* read.query.mailingLists.findMany({ where: { nextAt: { gt: now } } });
      return Array.difference(yield* Modules.mailingListsInUse, Array.map(waiting, Struct.get("service")));
    }),
  );
  yield* Effect.forEach(
    due,
    (service) =>
      Effect.andThen(operation(postpone(service)), compare(service)).pipe(
        Effect.catchTag("ModuleError", ({ detail }) => operation(noteStop(service, detail))),
        exclusively(`mailing list ${service}`),
        (comparing) => onItsOwn(comparing, `The mailing list ${service} was not compared`),
      ),
    { discard: true },
  );
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("MailingLists.run"));

/** Has a list be compared at once, and what it did not take be told again. */
export const order = Effect.fn("MailingLists.order")(function* (service: ModuleName) {
  if (!(yield* Modules.isInUse("mailingList", service))) return yield* refuse("module_unavailable");
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer
    .update(listSubscribers)
    .set({ refused: null })
    .where(and(eq(listSubscribers.service, service), isNotNull(listSubscribers.refused)));
  yield* change(service, { nextAt: now });
  return yield* audit({ _tag: "MailingListOrdered", list: yield* Modules.nameOf(service) });
});

/** What is known of whom nobody here knows any more, at programs that are not in use, so that nobody can be told to forget them. */
export const outdated = Effect.gen(function* () {
  const { read } = yield* Database;
  const isAnyones = read.select().from(customers).where(eq(customers.email, listSubscribers.email));
  return sql`${notInArray(listSubscribers.service, yield* Modules.mailingListsInUse)} and ${notExists(isAnyones)}`;
});

/** What a program knows of customers, for those who may see customers. */
export const standingOf = Effect.fn("MailingLists.standingOf")(function* (service: ModuleName) {
  const { permissions } = yield* self;
  if (!grants(permissions, "customers")) return null;
  const { read } = yield* Database;
  const list = yield* read.query.mailingLists.findFirst({ where: { service } });
  const { isOn, reference, trouble } = listSubscribers;
  const count = (condition: SQL | undefined) =>
    read.$count(listSubscribers, and(eq(listSubscribers.service, service), condition));
  const refusals = yield* read.query.listSubscribers.findMany({
    where: { service, trouble: { isNotNull: true } },
    orderBy: { email: "asc" },
    limit: mostRefusals,
  });
  const holders = yield* read.query.customers.findMany({
    columns: { id: true, name: true, email: true },
    where: { email: { in: Array.map(refusals, Struct.get("email")) } },
    orderBy: { id: "asc" },
  });
  return {
    comparedAt: list?.comparedAt ?? null,
    subscribed: yield* count(eq(isOn, true)),
    left: yield* count(and(eq(isOn, false), isNotNull(reference))),
    refused: yield* count(isNotNull(trouble)),
    refusals: Array.map(refusals, ({ email, trouble: said }) => ({
      email,
      customer: Array.findFirst(holders, (one) => one.email === email).pipe(
        Option.map(Struct.pick(["id", "name"])),
        Option.getOrNull,
      ),
      trouble: said ?? "",
    })),
  } satisfies ListStanding;
});
