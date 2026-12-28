/** Lists of things that have the same columns. The first column names the thing of each row, unless another one does. */
import { Array, Equal, Number, Option, String } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type { Sum } from "#localization/Sums";

import { CalledByHeading } from "./Called.ts";
import { BareCheck } from "./Control.ts";
import { Fitting } from "./Fitting.ts";
import { Empty, type Nothing, Stated } from "./Show.ts";
import { TotalRow } from "./Totals.ts";
import type { Wording } from "./Words.ts";

export interface Column<A, C> {
  /** What the column is about. One with buttons has no name. */
  readonly name: string | null;
  readonly cell: (row: A) => C;
  /** Numbers stand at the end, so that their digits are below each other. */
  readonly isNumber?: boolean;
  /** A few words that stay in one line, such as a state. What is longer beside them gives way. */
  readonly isShort?: boolean;
  /**
   * It stands beside the name of its row on a narrow screen, where otherwise the last column does. Nothing stands there if
   * the name itself has this, or if the last column says `false`, as one of several of a kind: nobody reads there what a
   * column is called.
   */
  readonly isBeside?: boolean;
  /** A box to tick stands below its name, and in a narrow window before it. */
  readonly isBox?: boolean;
  /** Whether it names the thing of its row although others stand before it. In a narrow window it comes first. */
  readonly isName?: boolean;
  /** How many letters it needs beside each other, where that is not what is usual. */
  readonly room?: number;
}

type Cell<M> = View.Children<M>[number];

/** A box before each row, and one above them for all. */
export interface Choosing<M, A> {
  readonly chosen: ReadonlyArray<A>;
  readonly onChosen: (rows: ReadonlyArray<A>) => M;
  /** Those that nobody can choose, such as one that is wrong, have a box all the same. */
  readonly isOff?: (row: A) => boolean;
  /** Whether two can be chosen at once, where that is not so for all, such as money in two currencies. */
  readonly areAlike?: (one: A, other: A) => boolean;
  readonly name: (row: A) => string;
}

/** An element that has something of its own already, before it stands in the table. */
type Begun<M, Tag extends "button" | "tbody" | "tr"> = Html.Element<
  M,
  never,
  Html.EventsOf<Tag>,
  HTMLElementTagNameMap[Tag],
  Tag
>;

/** Makes the rows of a list such that they can be dragged into another order (`SortedTable.ts`). */
export interface Sorting<M, A> {
  readonly body: Begun<M, "tbody">;
  readonly row: (of: A) => Begun<M, "tr">;
  /** By what a row is dragged. */
  readonly grip: (of: A) => Begun<M, "button">;
}

/** What a bold letter needs. */
const widthOf = (letter: string): number => (/[fijlrtI.,:]/u.test(letter) ? 0.35 : /[mwMW%]/u.test(letter) ? 0.9 : 0.6);

/** What a text needs that stays in one line. */
const spanOf = (text: string): number => Number.sumAll(Array.map(Array.fromIterable(text), widthOf));

/** What a word of a heading needs. One in Chinese or Japanese goes on in another line after some letters. */
const lengthOf = (word: string): number =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word) ? Math.min(word.length, 4) : spanOf(word);

/** What the sums below the last column need. What all of them come to is written twice as large. */
const summedIn = (sums: ReadonlyArray<Sum>): number =>
  Math.max(0, ...Array.map(sums, ({ isTotal, value }) => spanOf(value) * (isTotal ? 2 : 1)));

/**
 * How much room the columns need, so that no word is broken in two: that of the longest word of their heads, and what is
 * usual for what they hold, or what is summed up below them. There is some to spare for days, states and amounts, which stay whole: more where there are many
 * columns, as each has less then. A column that says itself what it needs has nothing to spare. It is counted in the letters of the page, so that it grows with these. A list that has
 * less turns into blocks (`parts.css`). What it holds may turn out to need more (`Fitting.ts`).
 */
export const roomFor = (
  columns: ReadonlyArray<Pick<Column<never, never>, "isBox" | "isNumber" | "name" | "room">>,
  {
    hasGrips = false,
    hasTicks = false,
    naming = 0,
    sums = [],
  }: {
    readonly hasGrips?: boolean;
    readonly hasTicks?: boolean;
    readonly naming?: number;
    readonly sums?: ReadonlyArray<Sum>;
  },
) => {
  const { least, spare, way } =
    columns.length > 5 ? { least: 5.5, spare: 0.5, way: 4.5 } : { least: 7.25, spare: 0.125, way: 7.5 };
  const room = Array.reduce(
    columns,
    (hasTicks ? 2.25 : 0) + (hasGrips ? 2.75 : 0),
    (sum, { isBox = false, isNumber = false, name, room: own }, index) => {
      // What has no name is a way on, or a menu where there are many.
      const held = name === null ? way : isNumber ? Math.min(least - 1, 5.25) : least - 1;
      const usual = own ?? (isBox ? 2.5 : index === naming ? 9 : held);
      const words = Array.map(String.split(/[\s-]+/u)(name ?? ""), lengthOf);
      // Numbers keep their distance from words that follow them.
      const isApart = isNumber && Option.exists(Array.get(columns, index + 1), (next) => next.isNumber !== true);
      const summed = index === columns.length - 1 ? summedIn(sums) : 0;
      return sum + Math.max(usual, summed, ...words) + (isApart ? 2.5 : 1) + (own === undefined ? spare : 0);
    },
  );
  return { "--room": `${Number.round(room, 1)}`, "--least": `${least}` };
};

/** What the cells of a column get at least that says itself what it needs. */
export const ownLeast = (room: number | undefined) => (room === undefined ? {} : { "--least": `${room + 1}` });

/** Whether nobody can choose it now. */
const isShut = <M, A>({ areAlike, chosen, isOff }: Choosing<M, A>, row: A): boolean =>
  isOff?.(row) === true ||
  (areAlike !== undefined && Option.exists(Array.head(chosen), (first) => !areAlike(first, row)));

const AllChosen = <M, A>(
  h: Html.H<M>,
  { several }: Wording["messages"]["common"],
  rows: ReadonlyArray<A>,
  choosing: Choosing<M, A>,
) => {
  const { areAlike, chosen, onChosen } = choosing;
  // Some that are chosen may be in another part of the list, and stay so.
  const elsewhere = Array.difference(chosen, rows);
  const here = Array.intersection(chosen, rows);
  const open = Array.filter(rows, (row) => !isShut(choosing, row));
  const isMixed =
    areAlike !== undefined && Array.some(open, (row) => !Array.every(open, (other) => areAlike(row, other)));
  // One that nobody can choose may be chosen already, and stays so.
  const isAll = here.length > 0 && Array.isReadonlyArrayEmpty(Array.difference(open, here));
  return BareCheck(h, {
    label: isAll ? several.none : several.all,
    isChecked: isAll,
    isPartly: !isAll && here.length > 0,
    isOff: open.length === 0 || isMixed,
    onToggle: (isChecked) => onChosen(isChecked ? [...elsewhere, ...open] : elsewhere),
  });
};

/** What a list shows of its rows. */
interface Shown<M, A, Cells> {
  readonly key: (row: A) => string;
  readonly columns: { readonly [Index in keyof Cells]: Column<A, Cells[Index]> };
  readonly choosing?: Choosing<M, A>;
  readonly sorting?: Sorting<M, A>;
  /** The key of the row that the page tells more about. */
  readonly current?: string | undefined;
  /** Figures to compare keep their columns on a narrow screen, where one moves the table instead. */
  readonly isFixed?: boolean;
  /**
   * What a table is about that has a column for each of many things. It can be wider than its page, and is moved
   * sideways then, with the keys as well, while the names of its rows stay in sight.
   */
  readonly moved?: string;
  /** What stands below the last column, which has amounts. */
  readonly sums?: ReadonlyArray<Sum>;
  /** What the last columns with numbers come to, such as time and amounts. */
  readonly total?: Array.NonEmptyReadonlyArray<string>;
  /** What the sum is called where "Total" does not say it. */
  readonly totalName?: string;
}

/** Rows that are always there. */
export const Rows = <M, A, const Cells extends ReadonlyArray<Cell<M>>>(
  h: Html.H<M>,
  { messages: { common } }: Wording,
  {
    choosing,
    columns,
    current,
    isFixed = false,
    key,
    moved,
    rows,
    sorting,
    sums = [],
    total,
    totalName = common.total,
  }: Shown<M, A, Cells> & { readonly rows: Array.NonEmptyReadonlyArray<A> },
) => {
  const all: ReadonlyArray<Column<A, Cells[number]>> = columns;
  // On a narrow screen the name of a row has at its side what can be done with it, or else what it comes to. Those are the
  // first and the last column, unless one says otherwise.
  const naming = Option.getOrElse(
    Array.findFirstIndex(all, ({ isName = false }) => isName),
    () => 0,
  );
  const beside = Option.getOrElse(
    Array.findFirstIndex(all, ({ isBeside = false }) => isBeside),
    () => (all.at(-1)?.isBeside === false ? null : all.length - 1),
  );
  const before = (choosing === undefined ? 0 : 1) + (sorting === undefined ? 0 : 1);
  const after = Array.takeWhile(Array.reverse(all), ({ name }) => name === null).length;
  const isChosen = (row: A) => choosing !== undefined && Array.contains(choosing.chosen, row);
  const around =
    moved !== undefined
      ? h.div.class("scroll scroll-moved")
      : h.div
          .class("scroll")
          .style(roomFor(all, { hasGrips: sorting !== undefined, hasTicks: choosing !== undefined, naming, sums }))
          .onMount(Fitting());
  return (moved === undefined ? around : around.attrs({ tabindex: "0", role: "group", "aria-label": moved })).children(
    h.table
      .class("list", isFixed && "list-fixed")
      .onMount(CalledByHeading())
      .children(
        h.thead(
          h.tr(
            choosing !== undefined && h.td.class("tick").children(AllChosen(h, common, rows, choosing)),
            sorting !== undefined && h.td.class("grip"),
            ...Array.map(all, ({ isBox, isNumber, name }, index) =>
              name === null
                ? h.td.key(`${index}`)
                : h.th
                    .key(`${index}`)
                    .attr("scope", "col")
                    .class(isNumber && "number", isBox && "cell-box")
                    .children(name),
            ),
          ),
        ),
        (sorting === undefined ? h.tbody.attrs({}) : sorting.body).children(
          ...Array.map(rows, (row) =>
            (sorting === undefined ? h.tr.key(key(row)) : sorting.row(row))
              .class(isChosen(row) && "row-chosen")
              .attr("aria-current", key(row) === current ? "true" : undefined)
              .children(
                choosing !== undefined &&
                  h.td.class("tick").children(
                    BareCheck(h, {
                      label: common.several.choose(choosing.name(row)),
                      isChecked: isChosen(row),
                      isOff: isShut(choosing, row),
                      onToggle: (isChecked) =>
                        choosing.onChosen(
                          isChecked
                            ? [...choosing.chosen, row]
                            : Array.filter(choosing.chosen, (one) => !Equal.equals(one, row)),
                        ),
                    }),
                  ),
                sorting !== undefined && h.td.class("grip").children(sorting.grip(row)),
                ...Array.map(all, (column, index) =>
                  (index === naming ? h.th.attr("scope", "row") : h.td)
                    .key(`${index}`)
                    .class(
                      column.isNumber && "number",
                      column.isShort && "short",
                      column.isBox && "cell-box",
                      index !== naming && index === beside && !column.isBox && "cell-beside",
                    )
                    .style(ownLeast(column.room))
                    // A narrow window has no head. There the name of the column stands before the cell.
                    .attr("data-name", column.name ?? undefined)
                    .children(Stated(h, column.cell(row))),
                ),
              ),
          ),
        ),
        Array.isReadonlyArrayNonEmpty(sums) &&
          h.tfoot(
            ...Array.map(sums, ({ isTotal, label, value }) =>
              h.tr
                .key(label)
                .class(isTotal && "total")
                .children(
                  h.th.attrs({ scope: "row", colspan: `${all.length - 1}` }).children(label),
                  h.td.class("number").children(value),
                ),
            ),
          ),
        total !== undefined && TotalRow(h, before + all.length, totalName, total, after),
      ),
  );
};

/** A list, or what is said when nothing is in it. */
export const Table = <M, A, const Cells extends ReadonlyArray<Cell<M>>>(
  h: Html.H<M>,
  words: Wording,
  {
    empty,
    rows,
    ...shown
  }: Shown<M, A, Cells> &
    (
      | { readonly rows: Array.NonEmptyReadonlyArray<A>; readonly empty?: never }
      /** Rows of which there may be none come with what is said then. */
      | { readonly rows: ReadonlyArray<A>; readonly empty: Nothing }
    ),
) =>
  Array.isReadonlyArrayNonEmpty(rows)
    ? Rows<M, A, Cells>(h, words, { rows, ...shown })
    : Empty(h, { ...empty, text: empty?.text ?? words.messages.common.nothing });

/** The page of a list after this one, if there is one. */
export const nextOf = <A extends { readonly id: string }>({
  entries,
  isLast,
}: {
  readonly entries: ReadonlyArray<A>;
  readonly isLast: boolean;
}): A["id"] | undefined =>
  isLast ? undefined : Option.getOrUndefined(Option.map(Array.last(entries), ({ id }) => id));
