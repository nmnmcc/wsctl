/** What is printed, with every word, number and date as it will be read. */
import { Array, Schema } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import { Language } from "#domain/Language";

/** Whoever sends it, and the lines of their address. */
const Party = Schema.Struct({ name: Schema.String, lines: Schema.Array(Schema.String) });
export type Party = typeof Party.Type;

const Column = Schema.Struct({
  title: Schema.String,
  /**
   * Names and texts share the room that the others leave. A name is what the row is about, and stands out if more is said
   * of it. Numbers stand under each other.
   */
  kind: Schema.Literals(["name", "number", "text", "word"]),
});
const Row = Schema.Array(Schema.String);
const Table = Schema.Struct({
  columns: Schema.Array(Column),
  rows: Schema.Array(Row),
  /** The last row, with what the others come to. */
  total: Schema.NullOr(Row),
});
export type Table = typeof Table.Type;

const Titled = Schema.Struct({ title: Schema.String, text: Schema.String });

/** Something that was said, such as an answer in a ticket. */
const Said = Schema.Struct({
  name: Schema.String,
  when: Schema.String,
  text: Schema.String,
  /** What came with it. */
  files: Schema.String,
});

const Fact = Schema.Struct({ label: Schema.String, value: Schema.String });
export type Fact = typeof Fact.Type;

export const Sheet = Schema.Struct({
  language: Language,
  paper: Schema.Literals(["A4", "LETTER"]),
  /**
   * A letter shows whom it is for where the window of an envelope is. A list stays in the house: it lies across, as its
   * table may have many columns, and begins with what it is.
   */
  form: Schema.Literals(["letter", "list"]),
  /** What the foot of each page says of it, with `{page}` and `{pages}` for its number and that of all. */
  pages: Schema.String,
  /** The day that the file says it was made on, so that printing it again gives the same file. */
  day: CalendarDate,
  /** What stands at the top of the first page, beside the logo. */
  header: Schema.String,
  /** What it is, and its number. The file is named after both. */
  title: Schema.String,
  number: Schema.String,
  /** What stands for the number in the name of the file, where files would not sort by what the reader sees. */
  sorted: Schema.optionalKey(Schema.String),
  /** What is printed as its title. */
  heading: Schema.String,
  /** What matters most of it, such as what is to be paid. It stands beside the title. */
  mark: Schema.String,
  /** Who sends it. The name and the address stand in one line above that of the buyer, for whoever has to send it back. */
  seller: Party,
  /** Whom it is for and where they are, line by line as the post of their country reads it. */
  buyer: Schema.Array(Schema.String),
  /** What stands at the foot of every page, in columns beside each other. The first one tells who sends it. */
  foot: Schema.Array(Schema.String),
  facts: Schema.Array(Fact),
  /** What it is about, if the lines do not say it. */
  subject: Schema.String,
  /** What is said before the lines. */
  introduction: Schema.String,
  /** There are none where all of it is what was said. */
  items: Schema.NullOr(Table),
  sums: Schema.Array(Schema.Struct({ ...Fact.fields, isTotal: Schema.Boolean })),
  /** What is told beside the sums: what is paid when, or where the money goes. */
  aside: Schema.NullOr(
    Schema.Struct({
      title: Schema.String,
      rows: Schema.Array(Fact),
      /** What a telephone reads instead, and what the code is for, if there is one. It says no more than the rows. */
      code: Schema.NullOr(Schema.Struct({ label: Schema.String, text: Schema.String })),
    }),
  ),
  /**
   * What an authority has a telephone read on it, with what it prescribes above it and below it. It stands before
   * everything else on the first page, or below the sums.
   */
  stamp: Schema.NullOr(
    Schema.Struct({ above: Schema.String, code: Schema.String, below: Schema.String, isOnTop: Schema.Boolean }),
  ),
  /** Other tables below the sums, such as the payments, or the steps of the work. */
  further: Schema.Array(Schema.Struct({ title: Schema.String, table: Table })),
  notes: Schema.NullOr(Titled),
  /** Where somebody can agree to it on the pages. */
  acceptAt: Schema.String,
  /** What is written on the lines where they can do that with a pen. */
  signing: Schema.NullOr(Schema.Struct({ place: Schema.String, name: Schema.String })),
  /** What was said to each other, the first before the rest. */
  talk: Schema.Array(Said),
});
export type Sheet = typeof Sheet.Type;

/** A further table, or none if there is nothing to say in it. */
export const tabled = (title: string, columns: Table["columns"], rows: Table["rows"]): Sheet["further"] =>
  Array.isReadonlyArrayEmpty(rows) ? [] : [{ title, table: { columns, rows, total: null } }];

/** What all sheets of an operator have in common. Everything else is black on white, whatever colours the pages have. */
export const Stationery = Schema.Struct({
  /** The picture as a `data:` address, and the room in points that it may take. */
  logo: Schema.NullOr(Schema.Struct({ picture: Schema.String, width: Schema.Finite, height: Schema.Finite })),
});
export type Stationery = typeof Stationery.Type;

/**
 * The sheets of one file. Each of them begins on a page of its own and counts its own pages. The file of one invoice,
 * credit note or debit note can carry it in the Cross Industry Invoice of EN 16931, which makes it a Factur-X.
 */
export const Printable = Schema.Struct({
  stationery: Stationery,
  sheets: Schema.NonEmptyArray(Sheet),
  facturX: Schema.NullOr(Schema.String),
});
export type Printable = typeof Printable.Type;
