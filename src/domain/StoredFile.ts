/** What is said of every file that wsctl keeps, whatever it belongs to. */
import { Schema } from "effect";

/** What files are kept for. All files of a kind lie in one place, or are on their way there. */
export const FileKind = Schema.Literals([
  "attachments",
  "mails",
  "downloads",
  "pictures",
  "look",
  "accounts",
  "portraits",
  "suppliers",
]);
export type FileKind = typeof FileKind.Type;

/** The random name by which a store knows a file. It says nothing of what is in it. */
export const StoredAs = Schema.String.check(Schema.isUUID());

/** What the scanner says of a file. Only one that has passed can be loaded, by whomever. */
export const Scan = Schema.TaggedUnion({
  /** Nothing was found in it, staff have let it through, or there is no scanner. */
  Passed: {},
  /** The scanner has not looked at it yet. */
  Waiting: {},
  /** Something harmful is in it, and what the scanner calls that, if it says so. */
  Found: { what: Schema.NullOr(Schema.String) },
  /** It is larger than what the scanner takes. */
  TooLarge: {},
});
export type Scan = typeof Scan.Type;

/** What is told of the files of one record, each of which has an ID of its kind. */
export const ofFiles = <Id extends Schema.Constraint>(id: Id) =>
  Schema.Struct({
    id,
    name: Schema.String,
    /** In bytes. */
    size: Schema.Int,
    scan: Scan,
  });

/** Why nobody can load a file that the scanner has looked at, until staff let it through or the scanner takes it after all. */
export const Held = Schema.Union([Scan.cases.Found, Scan.cases.TooLarge]);
export type Held = typeof Held.Type;

/** Why nobody can load a file. */
export type ClosedBy = Exclude<Scan["_tag"], "Passed">;
