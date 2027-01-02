/** The list of a page for staff as a file, with the words of that page. */
import { Array, DateTime, Effect, flow, Option, Predicate, Stream, String } from "effect";

import type { StaffSession } from "#domain/Access";
import type { Cell } from "#domain/Reports";
import { companyCountry } from "#domain/Settings";

import { encode } from "../Csv.ts";
import * as Modules from "../Modules.ts";
import { Office } from "../Operation.ts";
import * as PageTexts from "../PageTexts.ts";
import { wordingFor } from "../Wording.ts";

export type FileReader = Pick<StaffSession, "language" | "timeZone">;

const cellOf = (value: number | string | null): Cell =>
  value === null ? { _tag: "Nothing" } : Predicate.isNumber(value) ? { _tag: "Count", value } : { _tag: "Text", value };

/** A name, and what stands below it. */
type Column<A> = readonly [name: string, cell: (row: A) => number | string | null];

/** How whoever asks reads: their language, the names of things, and the time where they are. */
const readsOf = Effect.fnUntraced(function* ({ language, timeZone }: FileReader) {
  const { settings } = yield* Office;
  const wording = yield* wordingFor({ language, timeZone, region: companyCountry(settings) }, settings);
  const { texts } = yield* PageTexts.forStaff(language, settings.language);
  const { format, messages } = wording;
  return {
    texts,
    words: { ...wording, naming: { modules: yield* Modules.named, translate: wording.translate } },
    /** A column of times as spreadsheets read them, such as 2026-12-31 14:05:09. Its name says in which zone they are. */
    timed: <A>(name: string, at: (row: A) => DateTime.Utc | null): Column<A> => [
      messages.report.inZone(name, format.zone),
      flow(
        at,
        Option.fromNullOr,
        Option.map(flow(format.here, DateTime.formatIsoOffset, String.slice(0, 19), String.replace("T", " "))),
        Option.getOrNull,
      ),
    ],
  };
});
export type FileReads = Effect.Success<ReturnType<typeof readsOf>>;

/** All rows with their columns, each of which has a name and what stands in it. */
export const pageFile = Effect.fn("PageFile.pageFile")(function* <A, E, R>(
  reader: FileReader,
  name: string,
  rows: Stream.Stream<A, E, R>,
  columnsIn: (reads: FileReads) => ReadonlyArray<Column<A>>,
) {
  const { today } = yield* Office;
  const reads = yield* readsOf(reader);
  const columns = columnsIn(reads);
  // The file is read after the request is answered, and still by the rights of whoever asked.
  const context = yield* Effect.context<R>();
  return {
    name: `${name} ${today}.csv`,
    type: "text/csv; charset=utf-8",
    content: encode(
      Array.map(columns, ([title]) => title),
      rows.pipe(
        Stream.map((row) => Array.map(columns, ([, textOf]) => cellOf(textOf(row)))),
        Stream.provideContext(context),
      ),
      reads.words,
      reads.words.naming.modules,
    ),
  };
});
