/** The records of the domain of a virtual server of Virtualmin, which adds all of them in one go. */
import { type Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option } from "effect";

import type { Programs } from "./Mail.ts";

/** Virtualmin takes what it is told of a record apart at each blank, and puts it into quotes itself. */
const isWord = (text: string) => /^[!#-[\]-~]+$/.test(text);
const areWords = (text: string) => /^[!#-[\]-~]+( [!#-[\]-~]+)*$/.test(text);

/** What Virtualmin is told of a record, or nothing if it would not keep it as it is. */
const valueOf = (record: Panel.ZoneRecord): Option.Option<string> =>
  Panel.ZoneRecord.match(record, {
    A: ({ address }) => Option.some(address),
    AAAA: ({ address }) => Option.some(address),
    CNAME: ({ target }) => Option.some(`${target}.`),
    MX: ({ priority, target }) => Option.some(`${priority} ${target}.`),
    TXT: ({ text }) => (areWords(text) ? Option.some(text) : Option.none()),
    SRV: ({ port, priority, target, weight }) => Option.some(`${priority} ${weight} ${port} ${target}.`),
    CAA: ({ isCritical, rule, value }) =>
      isWord(value) ? Option.some(`${Panel.flagOf(isCritical)} ${rule} ${value}`) : Option.none(),
    NS: ({ target }) => Option.some(`${target}.`),
    Redirect: () => Option.none(),
    Frame: () => Option.none(),
  });

export const zoneOf = (
  { run }: Pick<Programs, "run">,
  /** Fails for a server that is not the account's. */
  existing: (account: Panel.Held) => Effect.Effect<unknown, Failure.ModuleError>,
): Panel.PanelZone => ({
  takes: (record) => Option.isSome(valueOf(record)),
  add: Effect.fn("Virtualmin.addRecords")(function* (account, records) {
    yield* existing(account);
    yield* run("modify-dns", {
      domain: account.domain,
      "add-record-with-ttl": Array.getSomes(
        Array.map(records, (record) =>
          Option.map(valueOf(record), (value) => `${record.host} ${record._tag} ${record.ttl} ${value}`),
        ),
      ),
    });
  }),
});
