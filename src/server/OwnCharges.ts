/** What was charged to the payment methods of an account, as its customer sees it. */
import { sql, type SQLWrapper } from "drizzle-orm";
import { Array, DateTime, Effect, Order, Struct } from "effect";

import type { Activity } from "#domain/Activity";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { PayMethodId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import { type FailureCause, hasEnded, type OwnCharge, type OwnChargeFilter } from "#domain/Payments";

import { Database } from "./database/Database.ts";
import { Account, accountMoney, Office } from "./Operation.ts";

type Declined = Extract<Activity, { readonly _tag: "ChargeFailed" }>;

const latest = Order.mapInput(Order.flip(Order.String), ({ id }: OwnCharge) => id);

/**
 * Says of a charge of the account why it was declined, and to which method that is still kept. A card that had passed its
 * last month needs nobody to say why.
 */
export const explained = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const kept = yield* read.query.payMethods.findMany({
    columns: { id: true, gateway: true, label: true, expires: true },
    where: { customerId: customer.id },
  });
  return (
    { cause, gateway, method }: Pick<Declined, "cause" | "gateway" | "method">,
    at: DateTime.Utc,
  ): { readonly cause: FailureCause | null; readonly payMethodId: PayMethodId | null } => {
    const day = CalendarDate.ofInstant(DateTime.setZone(at, settings.timeZone));
    const charged = Array.filter(kept, (one) => one.gateway === gateway && one.label === method);
    return {
      cause: Array.some(charged, (one) => hasEnded(one, day)) ? "expired" : cause,
      payMethodId: charged[0]?.id ?? null,
    };
  };
});

/**
 * The payments that came from a payment method that is known, and the charges that were declined, the latest first. Both
 * have IDs that follow the time, by which they are put together.
 */
export const list = Effect.fn("OwnCharges.list")(function* ({ before, limit }: OwnChargeFilter) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const isBefore = (id: SQLWrapper) => (before === undefined ? sql`true` : sql`${id} < ${before}`);
  const paid = yield* read.query.transactions.findMany({
    columns: { id: true, gateway: true, method: true, amount: true, createdAt: true },
    where: {
      customerId: customer.id,
      amount: { gt: Amount.zero },
      method: { ne: "" },
      isStruck: false,
      RAW: ({ id }) => isBefore(id),
    },
    with: { allocations: { columns: {}, with: { invoice: { columns: { id: true, number: true } } } } },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  const declined = yield* read.query.activities.findMany({
    columns: { id: true, activity: true, createdAt: true },
    where: {
      customerId: customer.id,
      RAW: ({ activity, id }) => sql`${activity} ->> '_tag' = 'ChargeFailed' and ${isBefore(id)}`,
    },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  const failed = Array.flatMap(declined, ({ activity, createdAt, id }) =>
    activity._tag === "ChargeFailed" && activity.method !== "" ? [{ ...activity, createdAt, id }] : [],
  );
  const open = yield* read.query.invoices.findMany({
    columns: { id: true },
    where: {
      customerId: customer.id,
      status: "unpaid",
      id: { in: Array.map(failed, ({ invoiceId }) => invoiceId) },
    },
  });
  const explain = yield* explained;
  const charges: ReadonlyArray<OwnCharge> = [
    ...(yield* Effect.forEach(
      paid,
      Effect.fnUntraced(function* ({ allocations, amount, createdAt: at, ...payment }) {
        return {
          ...payment,
          at,
          amount: yield* accountMoney(amount),
          invoices: Array.map(allocations, ({ invoice: { id, number } }) => ({ id, number: number ?? "" })),
          status: "paid" as const,
          cause: null,
          isOwed: false,
        };
      }),
    )),
    ...Array.map(failed, ({ createdAt: at, invoice: number, invoiceId, ...charge }) => ({
      ...Struct.pick(charge, ["id", "gateway", "method", "amount"]),
      at,
      cause: explain(charge, at).cause,
      invoices: [{ id: invoiceId, number }],
      status: "declined" as const,
      isOwed: Array.some(open, ({ id }) => id === invoiceId),
    })),
  ];
  return pageOf(Array.take(Array.sort(charges, latest), oneMore({ limit })), { limit });
});
