/**
 * How the records of one kind are passed: which of them are here already, which can come, and what is wrong with the
 * others. Every record gets an answer, and what depends on a record gets one that says so.
 */
import { Array, DateTime, Effect, Function, HashSet, Option, Order, pipe, Record, Result, String } from "effect";
import { Digest, SecureRandom } from "effect/crypto";

import type { CalendarDate } from "#domain/CalendarDate";
import { midnight } from "#domain/CalendarDate";
import {
  columnsOf,
  type ImportEntry,
  type ImportFault,
  type ImportFile,
  type ImportKind,
  type ImportProblem,
  type ImportRemark,
  keyIn,
  type NamedKind,
  type OriginKind,
  type PartFile,
  type RowOf,
} from "#domain/Imports";

import { type Ground, type Origin, originName } from "./Ground.ts";
import { isSecret, problemIn, type Row, wholeOf } from "./Reading.ts";

export type Judged<A> = Result.Result<A, ReadonlyArray<ImportProblem>>;

/** Something that comes, with what somebody should know of it. */
export interface Fit<A> {
  readonly value: A;
  readonly remarks: ReadonlyArray<ImportRemark>;
}

type Findings = Readonly<Record<string, Judged<unknown>>>;

/** All parts of something, or all that is wrong with any of them. */
export function all<const P extends Findings>(
  parts: P,
): Judged<{ readonly [Name in keyof P]: Result.Result.Success<P[Name]> }>;
export function all(parts: Findings): Judged<unknown> {
  const problems = Array.flatMap(Record.values(parts), (part) => (Result.isFailure(part) ? part.failure : []));
  return Array.isReadonlyArrayEmpty(problems) ? Result.all(parts) : Result.fail(problems);
}

/** All of several, or all that is wrong with any of them. */
export const every = <A>(several: ReadonlyArray<Judged<A>>): Judged<ReadonlyArray<A>> => {
  const [found, problems] = Array.partition(several, Function.identity);
  return Array.isReadonlyArrayEmpty(problems) ? Result.succeed(found) : Result.fail(Array.flatten(problems));
};

/** Nothing, or what is wrong. */
export const unless = (isWrong: boolean, problem: () => ImportProblem): Judged<void> =>
  isWrong ? Result.fail([problem()]) : Result.void;

/** A line that is judged, which says of each thing that is wrong in which column it is. */
export const judging = (file: ImportFile, line: number) => {
  const problem = (column: string | null, fault: ImportFault) => problemIn(file, line, column, fault);
  return {
    line,
    problem,
    /** What a column means, which has to be something. */
    must: <A>(column: string, found: Result.Result<A, ImportFault>): Judged<A> =>
      Result.mapError(found, (fault) => [problem(column, fault)]),
    /** What a column means if anything stands in it. */
    may: <A>(
      column: string,
      text: string | undefined,
      find: (text: string) => Result.Result<A, ImportFault>,
    ): Judged<A | null> =>
      text === undefined ? Result.succeed(null) : Result.mapError(find(text), (fault) => [problem(column, fault)]),
    /** What the line must say, though not every line of the file does. */
    given: <A>(column: string, value: A | null | undefined): Judged<A> =>
      Result.fromNullishOr(value, () => [problem(column, { _tag: "Field", problem: { _tag: "Missing" } })]),
  };
};

/** What a column means, if it can be anything here, and otherwise that it was left out. */
export const wherePossible = <A>(
  column: string,
  text: string | undefined,
  find: (text: string) => Option.Option<A>,
): Fit<A | null> => {
  const found = text === undefined ? Option.none() : find(text);
  return {
    value: Option.getOrNull(found),
    remarks: text !== undefined && Option.isNone(found) ? [{ _tag: "LeftOut", column }] : [],
  };
};

/** The middle of a day, which is on that day wherever the operator is. */
export const noonOf = (day: CalendarDate): DateTime.Utc => DateTime.add(midnight(day), { hours: 12 });

/** Which lines have a name first that must be there only once. */
export const repeats = <A>(rows: ReadonlyArray<A>, nameOf: (row: A) => string | null) => {
  const names = Array.filterMap(rows, (row) =>
    Result.map(Result.fromNullishOr(nameOf(row), Function.constVoid), (name) => [name, row] as const),
  );
  const firsts = new Map(Array.reverse(names));
  return (row: A): boolean => {
    const name = nameOf(row);
    return name !== null && firsts.get(name) !== row;
  };
};

/** A line as it goes into the check: with what it was before, if it came before, and what it will be called here. */
export interface Candidate<File extends OriginKind> {
  readonly row: Row<File>;
  /** Its ID in the other system. */
  readonly id: string;
  readonly recordId: string;
  readonly digest: string;
  /** Nothing if it is new. Of several with the same ID, the first one is meant. */
  readonly outcome: "changed" | "known" | "repeated" | null;
}

/** What tells that a record is still the same. Secrets are left out, as anybody could try which of them it is. */
const written = (file: ImportFile, cells: Readonly<Record<string, string>>): string =>
  Array.join(
    Array.map(
      Array.filter(columnsOf(file), (column) => !isSecret(file, column)),
      (column) => cells[column] ?? "",
    ),
    // No file has it.
    "\0",
  );

/** The lines of one file that are parts of the records of another, by the IDs of those. */
export interface Parts<File extends PartFile = PartFile> {
  readonly file: File;
  readonly rows: ReadonlyArray<Row<File>>;
  readonly of: (id: string) => ReadonlyArray<Row<File>>;
}

export const partsIn = <File extends PartFile>(
  file: File,
  kind: ImportKind,
  rows: ReadonlyArray<Row<File>>,
): Parts<File> => {
  const own = Array.flatMap(rows, (row) =>
    Array.flatMap(Option.toArray(wholeOf(file, row.cells)), (whole) =>
      whole.kind === kind ? [{ id: whole.id, row }] : [],
    ),
  );
  const grouped = Record.map(
    Array.groupBy(own, ({ id }) => id),
    Array.map(({ row }) => row),
  );
  return {
    file,
    rows: Array.map(own, ({ row }) => row),
    of: (id) => Option.getOrElse(Record.get(grouped, id), () => []),
  };
};

/** Judges the lines that are parts of one record. No two of them may say something of the same, which the column names. */
export const judgeParts = <File extends PartFile, A>(
  { file, of }: Parts<File>,
  id: string,
  column: string,
  judge: (record: RowOf<File>, line: ReturnType<typeof judging>) => Judged<A>,
  nameOf: (value: A) => string,
): Judged<ReadonlyArray<A>> => {
  const said = every(
    Array.map(of(id), ({ line, read }) => {
      const about = judging(file, line);
      return Result.map(
        Result.flatMap(read, (record) => judge(record, about)),
        (value) => ({ about, value }),
      );
    }),
  );
  return Result.flatMap(said, (found) => {
    const isRepeated = repeats(found, ({ value }) => nameOf(value));
    return every(
      Array.map(found, (one) =>
        Result.map(
          unless(isRepeated(one), () => one.about.problem(column, { _tag: "Twice", value: nameOf(one.value) })),
          () => one.value,
        ),
      ),
    );
  });
};

/** Parts of records that are nowhere, which each get an entry that says so. */
export const withoutWhole = (
  kind: ImportKind,
  isHere: (id: string) => boolean,
  whole: ReadonlyArray<Row<ImportKind>>,
  parts: ReadonlyArray<Parts>,
): ReadonlyArray<ImportEntry> => {
  const isThere = new Set(Array.map(whole, ({ cells }) => String.trim(cells[keyIn(kind)] ?? "")));
  const lost = Array.flatMap(parts, ({ file, rows }) =>
    Array.flatMap(rows, ({ cells, line, read }) =>
      Array.flatMap(Option.toArray(wholeOf(file, cells)), ({ column, id }) => {
        if (isThere.has(id) || isHere(id)) return [];
        const fault: ImportFault = String.isEmpty(id)
          ? { _tag: "Field", problem: { _tag: "Missing" } }
          : { _tag: "NoRecord", kind, id };
        return [
          {
            id,
            problems: Result.match(read, {
              onFailure: Function.identity,
              onSuccess: () => [problemIn(file, line, column, fault)],
            }),
          },
        ];
      }),
    ),
  );
  return Array.map(Record.toEntries(Array.groupBy(lost, ({ id }) => id)), ([id, lines]) => ({
    kind,
    id,
    line: null,
    outcome: "refused",
    problems: Array.flatMap(lines, ({ problems }) => problems),
    remarks: [],
  }));
};

/**
 * Names the records of a kind. Lists show what is newest by its ID, so the oldest record gets the first one. The parts
 * of a record, which have no ID, are among what tells that it is the same.
 */
export const candidates = Effect.fnUntraced(function* <File extends OriginKind>(
  ground: Pick<Ground, "before" | "same">,
  file: File,
  rows: ReadonlyArray<Row<File>>,
  since: (record: RowOf<File>) => string,
  parts: ReadonlyArray<Pick<Parts, "file" | "of">> = [],
) {
  const random = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;
  const idOf = ({ cells }: Row<File>) => String.trim(cells["id"] ?? "");
  const isRepeated = repeats(rows, idOf);
  const inOrder = Array.sort(
    rows,
    Order.mapInput(Order.String, ({ read }: Row<File>) =>
      Result.match(read, { onFailure: () => "", onSuccess: since }),
    ),
  );
  return yield* Effect.forEach(
    inOrder,
    Effect.fnUntraced(function* (row) {
      const id = idOf(row);
      const said = [
        written(file, row.cells),
        ...Array.flatMap(parts, (part) => Array.map(part.of(id), ({ cells }) => written(part.file, cells))),
      ];
      const hash = yield* digest.digestHex(Digest.sha256, new TextEncoder().encode(Array.join(said, "\n")));
      const origin = ground.before.get(originName(file, id));
      return {
        row,
        id,
        recordId:
          origin?.recordId ?? (file === "customers" ? ground.same.get(id)?.id : undefined) ?? (yield* random.uuidV7()),
        digest: hash,
        outcome: isRepeated(row)
          ? "repeated"
          : origin === undefined
            ? null
            : origin.digest === hash
              ? "known"
              : "changed",
      } satisfies Candidate<File>;
    }),
  );
});

/** A record that comes. */
export interface Coming<A> {
  readonly id: string;
  readonly digest: string;
  readonly value: A;
}

export interface Passed<A> {
  readonly entries: ReadonlyArray<ImportEntry>;
  readonly coming: ReadonlyArray<Coming<A>>;
  /** What comes, by the ID that it has there. */
  readonly found: ReadonlyMap<string, A>;
  readonly refused: HashSet.HashSet<string>;
  /** The records here, by their IDs here: those that come and those that came before. */
  readonly records: ReadonlyArray<string>;
}

/** Judges the records of a kind that have not come before. */
export const pass = <File extends OriginKind, A>(
  file: File,
  given: ReadonlyArray<Candidate<File>>,
  judge: (record: RowOf<File>, candidate: Candidate<File>) => Judged<Fit<A>>,
): Passed<A> => {
  const inFile = Array.sort(
    given,
    Order.mapInput(Order.Number, ({ row }: Candidate<File>) => row.line),
  );
  const judged = Array.map(inFile, (candidate) => {
    const { id, outcome, row } = candidate;
    const about = { kind: file, id, line: row.line };
    const answer = (entry: Pick<ImportEntry, "outcome" | "problems" | "remarks">, value: Option.Option<A>) => ({
      candidate,
      entry: { ...about, ...entry } satisfies ImportEntry,
      value,
    });
    if (outcome === "repeated") {
      const problems = [problemIn(file, row.line, "id", { _tag: "Twice", value: id })];
      return answer({ outcome: "refused", problems, remarks: [] }, Option.none());
    }
    if (outcome !== null) return answer({ outcome, problems: [], remarks: [] }, Option.none());
    return Result.match(
      Result.flatMap(row.read, (record) => judge(record, candidate)),
      {
        onFailure: (problems) => answer({ outcome: "refused", problems, remarks: [] }, Option.none()),
        onSuccess: ({ remarks, value }) => answer({ outcome: "added", problems: [], remarks }, Option.some(value)),
      },
    );
  });
  const coming = Array.filterMap(judged, ({ candidate: { digest, id }, value }) =>
    Result.fromOption(
      Option.map(value, (own) => ({ id, digest, value: own })),
      Function.constVoid,
    ),
  );
  return {
    entries: Array.map(judged, ({ entry }) => entry),
    coming,
    found: new Map(Array.map(coming, ({ id, value }) => [id, value] as const)),
    records: Array.filterMap(judged, ({ candidate: { recordId }, entry: { outcome } }) =>
      outcome === "refused" ? Result.failVoid : Result.succeed(recordId),
    ),
    refused: pipe(
      judged,
      Array.filter(({ entry }) => entry.outcome === "refused"),
      Array.map(({ entry }) => entry.id),
      HashSet.fromIterable,
    ),
  };
};

/**
 * Finds the records of a kind that others name: among those that come, and among those that are here since an import
 * before. An account that was erased here is not brought back by what belongs to it.
 */
export const finder =
  <A, B>(
    ground: Pick<Ground, "before">,
    kind: OriginKind,
    { found, refused }: Pick<Passed<A>, "found" | "refused">,
    ofComing: (value: A) => B,
    ofHere: (origin: Origin) => B | undefined,
  ) =>
  (id: string): Result.Result<B, ImportFault> => {
    const coming = found.get(id);
    if (coming !== undefined) return Result.succeed(ofComing(coming));
    const origin = ground.before.get(originName(kind, id));
    if (origin !== undefined) return Result.fromNullishOr(ofHere(origin), () => ({ _tag: "Gone", id }));
    return Result.fail(HashSet.has(refused, id) ? { _tag: "Dependent", kind, id } : { _tag: "NoRecord", kind, id });
  };

/** Whether something came with an import before. */
export const cameBefore = (ground: Pick<Ground, "before">, kind: OriginKind) => (id: string) =>
  ground.before.has(originName(kind, id));

/** Judges what goes by its name. What is here under it already stays as it is. */
export const passNamed = <File extends NamedKind, A>(
  file: File,
  rows: ReadonlyArray<Row<File>>,
  isHere: (record: RowOf<File>) => boolean,
  judge: (record: RowOf<File>, row: Row<File>) => Judged<Fit<A>>,
) => {
  const column = keyIn(file);
  const nameOf = ({ cells }: Row<File>) => String.trim(cells[column] ?? "");
  const isRepeated = repeats(rows, (row) => String.toLowerCase(nameOf(row)));
  const judged = Array.map(rows, (row) => {
    const id = nameOf(row);
    const answer = (entry: Pick<ImportEntry, "outcome" | "problems" | "remarks">, coming: ReadonlyArray<A>) => ({
      entry: { kind: file, id, line: row.line, ...entry } satisfies ImportEntry,
      coming,
    });
    const refused = (problems: ReadonlyArray<ImportProblem>) =>
      answer({ outcome: "refused", problems, remarks: [] }, []);
    if (isRepeated(row)) return refused([problemIn(file, row.line, column, { _tag: "Twice", value: id })]);
    return Result.match(row.read, {
      onFailure: refused,
      onSuccess: (record) =>
        isHere(record)
          ? answer({ outcome: "known", problems: [], remarks: [] }, [])
          : Result.match(judge(record, row), {
              onFailure: refused,
              onSuccess: ({ remarks, value }) => answer({ outcome: "added", problems: [], remarks }, [value]),
            }),
    });
  });
  return { entries: Array.map(judged, ({ entry }) => entry), coming: Array.flatMap(judged, ({ coming }) => coming) };
};

/** What comes and is written at once, by the ID that it has got here with that. */
export const put = <A, Id, E, R>(
  { coming, entries, refused }: Omit<Passed<A>, "records">,
  write: (coming: ReadonlyArray<Coming<A>>) => Effect.Effect<ReadonlyMap<string, Id>, E, R>,
) =>
  Effect.map(write(coming), (found) => ({
    entries,
    refused,
    found,
    /** By what it was called there, with what tells that it is still the same. */
    origins: Array.flatMap(coming, ({ digest, id }) => {
      const recordId = found.get(id);
      return recordId === undefined ? [] : [{ foreignId: id, digest, recordId }];
    }),
  }));

/** What is judged in two steps, as one. */
export const both = <A>(first: Passed<A>, second: Passed<A>): Passed<A> => ({
  entries: [...first.entries, ...second.entries],
  coming: [...first.coming, ...second.coming],
  found: new Map([...first.found, ...second.found]),
  refused: HashSet.union(first.refused, second.refused),
  records: [...first.records, ...second.records],
});
