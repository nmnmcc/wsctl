/**
 * The files that come beside the tables of an import, such as those that were sent with tickets. They go into their stores
 * once it is known which of them have a record to belong to, and are removed again if the import is not done after all.
 */
import { Array, Effect, Option, Result, Stream, Struct } from "effect";
import { SecureRandom } from "effect/crypto";

import type { ImportFault } from "#domain/Imports";

import { discarded, type StoredFile } from "../Attachments.ts";
import { operation } from "../Operation.ts";
import { withoutTraces } from "../PictureData.ts";
import * as Scans from "../stores/Scans.ts";
import * as Stores from "../stores/Stores.ts";

/** What each of the files holds, by what it is called. */
export type Enclosures = ReadonlyMap<string, Stream.Stream<Uint8Array>>;

/** What a record takes a file for, which says where it goes. */
type Purpose = "attachments" | "downloads";

/** A file that a record takes. Each has one of its own, also where several name the same. */
export interface Wanted {
  readonly purpose: Purpose;
  /** What the record is called there. */
  readonly id: string;
  readonly file: string;
}

/** Where a file lies. */
type Lying = Omit<StoredFile, "name">;
/** Finds the file of a record that came along, as its store has it. */
export type FileOf = (wanted: Wanted, recordId: string) => Result.Result<Lying, ImportFault>;

/** What a trial takes the files for, which writes none. Nothing of it stays. */
export const unwritten =
  (enclosures: Enclosures): FileOf =>
  ({ file }, storedAs) =>
    enclosures.has(file)
      ? Result.succeed({ storedAs, storeId: null, size: 0, scan: { _tag: "Passed" } })
      : Result.fail({ _tag: "NoFile", value: file });

const nameOf = ({ id, purpose }: Pick<Wanted, "id" | "purpose">): string => `${purpose}:${id}`;

/** So many are written at once. */
const atOnce = 4;

/** Writes the files that are wanted and goes on with them. They are removed again unless that succeeds. */
export const written = Effect.fn("Enclosures.written")(function* <A, E, R>(
  wanted: ReadonlyArray<Wanted>,
  enclosures: Enclosures,
  use: (fileOf: FileOf) => Effect.Effect<A, E, R>,
) {
  const random = yield* SecureRandom.SecureRandom;
  const homes = { attachments: yield* Stores.homeOf("attachments"), downloads: yield* Stores.homeOf("downloads") };
  const named = yield* Effect.forEach(wanted, (one) =>
    Effect.map(random.uuidV4(), (storedAs) => ({ ...one, storedAs, storeId: homes[one.purpose] })),
  );
  const store = Effect.forEach(
    named,
    Effect.fnUntraced(function* ({ file, id, purpose, ...place }) {
      const whole: Stream.Stream<Uint8Array> = enclosures.get(file) ?? Stream.empty;
      const content: Stream.Stream<Uint8Array> = purpose === "attachments" ? withoutTraces(whole) : whole;
      const size: number = yield* Stores.write(place, content);
      return { name: file, id, purpose, size, scan: yield* Scans.first(place), ...place };
    }),
    { concurrency: atOnce },
  );
  return yield* store.pipe(
    Effect.flatMap((files) => {
      const lying = new Map(
        Array.map(files, (file): readonly [string, Lying] => [
          nameOf(file),
          Struct.pick(file, ["scan", "size", "storeId", "storedAs"]),
        ]),
      );
      const fileOf: FileOf = (one) =>
        Result.fromOption(Option.fromUndefinedOr(lying.get(nameOf(one))), () => ({ _tag: "NoFile", value: one.file }));
      return Effect.tap(use(fileOf), () => operation(Scans.tell(files)));
    }),
    Effect.onError(() => discarded(named)),
  );
});
