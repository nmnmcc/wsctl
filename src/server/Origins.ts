/** How the accounts of customers came to be, as the log tells it for as long as it keeps its entries. */
import { sql } from "drizzle-orm";
import { Effect } from "effect";

import type { AccountOrigin } from "#domain/Accounts";

import { Database } from "./database/Database.ts";
import { countryOfAddress } from "./NetworkCountries.ts";
import { Account } from "./Operation.ts";

/** Nothing if nobody knows it any more, or if nobody has made it but wsctl. */
export const ofAccount = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.activities.findFirst({
    columns: { activity: true, actor: true, ip: true },
    extras: { country: ({ ip }) => countryOfAddress(ip) },
    with: { admin: { columns: { name: true } } },
    where: { customerId: customer.id, RAW: ({ activity }) => sql`${activity} ->> '_tag' = 'AccountCreated'` },
    orderBy: { id: "asc" },
  });
  if (found === undefined || found.activity._tag !== "AccountCreated") return null;
  const { activity, actor, admin, country, ip } = found;
  const by = admin?.name ?? null;
  const origin: AccountOrigin | null =
    actor === "customer" || actor === "visitor"
      ? { _tag: "SignedUp", signUp: activity.signUp ?? null, ip, country }
      : by === null
        ? null
        : { _tag: "Added", by };
  return origin;
}).pipe(Effect.withSpan("Origins.ofAccount"));
