/** Money that customers want to have on their bank account, and what staff do with it. */
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { CreditReason } from "#domain/Credit";
import type { PayoutRequestId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import {
  endingOf,
  type OwnPayoutRequest,
  type OwnPayouts,
  type PayoutOffer,
  type PayoutOutcome,
  type PayoutPayment,
  type PayoutRefusal,
  type PayoutRequestFilter,
  type PayoutRequestView,
  type PayoutSource,
  type PayoutWish,
} from "#domain/Payouts";

import * as Affiliates from "./Affiliates.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, given } from "./database/Search.ts";
import { mailCustomer } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { Account, accountMoney, asked, auditAccount, first, Office, withAccount } from "./Operation.ts";
import { ofCustomer } from "./Reference.ts";
import * as SelfBilling from "./SelfBilling.ts";
import * as Transactions from "./Transactions.ts";

const { creditEntries } = tables;

/** How credit leaves for a bank account, and comes back if it is not sent after all. */
const leaving: ReadonlyArray<CreditReason["_tag"]> = ["PaidOut", "PayoutRequested", "PayoutReturned"];

/**
 * What of the credit was paid with a transfer for a contract from which its customer has withdrawn. They have a right to
 * that money, so it can be sent to a bank account also where the operator sends no credit. Whatever was sent since then
 * counts for it first.
 */
export const withdrawn = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.contractWithdrawals.findMany({
    columns: { id: true, transfer: true },
    where: { customerId: customer.id, transfer: { gt: Amount.zero } },
    orderBy: { id: "asc" },
  });
  if (!Array.isReadonlyArrayNonEmpty(found)) return Amount.zero;
  const [{ id: since }] = found;
  const moved = yield* read
    .select({ amount: creditEntries.amount })
    .from(creditEntries)
    .where(
      and(
        eq(creditEntries.customerId, customer.id),
        // IDs grow with time, whatever they are of.
        gt(creditEntries.id, sql`${since}`),
        inArray(sql`${creditEntries.reason} ->> '_tag'`, [...leaving]),
      ),
    );
  const left = Amount.sumAll(
    Array.map([...Array.map(found, ({ transfer: amount }) => ({ amount })), ...moved], Struct.get("amount")),
  );
  return Amount.max(Amount.zero, Amount.min(left, customer.credit));
}).pipe(Effect.withSpan("PayoutRequests.withdrawn"));

/** What of a source could be sent now, and the least that is, or nothing if the operator sends nothing from there. */
const limits = {
  commission: Effect.gen(function* () {
    const { today } = yield* Office;
    const { toBank } = yield* Affiliates.termsOn(today);
    if (!toBank) return null;
    const { isStopped, payable } = yield* Affiliates.payableNow;
    if (isStopped) return null;
    return { available: Amount.max(Amount.zero, payable), minimum: yield* Affiliates.minimumNow };
  }),
  credit: Effect.gen(function* () {
    const { customer } = yield* Account;
    const { settings } = yield* Office;
    if (settings.creditPaidOut) return { available: customer.credit, minimum: null };
    const available = yield* withdrawn;
    return available > 0 ? { available, minimum: null } : null;
  }),
};

/** What the account can have sent from a source, and what waits already. */
export const own = Effect.fn("PayoutRequests.own")(function* (source: PayoutSource) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const limit = yield* limits[source];
  const waiting = yield* read.query.payoutRequests.findMany({
    where: { customerId: customer.id, source, outcome: { isNull: true } },
    orderBy: { id: "desc" },
  });
  const offer: PayoutOffer | null =
    limit === null
      ? null
      : {
          available: yield* accountMoney(limit.available),
          minimum: limit.minimum === null ? null : yield* accountMoney(limit.minimum),
          account: customer.payoutAccount === null ? null : endingOf(customer.payoutAccount),
        };
  return {
    offer,
    waiting: yield* Effect.forEach(waiting, ({ account, amount, createdAt, id }) =>
      Effect.map(accountMoney(amount), (money): OwnPayoutRequest => ({
        id,
        amount: money,
        account: endingOf(account),
        createdAt,
      })),
    ),
  } satisfies OwnPayouts;
});

/**
 * Asks for money of the account to be sent to a bank. Credit is taken at
 * once, so that nothing else can be paid with it, and commission cannot be
 * paid out in another way while this waits.
 */
export const request = Effect.fn("PayoutRequests.request")(function* (
  source: PayoutSource,
  { account: named, amount }: PayoutWish,
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  yield* Limits.allow(["payout", customer.id], { limit: 10, window: "1 hour" });
  const limit = yield* limits[source];
  if (limit === null) return yield* Ledger.refuse("payout_to_bank_disabled");
  const account = named ?? customer.payoutAccount;
  if (account === null) return yield* Ledger.refuse("payout_without_account");
  if (limit.minimum !== null && amount < limit.minimum) return yield* Ledger.refuse("payout_below_minimum");
  if (amount > limit.available) {
    return yield* Ledger.refuse(source === "credit" ? "amount_exceeds_credit" : "payout_exceeds_commission");
  }
  yield* writer.insert(tables.payoutRequests).values({ customerId: customer.id, source, amount, account });
  yield* writer.update(tables.customers).set({ payoutAccount: account }).where(eq(tables.customers.id, customer.id));
  if (source === "credit") yield* Ledger.grant(Amount.negate(amount), { _tag: "PayoutRequested" });
  const about = { amount: yield* accountMoney(amount), account: endingOf(account) };
  yield* mailCustomer(customer.id, { _tag: "PayoutRequested", ...about });
  return yield* auditAccount({ _tag: "PayoutRequested", kind: source, ...about });
});

/** Ends the waiting of a request of the account. What was taken from the credit for it comes back, unless it was paid. */
const close = Effect.fnUntraced(function* (
  id: PayoutRequestId,
  outcome: PayoutOutcome,
  { note = "", source }: { readonly note?: string; readonly source?: PayoutSource } = {},
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { payoutRequests } = tables;
  const found = yield* asked(
    writer.query.payoutRequests.findFirst({ where: { id, customerId: customer.id, source: given(source) } }),
  );
  if (found.outcome !== null) return yield* Ledger.refuse("payout_not_waiting");
  yield* writer
    .update(payoutRequests)
    .set({ outcome, note, closedAt: yield* DateTime.now })
    .where(eq(payoutRequests.id, id));
  if (outcome !== "paid" && found.source === "credit") yield* Ledger.grant(found.amount, { _tag: "PayoutReturned" });
  return { ...found, money: yield* accountMoney(found.amount) };
});

/** Has the customer keep the money after all. */
export const withdraw = Effect.fn("PayoutRequests.withdraw")(function* (source: PayoutSource, id: PayoutRequestId) {
  const { money: amount } = yield* close(id, "withdrawn", { source });
  return yield* auditAccount({ _tag: "PayoutWithdrawn", amount });
});

/** Says to the customer why nothing is sent. */
export const decline = Effect.fn("PayoutRequests.decline")(function* (id: PayoutRequestId, { reason }: PayoutRefusal) {
  const { customerId, money: amount } = yield* close(id, "declined", { note: reason });
  yield* mailCustomer(customerId, { _tag: "PayoutDeclined", amount, reason });
  return yield* auditAccount({ _tag: "PayoutDeclined", amount, reason });
});

/** Books what staff have sent, and tells the customer. */
export const pay = Effect.fn("PayoutRequests.pay")(function* (
  id: PayoutRequestId,
  { paidOn, reference }: PayoutPayment,
) {
  yield* Ledger.notAhead(paidOn);
  const { account, amount, customerId, money, source } = yield* close(id, "paid", { note: reference });
  if (source === "commission") return yield* Affiliates.note({ amount, paidOn, reference }, account);
  // The credit is gone since it was asked for, so the payment is only noted.
  yield* Transactions.payOut({
    gateway: "banktransfer",
    reference,
    amount,
    paidOn,
    fee: Amount.zero,
    note: "",
    fromCredit: false,
    notify: false,
  });
  return yield* Effect.asVoid(
    mailCustomer(customerId, {
      _tag: "PayoutSent",
      amount: money,
      account: endingOf(account),
      reference,
      payoutId: null,
    }),
  );
});

const viewOf = (
  { closedAt, customer: { address, affiliate, money: currency, ...customer }, ...found }: Found,
  dueFor: Effect.Success<typeof SelfBilling.dueFor>,
): PayoutRequestView => ({
  id: found.id,
  customer,
  source: found.source,
  amount: { amount: found.amount, currency },
  due: {
    amount:
      found.source === "commission" && affiliate !== null
        ? dueFor({ address, billing: affiliate.billing }, found.amount)
        : found.amount,
    currency,
  },
  account: found.account,
  closed:
    found.outcome === null || closedAt === null ? null : { outcome: found.outcome, at: closedAt, note: found.note },
  createdAt: found.createdAt,
});

const select = Effect.fnUntraced(function* ({
  before,
  customerId,
  id,
  limit,
  source,
}: PayoutRequestFilter & { readonly id?: PayoutRequestId }) {
  const { read } = yield* Database;
  return yield* read.query.payoutRequests.findMany({
    where: { AND: [{ id: given(id) }, { id: after(before) }], customerId: given(customerId), source: given(source) },
    with: {
      customer: {
        columns: { ...ofCustomer.columns, address: true },
        with: { ...ofCustomer.with, affiliate: { columns: { billing: true } } },
      },
    },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
});
type Found = Effect.Success<ReturnType<typeof select>>[number];

/** The requests of customers, the latest first. */
export const list = Effect.fn("PayoutRequests.list")(function* (filter: PayoutRequestFilter) {
  const dueFor = yield* SelfBilling.dueFor;
  return pageOf(
    Array.map(yield* select(filter), (found) => viewOf(found, dueFor)),
    filter,
  );
});

export const view = Effect.fn("PayoutRequests.view")(function* (id: PayoutRequestId) {
  return viewOf(yield* asked(first(select({ id }))), yield* SelfBilling.dueFor);
});

/** Runs an effect on the locked account whose request it is. */
export const withOwnerOf =
  (id: PayoutRequestId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { customerId } = yield* asked(
        writer.query.payoutRequests.findFirst({ where: { id }, columns: { customerId: true } }),
      );
      return yield* withAccount(customerId)(effect);
    });
