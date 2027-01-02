/** Until when customers have to pay for what was just ordered for them. */
import { Array, Effect, Result } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { GatewayName } from "#domain/Modules";

import { Account, Office } from "./Operation.ts";
import * as OwnAccount from "./OwnAccount.ts";
import * as Ways from "./Ways.ts";

/** In which ways somebody may still pay who has chosen none. */
const open = (payer: Ways.Payer) =>
  Effect.map(
    Ways.inUse,
    Array.filterMap(({ hindrance, way }) =>
      hindrance(payer) === null ? Result.succeed(way.gateway) : Result.failVoid,
    ),
  );

/**
 * As long as the operator gives to whoever pays in a way. Nobody's transfer arrives on the day of the order: it is waited
 * for from the beginning, so that the invoice, the mail and the pages all name the day until which it is. Whoever has not
 * chosen a way may still send one, if it is open to them.
 */
export const by = Effect.fn("TimeToPay.by")(function* (way: GatewayName | null, payer: Ways.Payer, atLeast = 0) {
  const { settings, today } = yield* Office;
  const sent = yield* Effect.filter(way === null ? yield* open(payer) : [way], OwnAccount.isSent);
  return CalendarDate.addDays(
    today,
    Math.max(settings.firstInvoiceDays, atLeast, Array.isReadonlyArrayEmpty(sent) ? 0 : (settings.transferDays ?? 0)),
  );
});

/** The same for the account. Without a way of its own, an order is paid in the one that its customer prefers. */
export const forOrder = (gateway: GatewayName | null, atLeast = 0) =>
  Effect.flatMap(Account, ({ customer }) => by(gateway ?? customer.gateway, customer, atLeast));
