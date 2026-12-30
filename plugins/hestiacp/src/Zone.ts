/** The records of a domain at HestiaCP, which adds them one at a time. */
import { type Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option } from "effect";

/** HestiaCP drops the quotes of a text, and takes plain letters alone. */
const isPlain = (text: string) => /^[ !#-[\]-~]+$/.test(text);

const alone = (value: string) => Option.some({ value, priority: "" });

/** What HestiaCP is told of a record, or nothing if it would not keep it as it is. */
const writtenOf = (record: Panel.ZoneRecord): Option.Option<{ readonly value: string; readonly priority: string }> =>
  Panel.ZoneRecord.match(record, {
    A: ({ address }) => alone(address),
    AAAA: ({ address }) => alone(address),
    CNAME: ({ target }) => alone(`${target}.`),
    MX: ({ priority, target }) => Option.some({ value: `${target}.`, priority: `${priority}` }),
    TXT: ({ text }) => (isPlain(text) ? alone(text) : Option.none()),
    SRV: ({ port, priority, target, weight }) =>
      Option.some({ value: `${weight} ${port} ${target}.`, priority: `${priority}` }),
    CAA: ({ isCritical, rule, value }) => alone(`${Panel.flagOf(isCritical)} ${rule} "${value}"`),
    NS: ({ target }) => alone(`${target}.`),
    Redirect: () => Option.none(),
    Frame: () => Option.none(),
  });

export const zoneOf = (
  run: (command: string, ...values: ReadonlyArray<string>) => Effect.Effect<unknown, Failure.ModuleError>,
): Panel.PanelZone => ({
  takes: (record) => Option.isSome(writtenOf(record)),
  add: ({ domain, username }, records) =>
    Effect.forEach(
      Array.getSomes(
        Array.map(records, (record) => Option.map(writtenOf(record), (written) => ({ ...record, ...written }))),
      ),
      ({ _tag, host, priority, ttl, value }) =>
        // HestiaCP numbers the record itself, and restarts the name server as it is set to.
        run("v-add-dns-record", username, domain, host, _tag, value, priority, "", "", `${ttl}`),
      { discard: true },
    ),
});
