/**
 * The records of a domain of an account at cPanel, as its user changes them.
 * cPanel takes a change only with the number of the zone that it was made
 * for, so that nobody overwrites what somebody else has just written.
 */
import { Failure, Http, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Schema } from "effect";

const telling = <S extends Schema.Constraint>(data: S) =>
  Schema.Struct({ data: Schema.Struct({ uapi: Schema.Struct({ data }) }) });

/** What stands in a zone is told in Base64, as that can be anything. */
const Zone = telling(
  Schema.Array(
    Schema.Struct({
      record_type: Schema.optionalKey(Schema.String),
      data_b64: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  ),
);

const Changed = telling(Schema.Struct({ new_serial: Schema.Union([Schema.Int, Schema.FiniteFromString]) }));

/** A record as cPanel reads it from a parameter. */
const Row = Schema.fromJsonString(
  Schema.Struct({
    dname: Schema.String,
    ttl: Schema.Int,
    record_type: Schema.String,
    data: Schema.Array(Schema.String),
  }),
);

/** What cPanel is told of a record, or nothing of one with which no name server could answer. */
const dataOf = (record: Panel.ZoneRecord): Option.Option<ReadonlyArray<string>> =>
  Panel.ZoneRecord.match(record, {
    A: ({ address }) => Option.some([address]),
    AAAA: ({ address }) => Option.some([address]),
    CNAME: ({ target }) => Option.some([`${target}.`]),
    MX: ({ priority, target }) => Option.some([`${priority}`, `${target}.`]),
    TXT: ({ text }) => Option.some(Panel.textParts(text)),
    SRV: ({ port, priority, target, weight }) => Option.some([`${priority}`, `${weight}`, `${port}`, `${target}.`]),
    CAA: ({ isCritical, rule, value }) => Option.some([`${Panel.flagOf(isCritical)}`, rule, value]),
    NS: ({ target }) => Option.some([`${target}.`]),
    Redirect: () => Option.none(),
    Frame: () => Option.none(),
  });

export const zoneOf = (
  /** Has cPanel do something with the zones of an account. */
  change: (
    username: string,
    name: string,
    parameters: Readonly<Record<string, string | number>>,
  ) => Effect.Effect<Http.Answer, Failure.ModuleError>,
): Panel.PanelZone => {
  /** The number that a zone has now, which is the third value of its SOA record. */
  const serialOf = Effect.fnUntraced(function* (username: string, zone: string) {
    const { data } = yield* Effect.flatMap(change(username, "parse_zone", { zone }), Http.json(Zone));
    const serial = Array.findFirst(data.uapi.data, ({ record_type }) => record_type === "SOA").pipe(
      Option.flatMap(({ data_b64 = [] }) => Array.get(data_b64, 2)),
      Option.flatMap(Schema.decodeOption(Schema.StringFromBase64)),
      Option.flatMap(Schema.decodeOption(Schema.FiniteFromString)),
    );
    return Option.isSome(serial) ? serial.value : yield* Failure.undocumented;
  });
  return {
    takes: (record) => Option.isSome(dataOf(record)),
    add: Effect.fn("CPanel.addRecords")(function* ({ domain: zone, username }, records) {
      const serial = yield* serialOf(username, zone);
      const rows = Array.getSomes(
        Array.map(records, (record) =>
          Option.map(dataOf(record), (data) => ({
            // A name with a dot at its end is whole.
            dname: record.host === "@" ? `${zone}.` : record.host,
            ttl: record.ttl,
            record_type: record._tag,
            data,
          })),
        ),
      );
      yield* Effect.reduce(
        rows,
        () => serial,
        Effect.fnUntraced(function* (current, row) {
          const add = yield* Effect.orDie(Schema.encodeEffect(Row)(row));
          const { data } = yield* Effect.flatMap(
            change(username, "mass_edit_zone", { zone, serial: current, add }),
            Http.json(Changed),
          );
          return data.uapi.data.new_serial;
        }),
      );
    }),
  };
};
