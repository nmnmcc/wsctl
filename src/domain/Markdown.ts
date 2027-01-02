/**
 * Texts with the marks of Markdown. They are read into a tree, and only that
 * is ever drawn. HTML in them stays the text that it is.
 */
import { Array, Match, Option, pipe, Schema, String } from "effect";
import type { Markdown } from "effect/ui/html";
import { parseMarkdownLenient } from "effect/ui/html/MarkdownParser";

import { inOneRow } from "./Dense.ts";
import { unfolded } from "./Text.ts";

/** The line in an article in whose place readers find the settings for their mailbox. */
export const mailSettings = "::MailSettings";

/** Every block and item says where in the text it stands if `positions` asks for it. */
const documentOf = (text: string, positions: boolean): Markdown.Document =>
  parseMarkdownLenient(text, { islands: { MailSettings: Schema.Struct({}) }, inlineIslands: {}, positions }).document;

/** Reads a text. What is no Markdown, or leads to where no page is, stays as it stands. */
export const read = (text: string): Markdown.Document => documentOf(text, false);

type Leaf = Exclude<Markdown.Inline, { readonly content: unknown }>;

/** What someone reads of a text, without its looks. */
export const textOf = (content: ReadonlyArray<Markdown.Inline>, said: (leaf: Leaf) => string = wordsOf): string =>
  Array.join(
    Array.map(content, (inline) => ("content" in inline ? textOf(inline.content, said) : said(inline))),
    "",
  );

const wordsOf = (inline: Leaf): string =>
  Match.valueTags(inline, {
    Text: ({ value }) => value,
    InlineCode: ({ value }) => value,
    HardBreak: () => " ",
    Image: ({ alt }) => alt,
  });

/** What stands in a block, piece by piece. Code has no marks in it. */
const contentsIn = (block: Markdown.Block): ReadonlyArray<string | ReadonlyArray<Markdown.Inline>> =>
  Match.valueTags(block, {
    Heading: ({ content }) => [content],
    Paragraph: ({ content }) => [content],
    CodeBlock: ({ value }) => [value],
    List: ({ items }) => Array.flatMap(items, ({ blocks }) => Array.flatMap(blocks, contentsIn)),
    Blockquote: ({ blocks }) => Array.flatMap(blocks, contentsIn),
    Island: ({ blocks }) => Array.flatMap(blocks, contentsIn),
    Table: ({ bodyRows, headerRow }) =>
      Array.flatMap([headerRow, ...bodyRows], ({ cells }) => Array.map(cells, ({ content }) => content)),
    ThematicBreak: () => [],
  });

/** A picture is not there where only the texts are, and what is said of it belongs to no sentence. */
const textsIn = (block: Markdown.Block): ReadonlyArray<string> =>
  Array.map(contentsIn(block), (content) =>
    typeof content === "string" ? content : textOf(content, (leaf) => (leaf._tag === "Image" ? "" : wordsOf(leaf))),
  );

/** Whether a link says itself where it leads. */
export const saysItself = (said: string, url: string): boolean => Array.contains([said, `mailto:${said}`], url);

/** The same with the addresses of its links, where nobody can follow them. */
const spelled = (content: ReadonlyArray<Markdown.Inline>): string =>
  Array.join(
    Array.map(content, (inline) => {
      if (inline._tag === "HardBreak") return "\n";
      if (inline._tag !== "Link") return "content" in inline ? spelled(inline.content) : wordsOf(inline);
      const said = textOf(inline.content);
      return saysItself(said, inline.url) ? said : `${said} (${inline.url})`;
    }),
    "",
  );

export const plainIn = (blocks: ReadonlyArray<Markdown.Block>, between: string): string =>
  Array.join(Array.map(blocks, plainBlock), between);

const plainBlock = (block: Markdown.Block): string =>
  Match.valueTags(block, {
    Heading: ({ content }) => spelled(content),
    Paragraph: ({ content }) => spelled(content),
    CodeBlock: ({ value }) => value,
    List: ({ isOrdered, items, startNumber }) =>
      Array.join(
        Array.map(items, ({ blocks }, index) => {
          const mark = isOrdered ? `${Option.getOrElse(startNumber, () => 1) + index}.` : "•";
          return `${mark} ${plainIn(blocks, "\n")}`;
        }),
        "\n",
      ),
    Blockquote: ({ blocks }) =>
      Array.join(
        Array.map(Array.fromIterable(String.linesIterator(plainIn(blocks, "\n"))), (line) => `> ${line}`),
        "\n",
      ),
    Island: ({ blocks }) => plainIn(blocks, "\n"),
    Table: ({ bodyRows, headerRow }) =>
      Array.join(
        Array.map([headerRow, ...bodyRows], ({ cells }) =>
          Array.join(
            Array.map(cells, ({ content }) => spelled(content)),
            " | ",
          ),
        ),
        "\n",
      ),
    ThematicBreak: () => "",
  });

/**
 * A text for paper, where nothing is bold or can be clicked: its paragraphs, a line for each point of a list, and the
 * addresses of links.
 *
 * **Example** (An answer with a list and a link)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { plainOf } from "#domain/Markdown";
 *
 * deepStrictEqual(
 *   plainOf("**Two** steps:\n\n1. Log in\n2. Read [the guide](https://example.com/guide)"),
 *   "Two steps:\n\n1. Log in\n2. Read the guide (https://example.com/guide)",
 * );
 * ```
 */
export const plainOf = (text: string): string => plainIn(read(text).blocks, "\n\n");

/** A heading with the name by which a link finds it. */
export interface Chapter {
  readonly id: string;
  readonly level: number;
  readonly text: string;
}

/** The name of a heading in a link, as GitHub makes it. */
const slug = (text: string): string =>
  pipe(
    String.toLowerCase(text),
    String.replaceAll(/[^\p{L}\p{N}\s_-]/gu, ""),
    String.trim,
    String.replaceAll(/\s/g, "-"),
  );

/** The headings of a document, without those inside of something else. */
export const headingsIn = (blocks: Markdown.Document["blocks"]) =>
  Array.filter(blocks, (block) => block._tag === "Heading");

/** The headings of a document in their order. The second one of a name is told from the first by a number. */
export const chaptersOf = ({ blocks }: Markdown.Document): ReadonlyMap<Markdown.Heading, Chapter> => {
  const headings = headingsIn(blocks);
  return new Map(
    Array.map(headings, (heading, index) => {
      const text = textOf(heading.content);
      const before = Array.filter(Array.take(headings, index), ({ content }) => slug(textOf(content)) === slug(text));
      const id = before.length === 0 ? slug(text) : `${slug(text)}-${before.length}`;
      return [heading, { id, level: heading.level, text }];
    }),
  );
};

/** The same with other addresses behind links and pictures. */
const leadingIn = (inline: Markdown.Inline, to: (address: string) => string): Markdown.Inline => {
  const led = "url" in inline ? { ...inline, url: to(inline.url) } : inline;
  return "content" in led ? { ...led, content: Array.map(led.content, (each) => leadingIn(each, to)) } : led;
};

const leadingBlock =
  (to: (address: string) => string) =>
  (block: Markdown.Block): Markdown.Block => {
    const contentTo = Array.map((inline: Markdown.Inline) => leadingIn(inline, to));
    const blocksTo = Array.map(leadingBlock(to));
    const rowTo = (row: Markdown.TableRow): Markdown.TableRow => ({
      ...row,
      cells: Array.map(row.cells, (cell) => ({ ...cell, content: contentTo(cell.content) })),
    });
    return Match.valueTags(block, {
      Heading: (heading) => ({ ...heading, content: contentTo(heading.content) }),
      Paragraph: (paragraph) => ({ ...paragraph, content: contentTo(paragraph.content) }),
      List: (list) => ({
        ...list,
        items: Array.map(list.items, (item) => ({ ...item, blocks: blocksTo(item.blocks) })),
      }),
      Blockquote: (quote) => ({ ...quote, blocks: blocksTo(quote.blocks) }),
      Island: (island) => ({ ...island, blocks: blocksTo(island.blocks) }),
      Table: (table) => ({
        ...table,
        headerRow: rowTo(table.headerRow),
        bodyRows: Array.map(table.bodyRows, rowTo),
      }),
      CodeBlock: (code) => code,
      ThematicBreak: (line) => line,
    });
  };

/**
 * Gives links and pictures other addresses, for where a text is read outside of the pages, such as in a mail. Code stays
 * as it was written.
 */
export const leadingTo = (document: Markdown.Document, to: (address: string) => string): Markdown.Document => ({
  blocks: Array.map(document.blocks, leadingBlock(to)),
});

const linksIn = (inline: Markdown.Inline): ReadonlyArray<string> =>
  inline._tag === "Link" ? [inline.url] : "content" in inline ? Array.flatMap(inline.content, linksIn) : [];

/**
 * Where the links of a text lead, each address once.
 *
 * **Example** (Addresses in an answer)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { linksOf } from "#domain/Markdown";
 *
 * deepStrictEqual(linksOf("- [Mail](https://example.com/mail)\n- **https://example.com**"), [
 *   "https://example.com/mail",
 *   "https://example.com",
 * ]);
 * ```
 */
export const linksOf = (text: string): ReadonlyArray<string> =>
  pipe(
    read(text).blocks,
    Array.flatMap(contentsIn),
    Array.flatMap((content) => (typeof content === "string" ? [] : Array.flatMap(content, linksIn))),
    Array.dedupe,
  );

export interface Box {
  /** What stands beside it. */
  readonly title: string;
  readonly isTicked: boolean;
}

/** The items of the lists in some blocks that have a box, in their order. */
export const boxedIn = (blocks: ReadonlyArray<Markdown.Block>): ReadonlyArray<Markdown.ListItem> =>
  Array.flatMap(blocks, (block) => {
    if (block._tag === "List")
      return Array.flatMap(block.items, (item) => [
        ...(Option.isSome(item.checked) ? [item] : []),
        ...boxedIn(item.blocks),
      ]);
    return "blocks" in block ? boxedIn(block.blocks) : [];
  });

/** A cell of a table with what its column is called. The first of a row names it, and the last one says what it comes to. */
export interface Placed {
  readonly cell: Markdown.TableCell;
  readonly column: string;
  readonly isName: boolean;
  readonly isResult: boolean;
}

/** The cells below the heads of the tables in some blocks. */
export const cellsIn = (blocks: ReadonlyArray<Markdown.Block>): ReadonlyArray<Placed> =>
  Array.flatMap(blocks, (block) => {
    if (block._tag === "Table") {
      const columns = Array.map(block.headerRow.cells, ({ content }) => textOf(content));
      return Array.flatMap(block.bodyRows, ({ cells }) =>
        Array.map(cells, (cell, index) => ({
          cell,
          column: columns[index] ?? "",
          isName: index === 0,
          isResult: index > 0 && index === cells.length - 1,
        })),
      );
    }
    if (block._tag === "List") return cellsIn(Array.flatMap(block.items, ({ blocks: within }) => within));
    return "blocks" in block ? cellsIn(block.blocks) : [];
  });

/** The box of an item with what stands beside it, without the lists below it. */
export const boxOf = ({ blocks: [first], checked }: Markdown.ListItem): Box => ({
  title: first?._tag === "Paragraph" ? textOf(first.content) : "",
  isTicked: Option.contains(checked, true),
});

/**
 * The boxes of a text that can be ticked, in their order.
 *
 * **Example** (What is still to be done)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { boxesOf } from "#domain/Markdown";
 *
 * deepStrictEqual(boxesOf("- [x] Order **disks**\n- [ ] Call the bank"), [
 *   { title: "Order disks", isTicked: true },
 *   { title: "Call the bank", isTicked: false },
 * ]);
 * ```
 */
export const boxesOf = (text: string): ReadonlyArray<Box> => Array.map(boxedIn(read(text).blocks), boxOf);

/**
 * A text in which one of its boxes is ticked, or is not any more. Nothing if something else stands beside that box.
 *
 * **Example** (What has been done)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { Option } from "effect";
 *
 * import { ticked } from "#domain/Markdown";
 *
 * deepStrictEqual(
 *   ticked("1. [ ] Call the bank", { box: 0, title: "Call the bank", isTicked: true }),
 *   Option.some("1. [x] Call the bank"),
 * );
 * ```
 */
export const ticked = (text: string, { box, isTicked, title }: Box & { readonly box: number }): Option.Option<string> =>
  pipe(
    Array.get(boxedIn(documentOf(text, true).blocks), box),
    Option.filter((item) => boxOf(item).title === title),
    Option.flatMapNullishOr(({ position }) => position?.start.offset),
    Option.map((at) => {
      // The first thing in brackets after the mark of an item is its box.
      const item = String.replace(/\[[\sx]\]/i, isTicked ? "[x]" : "[ ]")(String.slice(at)(text));
      return `${String.slice(0, at)(text)}${item}`;
    }),
  );

/** The beginning of a text in one line. */
export const lineOf = (text: string, longest: number): string => {
  const line = unfolded(text);
  if (line.length <= longest) return line;
  // A sign of two parts, such as an emoji, is not cut into them.
  return `${pipe(line, String.slice(0, longest - 1), String.replace(/\p{Cs}$/u, ""), String.trimEnd)}…`;
};

/**
 * The beginning of a text in one line and without its marks, for where only a
 * part of it is shown.
 *
 * **Example** (What stands under a title)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { beginningOf } from "#domain/Markdown";
 *
 * deepStrictEqual(beginningOf("# Mail\n\nUse **port 465** and your password.", 20), "Mail Use port 465 a…");
 * ```
 */
export const beginningOf = (text: string, longest: number): string =>
  lineOf(inOneRow(Array.flatMap(read(text).blocks, textsIn)), longest);

/** What marks are made of, and what makes a link of an address that stands there by itself. */
const marks = /[\\`*_~[\]<>|#]|(?<=^\s*)[-+](?=\s)|(?<=^\s*\d+)[.)](?=\s)|(?<=https?|ftp|mailto):|(?<=www)\.|@/gim;

/** A text of somebody else, such that nothing in it means anything within a text with marks. */
export const escaped = (text: string): string => String.replaceAll(marks, "\\$&")(text);
