/** How the letters of Chinese and Japanese stand together: with a space beside Latin letters and digits, and else none. */
import { Array, String } from "effect";

// Beside the letters these are the signs that have room of their own, such as 、 and （, and the ー of long vowels. A middle dot
// of other scripts is none of them.
const signs = "\\u3001-\\u3011\\u3014-\\u301F\\uFF01-\\uFF60";
const dense = `[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u30FB\\u30FC${signs}]`;

const begins = new RegExp(`^${dense}`, "u");
const ends = new RegExp(`${dense}$`, "u");
const beginsApart = new RegExp(`^ ${dense}`, "u");
const endsApart = new RegExp(`${dense} $`, "u");

export const beginsDense = (text: string): boolean => begins.test(text);
export const endsDense = (text: string): boolean => ends.test(text);

/**
 * Puts the parts of a text together, some of which are what was filled in. Where that begins or ends with letters that
 * stand close together, the space goes that was there for a name in Latin letters.
 *
 * **Example** (The same words around two names)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { putTogether } from "#domain/Dense";
 *
 * deepStrictEqual(putTogether(["加入 ", "陈晓", " 账户的邀请"]), "加入陈晓账户的邀请");
 * deepStrictEqual(putTogether(["加入 ", "Ada", " 账户的邀请"]), "加入 Ada 账户的邀请");
 * ```
 */
export const putTogether = (parts: ReadonlyArray<string>): string =>
  Array.reduce(parts, "", (before, part) => {
    if (endsApart.test(before) && beginsDense(part)) return `${String.slice(0, -1)(before)}${part}`;
    return `${before}${endsDense(before) && beginsApart.test(part) ? String.slice(1)(part) : part}`;
  });

const hasRoom = new RegExp(`[${signs}]$`, "u");

/** Texts in one line, such as a title and the sentences below it. Behind a sign that has room of its own there is no space. */
export const inOneRow = (texts: ReadonlyArray<string>): string =>
  Array.reduce(texts, "", (before, next) =>
    before === "" || hasRoom.test(before) ? `${before}${next}` : `${before} ${next}`,
  );

/** Stands beside what was filled in, until the text is put together. No text of ours has it. */
const edge = "\u0001";

/**
 * What is filled in, with a mark at each end that has such a letter. Anything else stays as it is, so that a text can still
 * look something up by a key that it is told.
 */
export const filledIn = (text: string): string => {
  const own = String.replaceAll(edge, "")(text);
  return `${beginsDense(own) ? edge : ""}${own}${endsDense(own) ? edge : ""}`;
};

/** A text with the marks of what was filled in, as it is read. */
export const settled = (text: string): string => putTogether(String.split(edge)(text));
