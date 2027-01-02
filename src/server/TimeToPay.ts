/** Until when customers have to pay for what was just ordered for them. */
import { Effect } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { GatewayName } from "#domain/Modules";

import { Account, Office } from "./Operation.ts";
import * as OwnAccount from "./OwnAccount.ts";

/**
 * As long as the operator gives to whoever pays in a way, or has not chosen one. Nobody's transfer arrives on the day of
 * the order: it is waited for from the beginning, so that the invoice, the mail and the pages all name the day until which
 * it is.
 */
export const by = Effect.fn("TimeToPay.by")(function* (way: GatewayName | null, atLeast = 0) {
  const { settings, today } = yield* Office;
  const isSent = way !== null && (yield* OwnAccount.isSent(way));
  return CalendarDate.addDays(
    today,
    Math.max(settings.firstInvoiceDays, atLeast, isSent ? (settings.transferDays ?? 0) : 0),
  );
});

/** The same for the account. Without a way of its own, an order is paid in the one that its customer prefers. */
export const forOrder = (gateway: GatewayName | null, atLeast = 0) =>
  Effect.flatMap(Account, ({ customer }) => by(gateway ?? customer.gateway, atLeast));
