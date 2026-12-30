/** Customers who are late with their payments, and the reminders that staff send them. */
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import {
  type Debtor,
  type DebtorFilter,
  DebtorOrder,
  mostOverdue,
  type Reminder,
  type ReminderPreview,
} from "#domain/Debtors";
import { NotFound } from "#domain/Errors";
import { isPaying, isRemindable } from "#domain/Hold";
import type { CustomerId, InvoiceId, PayableId } from "#domain/Ids";
import { oneMore } from "#domain/Page";

import * as Ahead from "./Ahead.ts";
import * as Billing from "./Billing.ts";
import * as Consequences from "./Consequences.ts";
import { Database } from "./database/Database.ts";
import { ordered } from "./database/Ordered.ts";
import * as tables from "./database/schema/index.ts";
import * as Holds from "./Holds.ts";
import { contentsOf } from "./InvoiceContents.ts";
import * as InvoiceList from "./InvoiceList.ts";
import * as Jobs from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import { addressesOf } from "./mail/AccountReaders.ts";
import * as Mergers from "./Mergers.ts";
import {
  Account,
  accountMoney,
  auditAccount,
  customerOf,
  inquiry,
  Office,
  operation,
  withAccount,
} from "./Operation.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import * as Several from "./Several.ts";
import * as Templates from "./Templates.ts";
import { termsOf } from "./Terms.ts";
import * as Unmatched from "./Unmatched.ts";
import * as Ways from "./Ways.ts";
import { worth } from "./Worths.ts";

const { currencies, customers, invoices } = tables;

/** The invoices of some customers that match, for each as many as are shown. */
const overdueOf = Effect.fnUntraced(function* (owners: ReadonlyArray<CustomerId>, filter: DebtorFilter) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { overdue } = InvoiceList.shelves(today);
  const ranked = read
    .select({
      id: invoices.id,
      rank: sql<number>`row_number() over (partition by ${invoices.customerId} order by ${invoices.dueOn}, ${invoices.id})`.as(
        "rank",
      ),
    })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(and(inArray(invoices.customerId, [...owners]), overdue, yield* InvoiceList.meant(filter)))
    .as("ranked");
  const shown = read.select({ id: ranked.id }).from(ranked).where(lte(ranked.rank, mostOverdue));
  const found = yield* (yield* InvoiceList.lines(sql<string>`''`))
    .where(inArray(invoices.id, shown))
    .orderBy(invoices.dueOn, invoices.id);
  const entries = yield* InvoiceList.written(found);
  const ids = Array.map(entries, Struct.get("id"));
  const contents = yield* contentsOf(ids);
  return Array.groupBy(
    Array.map(entries, (entry) => ({
      ...entry,
      contents: Option.getOrElse(Record.get(contents, entry.id), () => []),
    })),
    ({ customer }) => customer.id,
  );
});

/** The customers whose overdue invoices match, beginning with whoever has been late for longest. */
export const list = Effect.fn("Debtors.list")(function* (filter: DebtorFilter) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const debts = read
    .select({
      customerId: invoices.customerId,
      since: sql`min(${invoices.dueOn})`.as("since"),
      worth: sql`sum(${worth(InvoiceList.open)})`.as("worth"),
      count: sql<number>`count(*)::int`.as("count"),
      owed: sql`sum(${InvoiceList.open})`.mapWith(invoices.payable).as("owed"),
    })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .innerJoin(currencies, eq(currencies.code, customers.currency))
    .where(and(InvoiceList.shelves(today).overdue, yield* InvoiceList.meant(filter)))
    .groupBy(invoices.customerId)
    .as("debts");
  const order = ordered(DebtorOrder, filter, debts.customerId, {
    dueOn: InvoiceList.dayNumber(debts.since),
    balance: debts.worth,
  });
  const { entries: found, next } = order.partOf(
    yield* read
      .select({ id: debts.customerId, count: debts.count, owed: debts.owed, place: order.place })
      .from(debts)
      .where(order.where)
      .orderBy(...order.orderBy)
      .limit(oneMore(filter)),
  );
  const ids = Array.map(found, Struct.get("id"));
  const owners = yield* read.query.customers.findMany({
    where: { id: { in: ids } },
    with: { money: true, payMethods: Payments.inTurn },
  });
  const inUse = yield* Ways.inUse;
  const overdue = yield* overdueOf(ids, filter);
  const pays = yield* Mergers.payingAmong(ids);
  const unmatched = yield* Unmatched.from(ids);
  return {
    entries: Array.flatMap(found, ({ count, id, owed }): ReadonlyArray<Debtor> =>
      Array.flatMap(owners, ({ money: { code, decimals }, payMethods, ...stored }) => {
        // They owe it for several invoices, each of which is charged by itself. The oldest comes first.
        const due = { ...Payments.anyWay, payer: stored, amount: Amount.zero };
        const oldest = Option.getOrNull(Option.map(Record.get(overdue, id), Array.headNonEmpty));
        const kept = Array.filter(payMethods, (method) => pays(id, method.id, oldest?.id ?? null));
        const owner = stored.id === id ? customerOf(stored) : undefined;
        return owner === undefined
          ? []
          : [
              {
                customer: { id, name: owner.name },
                email: owner.email,
                // Whoever pays each invoice by hand has chosen how to do so for the oldest, if at all.
                way: Ahead.wayOf(Payments.methodsAmong(kept, due, inUse, today)[0], null, today) ?? oldest?.way ?? null,
                count,
                owed: { amount: owed, currency: { code, decimals } },
                unmatched: Option.getOrNull(Option.map(HashMap.get(unmatched, id), Struct.get("sum"))),
                invoices: Option.getOrElse(Record.get(overdue, id), () => []),
              },
            ];
      }),
    ),
    next,
  };
});

/** Refuses to remind of what is settled, is being paid, or is left alone for another reason than a day that was named. */
const refuseClosed = ({ hold, status }: Ledger.Invoice) => {
  if (status !== "unpaid") return Ledger.refuse("invoice_not_unpaid");
  if (isPaying(hold?._tag)) return Ledger.refuse("payment_under_way");
  return isRemindable(hold?._tag) ? Effect.void : Ledger.refuse("invoice_on_hold");
};

/** The mail about some invoices of one customer. */
const mailOf = (
  ids: Array.NonEmptyReadonlyArray<InvoiceId>,
  { isEnclosed, templateId }: Reminder,
  payableId: PayableId | null,
) => ({ _tag: "PaymentReminder", invoices: ids, payableId, isEnclosed, templateId }) as const;

/** Makes sure that the words that are wanted are there and are fit for a reminder. */
const checkWording = Effect.fnUntraced(function* ({ templateId }: Reminder) {
  const fitting = yield* Templates.wordingFor("Invoice", "PaymentReminder");
  const isThere = templateId === null || Array.some(fitting, ({ id }) => id === templateId);
  return isThere ? undefined : yield* new NotFound();
});

/** Reminds the customer of some of their invoices in one mail, and gives them time until the day that they have named. */
const remind = Effect.fn("Debtors.remind")(function* (ids: Array.NonEmptyReadonlyArray<InvoiceId>, reminder: Reminder) {
  const { hasLink, until } = reminder;
  const { customer } = yield* Account;
  const found = yield* Effect.forEach(ids, Ledger.invoiceOf);
  yield* Effect.forEach(found, refuseClosed, { discard: true });
  if (until !== null) yield* Effect.forEach(found, (invoice) => Holds.promise(invoice, until), { discard: true });
  const [only, ...others] = ids;
  const together = Array.isReadonlyArrayEmpty(others) ? Effect.succeed(only) : Payables.gather({ invoices: ids });
  yield* Jobs.mailCustomer(customer.id, mailOf(ids, reminder, hasLink ? yield* together : null));
  const amount = yield* accountMoney(Payables.balanceOf(found));
  return yield* auditAccount({ _tag: "PaymentReminded", invoices: Array.map(found, Ledger.nameOf), amount });
});

/** Has an invoice of the account charged now, as on the day on which that happens by itself. */
export const charge = Effect.fn("Debtors.charge")(function* (id: InvoiceId) {
  const { customer } = yield* Account;
  const invoice = yield* Ledger.invoiceOf(id);
  if (invoice.status !== "unpaid") return yield* Ledger.refuse("invoice_not_unpaid");
  if (isPaying(invoice.hold?._tag)) return yield* Ledger.refuse("payment_under_way");
  const { chargeExempt } = yield* termsOf(customer);
  const isAutomatic = Payments.isCharged({ ...customer, chargeExempt }, Ledger.balanceOf(invoice));
  const methods = isAutomatic ? yield* Payments.methodsFor(invoice) : [];
  if (Array.isReadonlyArrayEmpty(methods)) return yield* Ledger.refuse("charge_not_automatic");
  yield* Jobs.charge(id);
  return yield* auditAccount({ _tag: "ChargeOrdered", ...Ledger.reference(invoice) });
});

/** Reminds the customers of some invoices, each in one mail. Answers the invoices of those who were not reminded. */
export const send = Effect.fn("Debtors.send")(function* (ids: ReadonlyArray<InvoiceId>, reminder: Reminder) {
  yield* inquiry(checkWording(reminder));
  const owners = yield* Billing.ownersOf(ids);
  const refused = yield* Several.each(owners, ({ id, invoices: own }) =>
    operation(withAccount(id)(remind(own, reminder))),
  );
  return Array.flatMap(refused, ({ id: { invoices: own }, ...why }) => Array.map(own, (id) => ({ id, ...why })));
});

/** What such reminders would bring with them, and whom they would reach. */
export const foresee = Effect.fn("Debtors.foresee")(function* (ids: ReadonlyArray<InvoiceId>, reminder: Reminder) {
  yield* inquiry(checkWording(reminder));
  const owners = yield* Billing.ownersOf(ids);
  const found = yield* Effect.forEach(
    owners,
    ({ id, invoices: own }) => Consequences.foreseen([id], withAccount(id)(remind(own, reminder))),
    { concurrency: 4 },
  );
  const readers = yield* inquiry(
    Effect.forEach(owners, ({ id, invoices: own }) =>
      Effect.map(addressesOf(id, mailOf(own, reminder, null)), (addresses) => ({ customerId: id, addresses })),
    ),
  );
  return { readers, consequences: Consequences.together(found) } satisfies ReminderPreview;
});
