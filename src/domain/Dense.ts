/** How the letters of Chinese and Japanese stand together: with a space beside Latin letters and digits, and else none. */
import { Array, String } from "effect";

const dense = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]";

export const beginsDense = (text: string): boolean => new RegExp(`^${dense}`, "u").test(text);
export const endsDense = (text: string): boolean => new RegExp(`${dense}$`, "u").test(text);

const beginsApart = new RegExp(`^ ${dense}`, "u");
const endsApart = new RegExp(`${dense} $`, "u");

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
