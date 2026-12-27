/** Whether customers get what they are written about their invoices, as far as the log of mails knows. */
import { eq, sql, type SQLWrapper } from "drizzle-orm";
import { Array, Effect, Option, Struct } from "effect";

import type { CustomerId } from "#domain/Ids";

import { Database } from "./database/Database.ts";
import { customers, emailLogs } from "./database/schema/index.ts";
import { Office } from "./Operation.ts";

/**
 * Whether the last mail to a customer about an invoice came back, or was not taken by their mail server. Whoever has got
 * none since does not know what they owe, also if they have another address by now.
 */
export const isUnreached = (customerId: SQLWrapper) =>
  sql<boolean>`coalesce((
    select ${emailLogs.returned} is not null or ${emailLogs.error} is not null from ${emailLogs}
    where ${emailLogs.customerId} = ${customerId} and ${emailLogs.isOwn} and ${emailLogs.kind} = 'invoice'
    order by ${emailLogs.id} desc limit 1
  ), false)`;

/** Whether nothing of a customer is suspended or ended because of that, if the operator wants to spare them. */
export const isSpared = Effect.fn("Unreached.isSpared")(function* (id: CustomerId) {
  const { settings } = yield* Office;
  if (!settings.sparesUnreached) return false;
  const { read } = yield* Database;
  const found = yield* read
    .select({ isSo: isUnreached(customers.id) })
    .from(customers)
    .where(eq(customers.id, id));
  return Option.exists(Array.head(found), Struct.get("isSo"));
});
