/** Text as FatturaPA takes it: the letters of Western Europe (Latin-1) alone, in one line, and no longer than its place. */
import { Domain } from "@nmnmcc/wsctl/plugin";
import { Array, pipe, String } from "effect";

/** What is common in names and texts, has no place in Latin-1, and does not become one of its letters without its accent. */
const others: Readonly<Record<string, string>> = {
  "‘": "'",
  "’": "'",
  "‚": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "‐": "-",
  "‑": "-",
  "–": "-",
  "—": "-",
  "…": "...",
  "•": "-",
  "€": "EUR",
  "™": "TM",
  œ: "oe",
  Œ: "OE",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ħ: "h",
  Ħ: "H",
  ı: "i",
  ẞ: "SS",
};

const isLatin = (letter: string): boolean => /^[\u{20}-\u{7E}\u{A0}-\u{FF}]$/u.test(letter);

/** The same letter in Latin-1, one like it, or a question mark. */
const inLatin = (letter: string): string => {
  if (isLatin(letter)) return letter;
  const plain = others[letter] ?? pipe(letter, Domain.normalized("NFKD"), String.replace(/\p{M}/gu, ""));
  return plain !== "" && Array.every(Array.fromIterable(plain), isLatin) ? plain : "?";
};

/** A text with everything that FatturaPA can hold of it. What came apart from its accent is put together first. */
const written = (text: string): string =>
  pipe(
    text,
    Domain.normalized("NFC"),
    String.replace(/[\p{Z}\p{C}]+/gu, " "),
    Array.fromIterable,
    Array.map(inLatin),
    Array.join(""),
    String.trim,
  );

/** The beginning of a text, as far as there is place for it. */
export const within =
  (most: number) =>
  (text: string): string =>
    pipe(written(text), String.slice(0, most), String.trim);

/** A text in as many pieces as it takes. */
export const pieces =
  (most: number) =>
  (text: string): ReadonlyArray<string> =>
    Array.filter(
      Array.map(Array.chunksOf(Array.fromIterable(written(text)), most), (piece) => String.trim(Array.join(piece, ""))),
      String.isNonEmpty,
    );
