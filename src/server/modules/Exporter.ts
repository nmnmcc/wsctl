/** Formats in which programs for accounting read documents from a file, which staff load there by hand. */
import type { Array, Result } from "effect";

import type { Hindrance } from "#domain/Books";

import type { AccountModule } from "../plugins/Module.ts";
import type { Bill, Buyer } from "./Bookkeeper.ts";

/** What a format is told of a document. */
export type Written = Omit<Bill, "file">;

/** A format, opened with the settings of the operator. */
export interface Exporter {
  /** The titles of the columns, in the order in which they stand. */
  readonly columns: ReadonlyArray<string>;
  /**
   * The rows of a document with a field for each column, or why the program cannot have it. A document that nobody but a person
   * can enter, be it for two taxes on the same, a payment in advance or a tax without a rate, is not asked about.
   */
  readonly rows: (
    bill: Written,
    buyer: Buyer,
  ) => Result.Result<Array.NonEmptyReadonlyArray<ReadonlyArray<string>>, Hindrance>;
  /** How much the program takes in one file, or nothing where it does not say. What is more goes into a further file. */
  readonly most: { readonly documents: number | null; readonly rows: number | null };
}

/** A format of a plugin. */
export type ExporterModule = AccountModule<null, Exporter>;
