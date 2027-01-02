/** What came of trying an import: how many records are new, whether the sums are the same, and what is wrong. */
import { Array, Equal, Number, pipe, Result, Struct } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Part } from "#components/Record";
import { type Mood, Status } from "#components/Show";
import { Table } from "#components/Table";
import type { Wording } from "#components/Words";
import type { ImportFault, ImportFile, ImportProblem, ImportReport } from "#domain/Imports";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { gathered, importColumnText, importFaultText, importRemarkText } from "#localization/ImportReports";

/** So many are read here. What is wrong with the first ones is usually wrong with the others. */
const most = 100;

export const addedIn = ({ counts }: Pick<ImportReport, "counts">): number =>
  Number.sumAll(Array.map(counts, ({ added }) => added));

export const isRefusing = ({ counts }: Pick<ImportReport, "counts">): boolean =>
  Array.some(counts, ({ refused }) => refused > 0);

type State = keyof StaffTexts["imports"]["state"];

const moods: Readonly<Record<State, Mood>> = {
  ready: "good",
  refusing: "warn",
  unreadable: "bad",
  nothing: "quiet",
};

const stateOf = (report: ImportReport): State =>
  Array.isReadonlyArrayNonEmpty(report.faults)
    ? "unreadable"
    : isRefusing(report)
      ? "refusing"
      : addedIn(report) === 0
        ? "nothing"
        : "ready";

/** All that is there to say of the records, without those of which there is nothing to say. */
export const telling = (report: ImportReport): ImportReport => ({
  ...report,
  entries: Array.filter(
    report.entries,
    ({ problems, remarks }) => Array.isReadonlyArrayNonEmpty(problems) || Array.isReadonlyArrayNonEmpty(remarks),
  ),
});

/** The first of many rows, and how many more there are. */
export const First = <M, A, C extends View.Children<M>[number]>(
  h: Html.H<M>,
  { format }: Wording,
  { more }: StaffTexts["imports"],
  rows: ReadonlyArray<A>,
  draw: (first: ReadonlyArray<A & { readonly index: number }>) => C,
) =>
  h.div
    .class("stack")
    .children(
      draw(Array.map(Array.take(rows, most), (row, index) => ({ ...row, index }))),
      rows.length > most && h.p.class("faint").children(more(format.number(rows.length - most))),
    );

/** Whether it can be done as it is. */
export const ImportStateMark = <M>(h: Html.H<M>, { imports: own }: StaffTexts, report: ImportReport) => {
  const state = stateOf(report);
  return Status(h, moods[state], own.state[state]);
};

/** What came of trying it in one line, for whoever does not see yet what stands below the form. */
export const importOutcome = (
  { format, messages: { common } }: Wording,
  { imports: own }: StaffTexts,
  report: ImportReport,
): string => {
  const { counts, entries, faults } = report;
  const problems = faults.length + Number.sumAll(Array.map(entries, (entry) => entry.problems.length));
  const isRead = Array.isReadonlyArrayEmpty(faults);
  const refused = Number.sumAll(Array.map(counts, Struct.get("refused")));
  const numbers = [
    ...(isRead ? [[own.outcome.added, addedIn(report)] as const, [own.outcome.refused, refused] as const] : []),
    [own.problems, problems] as const,
  ];
  return pipe(
    Array.map(numbers, ([name, number]) => common.about(name, format.number(number))),
    Array.prepend(own.state[stateOf(report)]),
    Array.join(" · "),
  );
};

/** How many records of each kind there are, and what becomes of them. */
export const ImportCounts = <M>(
  h: Html.H<M>,
  words: Wording,
  { imports: own }: StaffTexts,
  { counts }: Pick<ImportReport, "counts">,
) => {
  const { number } = words.format;
  const { added, changed, known, refused } = own.outcome;
  const rows = Array.filter(counts, (one) => one.added + one.changed + one.known + one.refused > 0);
  return Table(h, words, {
    rows,
    isFixed: true,
    empty: { add: null },
    key: ({ kind }) => kind,
    columns: [
      { name: own.contents, cell: ({ kind }) => own.file[kind] },
      { name: added, isNumber: true, cell: (one) => number(one.added) },
      { name: known, isNumber: true, cell: (one) => number(one.known) },
      { name: changed, isNumber: true, cell: (one) => number(one.changed) },
      { name: refused, isNumber: true, cell: (one) => number(one.refused) },
    ],
  });
};

/** Where a page lets somebody say what each column means. */
export const columnsPlace = "import-columns";

/** What is wrong with the files, each once with the first line that has it. */
export const ImportProblems = <M>(
  h: Html.H<M>,
  words: Wording,
  { imports: own }: StaffTexts,
  problems: ReadonlyArray<ImportProblem>,
  nameOf: (file: ImportFile) => string,
  /** What nothing was read from, where somebody can say what it is. */
  ignored: ImportReport["ignored"] = [],
) => {
  const textOf = (fault: ImportFault) => importFaultText(fault, words, own);
  const { about } = words.messages.common;
  /** The column that a file seems to lack may be there by another name. */
  const unreadIn = ({ fault, file }: ImportProblem) =>
    fault._tag === "NoColumn"
      ? Array.filterMap(ignored, (one) => (one.file === file ? Result.succeed(one.column) : Result.failVoid))
      : [];
  return First(h, words, own, gathered(problems, textOf), (rows) =>
    Table(h, words, {
      rows,
      empty: { add: null },
      key: ({ index }) => `${index}`,
      columns: [
        { name: own.name, cell: ({ file }) => nameOf(file) },
        {
          name: own.line,
          isNumber: true,
          cell: ({ line, others }) =>
            h.div.children(
              h.div.children(words.format.number(line)),
              others > 0 && h.div.class("faint small").children(own.more(words.format.number(others))),
            ),
        },
        { name: own.column, cell: ({ column }) => column !== null && importColumnText(column, own) },
        {
          name: own.problem,
          cell: (problem) => {
            const unread = unreadIn(problem);
            return h.div.children(
              h.div.children(textOf(problem.fault)),
              Array.isReadonlyArrayNonEmpty(unread) &&
                h.div
                  .class("small")
                  .children(
                    h.a.attr("href", `#${columnsPlace}`).children(about(own.unread, words.format.list(unread))),
                  ),
            );
          },
        },
      ],
    }),
  );
};

/** What is wrong and worth knowing, and what all of it comes to. */
export const ImportFindings = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  { entries, faults, ignored, numbers, sums }: ImportReport,
  /** What the file with some records is called. */
  nameOf: (file: ImportFile) => string,
) => {
  const { format, messages } = words;
  const { imports: own, setup } = texts;
  const problems = [...faults, ...Array.flatMap(entries, (entry) => entry.problems)];
  const remarks = Array.flatMap(entries, ({ id, kind, remarks: all }) =>
    Array.map(all, (remark) => ({ record: own.one[kind](id), remark })),
  );
  return [
    Array.isReadonlyArrayNonEmpty(problems) &&
      h.div
        .class("card")
        .children(Part(h, { title: own.problems }, ImportProblems(h, words, texts, problems, nameOf, ignored))),
    Array.isReadonlyArrayNonEmpty(remarks) &&
      h.div.class("card").children(
        Part(
          h,
          { title: own.remarks },
          First(h, words, own, remarks, (rows) =>
            Table(h, words, {
              rows,
              empty: { add: null },
              key: ({ index }) => `${index}`,
              columns: [
                { name: own.record, cell: ({ record }) => record },
                { name: own.remarks, cell: ({ remark }) => importRemarkText(remark, format, own) },
              ],
            }),
          ),
        ),
      ),
    Array.isReadonlyArrayNonEmpty(sums) &&
      h.div.class("card").children(
        Part(
          h,
          { title: own.sums },
          Table(h, words, {
            rows: sums,
            key: ({ of, there }) => `${of} ${there.currency.code}`,
            columns: [
              { name: own.amount, cell: ({ of }) => own.sum[of] },
              { name: own.thereSum, isNumber: true, cell: ({ there }) => format.money(there) },
              { name: own.hereSum, isNumber: true, cell: ({ here }) => format.money(here) },
              {
                name: null,
                cell: ({ here, there }) =>
                  Equal.equals(here, there) ? Status(h, "good", own.equal) : Status(h, "warn", own.unequal),
              },
            ],
          }),
        ),
      ),
    Array.isReadonlyArrayNonEmpty(numbers) &&
      h.div.class("card").children(
        Part(
          h,
          { title: setup.numbers.next },
          Table(h, words, {
            rows: numbers,
            key: ({ document }) => document,
            columns: [
              { name: setup.numbers.document, cell: ({ document }) => messages.vocabulary.documentKind[document] },
              { name: setup.numbers.next, cell: ({ written }) => written },
            ],
          }),
        ),
      ),
  ] as const;
};

/** What came with an import, kind by kind, in one line. */
export const cameIn = ({ format }: Wording, { imports: own }: StaffTexts, counts: ImportReport["counts"]): string =>
  pipe(
    Array.filter(counts, ({ added }) => added > 0),
    Array.map(({ added, kind }) => `${own.file[kind]} ${format.number(added)}`),
    Array.join(" · "),
  );
