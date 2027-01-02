/** Where orders are: the status of each, or what is missing although it was accepted. */
import { and, eq, inArray, not, type SQL, sql } from "drizzle-orm";
import { Array, Effect, HashMap, Option } from "effect";

import type { OrderId } from "#domain/Ids";
import { type OrderState, paymentIn, type PaymentState } from "#domain/Orders";
import { InvoiceStatus, type OrderStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { isAwaited, isUnmade } from "./Failures.ts";
import { known, Office } from "./Operation.ts";

const { domains, invoices, orders, services } = tables;

/** Whether something in an order was to be set up, and could not be so far. */
const unmade = sql`(exists (
  select from ${services}
  where ${services.orderId} = ${orders.id} and ${services.status} = 'pending' and ${isUnmade(sql`${services.id}`)}
) or exists (
  select from ${domains}
  where ${domains.orderId} = ${orders.id}
    and ${domains.status} in ('pending', 'pending_registration', 'pending_transfer')
    and ${isAwaited(sql`${domains.id}`)}
))`;

/** What the status of an invoice has to be, for each answer to whether its order is paid. */
export const paidAs = (payment: PaymentState) =>
  inArray(
    invoices.status,
    Array.filter(InvoiceStatus.literals, (status) => paymentIn[status] === payment),
  );

/**
 * Whether an order only waits for its payment. What renews or changes something that is there already is carried out by
 * that alone, and leaves nothing that staff could accept. Add-ons come with a change only if staff order both.
 */
const isOnlyOwed = sql`(${orders.status} = 'pending'
  and (${orders.upgradeId} is not null or (
    not exists (select from ${services} where ${services.orderId} = ${orders.id})
    and not exists (select from ${domains} where ${domains.orderId} = ${orders.id})
  ))
  and exists (select from ${invoices} where ${invoices.id} = ${orders.invoiceId} and ${paidAs("unpaid")}))`;

/** Whether an order waits until staff have looked at it. */
export const isToCheck = and(eq(orders.status, "pending"), not(isOnlyOwed));

/** Where an order is. What a filter finds is what the list says. */
export const stateNow = sql<OrderState>`case
  when ${isOnlyOwed} then 'unpaid'
  when ${orders.status} <> 'active' then ${orders.status}::text
  when ${unmade} then 'failed'
  when ${paidAs("unpaid")} then 'unpaid'
  else 'active'
end`;

/** The same of some orders. */
export const statesOf = Effect.fn("OrderStates.statesOf")(function* (ids: ReadonlyArray<OrderId>) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ id: orders.id, state: stateNow })
    .from(orders)
    .leftJoin(invoices, eq(invoices.id, orders.invoiceId))
    .where(inArray(orders.id, [...ids]));
  return HashMap.fromIterable(Array.map(found, ({ id, state }) => [id, state] as const));
});

/** The same of a single one. */
export const stateOf = Effect.fn("OrderStates.stateOf")(function* (id: OrderId) {
  return yield* known(Effect.map(statesOf([id]), (states) => Option.getOrUndefined(HashMap.get(states, id))));
});

/** Gives some orders a status. What the operator calls one is for its former status, and since when it is one is kept. */
export const become = Effect.fn("OrderStates.become")(function* (which: SQL | undefined, status: OrderStatus) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const since = {
    pending: { acceptedAt: null, withdrawnAt: null },
    active: { acceptedAt: now, withdrawnAt: null },
    cancelled: { withdrawnAt: now },
    fraud: { withdrawnAt: now },
  }[status];
  yield* writer
    .update(orders)
    .set({ status, labelId: null, ...since })
    .where(which);
});
