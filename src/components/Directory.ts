/** Finding something by a few letters of its name, as people type them. */
import { Array, pipe, String } from "effect";

import { folded } from "#domain/Unicode";

/** What a word is made of. All else only stands between words, or within one that is also written as one or as two. */
const between = /[^\p{L}\p{M}\p{N}]+/u;

/** How much longer than the word that is looked for another one may end, as categories after category. */
const longestEnding = 3;

/** Whether two words differ in nothing but how they end. Short ones would be too many. */
const isAkin = (wanted: string) => {
  const stem = String.slice(0, -1)(wanted);
  return (word: string): boolean =>
    stem.length > 3 && String.startsWith(stem)(word) && word.length <= stem.length + longestEnding;
};

/**
 * Whether each of the words that somebody looks for stands in something. Without words that is so everywhere. Neither
 * capitals nor accents count, nor whether something is written as one word or as several, such as time zone, two-factor and
 * add-on, nor whether it is one or many, such as currency.
 */
export const finding = (text: string) => {
  const wanted = pipe(folded(text), String.split(/\s+/u), Array.filter(String.isNonEmpty));
  return (said: string): boolean => {
    const all = folded(said);
    const words = Array.filter(String.split(between)(all), String.isNonEmpty);
    /** The words as one, from each of them on. */
    const joined = Array.map(words, (_, index) => Array.join(Array.drop(words, index), ""));
    return Array.every(wanted, (written) => {
      const word = Array.join(String.split(between)(written), "");
      return (
        String.includes(written)(all) ||
        (word !== "" && (Array.some(joined, String.startsWith(word)) || Array.some(words, isAkin(word))))
      );
    });
  };
};
