/** The records of a domain, as OpenSRS keeps them: by their kinds, and without how long they may be remembered. */
import { Domain, Failure, Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, pipe, Record, Result, Schema, String } from "effect";

import type { Things } from "./protocol.ts";

const Row = Schema.Record(Schema.String, Schema.String);
type Row = typeof Row.Type;

export const Zone = Schema.Struct({
  nameservers_ok: Schema.optionalKey(Schema.String),
  /** A kind without records may come as nothing, and so may all of them. */
  records: Schema.optionalKey(
    Schema.Union([
      Schema.Record(Schema.String, Schema.Union([Schema.Array(Row), Schema.Literal("")])),
      Schema.Literal(""),
    ]),
  ),
});

/** What is said of every record, as OpenSRS does not tell it. */
const ttl = 3600;

/** An address in its short form, as OpenSRS may write all zeros. */
export const inShort = (address: Registrar.Ipv6): Registrar.Ipv6 =>
  pipe(
    Schema.decodeOption(Registrar.Ipv6)(
      String.replaceAll(/[[\]]/g, "")(URL.parse(`http://[${address}]/`)?.hostname ?? ""),
    ),
    Option.getOrElse(() => address),
  );

/** A record that is there, as it came, and what wsctl makes of it if it can. */
export interface Kept {
  readonly kind: string;
  readonly row: Row;
  readonly record: Option.Option<Registrar.ZoneRecord>;
}

const recordOf = (kind: string, row: Row): Option.Option<Registrar.ZoneRecord> => {
  const target = String.replace(/\.$/, "")(row["hostname"] ?? "");
  return pipe(
    Schema.decodeUnknownOption(Registrar.ZoneRecord)({
      _tag: kind,
      host: row["subdomain"] || "@",
      ttl,
      address: kind === "AAAA" ? row["ipv6_address"] : row["ip_address"],
      target,
      text: row["text"],
      priority: Number(row["priority"]),
      weight: Number(row["weight"]),
      port: Number(row["port"]),
    }),
    Option.map((record) => (record._tag === "AAAA" ? { ...record, address: inShort(record.address) } : record)),
  );
};

export const keptIn = ({ records = "" }: typeof Zone.Type): ReadonlyArray<Kept> =>
  records === ""
    ? []
    : Array.flatMap(Record.toEntries(records), ([kind, rows]) =>
        rows === "" ? [] : Array.map(rows, (row) => ({ kind, row, record: recordOf(kind, row) })),
      );

/** A record in one line. */
export const lineOf = ({ kind, row }: Kept): string =>
  Array.join([row["subdomain"] || "@", kind, ...Record.values(Record.remove(row, "subdomain"))], " ");

const cannotTell = ({ _tag }: Registrar.ZoneRecord) =>
  Failure.refused(`OpenSRS cannot be told of records of the kind ${_tag}.`);

const rowOf = (record: Registrar.ZoneRecord): Effect.Effect<Things, Failure.ModuleError> => {
  const row = (said: Things) => Effect.succeed({ subdomain: record.host === "@" ? "" : record.host, ...said });
  return Registrar.ZoneRecord.match(record, {
    A: ({ address }) => row({ ip_address: address }),
    AAAA: ({ address }) => row({ ipv6_address: address }),
    CNAME: ({ target }) => row({ hostname: target }),
    MX: ({ priority, target }) => row({ hostname: target, priority }),
    TXT: ({ text }) => row({ text }),
    SRV: ({ port, priority, target, weight }) => row({ hostname: target, port, priority, weight }),
    CAA: cannotTell,
    NS: cannotTell,
    Redirect: cannotTell,
    Frame: cannotTell,
  });
};

/** All records that there shall be, by their kinds. Those that wsctl does not know stay. */
export const recordsOf = (wanted: ReadonlyArray<Registrar.ZoneRecord>, kept: ReadonlyArray<Kept>) =>
  Effect.map(
    Effect.forEach(wanted, (record) => Effect.map(rowOf(record), (row) => ({ kind: record._tag, row }))),
    (rows): Things =>
      Record.map(
        Array.groupBy(
          [...rows, ...Array.filter(kept, ({ record }) => Option.isNone(record))],
          ({ kind }): string => kind,
        ),
        Array.map(({ row }): Things => row),
      ),
  );

const Listed = Schema.Struct({
  name: Domain.HostName,
  ipaddress: Schema.optionalKey(Schema.String),
  ipv6: Schema.optionalKey(Schema.String),
});
/** Name servers, of which those without a name are left out. */
export const Hosts = Schema.Struct({
  nameserver_list: Schema.optionalKey(Schema.Union([Schema.Array(Schema.Unknown), Schema.Literal("")])),
});

/** The name servers below a domain, among all that the list has. */
export const hostsBelow =
  (domain: Domain.HostName) =>
  ({ nameserver_list: list = "" }: typeof Hosts.Type): ReadonlyArray<Registrar.Host> =>
    Array.filterMap(list === "" ? [] : list, (one) => {
      const host = Schema.decodeUnknownOption(Listed)(one);
      if (Option.isNone(host)) return Result.failVoid;
      const { ipaddress = "", ipv6 = "", name } = host.value;
      const addresses = [
        ...Option.toArray(Schema.decodeOption(Registrar.Ipv4)(ipaddress)),
        ...Array.map(Option.toArray(Schema.decodeOption(Registrar.Ipv6)(ipv6)), inShort),
      ];
      return String.endsWith(`.${domain}`)(name) && Array.isReadonlyArrayNonEmpty(addresses)
        ? Result.succeed({ name, addresses })
        : Result.failVoid;
    });

/** The addresses of a name server in the places that OpenSRS has for them, which is one of each kind. */
export const addressesOf = ({ addresses, name }: Registrar.Host): Effect.Effect<Things, Failure.ModuleError> => {
  const four = Array.filter(addresses, Schema.is(Registrar.Ipv4));
  const six = Array.filter(addresses, Schema.is(Registrar.Ipv6));
  return six.length > 1 || four.length > 1
    ? Failure.refused("OpenSRS takes one IPv4 address and one IPv6 address of each name server.")
    : Effect.succeed({ name, ipaddress: four[0], ipv6: six[0] });
};
