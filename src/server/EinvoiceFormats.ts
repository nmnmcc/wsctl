/** What customers can receive of their documents: how many receive each format, and what is missing for it. */
import { ne, sql } from "drizzle-orm";
import { Array, Effect, HashMap, Option } from "effect";

import { Format, type FormatState, lackingFor, variantOf } from "#domain/Electronic";

import { Database } from "./database/Database.ts";
import { customers } from "./database/schema/index.ts";
import { sellerOf } from "./Electronic.ts";
import * as Modules from "./Modules.ts";
import * as OwnAccount from "./OwnAccount.ts";
import * as Settings from "./Settings.ts";

/** Each format with the draft of the rules, as the form beside it has them. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const settings = yield* Settings.proposed;
  const format = sql<string>`coalesce(${customers.receiving} ->> 'format', ${settings.invoiceFormat})`;
  const counted = yield* read
    .select({ format, count: sql<number>`count(*)::int` })
    .from(customers)
    .where(ne(customers.status, "closed"))
    .groupBy(sql`1`);
  const counts = HashMap.fromIterable(Array.map(counted, (one) => [one.format, one.count] as const));
  const account = yield* OwnAccount.paying(settings);
  // What is sent to others in the same country.
  const country = settings.companyAddress?.country ?? null;
  const { fitting: connected } = yield* Modules.accessPointsFor(variantOf("peppol", country, country));
  return Array.map(Format.literals, (each): FormatState => ({
    format: each,
    customers: Option.getOrElse(HashMap.get(counts, each), () => 0),
    lacking: [
      ...lackingFor(each, {
        seller: sellerOf(settings),
        account,
        taxes: settings.taxes,
        untaxed: settings.untaxedCategory,
      }),
      // Without an access point there is no way into the network.
      ...(each === "peppol" && Array.isReadonlyArrayEmpty(connected) ? (["accessPoint"] as const) : []),
    ],
  }));
}).pipe(Effect.withSpan("EinvoiceFormats.list"));
