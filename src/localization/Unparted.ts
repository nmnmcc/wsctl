/** What stays in one line, wherever the text around it goes on in the next. */
import { String } from "effect";

/** A number and the sign of its unit, such as "10 GB", have a space between them that ends no line. */
export const withUnits = String.replaceAll(/(?<=\d) (?=[kKMGTP]i?[Bo]\b)/gu, "\u00a0");

/**
 * Words and numbers with a hyphen, such as that of an invoice, as far as each finds room on a telephone, and days in
 * Chinese, within which a line may end after every letter. A sign that joins them would be copied with them, so that they are
 * drawn as one piece instead.
 */
const whole =
  /((?<![\p{L}\p{N}-])(?=[\p{L}\p{N}-]{3,16}(?![\p{L}\p{N}-]))[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+|\d{4}年\d{1,2}月\d{1,2}日)/u;

/** A text in pieces. Every second one stays whole, and the others may go on in the next line. */
export const piecesOf = (text: string): ReadonlyArray<string> => String.split(text, whole);
