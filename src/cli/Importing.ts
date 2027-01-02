/**
 * The commands that take over the records of another system from a folder, or try to. What was refused is written into
 * another folder, from which the import can go on.
 */
import { Array, Console, Effect, Option, Path, pipe, Record, Schema, String, Struct } from "effect";

import {
  choiceIn,
  dayExamples,
  DayOrder,
  decimalExamples,
  type ImportEntry,
  type ImportFault,
  type ImportMode,
  ImportPlan,
  type ImportProblem,
  type ImportRemark,
  ImportReport,
} from "#domain/Imports";
import type { Problem } from "#domain/Problem";
import { catalogs } from "#localization/Catalogs";
import { common } from "#localization/catalogs/en/common";
import { imports } from "#localization/catalogs/en/staff/imports";
import type { Format } from "#localization/Format";
import { importFaultText, importRemarkText } from "#localization/ImportReports";
import * as Csv from "#server/Csv";
import { explained } from "#server/http/Elsewhere";
import * as Imports from "#server/Imports";
import { type Files, refusedIn } from "#server/imports/Reading";
import * as Installations from "#server/Installations";

import { answer, format, table, tally } from "./Answering.ts";
import { codes, Ended } from "./Ending.ts";
import { nameOf, planName, readEnclosures, readFiles, readPlan, writeFolder, writeInto } from "./Folder.ts";

const faultText = (fault: ImportFault, words: Format): string =>
  importFaultText(fault, { format: words, messages: { common, rule: catalogs.en.rule } }, imports);

const remarkText = (remark: ImportRemark, words: Format): string => importRemarkText(remark, words, imports);

/**
 * What is wrong, each once with the first line that has it. Of a word that nobody knows everyone wants to know which, but
 * of many amounts or days that are written otherwise the first one tells enough.
 */
export const gathered = (problems: ReadonlyArray<ImportProblem>, words: Format): ReadonlyArray<string> =>
  pipe(
    problems,
    Array.groupBy(({ column, fault, file }) => {
      const isWord = column !== null && Option.isSome(choiceIn(file, column));
      const kind = fault._tag === "Field" && !isWord ? Struct.omit(fault, ["value"]) : fault;
      return `${file} ${column ?? ""} ${faultText(kind, words)}`;
    }),
    Record.values,
    Array.map((same) => {
      const { column, fault, file, line } = Array.headNonEmpty(same);
      const others = Array.dedupe(Array.map(same, (one) => one.line)).length - 1;
      const place = `${nameOf(file)}:${line}${column === null ? "" : ` ${column}`}`;
      const more = others === 0 ? "" : ` (and ${words.number(others)} more ${others === 1 ? "line" : "lines"})`;
      return `✗ ${place}: ${faultText(fault, words)}${more}`;
    }),
  );

/** What helps against what is wrong with many lines at once. */
const advice = (plan: ImportPlan, { entries, faults, met, unassigned }: ImportReport): ReadonlyArray<string> => {
  const all = [...faults, ...Array.flatMap(entries, ({ problems }) => problems)];
  const wrong = Array.flatMap(all, ({ fault }): ReadonlyArray<Problem> =>
    fault._tag === "Field" ? [fault.problem] : [],
  );
  const isNotLike = (example: string) =>
    Array.some(wrong, (problem) => problem._tag === "NotLike" && String.startsWith(example)(problem.like));
  const isDay = isNotLike(dayExamples[plan.days][0]);
  const isNumber = isNotLike(decimalExamples[plan.decimal]);
  const orders = Array.map(DayOrder.literals, (order) => `"${order}" for ${Array.join(dayExamples[order], " or ")}`);
  const open = Array.filter(met, ({ id }) => !Array.contains(plan.same, id));
  const [proven, others] = [
    Array.filter(open, Struct.get("isProven")),
    Array.filter(open, ({ isProven }) => !isProven),
  ];
  const listed = (some: typeof open) =>
    Array.join(
      Array.map(some, ({ email, id }) => `${id} (${email})`),
      ", ",
    );
  return [
    ...(isDay
      ? [
          `Days are read as ${dayExamples[plan.days][0]}. ${planName} can say otherwise: "days": ${Array.join(orders, ", ")}.`,
        ]
      : []),
    ...(isNumber
      ? [
          `Amounts are read with “${plan.decimal}” before the decimals. ${planName} can say otherwise: "decimal": "${plan.decimal === "." ? "," : "."}".`,
        ]
      : []),
    ...(Array.isReadonlyArrayNonEmpty(unassigned)
      ? [
          `${planName} can say under "values" what the words of the files mean here. Settings → Imports → New import on the pages of the staff offers a choice for each of them.`,
        ]
      : []),
    ...(Array.isReadonlyArrayNonEmpty(proven)
      ? [
          `Accounts here have the addresses of these customers: ${listed(proven)}. If they are the same, name their IDs in ${planName}: "same": ["${proven[0].id}"].`,
        ]
      : []),
    ...(Array.isReadonlyArrayNonEmpty(others)
      ? [
          `Accounts here have the addresses of these customers, but nobody has confirmed that they are theirs: ${listed(others)}. Have them follow the link in the email that they got, or change the address of the account here.`,
        ]
      : []),
  ];
};

/** So many lines are read at the command line. The files that `--report` asks for have all of them. */
const most = 50;

const shortened = (lines: ReadonlyArray<string>, { number }: Format): ReadonlyArray<string> =>
  lines.length <= most
    ? lines
    : [
        ...Array.take(lines, most),
        `… and ${number(lines.length - most)} more. The option --report writes all of them.`,
      ];

const endingOf = ({ counts, faults, isDone, isPartial, isTrial, source }: ImportReport): string => {
  const isWhole = Array.isReadonlyArrayEmpty(faults) && Array.every(counts, ({ refused }) => refused === 0);
  if (isDone) return `Everything${isWhole ? "" : " else"} was imported from ${source}.`;
  if (!Array.isReadonlyArrayEmpty(faults)) return "Nothing was imported, as the files cannot be read as they are.";
  if (!isWhole && !isPartial) {
    return "Nothing was imported, as something is rejected. Correct it, or leave it out with --leave-out.";
  }
  if (isTrial) return "Nothing was imported, as this was only a trial.";
  return "Nothing is new, so nothing was imported.";
};

const reportText = Effect.fnUntraced(function* (report: ImportReport, plan: ImportPlan) {
  const words = yield* format;
  const { counts, entries, faults, guessed, ignored, numbers, sums } = report;
  const problems = [...faults, ...Array.flatMap(entries, (entry) => entry.problems)];
  const remarks = Array.flatMap(entries, ({ id, kind, remarks: all }) =>
    Array.map(all, (remark) => `! ${imports.one[kind](id)}: ${remarkText(remark, words)}`),
  );
  const counted = Array.flatMap(counts, ({ added, changed, known, kind, refused }) => {
    const text = tally(
      [
        [added, "new"],
        [known, "unchanged"],
        [changed, "changed in the source"],
        [refused, "rejected"],
      ],
      words,
      ", ",
    );
    return text === "" ? [] : [[kind, text] as const];
  });
  const summed = Array.map(
    sums,
    ({ here, of, there }) => [imports.sum[of], `${words.money(there)} there, ${words.money(here)} here`] as const,
  );
  return Array.join(
    [
      ...shortened(gathered(problems, words), words),
      ...advice(plan, report),
      ...shortened(remarks, words),
      ...Array.map(
        guessed,
        ({ column, file, here }) => `! ${nameOf(file)}: the column “${column}” is read as ${here}.`,
      ),
      ...Array.map(ignored, ({ column, file }) => `! ${nameOf(file)}: nothing is read from the column “${column}”.`),
      ...(Array.isReadonlyArrayEmpty(counted) ? [] : [table(counted)]),
      ...(Array.isReadonlyArrayEmpty(summed) ? [] : [table(summed)]),
      ...Array.map(numbers, ({ document, written }) => `The next ${document} gets the number ${written}.`),
      endingOf(report),
    ],
    "\n",
  );
});

/** Every record with what became of it, and what was refused in files that can be corrected and taken over. */
const writeReport = Effect.fnUntraced(function* (folder: string, files: Files, plan: ImportPlan, report: ImportReport) {
  const words = yield* format;
  const { join } = yield* Path.Path;
  const says = ({ column, fault }: ImportProblem) =>
    `${column === null ? "" : `${column}: `}${faultText(fault, words)}`;
  const lineOf = ({ id, kind, line, outcome, problems, remarks }: ImportEntry) => [
    kind,
    id,
    line === null ? "" : `${line}`,
    outcome,
    Array.join([...Array.map(problems, says), ...Array.map(remarks, (remark) => remarkText(remark, words))], " "),
  ];
  const all = yield* Csv.plain([["kind", "id", "line", "outcome", "what"], ...Array.map(report.entries, lineOf)]);
  yield* writeFolder(folder, { "report.csv": all });
  const refused = yield* refusedIn(files, plan, report, says);
  if (Record.isEmptyReadonlyRecord(refused)) return;
  // The columns go by their names here now, whatever they were called before.
  const kept = yield* Effect.orDie(Schema.encodeEffect(ImportPlan)({ ...plan, columns: {} }));
  yield* writeInto(join(folder, "refused"), kept, refused);
});

interface Asked {
  readonly folder: string;
  readonly json: boolean;
  /** Where to write what became of every record, if somewhere. */
  readonly report: Option.Option<string>;
}

const perform = Effect.fnUntraced(function* (asked: Asked, mode: ImportMode) {
  if (!(yield* Installations.isSetUp)) {
    return yield* new Ended({ code: codes.configuration, says: "wsctl is not set up yet. `wsctl install` does it." });
  }
  const plan = yield* readPlan(asked.folder);
  const files = yield* readFiles(asked.folder);
  const report = yield* explained(Imports.perform(files, plan, mode, yield* readEnclosures(asked.folder)));
  if (Option.isSome(asked.report)) yield* writeReport(asked.report.value, files, plan, report);
  yield* asked.json
    ? answer(ImportReport, report)
    : Effect.flatMap(reportText(report, plan), (text) => Console.log(text));
  const isClean =
    Array.isReadonlyArrayEmpty(report.faults) && Array.every(report.counts, ({ refused }) => refused === 0);
  return yield* isClean ? Effect.void : Effect.fail(new Ended({ code: codes.attention }));
});

/** Checks the files as a whole and says what would come of each record, and changes nothing. */
export const tried = (asked: Asked) => perform(asked, { isTrial: true, isPartial: false });

/** Imports everything at once. Without `isPartial`, nothing is if something is rejected. */
export const run = ({ isPartial, ...asked }: Asked & { readonly isPartial: boolean }) =>
  perform(asked, { isTrial: false, isPartial });
