/** What wsctl asks of others by itself, how much of that there is, and when it did so last. */
import { count, eq, isNull, max } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import type { OutgoingRequests } from "#domain/Outgoing";

import { beyond } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { takenAt } from "./NetworkCountries.ts";
import { names, PluginReleases } from "./PluginReleases.ts";
import { Releases } from "./Releases.ts";

const { currencies, looks, serverChecks, servers, serverSoundings } = tables;

export const view = Effect.gen(function* () {
  const { read } = yield* Database;
  const watched = yield* read
    .selectDistinct({ name: servers.name })
    .from(servers)
    .innerJoin(serverChecks, eq(serverChecks.serverId, servers.id))
    .orderBy(servers.name);
  const [sounded] = yield* read.select({ at: max(serverSoundings.at) }).from(serverSoundings);
  const [looked] = yield* read.select({ names: count(), at: max(looks.checkedAt) }).from(looks);
  const [published] = yield* read
    .select({ on: max(currencies.publishedOn) })
    .from(currencies)
    .where(isNull(currencies.publishedBy));
  // Only the process that has asked knows of it.
  yield* beyond;
  return {
    servers: { names: Array.map(watched, Struct.get("name")), askedAt: sounded?.at ?? null },
    domains: { names: looked?.names ?? 0, askedAt: looked?.at ?? null },
    releases: { askedAt: yield* Releases.use(({ askedAt }) => askedAt) },
    plugins: { names: yield* names, askedAt: yield* PluginReleases.use(({ askedAt }) => askedAt) },
    rates: { publishedOn: published?.on ?? null },
    countries: { askedAt: yield* takenAt },
  } satisfies OutgoingRequests;
}).pipe(Effect.withSpan("Outgoing.view"));
