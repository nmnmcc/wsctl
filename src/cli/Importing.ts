/**
 * The command `import`: it takes over the records of another system from a folder with CSV files, or tries to. The folder
 * is what is worked on: the plan lies in it as well, and what was refused is written into another one, from which the
 * import can go on.
 */
import {
  Array,
  Config,
  Console,
  DateTime,
  Effect,
  FileSystem,
  Number,
  Option,
  Path,
  pipe,
  Record,
  Redacted,
  Schema,
  String,
  Stream,
  Struct,
} from "effect";
import { Argument, Command, Flag } from "effect/cli";

import * as CalendarDate from "#domain/CalendarDate";
import {
  choiceIn,
  type DayOrder,
  type ImportEntry,
  type ImportFault,
  ImportFile,
  type ImportMode,
  ImportPlan,
  type ImportProblem,
  type ImportRemark,
  ImportReport,
} from "#domain/Imports";
import { blankSettings, type Field } from "#domain/Modules";
import type { Problem } from "#domain/Problem";
import { catalogs } from "#localization/Catalogs";
import { common } from "#localization/catalogs/en/common";
import { imports } from "#localization/catalogs/en/staff/imports";
import type { Format } from "#localization/Format";
import { importFaultText, importRemarkText } from "#localization/ImportReports";
import type { ReaderServices } from "#plugin/Kinds";
import * as Csv from "#server/Csv";
import { explained } from "#server/http/Elsewhere";
import * as Imports from "#server/Imports";
import { type Files, refusedIn } from "#server/imports/Reading";
import * as Sample from "#server/imports/Sample";
import { filesOf } from "#server/imports/Taken";
import * as Installations from "#server/Installations";
import { barring } from "#server/modules/Guard";
import { type Enclosure, EnclosureName, type ImporterModule, type Told } from "#server/modules/Importer";
import { isRefusal, type ModuleError } from "#server/modules/ModuleError";
import * as Installed from "#server/plugins/Installed";
import * as Loader from "#server/plugins/Loader";
import { Reach } from "#server/security/Reach";
import * as Variables from "#server/Variables";

import { answer, format, json, table } from "./Answering.ts";
import { codes, Ended } from "./Ending.ts";

export const planName = "import.json";
const nameOf = (file: ImportFile) => `${file}.csv`;

/** The last day of a year, as each order writes it. */
const dayExamples: Readonly<Record<DayOrder, string>> = { ymd: "2026-12-31", dmy: "31.12.2026", mdy: "12/31/2026" };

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
  const isDay = Array.some(wrong, (problem) => problem._tag === "Misshapen" && problem.shape === "date");
  const isNumber = Array.some(wrong, ({ _tag }) => _tag === "NotNumber");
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
          `Days are read as ${dayExamples[plan.days]}. ${planName} can say otherwise: "days": "ymd" for ${dayExamples.ymd}, "dmy" for ${dayExamples.dmy}, "mdy" for ${dayExamples.mdy}.`,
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

/** The words of a list, without those that say nothing. */
const some = (
  parts: ReadonlyArray<readonly [count: number, word: string]>,
  { number }: Format,
  between: string,
): string =>
  Array.join(
    Array.flatMap(parts, ([count, word]) => (count === 0 ? [] : [`${number(count)} ${word}`])),
    between,
  );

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
    const text = some(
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

/** Writes files that hold what customers have said and paid, so that nobody else on the machine reads them. */
const writeFolder = Effect.fnUntraced(function* (folder: string, files: Readonly<Record<string, Uint8Array>>) {
  const { chmod, makeDirectory, writeFile } = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* makeDirectory(folder, { recursive: true });
  yield* chmod(folder, 0o700);
  yield* Effect.forEach(
    Record.toEntries(files),
    ([name, content]) =>
      writeFile(path.join(folder, name), content, { flag: "wx", mode: 0o600 }).pipe(
        Effect.catchReason("PlatformError", "AlreadyExists", () =>
          Effect.fail(
            new Ended({
              code: codes.refused,
              says: `${path.join(folder, name)} is there already. Choose another folder.`,
            }),
          ),
        ),
      ),
    { discard: true },
  );
});

/** The plan, written so that people can go on with it. */
const PlanText = Schema.fromJsonString(Schema.toEncoded(ImportPlan), { space: 2 });

/** Where the files lie that the tables name, beside these. */
const enclosed = "files";

/** Writes a folder that an import can start from. */
export const writeInto = Effect.fnUntraced(function* (folder: string, plan: typeof ImportPlan.Encoded, files: Files) {
  const tables = Record.fromEntries(
    Array.flatMap(ImportFile.literals, (file) => {
      const bytes = files[file];
      return bytes === undefined ? [] : [[nameOf(file), bytes] as const];
    }),
  );
  const text = yield* Effect.orDie(Schema.encodeEffect(PlanText)(plan));
  yield* writeFolder(folder, { ...tables, [planName]: new TextEncoder().encode(`${text}\n`) });
});

export const readPlan = Effect.fnUntraced(function* (folder: string) {
  const { exists, readFileString } = yield* FileSystem.FileSystem;
  const at = (yield* Path.Path).join(folder, planName);
  if (!(yield* exists(at))) {
    return yield* new Ended({
      code: codes.usage,
      says: `${at} is missing. It names at least the other system: {"source": "old-system"}`,
    });
  }
  return yield* Schema.decodeEffect(Schema.fromJsonString(ImportPlan))(yield* readFileString(at)).pipe(
    Effect.mapError(({ message }) => new Ended({ code: codes.refused, says: `${at} cannot be used: ${message}` })),
  );
});

export const readFiles = Effect.fnUntraced(function* (folder: string) {
  const { exists, readFile } = yield* FileSystem.FileSystem;
  const { join } = yield* Path.Path;
  const found = yield* Effect.filter(ImportFile.literals, (file) => exists(join(folder, nameOf(file))));
  if (Array.isReadonlyArrayEmpty(found)) {
    return yield* new Ended({
      code: codes.usage,
      says: `There is no ${Array.join(Array.map(ImportFile.literals, nameOf), ", ")} in ${folder}. The command \`wsctl import sample\` writes some to go on from.`,
    });
  }
  const files = yield* Effect.forEach(found, (file) =>
    Effect.map(readFile(join(folder, nameOf(file))), (bytes) => [file, bytes] as const),
  );
  return Record.fromEntries(files) satisfies Files;
});

/**
 * Writes what the tables name, one after the other, and answers how many of them the other system did not give away. The
 * trial says which records miss theirs.
 */
const writeEnclosures = Effect.fnUntraced(function* (folder: string, enclosures: ReadonlyArray<Enclosure>) {
  const { join } = yield* Path.Path;
  const missing = yield* Effect.forEach(enclosures, ({ content, name }) =>
    Effect.gen(function* () {
      const own = yield* Effect.orDie(Schema.decodeEffect(EnclosureName)(name));
      yield* writeFolder(join(folder, enclosed), { [own]: yield* content });
      return 0;
    }).pipe(
      Effect.catchTag("ModuleError", (error: ModuleError) =>
        isRefusal(error) ? Effect.succeed(1) : Effect.fail(error),
      ),
    ),
  );
  return Number.sumAll(missing);
});

/** What lies there. Only what the folder has is looked for by its name, so that no table names a file elsewhere. */
const readEnclosures = Effect.fnUntraced(function* (folder: string) {
  const { exists, readDirectory, stream } = yield* FileSystem.FileSystem;
  const { join } = yield* Path.Path;
  const within = join(folder, enclosed);
  const names = (yield* exists(within)) ? yield* readDirectory(within) : [];
  return new Map(
    Array.map(names, (name) => [name, Stream.orDie(stream(join(within, name)))] as const),
  ) satisfies Imports.Enclosures;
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

const folder = Argument.Directory("folder", { mustExist: true }).pipe(
  Argument.withDescription("The folder with the CSV files and the plan, import.json"),
);

const reportInto = Flag.String("report").pipe(
  Flag.withDescription("Write what became of every record into this new folder, and what was rejected to go on from"),
  Flag.optional,
);

const perform = Effect.fnUntraced(function* (
  asked: { readonly folder: string; readonly json: boolean; readonly report: Option.Option<string> },
  mode: ImportMode,
) {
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

/** Those that need the installation. */
export const tried = Command.make("try", { folder, report: reportInto, json }, (asked) =>
  perform(asked, { isTrial: true, isPartial: false }),
).pipe(
  Command.withDescription("Check the files as a whole and say what would come of each record, and change nothing"),
);

export const run = Command.make(
  "run",
  {
    folder,
    isPartial: Flag.Boolean("leave-out").pipe(
      Flag.withDescription("Leave out what is rejected, with all that belongs to it, instead of importing nothing"),
      Flag.withDefault(false),
    ),
    report: reportInto,
    json,
  },
  ({ isPartial, ...asked }) => perform(asked, { isTrial: false, isPartial }),
).pipe(Command.withDescription("Import everything at once, or nothing if something is rejected"));

export const sample = Command.make(
  "sample",
  { folder: Argument.String("folder").pipe(Argument.withDescription("A new folder for the files")) },
  ({ folder: into }) =>
    Effect.gen(function* () {
      yield* writeInto(into, Sample.plan, yield* Sample.together);
      yield* writeFolder(
        (yield* Path.Path).join(into, enclosed),
        Record.map(Sample.enclosures, (text) => new TextEncoder().encode(text)),
      );
      yield* Console.log(`${into} has a file for each type of record, and the plan ${planName}.`);
    }),
).pipe(Command.withDescription("Write files to go on from, with every column that they can have"));

/** The readers of the plugins, which need no installation: people read another system before they set this one up. */
const readers = Effect.flatMap(Installed.all, Loader.readers);
type Reader = ImporterModule<ReaderServices>;

/** The variable of the environment that has what a reader asks for. That for `accessKey` ends with `ACCESS_KEY`. */
const variableOf = (name: string): string => `${Variables.ofReaders}${String.toUpperCase(String.camelToSnake(name))}`;

const isSecret = ({ input }: Field): boolean => input._tag === "Secret";

/** What a reader asks for, and how somebody gives it. */
const askedFor = (field: Field): string => {
  const { hint, isRequired, label, name } = field;
  const ways = isSecret(field) ? variableOf(name) : `--with ${name}=… or ${variableOf(name)}`;
  return `${label.en}${hint === null ? "" : ` (${hint.en})`}: ${ways}${isRequired ? "" : ", if there is one"}`;
};

export const systems = Command.make("systems", {}, () =>
  Effect.gen(function* () {
    const all = yield* readers;
    yield* Effect.forEach(all, ({ about, fields, label, name }) =>
      Console.log(
        Array.join(
          [`${name}: ${label.en}. ${about.en}.`, ...Array.map(fields, (field) => `  ${askedFor(field)}`)],
          "\n",
        ),
      ),
    );
  }),
).pipe(Command.withDescription("Say which other systems can be read, and what each asks for"));

/** What somebody has given for a setting, as settings are written down. What is no number stays what it is, and is refused. */
const writtenAs = ({ input }: Field, given: string): Schema.Json =>
  input._tag === "Flag"
    ? given === "yes" || (given === "no" ? false : given)
    : input._tag === "Number"
      ? Option.getOrElse(Number.parse(given), () => given)
      : given;

/** What a reader is told. Whatever is missing is named at once. */
const settingsFor = Effect.fnUntraced(function* (
  { fields, label, name }: Reader,
  given: Readonly<Record<string, string>>,
) {
  const strange = Array.difference(Record.keys(given), Array.map(fields, Struct.get("name")));
  if (Array.isReadonlyArrayNonEmpty(strange)) {
    return yield* new Ended({
      code: codes.usage,
      says: `${label.en} does not ask for ${Array.join(strange, ", ")}. \`wsctl import systems\` says what it does.`,
    });
  }
  const open = Array.findFirst(fields, (field) => isSecret(field) && given[field.name] !== undefined);
  if (Option.isSome(open)) {
    return yield* new Ended({
      code: codes.usage,
      says: `Everyone on the machine could read ${open.value.name} in the list of programs. Set ${variableOf(open.value.name)} instead.`,
    });
  }
  const found = yield* Effect.forEach(fields, (field) =>
    Effect.map(Config.option(Config.Redacted(variableOf(field.name))), (variable) => ({
      field,
      value: Option.orElse(Option.fromUndefinedOr(given[field.name]), () => Option.map(variable, Redacted.value)),
    })),
  );
  const missing = Array.filter(
    found,
    ({ field, value }) => field.isRequired && !Option.exists(value, String.isNonEmpty),
  );
  if (Array.isReadonlyArrayNonEmpty(missing)) {
    return yield* new Ended({
      code: codes.configuration,
      says: Array.join([`${name} asks for more:`, ...Array.map(missing, ({ field }) => `  ${askedFor(field)}`)], "\n"),
    });
  }
  const { hindranceOf } = yield* Reach;
  yield* Effect.forEach(
    found,
    Effect.fnUntraced(function* ({ field: { input, name: setting }, value }) {
      const address = input._tag === "Address" ? URL.parse(Option.getOrElse(value, () => "")) : null;
      const hindrance = address === null ? null : yield* hindranceOf(address);
      if (hindrance === null) return undefined;
      return yield* new Ended({
        code: codes.usage,
        says: `Nothing is asked at the ${setting} that you name: ${barring[hindrance]}.`,
      });
    }),
    { discard: true },
  );
  return {
    ...blankSettings(fields),
    ...Record.fromEntries(
      Array.flatMap(found, ({ field, value }) =>
        Option.toArray(Option.map(value, (text) => [field.name, writtenAs(field, text)] as const)),
      ),
    ),
  };
});

/** What the files do not have. The texts that were HTML are counted here, whichever system they come from. */
const toldText: Readonly<Record<Told | "marked", string>> = {
  drafts: "drafts of invoices, left there",
  accepted: "quotes that were accepted, left there, as their invoices come",
  returns: "invoices that reverse another one, which comes as refunded",
  attachments: "files of tickets that it does not give away, or has no more",
  fields: "values of custom fields, left there",
  kept: "cards and bank accounts that no payment provider has: customers keep them here with their next payment, or by a link that you send them",
  options: "configurable options of services, left there",
  extras: "extras of domains, such as the protection of their owner, left there",
  unnamed:
    "groups of products or custom fields whose names it does not tell: name those that are called “Group 1” or “Field 1”",
  guessed:
    "custom fields whose kinds are guesses, and which only staff see unless they are asked with an order: look at fields.csv",
  addons:
    "add-ons made of those that customers have, with what most of them pay, as it does not tell which there are: look at products.csv",
  unpriced: "domain extensions with extras such as ID protection, whose prices it does not tell: enter them here",
  people:
    "people who sign in beside the owner of an account, without what they may do there: invite those who still need access",
  passwords: "accounts of which no password came, whose owners have to choose a new one",
  uninvoiced: "services that are not invoiced there, and will be here",
  lapsed: "promotions that are over, used up, worth nothing or for what is gone, left there",
  conditional:
    "promotions with conditions that wsctl cannot see to, which stand in their notes: look at them before you let them run",
  reduced: "services with a promotion that ends with one of their renewals: raise their price here when it does",
  translations: "translations of news, left there",
  marked: "texts that were written as HTML, now plain ones",
};

/** The day that it is where the other system is. */
const dayIn = ({ timeZone = "UTC" }: typeof ImportPlan.Encoded, now: DateTime.Utc) =>
  CalendarDate.ofInstant(
    Option.getOrElse(DateTime.setZoneNamed(now, timeZone), () => DateTime.setZone(now, DateTime.zoneMakeOffset(0))),
  );

/** Reads another system into a new folder, and says what somebody has to know of besides. */
export const from = Command.make(
  "from",
  {
    system: Argument.String("system").pipe(
      Argument.withDescription("The system that is there, by a name that `wsctl import systems` says"),
    ),
    folder: Argument.String("folder").pipe(Argument.withDescription("A new folder for the files")),
    given: Flag.KeyValuePair("with").pipe(
      Flag.withDescription(
        "What it asks for, such as address=https://billing.example.com. Secrets stand in variables of the environment",
      ),
      Flag.withDefault({}),
    ),
  },
  Effect.fnUntraced(function* ({ folder: into, given, system }) {
    const all = yield* readers;
    const reader = Array.findFirst(all, ({ name }) => name === system);
    if (Option.isNone(reader)) {
      return yield* new Ended({
        code: codes.usage,
        says: `No plugin reads ${system}. There are ${Array.join(Array.map(all, Struct.get("name")), ", ")}.`,
      });
    }
    const { about, label, read } = reader.value;
    const settings = yield* settingsFor(reader.value, given);
    const begun = yield* DateTime.now;
    yield* Console.log(`Reading all of ${label.en} takes a while. ${about.en}.`);
    const { missing, told } = yield* read(settings).pipe(
      Effect.flatMap(filesOf),
      Effect.flatMap(({ enclosures, files, plan, told: counts }) =>
        writeInto(into, { ...plan, readOn: dayIn(plan, begun) }, files).pipe(
          Effect.andThen(writeEnclosures(into, enclosures)),
          Effect.map((lost) => ({ missing: lost, told: counts })),
        ),
      ),
      Effect.catchTag("ModuleError", (error) =>
        Effect.fail(new Ended({ code: isRefusal(error) ? codes.refused : codes.unavailable, says: error.detail })),
      ),
    );
    const counted = some(
      [
        ...Array.map(Struct.keys(toldText), (what) => [told[what] ?? 0, toldText[what]] as const),
        [missing, "files that it did not give away: the trial says which records name them"],
      ],
      yield* format,
      "\n",
    );
    return yield* Console.log(
      Array.join(
        [
          ...(counted === "" ? [] : [counted]),
          `${into} has what was read. See what would come of it with \`wsctl import try ${into}\`.`,
        ],
        "\n",
      ),
    );
  }),
).pipe(Command.withDescription("Read everything from another system into such files, and change nothing there"));
