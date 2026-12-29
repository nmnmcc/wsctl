/**
 * In which country a network is registered, by the list that the registries of the internet publish together. wsctl takes
 * all of it, so that it tells nobody whose network it wants to know about. The country is that of whoever was given the
 * addresses, which need not be where somebody is who comes from there.
 */
import { eq, isNotNull, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Number, Option, Result, Schema, Stream, String, Struct } from "effect";
import { HttpClientRequest } from "effect/http";
import { NetAddress } from "effect/net";

import * as Outgoing from "#domain/Outgoing";
import { CountryCode } from "#domain/Text";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { Http, opened } from "./modules/Http.ts";
import { unreachable } from "./modules/ModuleError.ts";
import { Office, operation } from "./Operation.ts";

const { networkCountries, settings, turnedAway } = tables;
const key = "network_countries";

/** The country in which a network is registered, as a part of a statement. Nothing if nobody knows. */
export const countryOf = (network: SQLWrapper): SQL => sql`(
  select found.country from ${networkCountries} as found
  where found.start <= host(${network})::inet and family(found.start) = family(${network})
  order by found.start desc limit 1
)`;

const Stored = Schema.toCodecJson(Schema.Struct({ takenAt: Schema.DateTimeUtc }));

/** When the list was taken that is there. */
export const takenAt = Effect.gen(function* () {
  const { read } = yield* Database;
  const [found] = yield* read.select({ value: settings.value }).from(settings).where(eq(settings.key, key));
  return found === undefined ? null : (yield* Effect.orDie(Schema.decodeEffect(Stored)(found.value))).takenAt;
});

/** Networks change hands slowly. */
const lasting = Duration.days(30);

/** Whether the list is missing or old, and there is somebody to look for in it. */
export const isDue = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now, settings: rules } = yield* Office;
  if (!rules.askForCountries) return false;
  const last = yield* takenAt;
  const isOld = last === null || DateTime.isLessThan(DateTime.addDuration(last, lasting), now);
  return isOld && (yield* read.$count(turnedAway, isNotNull(turnedAway.network))) > 0;
});

const list = new URL("/pub/stats/ripencc/nro-stats/latest/nro-delegated-stats", Outgoing.registries);

/** Everything there has the form `registry|country|kind|start|size|date|state`. From what was given to nobody yet, nobody comes, so it is left out. */
const entryIn = (line: string) => {
  const [registry, code, , start = "", , , state] = String.split("|")(line);
  if (registry !== "iana" && state !== "assigned" && state !== "allocated") return Option.none();
  const country = registry === "iana" ? null : Option.getOrNull(Schema.decodeUnknownOption(CountryCode)(code));
  return Option.map(Result.getSuccess(NetAddress.ipFromString(start)), (address) => ({
    start: NetAddress.formatIp(address),
    country,
  }));
};

const isOfNetwork = (line: string) => /^[a-z]+\|[A-Z]*\|ipv[46]\|[^*]/u.test(line);
const toldIn = (line: string) => /^nro\|\*\|ipv[46]\|\*\|(\d+)\|summary/u.exec(line)?.[1] ?? "0";

/** What some lines of the list have: how many networks there are in it as a whole stands at its beginning. */
const part = (lines: ReadonlyArray<string>) => {
  const own = Array.filter(lines, isOfNetwork);
  return {
    entries: Array.getSomes(Array.map(own, entryIn)),
    seen: own.length,
    told: Number.sumAll(Array.map(lines, (line) => globalThis.Number(toldIn(line)))),
  };
};

/** Takes the list and puts it in the place of the one before. */
export const take = Effect.gen(function* () {
  const { verifying } = yield* Http;
  const answer = yield* opened(verifying, HttpClientRequest.get(list));
  if (Result.isFailure(answer))
    return yield* unreachable(`${list.host} answered with status ${answer.failure.status}.`);
  const parts = yield* answer.success.pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.mapArray((lines) => [part(lines)]),
    Stream.runCollect,
    Effect.timeoutOrElse({
      duration: "15 minutes",
      orElse: () => unreachable("The list of the registries did not come within 15 minutes."),
    }),
  );
  const count = (of: "seen" | "told") => Number.sumAll(Array.map(parts, Struct.get(of)));
  if (count("seen") === 0 || count("seen") !== count("told")) {
    return yield* unreachable("The list of the registries is not complete.");
  }
  const entries = Array.flatMap(parts, Struct.get("entries"));
  return yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now } = yield* Office;
      yield* writer.delete(networkCountries);
      // Neighbours in the same country are one entry.
      yield* writer.insert(networkCountries).select(
        () => sql`
        select start, country from (
          select start, country, lag(country) over all_of_them as before, row_number() over all_of_them as place
          from unnest(
            ${sql.param(Array.map(entries, Struct.get("start")))}::inet[],
            ${sql.param(Array.map(entries, Struct.get("country")))}::text[]
          ) as given (start, country)
          window all_of_them as (partition by family(start) order by start)
        ) as sorted
        where place = 1 or country is distinct from before`,
      );
      const value = yield* Effect.orDie(Schema.encodeEffect(Stored)({ takenAt: now }));
      yield* writer
        .insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } });
      return entries.length;
    }),
  );
}).pipe(Effect.withSpan("NetworkCountries.take"));
