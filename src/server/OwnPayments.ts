/** Money that a customer paid or got back, with all that its page tells them of it. */
import { Array, Effect, HashMap, Option, Order, pipe, Record, Struct } from "effect";

import type { CustomerSession } from "#domain/Access";
import * as Amount from "#domain/Amount";
import { givenTime } from "#domain/ContractWithdrawals";
import type { Period } from "#domain/Cycle";
import type { TransactionId } from "#domain/Ids";
import type { OwnPaymentView, PaidFor } from "#domain/OwnPayments";
import { kindOf } from "#domain/Payments";
import { keyOf } from "#domain/Purchases";

import { Database } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import { movementFrom } from "./Ledger.ts";
import { Account, accountMoney, asked, Office } from "./Operation.ts";
import * as Outlook from "./Outlook.ts";
import { ofPurchase, purchaseOf, purchasesIn } from "./Purchases.ts";
import { ofInvoice } from "./Reference.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";

/** The lines of an invoice with what each was for, and until when. */
const ofLines = { ...ofPurchase, columns: { ...ofPurchase.columns, periodEnd: true, periodStart: true } } as const;

type Line = Parameters<ReturnType<typeof purchaseOf>>[0] &
  Pick<typeof tables.invoiceItems.$inferSelect, "periodEnd" | "periodStart">;

/** How something stands that was paid for, and the time that a period on an invoice has given it. */
interface Standing {
  readonly state: PaidFor["state"];
  readonly given: (period: Period) => Period;
}

/** The services and domains of the account that some lines are about, by their IDs. */
const statesOf = Effect.fnUntraced(function* (whats: ReadonlyArray<PaidFor["what"]>) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const ofState = {
    columns: { id: true, registeredOn: true, status: true },
    with: { order: WithdrawalRights.ofWait },
  } as const;
  const services = yield* read.query.services.findMany({
    ...ofState,
    where: {
      customerId: customer.id,
      id: { in: Array.flatMap(whats, (what) => (what._tag === "Service" ? [what.id] : [])) },
    },
  });
  const domains = yield* read.query.domains.findMany({
    ...ofState,
    where: {
      customerId: customer.id,
      id: { in: Array.flatMap(whats, (what) => (what._tag === "Domain" ? [what.id] : [])) },
    },
  });
  const given = ({ order, registeredOn }: Pick<(typeof services)[number], "order" | "registeredOn">) =>
    givenTime(registeredOn, order?.withdrawal ?? null);
  return HashMap.fromIterable<string, Standing>([
    ...Array.map(services, (one) => {
      const waitsUntil = WithdrawalRights.waitsUntil(one, settings);
      return [one.id, { state: { _tag: "Service", status: one.status, waitsUntil }, given: given(one) }] as const;
    }),
    ...Array.map(domains, (one) => {
      const waitsUntil = WithdrawalRights.waitsUntil(one, settings);
      return [one.id, { state: { _tag: "Domain", status: one.status, waitsUntil }, given: given(one) }] as const;
    }),
  ]);
});

/** What the lines that were paid gave, each thing once, with how long that lasts now. */
const paidFor = Effect.fnUntraced(function* (session: CustomerSession, lines: ReadonlyArray<Line>) {
  const { customer } = yield* Account;
  const { entries } = yield* Outlook.view(session, {});
  const all = Array.map(lines, ({ periodEnd: end, periodStart: start, ...line }) => ({
    what: purchaseOf(customer.id)(line),
    period: start === null || end === null ? null : { start, end },
  }));
  const states = yield* statesOf(Array.map(all, Struct.get("what")));
  return pipe(
    Record.toEntries(Array.groupBy(all, ({ what }) => keyOf(what))),
    Array.flatMap(([id, same]): ReadonlyArray<PaidFor> => {
      const standing = Option.getOrUndefined(HashMap.get(states, id));
      const next = Array.findFirst(entries, ({ what }) => what.id === id);
      // What was no service and no domain is over once it is done.
      if (standing === undefined) return [];
      const until = Array.flatMap(same, ({ period }) => (period === null ? [] : [standing.given(period).end]));
      return [
        {
          what: same[0].what,
          state: standing.state,
          until: Array.isReadonlyArrayNonEmpty(until) ? Array.max(until, Order.String) : null,
          next: Option.getOrNull(Option.map(next, Struct.pick(["day", "price"]))),
        },
      ];
    }),
  );
});

/** A payment of the account, or money that went back. What took it out of the books is only told with it. */
export const view = Effect.fn("OwnPayments.view")(function* (session: CustomerSession, id: TransactionId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* asked(
    read.query.transactions.findFirst({
      where: { id, customerId: customer.id, strikeOf: { isNull: true }, restoreOf: { isNull: true } },
      with: {
        allocations: {
          with: { invoice: { ...ofInvoice, with: { items: ofLines } } },
          orderBy: { invoiceId: "asc" },
        },
        credit: { columns: { amount: true } },
        refunded: true,
        refunds: { orderBy: { id: "asc" } },
        strikes: { where: { isStruck: false }, orderBy: { id: "asc" } },
        takenIn: true,
      },
    }),
  );
  const { allocations, amount, credit, rate, refunded, refunds, strikes, takenAmount, takenIn } = found;
  const kind = kindOf(found);
  const isGone = kind !== "payment" || found.isStruck;
  return {
    ...Struct.pick(found, ["id", "gateway", "method", "reference", "paidOn", "isStruck"]),
    kind,
    bookedAt: found.createdAt,
    amount: yield* accountMoney(amount),
    taken:
      takenAmount === null || takenIn === null || rate === null
        ? null
        : { amount: { amount: takenAmount, currency: Struct.pick(takenIn, ["code", "decimals"]) }, rate },
    invoices: yield* Effect.forEach(allocations, ({ amount: part, invoice: { items, ...invoice } }) =>
      Effect.map(accountMoney(part), (money) => ({
        ...invoice,
        about: purchasesIn(customer.id, items),
        amount: money,
      })),
    ),
    credit: yield* accountMoney(Amount.sumAll(Array.map(credit, Struct.get("amount")))),
    related: Array.map([...Array.fromNullishOr(refunded), ...refunds, ...strikes], (other) =>
      movementFrom(other, other.amount),
    ),
    paidFor: isGone
      ? []
      : yield* paidFor(
          session,
          Array.flatMap(allocations, ({ invoice }) => invoice.items),
        ),
  } satisfies OwnPaymentView;
});
