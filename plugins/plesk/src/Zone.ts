/**
 * The records of the website of a subscription at Plesk, which keeps no time of
 * its own for each of them.
 */
import { Xml as Elements, type Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option } from "effect";
import type { Xml } from "effect/encoding";

import type { Asking } from "./Mail.ts";

const { element } = Elements;

/** What Plesk is told of a record besides its name and kind, or nothing if it does not say how it takes one. */
const writtenOf = (record: Panel.ZoneRecord): Option.Option<ReadonlyArray<Xml.Element>> =>
  Panel.ZoneRecord.match(record, {
    A: ({ address }) => Option.some([element("value", address)]),
    AAAA: ({ address }) => Option.some([element("value", address)]),
    CNAME: ({ target }) => Option.some([element("value", target)]),
    MX: ({ priority, target }) => Option.some([element("value", target), element("opt", `${priority}`)]),
    TXT: ({ text }) => Option.some([element("value", text)]),
    SRV: () => Option.none(),
    CAA: () => Option.none(),
    NS: ({ target }) => Option.some([element("value", target)]),
    Redirect: () => Option.none(),
    Frame: () => Option.none(),
  });

export const zoneOf = (
  { one }: Pick<Asking, "one">,
  siteOf: (account: Panel.Mailed) => Effect.Effect<string, Failure.ModuleError>,
): Panel.PanelZone => ({
  takes: (record) => Option.isSome(writtenOf(record)),
  add: Effect.fn("Plesk.addRecords")(function* (account, records) {
    const site = element("site-id", yield* siteOf(account));
    const added = Array.map(records, (record) =>
      Option.map(writtenOf(record), (written) =>
        element(
          "add_rec",
          site,
          element("type", record._tag),
          // The domain itself has no name there.
          element("host", record.host === "@" ? "" : record.host),
          ...written,
        ),
      ),
    );
    yield* Effect.forEach(Array.getSomes(added), (operation) => one("dns", operation), { discard: true });
  }),
});
