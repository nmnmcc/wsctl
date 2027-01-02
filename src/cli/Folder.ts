/** The folder that an import starts from: tables in CSV, the plan, and the files that the tables name. */
import { Array, Console, Effect, FileSystem, Number, Path, Record, Schema, Stream } from "effect";

import { ImportFile, ImportPlan } from "#domain/Imports";
import { planName } from "#domain/Reading";
import type * as Imports from "#server/Imports";
import type { Files } from "#server/imports/Reading";
import * as Sample from "#server/imports/Sample";
import { type Enclosure, EnclosureName } from "#server/modules/Importer";
import { isRefusal, type ModuleError } from "#server/modules/ModuleError";

import { codes, Ended } from "./Ending.ts";

export const nameOf = (file: ImportFile) => `${file}.csv`;

/** Writes files that hold what customers have said and paid, so that nobody else on the machine reads them. */
export const writeFolder = Effect.fnUntraced(function* (folder: string, files: Readonly<Record<string, Uint8Array>>) {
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
export const writeEnclosures = Effect.fnUntraced(function* (folder: string, enclosures: ReadonlyArray<Enclosure>) {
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
export const readEnclosures = Effect.fnUntraced(function* (folder: string) {
  const { exists, readDirectory, stream } = yield* FileSystem.FileSystem;
  const { join } = yield* Path.Path;
  const within = join(folder, enclosed);
  const names = (yield* exists(within)) ? yield* readDirectory(within) : [];
  return new Map(
    Array.map(names, (name) => [name, Stream.orDie(stream(join(within, name)))] as const),
  ) satisfies Imports.Enclosures;
});

/** Writes files to go on from, with every column that they can have. */
export const sample = ({ folder }: { readonly folder: string }) =>
  Effect.gen(function* () {
    yield* writeInto(folder, Sample.plan, yield* Sample.together);
    yield* writeFolder(
      (yield* Path.Path).join(folder, enclosed),
      Record.map(Sample.enclosures, (text) => new TextEncoder().encode(text)),
    );
    yield* Console.log(`${folder} has a file for each type of record, and the plan ${planName}.`);
  });
