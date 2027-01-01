/** The own websites of the operator, with how often their pages asked the store lately. */
import { inArray, max, sum } from "drizzle-orm";
import { Array, Effect, Option } from "effect";

import type { WebsiteView } from "#domain/Websites";

import { Database } from "./database/Database.ts";
import { websiteDays } from "./database/schema/index.ts";
import { Office } from "./Operation.ts";
import * as Settings from "./Settings.ts";

/** Those that may ask, and those that wait in the draft. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { websites: wanted } = yield* Settings.proposed;
  // What waits in the draft says what is to become of one that is there already.
  const known = Array.dedupeWith([...wanted, ...settings.websites], (one, other) => one.url.href === other.url.href);
  const origins = Array.map(known, ({ url }) => url.origin);
  const counted = yield* read
    .select({
      website: websiteDays.website,
      hits: sum(websiteDays.hits).mapWith(Number),
      lastAt: max(websiteDays.lastAt),
    })
    .from(websiteDays)
    .where(inArray(websiteDays.website, origins))
    .groupBy(websiteDays.website);
  return Array.map(known, ({ sells, url }): WebsiteView => {
    const found = Array.findFirst(counted, ({ website }) => website === url.origin);
    return {
      url: url.href,
      isAllowed: Array.some(settings.websites, (one) => one.url.href === url.href && one.sells === sells),
      sells,
      hits: Option.match(found, { onNone: () => 0, onSome: ({ hits }) => hits ?? 0 }),
      lastAt: Option.match(found, { onNone: () => null, onSome: ({ lastAt }) => lastAt }),
    };
  });
}).pipe(Effect.withSpan("Websites.list"));
