/**
 * What wsctl has sealed, as it has to read it again. Whatever is sealed says by its first bytes which key it was. So it is
 * known how much of it no key in `WSCTL_SECRET_KEY` opens any more, as the key was lost or a backup was restored beside
 * another one, and how much an old key has sealed, which has to stay there until all of that is sealed anew.
 */
import { getColumns, type SQL, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { Array, Effect, Number, Option, Record, Schema, Stream } from "effect";
import { SqlClient } from "effect/sql";

import { type Resealing, type SecretCount, SecretPlace } from "#domain/Health";

import { purposeOf } from "./database/columns.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Tables from "./database/Tables.ts";
import * as JobStore from "./JobStore.ts";
import { audit, operation } from "./Operation.ts";
import * as SealingKey from "./SealingKey.ts";
import { type Kept, placeOf } from "./security/Sealed.ts";
import { Vault } from "./security/Vault.ts";

/** Where something sealed is kept: in a column of its own, or as text within a document. */
export interface Place {
  readonly purpose: Kept;
  readonly table: SQL;
  /** The bytes that a row has there, if any. */
  readonly sealed: SQL;
  /** Has a row keep others. */
  readonly keeping: (sealed: SQL) => SQL;
}

const inColumns = Array.flatMap(Tables.every, (table) =>
  Array.getSomes(
    Array.map(Record.values(getColumns(table)), (column) =>
      Option.map(purposeOf(column), (purpose): Place => ({
        purpose,
        table: sql`${table}`,
        sealed: sql`${column}`,
        keeping: (sealed) => sql`${sql.identifier(column.name)} = ${sealed}`,
      })),
    ),
  ),
);

const { settings } = tables;

/** Bytes as the documents have them, without the lines into which PostgreSQL breaks them. */
const base64 = (sealed: SQL) => sql`translate(encode(${sealed}, 'base64'), E'\n', '')`;

/** The settings that have a document with something sealed in it. */
const inSettings = (purpose: Kept, which: SQL): Place => ({
  purpose,
  table: sql`${settings}`,
  sealed: sql`case when ${which} then decode(${settings.value} ->> 'sealed', 'base64') end`,
  keeping: (sealed) => sql`value = jsonb_set(${settings.value}, '{sealed}', to_jsonb(${base64(sealed)}))`,
});

/**
 * The jobs that are still to be done. What one says is Base64 for addresses, which PostgreSQL does not know. Of those that
 * are done only the names count that stand beside it.
 */
const inJobs: Place = {
  purpose: "job",
  table: sql`jobs`,
  sealed: sql`case when jobs.state = 'pending' then (
    select decode(rpad(said, (length(said) + 3) / 4 * 4, '='), 'base64')
    from translate(jobs.element::jsonb ->> 'job', '-_', '+/') as said
  ) end`,
  keeping: (sealed) =>
    sql`element = jsonb_set(jobs.element::jsonb, '{job}', to_jsonb(translate(${base64(sealed)}, '+/=', '-_')))::text`,
};

export const places: ReadonlyArray<Place> = [
  ...inColumns,
  inSettings("captcha", sql`${settings.key} = 'captcha'`),
  inSettings("plugin", sql`${settings.key} <> 'captcha'`),
  inJobs,
];

/** By which key something was sealed, as `Vault` names it. */
const nameOf = (sealed: SQL) => sql`encode(substring(${sealed} from 1 for 4), 'hex')`;

const summed = (found: ReadonlyArray<{ readonly purpose: Kept; readonly count: number }>): ReadonlyArray<SecretCount> =>
  Array.flatMap(SecretPlace.literals, (of) => {
    const count = Number.sumAll(
      Array.map(
        Array.filter(found, ({ purpose }) => placeOf[purpose] === of),
        (one) => one.count,
      ),
    );
    return count === 0 ? [] : [{ of, count }];
  });

/** What no key opens any more, and what hangs on another key than the first. Nothing is opened for that. */
export const hanging = Effect.gen(function* () {
  const { read } = yield* Database;
  const { names } = yield* Vault;
  const each = Array.map(
    places,
    ({ purpose, sealed, table }) =>
      sql`select ${purpose}::text as purpose, ${nameOf(sealed)} as name from ${table} where ${sealed} is not null`,
  );
  const found = yield* read
    .select({ purpose: sql<Kept>`purpose`, name: sql<string>`name`, count: sql<number>`count(*)::int` })
    .from(sql`(${sql.join(each, sql` union all `)}) as kept`)
    .groupBy(sql`purpose`, sql`name`);
  const [first, ...others] = names;
  return {
    lost: summed(Array.filter(found, ({ name }) => name !== first && !Array.contains(others, name))),
    old: summed(Array.filter(found, ({ name }) => Array.contains(others, name))),
  };
}).pipe(Effect.orDie, Effect.withSpan("SealedSecrets.hanging"));

/** Says it in the log, for whoever has restored a backup and looks there first. */
export const told = Effect.flatMap(hanging, ({ lost }) =>
  Array.isReadonlyArrayEmpty(lost)
    ? Effect.void
    : Effect.logError(
        "Some of what is stored cannot be read, as the key that has sealed it is not in WSCTL_SECRET_KEY. Put that key behind the present one, or enter it again: `wsctl doctor` says what is lost",
      ).pipe(Effect.annotateLogs(Record.fromEntries(Array.map(lost, ({ count, of }) => [of, count] as const)))),
);

const Row = Schema.Struct({ at: Schema.String, sealed: Schema.Uint8Array });

/** So many are written at once. */
const together = 500;

/** The same with the first key, if there is a key that opens it. */
const renewed = Effect.fnUntraced(function* (purpose: Kept, was: Uint8Array) {
  if (purpose === "job") return yield* JobStore.reseal(was);
  const vault = yield* Vault;
  return yield* vault.seal(purpose, yield* Effect.flatMap(vault.tryOpen(purpose, was), Effect.fromOption));
});

/** Seals with the first key what others have sealed in one place, and tells how much that was. */
const resealed = Effect.fnUntraced(function* ({ keeping, purpose, sealed, table }: Place) {
  const { stream } = yield* Database;
  const client = yield* SqlClient.SqlClient;
  const { names } = yield* Vault;
  const others = Array.map(Array.drop(names, 1), (name) => sql`${name}`);
  if (Array.isReadonlyArrayEmpty(others)) return 0;
  /** Whoever has changed a row since has sealed it with the first key. So only what is still as it was is replaced. */
  const write = Effect.fnUntraced(function* (rows: ReadonlyArray<SQL>) {
    const { params, sql: text } = new PgDialect().sqlToQuery(sql`
      update ${table} set ${keeping(sql`fresh.sealed`)}
      from (values ${sql.join([...rows], sql`, `)}) as fresh (at, was, sealed)
      where ${table}.ctid = fresh.at and ${sealed} = fresh.was
      returning 1
    `);
    return (yield* client.unsafe(text, params)).length;
  });
  return yield* stream(sql`
    select ${table}.ctid::text as at, ${sealed} as sealed from ${table}
    where ${nameOf(sealed)} in (${sql.join(others, sql`, `)})
  `).pipe(
    Stream.mapEffect((row) => Schema.decodeUnknownEffect(Row)(row)),
    Stream.filterMapEffect(({ at, sealed: was }) =>
      renewed(purpose, was).pipe(
        Effect.map((next) => sql`(${at}::tid, ${was}::bytea, ${next}::bytea)`),
        Effect.result,
      ),
    ),
    Stream.grouped(together),
    Stream.mapEffect(write),
    Stream.runSum,
  );
});

/**
 * Seals all anew that hangs on another key than the first, so that the others can go. It can be ended and run again at any
 * time, as it only takes what is left. What cannot be opened stays as it is.
 */
export const reseal = Effect.gen(function* () {
  // Whoever lacks the first key ends now, and seals nothing any more with one of the others.
  yield* Effect.orDie(SealingKey.take);
  const done = yield* Effect.forEach(places, (place) =>
    Effect.map(resealed(place), (count) => ({ purpose: place.purpose, count })),
  );
  const count = Number.sumAll(Array.map(done, (one) => one.count));
  if (count > 0) yield* operation(audit({ _tag: "SecretsResealed", secrets: count }));
  return { sealed: summed(done), ...(yield* hanging) } satisfies Resealing;
}).pipe(Effect.withSpan("SealedSecrets.reseal"));
