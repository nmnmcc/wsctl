/** The records of a domain at ISPConfig, which has a call for each kind. */
import { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Schema, String } from "effect";

import { Figure, type Within } from "./Connection.ts";

interface Written {
  readonly data: string;
  /** The priority, of a record that has one. */
  readonly aux?: number;
}

/** The server writes a text between quotes. */
const quoted = (text: string) => String.replace(/["\\]/g, "\\$&")(text);

/** What ISPConfig is told of a record, or nothing if it would not keep it as it is. */
const writtenOf = (record: Panel.ZoneRecord): Option.Option<Written> =>
  Panel.ZoneRecord.match(record, {
    A: ({ address }) => Option.some({ data: address }),
    AAAA: ({ address }) => Option.some({ data: address }),
    CNAME: ({ target }) => Option.some({ data: `${target}.` }),
    MX: ({ priority, target }) => Option.some({ data: `${target}.`, aux: priority }),
    TXT: ({ text }) => Option.some({ data: quoted(text) }),
    SRV: ({ port, priority, target, weight }) => Option.some({ data: `${weight} ${port} ${target}.`, aux: priority }),
    CAA: ({ isCritical, rule, value }) => Option.some({ data: `${Panel.flagOf(isCritical)} ${rule} "${value}"` }),
    NS: ({ target }) => Option.some({ data: `${target}.` }),
    Redirect: () => Option.none(),
    Frame: () => Option.none(),
  });

export const zoneOf = (within: Within): Panel.PanelZone => ({
  // ISPConfig keeps none for less than a minute.
  takes: (record) => Option.isSome(writtenOf(record)) && record.ttl >= 60,
  add: ({ domain, username }, records) =>
    within(
      Effect.fnUntraced(function* ({ ask, clientOf, find, groupOf, order }) {
        const client = yield* clientOf(username);
        const zone = Option.getOrNull(yield* find("dns_zone_get_id", { origin: domain }, Figure));
        if (zone === null) return yield* Failure.refused("ISPConfig has no zone for the domain.");
        const { sys_groupid } = yield* ask(
          "dns_zone_get",
          { primary_id: zone },
          Schema.Struct({ sys_groupid: Figure }),
        );
        if (sys_groupid !== (yield* groupOf(client)))
          return yield* Failure.refused("The zone of the domain is that of another client.");
        return yield* Effect.forEach(
          Array.getSomes(
            Array.map(records, (record) => Option.map(writtenOf(record), (written) => ({ record, written }))),
          ),
          ({ record: { _tag, host, ttl }, written }) =>
            order(`dns_${String.toLowerCase(_tag)}_add`, {
              client_id: client.client_id,
              params: { zone, name: host === "@" ? `${domain}.` : host, ...written, ttl, active: "Y" },
              update_serial: true,
            }),
          { discard: true },
        );
      }),
    ),
});
