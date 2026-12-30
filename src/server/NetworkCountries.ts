/**
 * In which country a network is registered, by the list that the registries of the internet publish together. wsctl takes
 * all of it, so that it tells nobody whose network it wants to know about. The country is that of whoever was given the
 * addresses, which need not be where somebody is who comes from there.
 */
import { eq, isNotNull, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import {
  Array,
  ByteSize,
  DateTime,
  Duration,
  Effect,
  Number,
  Option,
  Result,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { HttpClientRequest } from "effect/http";
import { NetAddress } from "effect/net";

import * as Outgoing from "#domain/Outgoing";
import { CountryCode } from "#domain/Text";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { Http, limited, opened } from "./modules/Http.ts";
import { unreachable } from "./modules/ModuleError.ts";
import { Office, operation } from "./Operation.ts";

const { networkCountries, settings, turnedAway, users } = tables;
const key = "network_countries";

/** The country in which a network is registered, as a part of a statement. Nothing if nobody knows. */
export const countryOf = (network: SQLWrapper): SQL => sql`(
  select found.country from ${networkCountries} as found
  where found.start <= host(${network})::inet and family(found.start) = family(${network})
  order by found.start desc limit 1
)`;

/** The same for an address as it is written down, which is empty where nothing is known. */
export const countryOfAddress = (ip: SQLWrapper) =>
  sql<CountryCode | null>`${countryOf(sql`(case when pg_input_is_valid(${ip}, 'inet') then ${ip}::inet end)`)}`;

const Stored = Schema.toCodecJson(Schema.Struct({ takenAt: Schema.DateTimeUtc }));

/** When the list was taken that is there. */
export const takenAt = Effect.gen(function* () {
  const { read } = yield* Database;
  const [found] = yield* read.select({ value: settings.value }).from(settings).where(eq(settings.key, key));
  return found === undefined ? null : (yield* Effect.orDie(Schema.decodeEffect(Stored)(found.value))).takenAt;
});

/** Networks change hands slowly. */
const lasting = Duration.days(30);

/** Whether the list is missing or old, and there is somebody to look for in it: who was turned away, or has come in. */
export const isDue = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now, settings: rules } = yield* Office;
  if (!rules.askForCountries) return false;
  const last = yield* takenAt;
  const isOld = last === null || DateTime.isLessThan(DateTime.addDuration(last, lasting), now);
  if (!isOld) return false;
  const away = yield* read.$count(turnedAway, isNotNull(turnedAway.network));
  return away > 0 || (yield* read.$count(users, isNotNull(users.lastLoginAt))) > 0;
});

const list = new URL("/pub/stats/ripencc/nro-stats/latest/nro-delegated-stats", Outgoing.registries);

/** The list has 57 MB, and one that is many times as long is not it. */
const largest = ByteSize.mebibytes(512);

/**
 * Everything there has the form `registry|country|kind|start|size|date|state`. From what was given to nobody yet, nobody
 * comes, so it is left out. What is kept of an entry is its first address and, after a space, its country if it has one.
 */
const entryIn = (line: string) => {
  const [registry, code, , start = "", , , state] = String.split("|")(line);
  if (registry !== "iana" && state !== "assigned" && state !== "allocated") return Option.none();
  const country = registry === "iana" ? Option.none() : Schema.decodeUnknownOption(CountryCode)(code);
  return Option.map(
    Result.getSuccess(NetAddress.ipFromString(start)),
    (address) => `${NetAddress.formatIp(address)} ${Option.getOrElse(country, () => "")}`,
  );
};

const isOfNetwork = (line: string) => /^[a-z]+\|[A-Z]*\|ipv[46]\|[^*]/u.test(line);
const toldIn = (line: string) => /^nro\|\*\|ipv[46]\|\*\|(\d+)\|summary/u.exec(line)?.[1] ?? "0";

/**
 * What some lines of the list have: how many networks there are in it as a whole stands at its beginning. The entries are
 * one text, a line each, so that what is kept of the list until all of it has come is little beside the list.
 */
const part = (lines: ReadonlyArray<string>) => {
  const own = Array.filter(lines, isOfNetwork);
  const entries = Array.getSomes(Array.map(own, entryIn));
  return {
    entries: Array.join(entries, "\n"),
    kept: entries.length,
    seen: own.length,
    told: Number.sumAll(Array.map(lines, (line) => globalThis.Number(toldIn(line)))),
  };
};

/**
 * Takes the list and puts it in the place of the one before. It goes to the database piece by piece, which puts it in
 * order: a statement with all of it takes several times the memory of the list.
 */
export const take = Effect.gen(function* () {
  const { verifying } = yield* Http;
  const answer = yield* opened(verifying, HttpClientRequest.get(list));
  if (Result.isFailure(answer))
    return yield* unreachable(`${list.host} answered with status ${answer.failure.status}.`);
  const parts = yield* limited(answer.success, largest).pipe(
    Stream.decodeText,
    Stream.splitLines,
    Stream.mapArray((lines) => [part(lines)]),
    Stream.runCollect,
    Effect.timeoutOrElse({
      duration: "15 minutes",
      orElse: () => unreachable("The list of the registries did not come within 15 minutes."),
    }),
  );
  const count = (of: "seen" | "told" | "kept") => Number.sumAll(Array.map(parts, Struct.get(of)));
  if (count("seen") === 0 || count("seen") !== count("told")) {
    return yield* unreachable("The list of the registries is not complete.");
  }
  return yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now } = yield* Office;
      yield* writer.delete(networkCountries);
      // Of an address that the list names twice, the first entry holds.
      yield* Effect.forEach(
        parts,
        ({ entries }) =>
          writer
            .insert(networkCountries)
            .select(
              () => sql`
              select split_part(entry, ' ', 1)::inet, nullif(split_part(entry, ' ', 2), '')
              from unnest(string_to_array(${entries}, E'\n')) as entry`,
            )
            .onConflictDoNothing(),
        { discard: true },
      );
      // Neighbours in the same country are one entry.
      yield* writer.delete(networkCountries).where(sql`${networkCountries.start} in (
        select start from (
          select start, country, lag(country) over all_of_them as before, row_number() over all_of_them as place
          from ${networkCountries}
          window all_of_them as (partition by family(start) order by start)
        ) as sorted
        where place > 1 and country is not distinct from before
      )`);
      const value = yield* Effect.orDie(Schema.encodeEffect(Stored)({ takenAt: now }));
      yield* writer
        .insert(settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: settings.key, set: { value } });
      return count("kept");
    }),
  );
}).pipe(Effect.withSpan("NetworkCountries.take"));
