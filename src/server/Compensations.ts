/** Gives credit to those whose services stand on a server that had trouble, each their share, and nobody twice. */
import { and, count, desc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { Array, DateTime, Effect, pipe, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import {
  type CompensationInput,
  type CompensationOutlook,
  type CompensationView,
  mostNamed,
} from "#domain/Compensations";
import type { CustomerId, NetworkIssueId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import type { Money } from "#domain/Money";
import * as Rate from "#domain/Rate";

import { actingAdmin } from "./Actor.ts";
import * as Credits from "./Credits.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { Jobs } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { asked, audit, first, Office, officeWording, operation, withAccount } from "./Operation.ts";
import { isRecurring, itemTaxable, monthly } from "./ReportQueries.ts";
import * as Taxes from "./Taxes.ts";

const { admins, currencies, customerGroups, customers, issueCompensations, issueCredits } = tables;
const { networkIssues, products, services } = tables;

const totalsOf = (all: ReadonlyArray<Money>): ReadonlyArray<Money> =>
  pipe(
    Array.groupBy(all, ({ currency }) => currency.code),
    Record.values,
    Array.map(([one, ...more]) => ({
      currency: one.currency,
      amount: Amount.sumAll(Array.map([one, ...more], Struct.get("amount"))),
    })),
  );

/** Those with services that run on the server of an issue and were there before it was over, and what each would get, the most first. */
const hitBy = Effect.fnUntraced(function* (id: NetworkIssueId, share: Rate.Rate) {
  const { read } = yield* Database;
  const { now, settings } = yield* Office;
  const { endsAt, serverId } = yield* asked(
    read.query.networkIssues.findFirst({ where: { id }, columns: { endsAt: true, serverId: true } }),
  );
  if (serverId === null) return [];
  const last = CalendarDate.ofInstant(DateTime.setZone(endsAt ?? now, settings.timeZone));
  const monthlyPrice = monthly(services, itemTaxable, { relieved: yield* Taxes.relieved });
  const amount = sql`sum(round((${monthlyPrice})::numeric * ${share}::int / ${Rate.whole}::int))`.mapWith(
    issueCredits.amount,
  );
  const found = yield* read
    .select({
      id: customers.id,
      name: customers.name,
      services: count(),
      amount,
      code: currencies.code,
      decimals: currencies.decimals,
    })
    .from(services)
    .leftJoin(products, eq(products.id, services.productId))
    .innerJoin(customers, eq(customers.id, services.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .leftJoin(customerGroups, eq(customerGroups.id, customers.groupId))
    .where(and(isRecurring(services), eq(services.serverId, serverId), lte(services.registeredOn, last)))
    .groupBy(customers.id, currencies.code)
    .having(gt(amount, 0))
    .orderBy(desc(amount), customers.id);
  return Array.map(found, ({ amount: credited, code, decimals, ...customer }) => ({
    ...customer,
    amount: { amount: credited, currency: { code, decimals } },
  }));
});

/** Who would get how much. */
export const outlook = Effect.fn("Compensations.outlook")(function* (id: NetworkIssueId, share: Rate.Rate) {
  const all = yield* hitBy(id, share);
  return {
    customers: Array.take(all, mostNamed),
    count: all.length,
    totals: totalsOf(Array.map(all, Struct.get("amount"))),
  } satisfies CompensationOutlook;
});

/** Gives credit for an issue, once. Each customer gets it by a job of their own, so that one who cannot leaves the others. */
export const give = Effect.fn("Compensations.give")(function* (id: NetworkIssueId, input: CompensationInput) {
  const writer = yield* Writer;
  const { now: createdAt } = yield* Office;
  const { translate } = yield* officeWording;
  const { status, title } = yield* asked(
    first(
      writer
        .select(Struct.pick(networkIssues, ["status", "title"]))
        .from(networkIssues)
        .where(eq(networkIssues.id, id))
        .for("update"),
    ),
  );
  // What nobody was told of yet has hit nobody.
  const all = status === null ? [] : yield* hitBy(id, input.share);
  if (!Array.isReadonlyArrayNonEmpty(all)) return yield* refuse("issue_hits_nobody");
  const made = yield* writer
    .insert(issueCompensations)
    .values({ issueId: id, ...input, adminId: yield* actingAdmin, createdAt })
    .onConflictDoNothing()
    .returning({ id: issueCompensations.issueId });
  if (!Array.isReadonlyArrayNonEmpty(made)) return yield* refuse("issue_compensated");
  yield* writer
    .insert(issueCredits)
    .values(Array.map(all, ({ amount: { amount }, id: customerId }) => ({ issueId: id, customerId, amount })));
  yield* audit({
    _tag: "IssueCompensated",
    issueId: id,
    name: translate(title),
    share: input.share,
    customers: all.length,
  });
  return yield* Effect.forEach(
    all,
    ({ id: customerId }) => Jobs.use((jobs) => jobs.offer({ _tag: "Compensate", issueId: id, customerId })),
    { discard: true },
  );
});

/** Gives one customer what is theirs, unless they have it. */
export const pay = ({ customerId, issueId }: Omit<Extract<Job, { _tag: "Compensate" }>, "_tag">) =>
  operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now: givenAt } = yield* Office;
        const isTheirs = and(
          eq(issueCredits.issueId, issueId),
          eq(issueCredits.customerId, customerId),
          isNull(issueCredits.givenAt),
        );
        const [own] = yield* writer
          .update(issueCredits)
          .set({ givenAt })
          .where(isTheirs)
          .returning({ amount: issueCredits.amount });
        if (own === undefined) return;
        const { isMailed, note } = yield* asked(
          first(writer.select().from(issueCompensations).where(eq(issueCompensations.issueId, issueId))),
        );
        yield* Credits.adjust({
          _tag: "Given",
          cause: "compensation",
          amount: Amount.Positive.make(own.amount),
          note,
          notify: isMailed,
        });
      }),
    ),
  ).pipe(Effect.withSpan("Compensations.pay"));

/** What a customer gets for an issue, or nothing if it has not hit them. */
export const ownOf = Effect.fn("Compensations.ownOf")(function* (issueId: NetworkIssueId, customerId: CustomerId) {
  const { read } = yield* Database;
  const [own] = yield* read
    .select({
      amount: issueCredits.amount,
      givenAt: issueCredits.givenAt,
      code: currencies.code,
      decimals: currencies.decimals,
    })
    .from(issueCredits)
    .innerJoin(customers, eq(customers.id, issueCredits.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(and(eq(issueCredits.issueId, issueId), eq(issueCredits.customerId, customerId)));
  if (own === undefined) return null;
  const { amount, givenAt, ...currency } = own;
  return { amount: { amount, currency }, givenAt };
});

/** What an issue is called, for whoever reads that a credit could not be given. */
export const nameOf = Effect.fn("Compensations.nameOf")(function* (id: NetworkIssueId) {
  const { read } = yield* Database;
  const { translate } = yield* officeWording;
  const { title } = yield* asked(read.query.networkIssues.findFirst({ where: { id }, columns: { title: true } }));
  return translate(title);
});

/** The credit that was given for an issue, and how far that is, or nothing. */
export const view = Effect.fn("Compensations.view")(function* (id: NetworkIssueId) {
  const { read } = yield* Database;
  const [found] = yield* read
    .select({
      ...Struct.pick(issueCompensations, ["share", "note", "isMailed", "createdAt"]),
      author: admins.name,
    })
    .from(issueCompensations)
    .leftJoin(admins, eq(admins.id, issueCompensations.adminId))
    .where(eq(issueCompensations.issueId, id));
  if (found === undefined) return null;
  const sums = yield* read
    .select({
      code: currencies.code,
      decimals: currencies.decimals,
      amount: sql`sum(${issueCredits.amount})`.mapWith(issueCredits.amount),
      customers: count(),
      given: sql`count(${issueCredits.givenAt})`.mapWith(Number),
    })
    .from(issueCredits)
    .innerJoin(customers, eq(customers.id, issueCredits.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(eq(issueCredits.issueId, id))
    .groupBy(currencies.code, currencies.decimals)
    .orderBy(desc(count()));
  return {
    ...found,
    customers: Array.reduce(sums, 0, (all, one) => all + one.customers),
    given: Array.reduce(sums, 0, (all, one) => all + one.given),
    totals: Array.map(sums, ({ amount, code, decimals }) => ({ amount, currency: { code, decimals } })),
  } satisfies CompensationView;
});
