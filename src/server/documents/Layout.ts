/**
 * Draws sheets. First every text is broken into lines and every line gets its
 * place, and then the pages are drawn one after the other, because the first
 * one already says how many there are.
 *
 * What is drawn belongs to an element of the document's structure, which tells
 * a screen reader what it is and in which order to read it.
 */
import { Array, Number, Option, String } from "effect";

import { inOneLine } from "#domain/Places";
import { scanCode } from "#domain/ScanCode";

import type { Canvas, Element } from "./Canvas.ts";
import type { Library } from "./Fonts.ts";
import { type Block, type Group, joined, paginate, totalOf } from "./Pages.ts";
import type { Fact, Sheet, Stationery, Table } from "./Sheet.ts";
import { type Line, typeset, wrap } from "./Typesetting.ts";

/** Folded there, a letter shows its address in the window of an envelope. */
const papers = {
  A4: { width: 595.28, height: 841.89, folds: [297.64, 595.28] },
  LETTER: { width: 612, height: 792, folds: [264, 528] },
} as const;

/** The paper as it lies. */
const paperOf = ({ form, paper }: Pick<Sheet, "form" | "paper">) => {
  const { folds, height, width } = papers[paper];
  return form === "list" ? { width: height, height: width, folds: [] } : { width, height, folds };
};
const margin = 57;
const top = 40;
const bottom = 34;
/** Where the window of an envelope shows the address, and where it ends. */
const windowTop = 128;
const windowBottom = 258;
/** The room between columns. */
const gutter = 10;

const ink = "#0b0b0b";
const faint = "#6b6b6b";
const hairline = "#cfcfcf";

interface Style {
  readonly size: number;
  readonly color: string;
  readonly isBold?: boolean;
}
const smaller =
  (scale: number) =>
  (style: Style): Style => ({ ...style, size: style.size * scale });
const titling: Style = { size: 28, color: ink, isBold: true };
const sumOf: Style = { size: 22, color: ink, isBold: true };
const company: Style = { size: 18, color: ink, isBold: true };
const heading: Style = { size: 12, color: ink, isBold: true };
const marked: Style = { size: 10, color: ink, isBold: true };
const written: Style = { size: 10, color: ink };
const body: Style = { size: 9, color: ink };
const strong: Style = { ...body, isBold: true };
const quiet: Style = { size: 9, color: faint };
const small: Style = { size: 8, color: faint };
const tiny: Style = { size: 7, color: faint };

const heightOf = ({ size }: Style): number => size * 1.45;
/** How far the letters stand below the top of their line. */
const ascentOf = ({ size }: Style): number => size * 1.08;
/** How much the outline of a letter adds to it in bold. */
const strokeOf = ({ size }: Style): number => size * 0.028;

interface Entry {
  readonly line: Line;
  readonly style: Style;
  /** What it belongs to. What has been said already belongs to nothing. */
  readonly element: Element | undefined;
}

/** Lines under each other. */
interface Column {
  readonly x: number;
  readonly width: number;
  /** Whether the lines end at the same place instead of beginning there. */
  readonly isFlushRight?: boolean;
  readonly entries: ReadonlyArray<Entry>;
}

const space = (height: number): Block => ({ height, draw: () => undefined });

/** Blocks that stand beside each other, each from its own top to its own bottom. */
const abreast = (columns: ReadonlyArray<ReadonlyArray<Block>>): Block => {
  const blocks = Array.map(columns, joined);
  return {
    height: Array.reduce(blocks, 0, (most, { height }) => Number.max(most, height)),
    draw: (start) => {
      Array.forEach(blocks, (block) => {
        block.draw(start);
      });
    },
  };
};

/** Blocks between which a page may end, with some room above the first. */
const each = (blocks: ReadonlyArray<Block>, apart = 0): ReadonlyArray<Group> =>
  Array.map(blocks, (block, index) => ({ apart: index === 0 ? apart : 0, blocks: [block] }));

const isText = ({ kind }: Table["columns"][number]): boolean => kind === "text" || kind === "name";
/** What a column with texts has at least, and how small a table is written at most that has no room as large as others. */
const leastText = 70;
const leastScale = 0.7;

/** The room above a part with a title, and above the sums. */
const partsApart = 18;
const sumsApart = 14;

/**
 * How wide columns are that stand in some room: as wide as they need, and what is left is shared out. Only what needs
 * more than an equal share gets less than it needs.
 */
const sharing = (needed: ReadonlyArray<number>, room: number): ReadonlyArray<number> => {
  const share = room / needed.length;
  const narrow = Array.filter(needed, (wide) => wide <= share);
  const left = room - Number.sumAll(narrow);
  return narrow.length === needed.length
    ? Array.map(needed, (wide) => wide + left / needed.length)
    : Array.map(needed, (wide) => (wide <= share ? wide : left / (needed.length - narrow.length)));
};

/** Three centimetres, which the camera of a telephone reads from paper. */
const codeSize = 85;

/** The same for what an authority wants on a document: three and a half centimetres, or what the squares of a long code need. */
const stampSize = 99;
const stampSquare = 1.2;
/** The light border by which a camera finds the code. */
const stampMargin = 7;

/** How many lines each text at the foot of a page can have, as wide as it is there. */
const mostInFoot = 16;

/** Draws a sheet on pages of its own. */
export const drawSheet = (canvas: Canvas, sheet: Sheet, { logo }: Stationery, library: Library): void => {
  const paper = paperOf(sheet);
  const right = paper.width - margin;
  const width = right - margin;

  const root = canvas.begin(sheet.language);

  const set = typeset(library);
  const measure =
    ({ size }: Style) =>
    (line: Line): number =>
      Number.sumAll(Array.map(line, ({ font, text }) => canvas.widthOf(text, font, size)));
  /** How wide a text is that stands in one line. */
  const widthOf = (text: string, style: Style): number =>
    Number.sumAll(Array.map(wrap(set(text, sheet.language), Infinity, measure(style)), measure(style)));
  /** The lines of a text. An empty one takes its room as well. */
  const write = (text: string, style: Style, room: number, into: Element | undefined): ReadonlyArray<Entry> =>
    Array.flatMap(Array.fromIterable(String.linesIterator(text)), (paragraph) => {
      const lines = wrap(set(paragraph, sheet.language), room, measure(style));
      return Array.map(lines.length === 0 ? [[]] : lines, (line) => ({ line, style, element: into }));
    });

  const drawLine = (line: Line, style: Style, start: number, base: number) => {
    const { color, isBold, size } = style;
    Array.mapAccum(line, start, (x, { font, text }) => {
      canvas.write(text, { font, size, color, outline: isBold === true ? strokeOf(style) : null }, x, base);
      return [x + canvas.widthOf(text, font, size), undefined];
    });
  };
  const drawEntry = (
    { line, style, element: owner }: Entry,
    { x, width: room, isFlushRight }: Column,
    base: number,
  ) => {
    const draw = () => drawLine(line, style, isFlushRight === true ? x + room - measure(style)(line) : x, base);
    if (owner === undefined) canvas.decorate("Pagination", draw);
    else owner.draw(draw);
  };
  /** Puts columns beside each other. Lines that are beside each other stand at the same height. */
  const beside = (columns: ReadonlyArray<Column>): ReadonlyArray<Block> => {
    const count = Array.reduce(columns, 0, (most, { entries }) => Number.max(most, entries.length));
    return Array.makeBy(count, (index) => {
      const row = Array.flatMap(columns, (column) =>
        Array.map(Option.toArray(Array.get(column.entries, index)), (entry) => ({ column, entry })),
      );
      const largest = (of: (style: Style) => number) =>
        Array.reduce(row, 0, (most, { entry }) => Number.max(most, of(entry.style)));
      return {
        height: largest(heightOf),
        draw: (start) =>
          Array.forEach(row, ({ column, entry }) => {
            drawEntry(entry, column, start + largest(ascentOf));
          }),
      };
    });
  };
  const rule = (color: string, x: number, until: number, above: number, below: number): Block => ({
    height: above + below,
    draw: (start) =>
      canvas.decorate("Layout", () => {
        canvas.rule({ color, width: color === ink ? 0.75 : 0.5 }, x, until, start + above);
      }),
  });

  /** One line for each fact, whose value stands beside its name and may have more lines. */
  const facts = (
    list: ReadonlyArray<Fact>,
    { room, x }: { readonly x: number; readonly room: number },
    styles: { readonly label: Style; readonly value: Style },
  ): ReadonlyArray<Block> => {
    if (Array.isReadonlyArrayEmpty(list)) return [];
    const parent = root.add("Table");
    const widest = Array.reduce(list, 0, (most, { label }) => Number.max(most, widthOf(label, styles.label)));
    const wide = Number.min(widest + 1 + gutter, room / 2);
    return Array.map(list, ({ label, value }) => {
      const row = parent.add("TR");
      return joined([
        space(2.5),
        ...beside([
          { x, width: wide, entries: write(label, styles.label, wide - gutter, row.add("TH", "Row")) },
          {
            x: x + wide,
            width: room - wide,
            entries: write(value, styles.value, room - wide, row.add("TD")),
          },
        ]),
        space(2.5),
      ]);
    });
  };

  /** How wide a value can be beside its name. A long one, such as that of a company, leaves room for what it is. */
  const besideLabel = ({ label }: Fact, style: Style, room: number): number =>
    Number.max(room / 2, room - gutter - widthOf(label, style));

  /** Nobody can read an amount in two lines, so one that has no room as large as others is written smaller. */
  const largest = (sum: Fact, room: number): Style => {
    const fitting = (sumOf.size * besideLabel(sum, strong, room)) / widthOf(sum.value, sumOf);
    return { ...sumOf, size: Number.clamp(Math.floor(fitting), { minimum: strong.size, maximum: sumOf.size }) };
  };

  /** Labels with their values at the end of the line. */
  const amounts = (
    list: ReadonlyArray<Fact>,
    { room, x }: { readonly x: number; readonly room: number },
    parent: Element,
    styles: { readonly label: Style; readonly value: Style },
    padding: number,
  ): ReadonlyArray<Block> =>
    Array.map(list, (fact) => {
      const { label, value } = fact;
      const row = parent.add("TR");
      const natural = widthOf(value, styles.value);
      const most = besideLabel(fact, styles.label, room);
      const left = room - Number.min(natural, most) - gutter;
      return joined([
        space(padding),
        ...beside([
          { x, width: left, entries: write(label, styles.label, left, row.add("TH", "Row")) },
          {
            x,
            width: room,
            isFlushRight: true,
            entries: write(value, styles.value, natural > most ? most : Infinity, row.add("TD")),
          },
        ]),
        space(padding),
      ]);
    });

  /** What stands in a cell. Further lines say more about the first, which stands out from them if it is a name. */
  const cell = (
    text: string,
    isName: boolean,
    room: number,
    into: Element,
    sized: (style: Style) => Style,
  ): ReadonlyArray<Entry> => {
    const lines = Array.fromIterable(String.linesIterator(text));
    const first = isName && lines.length > 1 ? strong : body;
    return Array.flatMap(lines, (line, index) => write(line, sized(index === 0 ? first : small), room, into));
  };

  /**
   * How wide the columns of a table are. Numbers and words are not broken, and texts share the rest. Where that has no
   * room, the titles are broken first, then all of it is written smaller, and then whatever is the widest is broken.
   */
  const placing = (columns: Table["columns"], rows: Table["rows"]) => {
    const room = width - gutter * (columns.length - 1);
    const needing = (titleOf: (label: string) => number) =>
      Array.map(columns, (column, index) =>
        isText(column)
          ? leastText
          : // A line is as wide as its parts only by and large.
            1 +
            Array.reduce(rows, titleOf(column.title), (most, row) =>
              Number.max(most, widthOf(row[index] ?? "", strong)),
            ),
      );
    const inOneLineEach = needing((label) => widthOf(label, strong));
    const needed =
      Number.sumAll(inOneLineEach) <= room
        ? inOneLineEach
        : needing((label) =>
            Array.reduce(String.split(" ")(label), 0, (most, word) => Number.max(most, widthOf(word, strong))),
          );
    const scale = Number.clamp(room / Number.sumAll(needed), { minimum: leastScale, maximum: 1 });
    const asked = Array.map(needed, (wide) => wide * scale);
    const left = room - Number.sumAll(asked);
    const texts = Array.filter(columns, isText).length;
    return {
      sized: smaller(scale),
      widths:
        left < 0
          ? sharing(asked, room)
          : Array.zipWith(columns, asked, (column, wide) =>
              texts === 0 ? wide + left / columns.length : isText(column) ? wide + left / texts : wide,
            ),
    };
  };
  /** The room above and below a row. A list has many of them, and its page is low. */
  const rowApart = sheet.form === "list" ? 3.5 : 7;

  /** A table whose head is on every page that the table is on. */
  const table = (
    { columns, rows, total }: Table,
    { above, apart }: { readonly above: ReadonlyArray<Block>; readonly apart: number },
  ): ReadonlyArray<Group> => {
    const all = total === null ? rows : [...rows, total];
    const { sized, widths } = placing(columns, all);
    const [, places] = Array.mapAccum(Array.zip(columns, widths), margin, (x, [column, room]) => [
      x + room + gutter,
      { x, width: room, isFlushRight: column.kind === "number", column },
    ]);

    const node = root.add("Table");
    const head = (row: Element | undefined) =>
      joined([
        rule(ink, margin, right, 0, 7),
        ...beside(
          Array.map(places, (place) => ({
            ...place,
            entries: write(place.column.title, sized(strong), place.width, row?.add("TH", "Column")),
          })),
        ),
        rule(ink, margin, right, 7, 7),
      ]);
    const opening = joined([...above, head(node.add("THead").add("TR"))]);
    const repeated = head(undefined);
    const bodyOf = node.add("TBody");
    const lines = Array.map(all, (row, number) => {
      const parent = bodyOf.add("TR");
      const isTotal = total !== null && number === all.length - 1;
      const blocks = beside(
        Array.map(places, (place, index) => {
          const into = parent.add("TD");
          const text = row[index] ?? "";
          return {
            ...place,
            entries: isTotal
              ? write(text, sized(strong), place.width, into)
              : cell(text, place.column.kind === "name", place.width, into, sized),
          };
        }),
      );
      const isLast = number === all.length - 1;
      return Array.map(blocks, (block, index) =>
        index < blocks.length - 1
          ? block
          : joined([block, isLast ? space(rowApart) : rule(hairline, margin, right, rowApart, rowApart)]),
      );
    });
    return Array.isReadonlyArrayEmpty(lines)
      ? [{ apart, blocks: [opening] }]
      : Array.map(lines, (blocks, index) =>
          index === 0
            ? { apart, blocks: [opening, ...blocks], head: repeated, isHeaded: true }
            : { blocks, head: repeated },
        );
  };

  const titled = (label: string): ReadonlyArray<Block> => [
    ...beside([{ x: margin, width, entries: write(label, heading, width, root.add("H2")) }]),
    space(6),
  ];

  const half = width / 2;

  // Elements are read in the order in which they are made here.

  /** The logo or the name of the seller, with a line below, and beside it how to reach them. */
  const masthead = (): Block => {
    const beginning =
      logo === null
        ? beside([{ x: margin, width: half, entries: write(sheet.seller.name, company, half - gutter, root.add("P")) }])
        : [
            {
              height: logo.height,
              // The foot has the name of the seller, so that nobody misses the picture.
              draw: (start: number) =>
                canvas.decorate("Layout", () => {
                  canvas.picture(logo.picture, margin, start, logo.width, logo.height);
                }),
            },
          ];
    const end =
      sheet.header === ""
        ? []
        : beside([
            {
              x: margin + half,
              width: half,
              isFlushRight: true,
              entries: write(sheet.header, small, half, root.add("P")),
            },
          ]);
    const tallest = Number.max(totalOf(beginning), totalOf(end));
    return joined([
      abreast([
        [space(tallest - totalOf(beginning)), ...beginning],
        [space(tallest - totalOf(end)), ...end],
      ]),
      rule(ink, margin, right, 6, 0),
    ]);
  };

  /** The address where the window of an envelope is, and the facts beside it. */
  const parties = (): Block => {
    const { buyer, seller } = sheet;
    const room = 208;
    const address = 240;
    const back = Array.join(Array.filter([seller.name, inOneLine(seller.lines)], String.isNonEmpty), " · ");
    const paragraph = root.add("P");
    return abreast([
      [
        ...beside([{ x: margin, width: address, entries: write(back, tiny, address, undefined) }]),
        space(6),
        ...beside([
          {
            x: margin,
            width: address,
            entries: Array.flatMap(buyer, (line) => write(line, written, address, paragraph)),
          },
        ]),
      ],
      facts(sheet.facts, { x: right - room, room }, { label: quiet, value: body }),
    ]);
  };

  /** Takes the room to a place on the first page, unless it is taken already. */
  const until = (place: number, blocks: ReadonlyArray<Block>): Block =>
    joined([...blocks, space(Number.max(0, place - top - totalOf(blocks)))]);

  /** A code for a telephone, row by row. What it is for and what it says is written beside it, for whoever listens as well. */
  const scanned = ({ outlines, size }: ReturnType<typeof scanCode>, side: number, x: number): Block => ({
    height: side,
    draw: (start) =>
      canvas.decorate("Layout", () => {
        canvas.shape(outlines(x, start, side / size), ink);
      }),
  });

  /** What an authority wants on the document. A code that says much is larger, so that a telephone still reads it. */
  const stamped = ({ above: over, below: under, code, isOnTop }: NonNullable<Sheet["stamp"]>): Block => {
    const scanning = scanCode(code);
    const side = Number.max(stampSize, scanning.size * stampSquare);
    const placed = (wide: number) => (isOnTop ? margin + (width - wide) / 2 : margin);
    const line = (text: string) =>
      text === ""
        ? []
        : beside([{ x: placed(widthOf(text, small)), width, entries: write(text, small, width, root.add("P")) }]);
    return joined([
      ...line(over),
      space(stampMargin),
      scanned(scanning, side, placed(side)),
      space(stampMargin),
      ...line(under),
      ...(isOnTop ? [space(stampMargin)] : []),
    ]);
  };
  const { stamp } = sheet;
  const onTop = stamp?.isOnTop === true ? [stamped(stamp)] : [];

  /** The title, and what matters most at the end of its last line. */
  const name = (): Block => {
    const room = width - (sheet.mark === "" ? 0 : widthOf(sheet.mark, marked) + 2 * gutter);
    const lines = write(sheet.heading, titling, room, root.add("H1"));
    const blank: Entry = { line: [], style: marked, element: undefined };
    const mark = sheet.mark === "" ? [] : write(sheet.mark, marked, Infinity, root.add("P"));
    return joined(
      beside([
        { x: margin, width, entries: lines },
        { x: margin, width, isFlushRight: true, entries: [...Array.map(Array.drop(lines, 1), () => blank), ...mark] },
      ]),
    );
  };

  /** Text of any length, whose first line stays with what is above it. */
  const told = (text: string, before: ReadonlyArray<Block>): ReadonlyArray<Block> => {
    const lines = beside([{ x: margin, width, entries: write(text, body, width, root.add("P")) }]);
    return [joined([...before, ...Array.take(lines, 1)]), ...Array.drop(lines, 1)];
  };

  const beginning =
    sheet.form === "list"
      ? [
          masthead(),
          space(partsApart),
          name(),
          space(4),
          ...facts(sheet.facts, { x: margin, room: half }, { label: quiet, value: body }),
        ]
      : [
          // A long address goes on below the window, and still has some room between it and the title.
          until(windowBottom, [until(windowTop, [masthead()]), parties(), space(partsApart)]),
          name(),
        ];
  const subject =
    sheet.subject === ""
      ? []
      : [...beside([{ x: margin, width, entries: write(sheet.subject, heading, width, root.add("H2")) }]), space(14)];
  const above = [space(22), ...subject];
  const introduction = sheet.introduction === "" ? [] : told(sheet.introduction, above);
  const items =
    sheet.items === null
      ? [{ blocks: [joined(above)] }]
      : table(sheet.items, Array.isReadonlyArrayEmpty(introduction) ? { above, apart: 0 } : { above: [], apart: 14 });

  /**
   * What the lines come to at the end of the page, and beside it what is paid when, or where the money goes. The sums
   * stay with the lines where there is no room for both.
   */
  const sums = (): Group => {
    const room = 230;
    const place = { x: right - room, room };
    const left = { x: margin, room: width - room - 24 };
    const { aside } = sheet;
    const last = Option.getOrElse(
      Array.findLastIndex(sheet.sums, ({ isTotal }) => isTotal),
      () => -1,
    );
    const parent = root.add("Table");
    const rows = Array.flatMap(sheet.sums, (sum, index) => {
      if (!sum.isTotal) return amounts([sum], place, parent, { label: body, value: body }, 3);
      // What is left to pay counts, and not what was before it.
      return index === last
        ? [
            rule(ink, place.x, right, 4, 4),
            ...amounts([sum], place, parent, { label: strong, value: largest(sum, room) }, 0),
            space(4),
          ]
        : [rule(ink, place.x, right, 4, 1), ...amounts([sum], place, parent, { label: strong, value: strong }, 3)];
    });
    if (aside === null) return { apart: sumsApart, blocks: [joined(rows)] };
    const listed = root.add("Table");
    const where = [
      // As much as is above the first of the sums, so that both stand on one line.
      space(3),
      ...beside([{ x: margin, width: left.room, entries: write(aside.title, strong, left.room, root.add("P")) }]),
      space(6),
      ...Array.flatMap(aside.rows, (row) => [
        rule(hairline, margin, margin + left.room, 0, 0),
        ...amounts([row], left, listed, { label: body, value: body }, 6),
      ]),
      ...(aside.code === null
        ? []
        : [
            rule(hairline, margin, margin + left.room, 0, 6),
            ...beside([
              { x: margin, width: left.room, entries: write(aside.code.label, small, left.room, root.add("P")) },
            ]),
            space(6),
            scanned(scanCode(aside.code.text), codeSize, margin),
          ]),
    ];
    return {
      apart: sumsApart,
      blocks: [abreast([where, rows])],
      parts: [{ blocks: [joined(rows)] }, { apart: sumsApart, blocks: [joined(where)] }],
    };
  };
  const summed = Array.isReadonlyArrayEmpty(sheet.sums) ? [] : [sums()];

  const further = Array.flatMap(sheet.further, ({ table: own, title }) =>
    table(own, { above: titled(title), apart: partsApart }),
  );

  /** The page on which somebody can agree without a pen. */
  const acceptAt = (address: string): Block =>
    joined(beside([{ x: margin, width, entries: write(address, body, width, root.add("P")) }]));

  /** A line for a pen, and below it what is written there. */
  const penned = (x: number, room: number, label: string) => [
    rule(ink, x, x + room, 0, 4),
    ...beside([{ x, width: room, entries: write(label, small, room, root.add("P")) }]),
  ];

  /** The lines on which they sign. */
  const signing = ({ name: signature, place }: NonNullable<Sheet["signing"]>): Block => {
    const wide = (width - 24) / 2.4;
    return joined([
      space(44),
      abreast([penned(margin, wide, place), penned(margin + wide + 24, width - wide - 24, signature)]),
    ]);
  };

  const talk = Array.flatMap(sheet.talk, ({ files, name: who, text, when }) =>
    each(
      [
        ...told(text, [
          rule(hairline, margin, right, 0, 8),
          ...beside([
            { x: margin, width: half, entries: write(who, marked, half - gutter, root.add("H2")) },
            { x: margin + half, width: half, isFlushRight: true, entries: write(when, quiet, half, root.add("P")) },
          ]),
          space(3),
        ]),
        ...(files === "" ? [] : beside([{ x: margin, width, entries: write(files, quiet, width, root.add("P")) }])),
      ],
      12,
    ),
  );

  const pageOf = (number: number, count: number) =>
    String.replace("{pages}", `${count}`)(String.replace("{page}", `${number}`)(sheet.pages));

  /** What each column at the foot has room for. */
  const footLines = Array.map(sheet.foot, (text) => Array.take(String.linesIterator(text), mostInFoot));
  /** Between these columns. */
  const footGutter = 14;
  const footEnd = Number.max(widthOf(pageOf(99, 99), tiny), widthOf(sheet.number, tiny));
  const footWidths = sharing(
    Array.map(footLines, (lines) =>
      Array.reduce(lines, 0, (most, line) =>
        // A line is as wide as its parts only by and large.
        Number.max(most, 1 + widthOf(line, tiny)),
      ),
    ),
    width - footEnd - footGutter * sheet.foot.length,
  );
  const [, footPlaces] = Array.mapAccum(footWidths, margin, (x, wide) => [x + wide + footGutter, { x, width: wide }]);

  /** What stands at the foot of a page: who sends it, and which page it is. Whoever has the pages read to them hears it once. */
  const foot = (page: string, isRead: boolean): Block => {
    const place = Array.join(Array.filter([sheet.number, page], String.isNonEmpty), "\n");
    return joined([
      rule(ink, margin, right, 0, 8),
      ...beside([
        ...Array.zipWith(footLines, footPlaces, (lines, column) => ({
          ...column,
          entries: Array.take(
            write(Array.join(lines, "\n"), tiny, column.width, isRead ? root.add("P") : undefined),
            mostInFoot,
          ),
        })),
        { x: margin, width, isFlushRight: true, entries: write(place, tiny, width, undefined) },
      ]),
    ]);
  };
  const below = foot(pageOf(1, 1), false).height;

  const placed = paginate(
    [
      { blocks: [...onTop, ...beginning] },
      ...each(introduction),
      ...items,
      ...summed,
      ...(stamp === null || stamp.isOnTop ? [] : [{ apart: partsApart, blocks: [stamped(stamp)] }]),
      ...further,
      ...each(sheet.notes === null ? [] : told(sheet.notes.text, titled(sheet.notes.title)), partsApart),
      ...each(sheet.acceptAt === "" ? [] : [acceptAt(sheet.acceptAt)], partsApart),
      ...each(sheet.signing === null ? [] : [signing(sheet.signing)]),
      ...talk,
    ],
    paper.height - top - bottom - below - 14,
  );

  const count = Array.reduce(placed, 1, (most, { page }) => Number.max(most, page + 1));
  const onPage = Array.groupBy(placed, ({ page }) => String.String(page + 1));
  Array.forEach(Array.range(1, count), (number) => {
    canvas.addPage(paper);
    if (number === 1) {
      Array.forEach(paper.folds, (fold) => {
        canvas.decorate("Layout", () => {
          canvas.rule({ color: faint, width: 0.5 }, 0, 12, fold);
        });
      });
    }
    Array.forEach(onPage[String.String(number)] ?? [], ({ top: start, block }) => {
      block.draw(top + start);
    });
    foot(pageOf(number, count), number === 1).draw(paper.height - bottom - below);
  });
};
