/** What takes the space of a website, as its panel tells whoever looks. Nothing of it is kept. */
import { Array, Order, Schema } from "effect";

const Megabytes = Schema.Finite;

/** A folder of a website with all that is below it. */
export const Folder = Schema.Struct({
  /** Where it is, from the folder of the website. */
  path: Schema.String,
  megabytes: Megabytes,
  /** How many files there are in it, and when something was last changed directly there. Nothing if the panel does not tell. */
  files: Schema.NullOr(Schema.Int),
  changedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type Folder = typeof Folder.Type;

export const Database = Schema.Struct({ name: Schema.String, megabytes: Megabytes });
export type Database = typeof Database.Type;

/** What is `null`, the panel does not tell. */
export const SpaceUse = Schema.Struct({
  /** What the files of the website take, without its mail. */
  files: Schema.NullOr(Megabytes),
  databases: Schema.NullOr(Megabytes),
  mail: Schema.NullOr(Megabytes),
  /** The largest first. */
  eachDatabase: Schema.NullOr(Schema.Array(Database)),
  /** The largest folders first, no more than some of them. */
  folders: Schema.NullOr(Schema.Array(Folder)),
});
export type SpaceUse = typeof SpaceUse.Type;

/** The same with when the panel was asked. */
export const SpaceRead = Schema.Struct({ readAt: Schema.DateTimeUtc, ...SpaceUse.fields });
export type SpaceRead = typeof SpaceRead.Type;

/** So many folders are named. */
export const mostFolders = 20;

const largestFirst = Order.mapInput(
  Order.flip(Order.Number),
  ({ megabytes }: { readonly megabytes: number }) => megabytes,
);

/** Puts what a panel told in order. */
export const inOrder = ({ eachDatabase, folders, ...kinds }: SpaceUse): SpaceUse => ({
  ...kinds,
  eachDatabase: eachDatabase === null ? null : Array.sort(eachDatabase, largestFirst),
  folders: folders === null ? null : Array.take(Array.sort(folders, largestFirst), mostFolders),
});
