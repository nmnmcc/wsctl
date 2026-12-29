/**
 * The column types of the tables. Every column holds a type of the domain, so
 * that a row needs no conversion and a value of another meaning does not
 * compile. A column that is given no name is called what the table calls it.
 */
import { type Column, sql } from "drizzle-orm";
import { customType, uuid } from "drizzle-orm/pg-core";
import { DateTime, Option, Schema, type SchemaAST } from "effect";
import { IpNetwork, NetAddress } from "effect/net";

import type { CalendarDate } from "#domain/CalendarDate";
import type { OccasionId } from "#domain/Ids";
import { OwnAmount } from "#domain/OwnAmount";

import type { Kept, Sealed } from "../security/Sealed.ts";

/** The identity of a record, which the database gives it. */
export const id = <Id extends string>() =>
  uuid()
    .$type<Id>()
    .primaryKey()
    .default(sql`uuidv7()`);

/** What began that of which an entry of a log tells. Entries of all logs that have the same one belong together. */
export const occasion = () => uuid().$type<OccasionId>();

/** A moment in time. */
export const instant = (name = "") =>
  customType<{ data: DateTime.Utc; driverData: Date; jsonData: string }>({
    dataType: () => "timestamptz",
    codec: "timestamptz",
    toDriver: DateTime.toDateUtc,
    fromDriver: DateTime.fromDateUnsafe,
    fromJson: DateTime.makeUnsafe,
  })(name);

/** The address of something on the web. */
export const address = (name = "") =>
  customType<{ data: URL; driverData: string; jsonData: string }>({
    dataType: () => "text",
    toDriver: ({ href }) => href,
    fromDriver: (text) => new URL(text),
    fromJson: (text) => new URL(text),
  })(name);

/** A day of the calendar. */
export const day = (name = "") =>
  customType<{ data: CalendarDate; driverData: string }>({
    dataType: () => "date",
    codec: "date:string",
  })(name);

/** A network of the internet, from one address to all of them. */
export const network = (name = "") =>
  customType<{ data: IpNetwork.IpNetwork; driverData: string }>({
    dataType: () => "cidr",
    codec: "cidr",
    toDriver: IpNetwork.format,
    // oxlint-disable-next-line effecttsgo/schema-sync -- Drizzle maps values synchronously.
    fromDriver: Schema.decodeUnknownSync(Schema.IpNetworkFromString),
  })(name);

/** One address of the internet. Its place among all others is that of its number. */
export const ipAddress = (name = "") =>
  customType<{ data: NetAddress.IpAddress; driverData: string }>({
    dataType: () => "inet",
    toDriver: NetAddress.formatIp,
    fromDriver: NetAddress.ipFromStringUnsafe,
  })(name);

/** What the values of a column are, by how it reads them. So those of a kind are found wherever they are. */
const kinds = new WeakMap<WeakKey, SchemaAST.AST>();
export const kindOf = ({ mapFromDriverValue }: Column): Option.Option<SchemaAST.AST> =>
  Option.fromNullishOr(kinds.get(mapFromDriverValue));

const readOwn = (amount: number) => OwnAmount.make(amount);
kinds.set(readOwn, OwnAmount.ast);

/** An amount in the default currency. `OwnAmounts.ts` finds it when that is another one. */
export const ownAmount = (name = "") =>
  customType<{ data: OwnAmount; driverData: number }>({
    dataType: () => "bigint",
    codec: "bigint:number",
    fromDriver: readOwn,
  })(name);

/** A value of a schema, stored as JSON and checked whenever it is read. */
export const json = <S extends Schema.ConstraintCodec<unknown, unknown>>(schema: S) => {
  const codec = Schema.toCodecJson(schema);
  // oxlint-disable-next-line effecttsgo/schema-sync -- Drizzle maps values synchronously.
  const read = Schema.decodeUnknownSync(codec);
  kinds.set(read, Schema.toType(schema).ast);
  return customType<{ data: S["Type"]; driverData: unknown }>({
    dataType: () => "jsonb",
    codec: "jsonb",
    // oxlint-disable-next-line effecttsgo/schema-sync -- Drizzle maps values synchronously.
    toDriver: Schema.encodeSync(codec),
    fromDriver: read,
  })();
};

/** Bytes, such as a digest. */
export const bytes = (name = "") =>
  customType<{ data: Uint8Array; driverData: Uint8Array }>({
    dataType: () => "bytea",
    codec: "bytea",
  })(name);

/** For what the bytes of a column were sealed, by how it reads them. So what is sealed is found wherever it is. */
const purposes = new WeakMap<WeakKey, Kept>();
export const purposeOf = ({ mapFromDriverValue }: Column): Option.Option<Kept> =>
  Option.fromNullishOr(purposes.get(mapFromDriverValue));

/** A secret that is to be read again, as the `Vault` has sealed it. */
export const sealed = <P extends Kept>(purpose: P) => {
  const read = (found: Sealed<P>) => found;
  purposes.set(read, purpose);
  return customType<{ data: Sealed<P>; driverData: Sealed<P> }>({
    dataType: () => "bytea",
    codec: "bytea",
    fromDriver: read,
  })();
};
