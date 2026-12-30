/**
 * The letters of banks. Within SEPA all of them know the Latin ones without accents, digits and a few signs, and for any
 * other letter some refuse the whole file in which it is.
 */
import { Array, pipe, Record, String } from "effect";

import { normalized } from "./Unicode.ts";

const pairs = (text: string): Readonly<Record<string, string>> =>
  pipe(
    String.split(" ")(text),
    Array.chunksOf(2),
    Record.fromIterableWith(([letter, latin = ""]) => [letter, latin]),
  );

/** Letters that are not only without their mark in Latin ones. */
const marked = pairs("ä ae ö oe ü ue й y");

/** Letters that are no Latin ones with a mark: of the north, of Greek, and of the Slavic languages. */
const other = pairs(
  "ß ss æ ae ø oe œ oe ł l đ d ð d þ th ı i " +
    "α a β v γ g δ d ε e ζ z η i θ th ι i κ k λ l μ m ν n ξ x ο o π p ρ r σ s ς s τ t υ y φ f χ ch ψ ps ω o " +
    "а a б b в v г g д d е e ж zh з z и i к k л l м m н n о o п p р r с s т t у u ф f х h ц ts ч ch ш sh щ sht ъ a ь y " +
    "ю yu я ya ђ dj ј j љ lj њ nj ћ c џ dz ѕ dz",
);

const replaced = (by: Readonly<Record<string, string>>) => (text: string) =>
  pipe(
    Array.fromIterable(text),
    Array.map((letter) => {
      const small = String.toLowerCase(letter);
      const latin = by[small];
      return latin === undefined ? letter : small === letter ? latin : String.capitalize(latin);
    }),
    Array.join(""),
  );

/**
 * A text in the letters of banks. What they have none for is left out.
 *
 * **Example** (Names from all over Europe)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { inBankLetters } from "#domain/BankLetters";
 *
 * deepStrictEqual(inBankLetters("Müller & Søn"), "Mueller + Soen");
 * deepStrictEqual(inBankLetters("Γιώργος Παπαδόπουλος"), "Giorgos Papadopoulos");
 * deepStrictEqual(inBankLetters("山田太郎"), "");
 * ```
 */
export const inBankLetters = (text: string): string =>
  pipe(
    normalized("NFC")(text),
    replaced(marked),
    normalized("NFKD"),
    String.replace(/\p{M}/gu, ""),
    // Two letters of Greek that are one sound.
    String.replace(/(?<=ο)υ/gu, "u"),
    String.replace(/(?<=Ο)Υ/gu, "U"),
    replaced(other),
    String.replace(/&/gu, "+"),
    String.replace(/[^A-Za-z0-9/?:().,'+ -]/gu, " "),
    // A slash stands neither at an end nor beside another one.
    String.replace(/\/{2,}/gu, "/"),
    String.replace(/\s+/gu, " "),
    String.replace(/^[/ ]+|[/ ]+$/gu, ""),
  );
